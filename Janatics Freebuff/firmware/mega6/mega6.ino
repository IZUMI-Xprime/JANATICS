/*
 * Arduino Mega 2560 - 7-axis stepper + valve controller for the JANATICS cell
 * =========================================================================
 * The UNO Q runs the HMI + vision and sends motion and output commands over
 * USB serial (115200 8N1).  `bridge/unoq_motion_bridge.py --mcu serial`
 * translates GRBL G-code from the HMI into this short line protocol.
 *
 * Firmware version: 2.0  (see `V` command)
 *
 * Axes / motor slots:  X  Y  Z  A  B  C  U
 *
 * Default wiring (edit the tables below to match your drivers):
 *   slot  STEP  DIR        slot  STEP  DIR
 *   X     D2    D3         B     D10   D11
 *   Y     D4    D5         C     D12   D13
 *   Z     D6    D7         U     A4    A5
 *   A     D8    D9
 *
 *   ENABLE (common, active LOW) : A0
 *   LIMIT  X Y Z A B C U        : D30 D31 D32 D33 D34 D35 D36 (active LOW)
 *   VALVE OUT 0..7              : D22 D23 D24 D25 D26 D27 D28 D29 (active HIGH)
 *   SERVO (7-ball gate)         : D44
 *
 * Line protocol (one reply per request, '\n' terminated, ASCII):
 *   MV x y z a b c u f [acc]  absolute step targets, steps/s, optional accel
 *                             -> "ok" (queued) | "busy" | "err"
 *   ?                         -> "ST I|M|H x y z a b c u Pn:XYZABCU"
 *                                I = idle, M = moving, H = homing
 *   Z                         -> "ok" (zero counters, only when idle) | "busy"
 *   X                         -> "ok" (abort motion or homing)
 *   E1 / E0                   -> "ok" (drivers enabled / disabled)
 *   S <index> <0|1>           -> "ok" | "err"   (valve / MOSFET output)
 *   P                         -> "OUT 0 1 0 ..." (output states)
 *   SV <degrees>              -> "ok" | "err"   (servo angle 0..180)
 *   H [mask]                  -> "ok"   (home axes in bit mask, 127 = all)
 *                                no switch wired -> counters zeroed (soft home)
 *   L                         -> "LK x,y,z,a,b,c,u" (1 = switch triggered)
 *   V                         -> "VER mega6 2.0 axes=7 out=8 limits=0x.."
 *
 * Homing runs from loop(), so status polls are still answered while it
 * moves.  An unreachable switch replies "ALARM 9", a failed pull-off
 * replies "ALARM 8".
 *
 * Units on the wire are STEPS; mm/deg conversion lives in the UNO Q bridge.
 */

#include <Servo.h>

#define N_AXES 7
#define N_OUT 8

static const uint8_t STEP_PINS[N_AXES] = {2, 4, 6, 8, 10, 12, A4};
static const uint8_t DIR_PINS[N_AXES] = {3, 5, 7, 9, 11, 13, A5};

static const int EN_PIN = A0;
static const bool EN_ACTIVE_LOW = true;

/* Limit switches: bit i of LIMIT_WIRED_MASK = axis i has a switch.
   Keep the mask at 0 until the switches are mounted and tested. */
static const uint8_t LIMIT_PINS[N_AXES] = {30, 31, 32, 33, 34, 35, 36};
static const uint8_t LIMIT_WIRED_MASK = 0x00;
static const bool LIMIT_ACTIVE_LOW = true;

/* Pneumatic valves and MOSFET outputs, index 0..7 (GRBL M42 P<index>). */
static const uint8_t OUT_PINS[N_OUT] = {22, 23, 24, 25, 26, 27, 28, 29};
static const bool OUT_ACTIVE_LOW = false;

/* 7-ball release servo (GRBL M280). */
static const uint8_t SERVO_PIN = 44;
static const bool SERVO_ENABLED = true;

/* Homing: direction per axis, speeds in steps/s, pull-off in steps. */
static const int8_t AXIS_HOME_DIR[N_AXES] = {-1, -1, -1, -1, 1, -1, -1};
static const uint16_t HOME_SEEK_RATE = 500;
static const uint16_t HOME_APPROACH_RATE = 120;
static const long HOME_PULLOFF_STEPS = 160;      // 2 mm at 80 steps/mm
static const long HOME_MAX_STEPS = 400000;       // seek guard
static const long HOME_APPROACH_MAX = 2000;      // slow re-approach guard

