/*
 * UNO Q 7-axis stepper controller (STM32U585 / arduino:zephyr:unoq)
 * ================================================================
 * Step/dir engine for seven stepper drivers, driven from Linux over the
 * Arduino Router Bridge (MessagePack-RPC).  The Linux side runs
 * `bridge/unoq_motion_bridge.py`, which speaks GRBL to the JANATICS HMI.
 *
 * Axes / motor slots:  X  Y  Z  A  B  C  U
 *
 * Default wiring (edit the pin table below to match your drivers):
 *   slot  STEP  DIR
 *   X     D2    D3
 *   Y     D4    D5
 *   Z     D6    D7
 *   A     D8    D9
 *   B     D10   D11
 *   C     D12   D13
 *   U     A4    A5
 *   ENABLE (common, active LOW): A0
 *   LIMIT  X/Y/Z (optional, active LOW): A1 / A2 / A3
 *
 * Bridge methods exposed to Linux:
 *   mv_steps(x,y,z,a,b,c,u,rate,accel) -> "ok" | "busy" | "err"
 *   status()      -> "IDLE <x,y,z,a,b,c,u>" | "MOVING <x,y,z,a,b,c,u>"
 *   zero()        -> "ok"    (set all step counters to 0)
 *   stop()        -> "ok"    (abort motion, decelerate-free stop)
 *   enable(bool)  -> "ok"
 *   limits()      -> "x,y,z"  (1 = switch triggered)
 *
 * Units are STEPS on the wire; mm/deg conversion lives in the bridge.
 */

#include "Arduino_RouterBridge.h"

#define N_AXES 7

static const uint8_t STEP_PINS[N_AXES] = {D2, D4, D6, D8, D10, D12, A4};
static const uint8_t DIR_PINS[N_AXES]  = {D3, D5, D7, D9, D11, D13, A5};

static const int EN_PIN = A0;
static const bool EN_ACTIVE_LOW = true;

static const uint8_t LIMIT_PINS[3] = {A1, A2, A3};  // X, Y, Z; 255 = not wired
static const bool LIMITS_WIRED = false;             // set true once switches exist

static const int STEP_PULSE_US = 3;

/* ---- shared motion state (written by RPC thread, read by loop) ---- */
static volatile long g_pos[N_AXES]  = {0};
static volatile long g_tgt[N_AXES]  = {0};
static volatile uint32_t g_rate  = 2000;   // steps/s, fastest axis
static volatile uint32_t g_accel = 6000;   // steps/s^2 (ramp shaping)
static volatile bool g_pending = false;
static volatile bool g_moving  = false;
static volatile bool g_stop    = false;
static volatile bool g_enabled = false;

/* ------------------------------------------------------------------ */
/*  low level                                                          */
/* ------------------------------------------------------------------ */

static void pulse(uint8_t i) {
  digitalWrite(STEP_PINS[i], HIGH);
  delayMicroseconds(STEP_PULSE_US);
  digitalWrite(STEP_PINS[i], LOW);
}

static void setEnable(bool on) {
  g_enabled = on;
  digitalWrite(EN_PIN, EN_ACTIVE_LOW ? (on ? LOW : HIGH) : (on ? HIGH : LOW));
}

static uint32_t intervalFor(long k, long total, uint32_t base_us, uint32_t ramp) {
  uint32_t us = base_us;
  uint32_t boost = base_us * 3UL / 2UL;
  if (k < (long)ramp) {
    us += boost * (uint32_t)(ramp - k) / ramp;
  } else if (k > total - (long)ramp) {
    us += boost * (uint32_t)(k - (total - ramp)) / ramp;
  }
  return us;
}

/* Run a coordinated move to g_tgt[] using integer Bresenham interpolation
   across all N_AXES slots, with a trapezoidal integer interval ramp. */