static const char AXIS_LETTERS[N_AXES + 1] = "XYZABCU";

static const uint8_t STEP_PULSE_US = 3;
static const uint32_t MAX_RATE = 8000;           // steps/s ceiling
static const uint32_t DEFAULT_RATE = 2000;
static const uint32_t DEFAULT_ACCEL = 6000;      // steps/s^2

/* ---- motion state -------------------------------------------------- */
static long g_pos[N_AXES];
static long g_tgt[N_AXES];
static long g_abs_delta[N_AXES];
static int8_t g_dir_sign[N_AXES];
static long g_acc[N_AXES];
static long g_total = 0;        // steps of the fastest axis
static long g_index = 0;
static uint32_t g_base_us = 500;
static uint32_t g_ramp = 1;     // acceleration length in steps
static uint32_t g_rate = DEFAULT_RATE;
static uint32_t g_accel = DEFAULT_ACCEL;
static unsigned long g_next_us = 0;
static bool g_moving = false;
static bool g_stop = false;
static bool g_enabled = false;

/* ---- output state -------------------------------------------------- */
static bool g_out[N_OUT];
static Servo g_servo;
static int g_servo_angle = -1;

/* ---- homing state -------------------------------------------------- */
static bool g_homing = false;
static uint8_t g_home_queue = 0;
static int8_t g_home_axis = -1;
static uint8_t g_home_phase = 0;   // 0 seek, 1 pull off, 2 slow approach
static long g_home_steps = 0;
static uint32_t g_home_rate_us = 2000;
static unsigned long g_home_next_us = 0;
static int8_t g_alarm = 0;          // 0 = none, 8 / 9 = homing alarm

/* ------------------------------------------------------------------ */
/*  hardware                                                           */
/* ------------------------------------------------------------------ */

static inline void pulse(uint8_t i) {
  digitalWrite(STEP_PINS[i], HIGH);
  delayMicroseconds(STEP_PULSE_US);
  digitalWrite(STEP_PINS[i], LOW);
}

static void setEnable(bool on) {
  g_enabled = on;
  digitalWrite(EN_PIN, EN_ACTIVE_LOW ? (on ? LOW : HIGH) : (on ? HIGH : LOW));
}

static bool limitHit(uint8_t i) {
  if (i >= N_AXES) return false;
  if (!(LIMIT_WIRED_MASK & (1u << i))) return false;
  int v = digitalRead(LIMIT_PINS[i]);
  return LIMIT_ACTIVE_LOW ? (v == LOW) : (v == HIGH);
}

static void setOut(uint8_t idx, bool on) {
  if (idx >= N_OUT) return;
  g_out[idx] = on;
  digitalWrite(OUT_PINS[idx], OUT_ACTIVE_LOW ? (on ? LOW : HIGH) : (on ? HIGH : LOW));
}

static void servoAngle(int deg) {
  if (!SERVO_ENABLED) return;
  if (deg < 0) deg = 0;
  if (deg > 180) deg = 180;
  if (deg == g_servo_angle) return;
  g_servo.write(deg);
  g_servo_angle = deg;
}

/* ------------------------------------------------------------------ */
/*  step engine (called every loop, never blocks)                       */
/* ------------------------------------------------------------------ */

static void finishMove() {
  g_moving = false;
  g_index = 0;
  for (uint8_t i = 0; i < N_AXES; i++) g_tgt[i] = g_pos[i];
}