static void runMove() {
  long abs_delta[N_AXES];
  int8_t dir_sign[N_AXES];
  long acc[N_AXES] = {0};
  long n = 0;
  for (uint8_t i = 0; i < N_AXES; i++) {
    long d = g_tgt[i] - g_pos[i];
    dir_sign[i] = (d >= 0) ? 1 : -1;
    abs_delta[i] = (d < 0) ? -d : d;
    if (abs_delta[i] > n) n = abs_delta[i];
    digitalWrite(DIR_PINS[i], d >= 0 ? HIGH : LOW);
  }
  if (n == 0) return;

  uint32_t base_us = 1000000UL / (g_rate ? g_rate : 2000);
  if (base_us < 30UL) base_us = 30UL;      // ~33 kHz ceiling

  uint32_t ramp = base_us * 4UL;
  if (ramp > (uint32_t)(n / 3)) ramp = (uint32_t)(n / 3);
  if (ramp < 1) ramp = 1;

  unsigned long next_us = micros();
  for (long k = 0; k < n; k++) {
    if (g_stop) break;
    next_us += intervalFor(k, n, base_us, ramp);

    for (uint8_t i = 0; i < N_AXES; i++) {
      if (abs_delta[i] == 0) continue;
      acc[i] += abs_delta[i];
      if (acc[i] >= n) {
        acc[i] -= n;
        pulse(i);
        g_pos[i] += dir_sign[i];
      }
    }
    long rem = (long)(next_us - micros());
    if (rem > 0) delayMicroseconds((uint32_t)rem);
  }

  // whatever was not reached becomes the new target reference
  for (uint8_t i = 0; i < N_AXES; i++) g_tgt[i] = g_pos[i];
}

/* ------------------------------------------------------------------ */
/*  Bridge RPC handlers (short, thread-safe, no hardware calls)        */
/* ------------------------------------------------------------------ */

static String rpc_mv(long x, long y, long z, long a, long b, long c, long u,
                     long rate, long accel) {
  if (g_moving || g_pending) return "busy";
  if (rate > 0) g_rate = (uint32_t)rate;
  if (accel > 0) g_accel = (uint32_t)accel;
  g_tgt[0] = x; g_tgt[1] = y; g_tgt[2] = z;
  g_tgt[3] = a; g_tgt[4] = b; g_tgt[5] = c;
  g_tgt[6] = u;
  g_stop = false;
  g_pending = true;
  return "ok";
}

static String rpc_status() {
  String s = g_moving ? "MOVING " : "IDLE ";
  for (uint8_t i = 0; i < N_AXES; i++) {
    s += String((long)g_pos[i]);
    if (i < N_AXES - 1) s += ",";
  }
  return s;
}

static String rpc_zero() {
  if (g_moving) return "busy";
  for (uint8_t i = 0; i < N_AXES; i++) { g_pos[i] = 0; g_tgt[i] = 0; }
  return "ok";
}

static String rpc_stop() {
  g_stop = true;
  g_pending = false;
  return "ok";
}

static String rpc_enable(bool on) {
  setEnable(on);
  return "ok";
}

static String rpc_limits() {
  String s;
  for (uint8_t i = 0; i < 3; i++) {
    bool trig = LIMITS_WIRED ? (digitalRead(LIMIT_PINS[i]) == LOW) : false;
    s += trig ? "1" : "0";
    if (i < 2) s += ",";
  }
  return s;
}

/* ------------------------------------------------------------------ */

void setup() {
  for (uint8_t i = 0; i < N_AXES; i++) {
    pinMode(STEP_PINS[i], OUTPUT);
    pinMode(DIR_PINS[i], OUTPUT);
    digitalWrite(STEP_PINS[i], LOW);
    digitalWrite(DIR_PINS[i], LOW);
  }
  pinMode(EN_PIN, OUTPUT);
  for (uint8_t i = 0; i < 3; i++) {
    if (LIMITS_WIRED) pinMode(LIMIT_PINS[i], INPUT_PULLUP);
  }
  setEnable(true);

  Bridge.begin();
  Bridge.provide("mv_steps", rpc_mv);
  Bridge.provide("status", rpc_status);
  Bridge.provide("zero", rpc_zero);
  Bridge.provide("stop", rpc_stop);
  Bridge.provide("enable", rpc_enable);
  Bridge.provide("limits", rpc_limits);
}

void loop() {
  if (g_pending && !g_moving) {
    g_pending = false;
    g_moving = true;
    runMove();
    g_moving = false;
  }
  delay(1);
}