static void startMove() {
  g_total = 0;
  for (uint8_t i = 0; i < N_AXES; i++) {
    long delta = g_tgt[i] - g_pos[i];
    g_dir_sign[i] = (delta >= 0) ? 1 : -1;
    g_abs_delta[i] = (delta < 0) ? -delta : delta;
    g_acc[i] = 0;
    if (g_abs_delta[i] > g_total) g_total = g_abs_delta[i];
    digitalWrite(DIR_PINS[i], delta >= 0 ? HIGH : LOW);
  }
  if (g_total == 0) {
    finishMove();
    return;
  }

  uint32_t rate = g_rate ? g_rate : DEFAULT_RATE;
  if (rate > MAX_RATE) rate = MAX_RATE;
  g_base_us = 1000000UL / rate;
  if (g_base_us < 60UL) g_base_us = 60UL;   // blocks ~3 us per pulse

  /* Ramp length in STEPS from the acceleration: steps = v^2 / (2a). */
  uint32_t accel = g_accel ? g_accel : DEFAULT_ACCEL;
  uint32_t ramp = (uint32_t)(((uint64_t)rate * (uint64_t)rate) / (2ULL * accel));
  if (ramp > (uint32_t)(g_total / 2)) ramp = (uint32_t)(g_total / 2);
  if (ramp < 1) ramp = 1;
  g_ramp = ramp;

  g_index = 0;
  g_stop = false;
  g_next_us = micros();
  g_moving = true;
}

static uint32_t intervalFor(long k) {
  uint32_t us = g_base_us;
  uint32_t boost = g_base_us * 3UL / 2UL;   // up to 250 % slower at the ends
  if (k < (long)g_ramp) {
    us += boost * (uint32_t)(g_ramp - k) / g_ramp;
  } else if (k > g_total - (long)g_ramp) {
    us += boost * (uint32_t)(k - (g_total - g_ramp)) / g_ramp;
  }
  return us;
}

static void stepEngine() {
  if (!g_moving) {
    if (g_stop) g_stop = false;
    return;
  }

  unsigned long now = micros();
  if ((long)(now - g_next_us) < 0) return;

  if (g_stop || g_index >= g_total) {
    finishMove();
    return;
  }

  g_next_us += intervalFor(g_index);

  for (uint8_t i = 0; i < N_AXES; i++) {
    if (g_abs_delta[i] == 0) continue;
    g_acc[i] += g_abs_delta[i];
    if (g_acc[i] >= g_total) {
      g_acc[i] -= g_total;
      pulse(i);
      g_pos[i] += g_dir_sign[i];
    }
  }
  g_index++;
}

/* ------------------------------------------------------------------ */
/*  homing engine (non-blocking)                                       */
/* ------------------------------------------------------------------ */

static void pulseStep(uint8_t i, int8_t dir) {
  digitalWrite(DIR_PINS[i], dir > 0 ? HIGH : LOW);
  pulse(i);
  g_pos[i] += dir;
}

static void homeAbort(int8_t alarm) {
  g_homing = false;
  g_home_queue = 0;
  g_home_axis = -1;
  g_alarm = alarm;
  if (alarm) {
    Serial.print(F("ALARM "));
    Serial.println((int)alarm);
  }
}

static void homeEngine() {
  if (!g_homing) return;

  if (g_stop) {
    homeAbort(0);
    g_stop = false;
    return;
  }

  if (g_home_axis < 0) {
    uint8_t i = 0;
    while (i < N_AXES && !(g_home_queue & (1u << i))) i++;
    if (i >= N_AXES) {
      g_homing = false;
      g_home_queue = 0;
      return;
    }
    g_home_axis = (int8_t)i;
    g_home_phase = 0;
    g_home_steps = 0;
    g_home_rate_us = 1000000UL / HOME_SEEK_RATE;
    g_home_next_us = micros();
    return;
  }

  uint8_t i = (uint8_t)g_home_axis;
  unsigned long now = micros();
  if ((long)(now - g_home_next_us) < 0) return;
  g_home_next_us += g_home_rate_us;

  if (g_home_phase == 0) {                 // seek toward the switch
    if (limitHit(i)) {
      g_home_phase = 1;
      g_home_steps = 0;
      return;
    }
    if (g_home_steps >= HOME_MAX_STEPS) {
      homeAbort(9);
      return;
    }
    pulseStep(i, AXIS_HOME_DIR[i]);
    g_home_steps++;
    return;
  }

  if (g_home_phase == 1) {                 // leave the switch
    pulseStep(i, (int8_t)-AXIS_HOME_DIR[i]);
    g_home_steps++;
    if (!limitHit(i) || g_home_steps >= HOME_PULLOFF_STEPS) {
      g_home_phase = 2;
      g_home_steps = 0;
      g_home_rate_us = 1000000UL / HOME_APPROACH_RATE;
    }
    return;
  }

  /* phase 2: slow approach back onto the switch */
  if (limitHit(i)) {
    g_pos[i] = 0;
    g_tgt[i] = 0;
    g_home_queue &= (uint8_t)~(1u << i);
    g_home_axis = -1;
    g_home_phase = 0;
    return;
  }
  if (g_home_steps >= HOME_APPROACH_MAX) {
    homeAbort(8);
    return;
  }
  pulseStep(i, AXIS_HOME_DIR[i]);
  g_home_steps++;
}

/* ------------------------------------------------------------------ */
/*  serial protocol                                                    */
/* ------------------------------------------------------------------ */

static void reply(const char *s) {
  Serial.println(s);
}

static char stateChar() {
  if (g_homing) return 'H';
  return g_moving ? 'M' : 'I';
}

static void replyStatus() {
  Serial.print(F("ST "));
  Serial.print(stateChar());
  for (uint8_t i = 0; i < N_AXES; i++) {
    Serial.print(' ');
    Serial.print(g_pos[i]);
  }
  Serial.print(F(" Pn:"));
  for (uint8_t i = 0; i < N_AXES; i++) {
    if (!(LIMIT_WIRED_MASK & (1u << i))) continue;
    if (limitHit(i)) Serial.print(AXIS_LETTERS[i]);
  }
  Serial.print('\n');
}

static void replyOutputs() {
  Serial.print(F("OUT"));
  for (uint8_t i = 0; i < N_OUT; i++) {
    Serial.print(' ');
    Serial.print(g_out[i] ? '1' : '0');
  }
  Serial.print('\n');
}

static void replyLimits() {
  Serial.print(F("LK"));
  for (uint8_t i = 0; i < N_AXES; i++) {
    Serial.print(' ');
    Serial.print(limitHit(i) ? '1' : '0');
  }
  Serial.print('\n');
}

static bool parseMv(const char *line, long tgt[N_AXES], uint32_t *rate_out,
                    uint32_t *accel_out) {
  if (line[0] != 'M' || line[1] != 'V' || (line[2] != ' ' && line[2] != '\t')) return false;
  const char *p = line + 2;
  char *end = nullptr;
  for (uint8_t i = 0; i < N_AXES; i++) {
    tgt[i] = strtol(p, &end, 10);
    if (end == p) return false;
    p = end;
  }
  unsigned long rate = strtoul(p, &end, 10);
  if (end == p) return false;
  p = end;
  unsigned long accel = 0;
  while (*p == ' ' || *p == '\t') p++;
  if (*p >= '0' && *p <= '9') {
    accel = strtoul(p, &end, 10);
    if (end == p) return false;
    p = end;
  }
  while (*p == ' ' || *p == '\t') p++;
  if (*p != '\0') return false;
  *rate_out = (uint32_t)rate;
  *accel_out = (uint32_t)accel;
  return true;
}

static void handleLine(char *line) {
  if (line[0] == 'M' && line[1] == 'V') {
    long parsed[N_AXES];
    uint32_t rate = 0;
    uint32_t accel = 0;
    if (!parseMv(line, parsed, &rate, &accel)) {
      reply("err");
      return;
    }
    if (g_moving || g_homing) {
      reply("busy");
      return;
    }
    if (rate > 0) g_rate = rate;
    if (accel > 0) g_accel = accel;
    for (uint8_t i = 0; i < N_AXES; i++) g_tgt[i] = parsed[i];
    g_stop = false;
    g_alarm = 0;
    startMove();
    reply("ok");
    return;
  }

  if (line[0] == '?') {
    replyStatus();
    return;
  }

  if (line[0] == 'Z') {
    if (g_moving || g_homing) {
      reply("busy");
      return;
    }
    for (uint8_t i = 0; i < N_AXES; i++) { g_pos[i] = 0; g_tgt[i] = 0; }
    g_alarm = 0;
    reply("ok");
    return;
  }

  if (line[0] == 'X') {
    g_stop = true;   // loop() finishes the move or homing at the next slot
    reply("ok");
    return;
  }

  if (line[0] == 'E' && (line[1] == '1' || line[1] == '0')) {
    setEnable(line[1] == '1');
    reply("ok");
    return;
  }

  if (line[0] == 'S' && (line[1] == ' ' || line[1] == '\t')) {
    char *end = nullptr;
    long idx = strtol(line + 1, &end, 10);
    if (end == line + 1) {
      reply("err");
      return;
    }
    char *p = end;
    long val = strtol(p, &end, 10);
    if (end == p) {
      reply("err");
      return;
    }
    if (idx < 0 || idx >= N_OUT) {
      reply("err");
      return;
    }
    setOut((uint8_t)idx, val != 0);
    reply("ok");
    return;
  }

  if (line[0] == 'P' && (line[1] == '\0' || line[1] == '\r')) {
    replyOutputs();
    return;
  }

  if (line[0] == 'S' && line[1] == 'V') {
    char *end = nullptr;
    long deg = strtol(line + 2, &end, 10);
    if (end == line + 2) {
      reply("err");
      return;
    }
    servoAngle((int)deg);
    reply("ok");
    return;
  }

  if (line[0] == 'H') {
    if (g_moving || g_homing) {
      reply("busy");
      return;
    }
    long mask = 0x7F;
    if (line[1] == ' ' || line[1] == '\t') {
      char *end = nullptr;
      mask = strtol(line + 1, &end, 10);
      if (end == line + 1) {
        reply("err");
        return;
      }
    }
    uint8_t wired = (uint8_t)((uint8_t)mask & LIMIT_WIRED_MASK);
    if (wired == 0) {
      for (uint8_t i = 0; i < N_AXES; i++) { g_pos[i] = 0; g_tgt[i] = 0; }
      g_alarm = 0;
      reply("ok");
      return;
    }
    g_home_queue = wired;
    g_home_axis = -1;
    g_home_phase = 0;
    g_alarm = 0;
    g_homing = true;
    reply("ok");
    return;
  }

  if (line[0] == 'L') {
    replyLimits();
    return;
  }

  if (line[0] == 'V') {
    Serial.print(F("VER mega6 2.0 axes="));
    Serial.print(N_AXES);
    Serial.print(F(" out="));
    Serial.print(N_OUT);
    Serial.print(F(" limits=0x"));
    if (LIMIT_WIRED_MASK < 16) Serial.print('0');
    Serial.println(LIMIT_WIRED_MASK, HEX);
    return;
  }

  reply("err");
}

/* ------------------------------------------------------------------ */

static char rx_buf[96];
static uint8_t rx_len = 0;
static bool rx_overflow = false;

void setup() {
  Serial.begin(115200);

  for (uint8_t i = 0; i < N_AXES; i++) {
    pinMode(STEP_PINS[i], OUTPUT);
    pinMode(DIR_PINS[i], OUTPUT);
    digitalWrite(STEP_PINS[i], LOW);
    digitalWrite(DIR_PINS[i], LOW);
    if (LIMIT_WIRED_MASK & (1u << i)) {
      pinMode(LIMIT_PINS[i], LIMIT_ACTIVE_LOW ? INPUT_PULLUP : INPUT);
    }
  }
  for (uint8_t i = 0; i < N_OUT; i++) {
    pinMode(OUT_PINS[i], OUTPUT);
    setOut(i, false);            // valves off at power-up
  }
  pinMode(EN_PIN, OUTPUT);
  setEnable(true);

  if (SERVO_ENABLED) {
    g_servo.attach(SERVO_PIN);
    servoAngle(15);              // closed gate position
  }

  for (uint8_t i = 0; i < N_AXES; i++) { g_pos[i] = 0; g_tgt[i] = 0; }
}

void loop() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      if (rx_overflow) {
        rx_overflow = false;
        rx_len = 0;
        reply("err");
        continue;
      }
      rx_buf[rx_len] = '\0';
      if (rx_len > 0) handleLine(rx_buf);
      rx_len = 0;
    } else if (rx_len < sizeof(rx_buf) - 1) {
      rx_buf[rx_len++] = c;
    } else {
      rx_overflow = true;
    }
  }

  stepEngine();
  homeEngine();
}
