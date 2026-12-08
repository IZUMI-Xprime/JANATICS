/*
 * Arduino Mega 2560 - 7-axis stepper controller for the JANATICS bearing cell
 * ========================================================================
 * The UNO Q runs the HMI + vision and sends motion commands over USB serial
 * (115200 8N1).  This sketch turns those commands into STEP/DIR pulses for
 * seven drivers; the UNO Q bridge (`bridge/unoq_motion_bridge.py --mcu serial`)
 * translates GRBL G-code from the HMI into this short line protocol.
 *
 * Axes / motor slots:  X  Y  Z  A  B  C  U
 *
 * Default wiring (edit the pin table to match your drivers):
 *   slot  STEP  DIR      slot  STEP  DIR
 *   X     D2    D3       B     D10   D11
 *   Y     D4    D5       C     D12   D13
 *   Z     D6    D7       U     A4    A5
 *   A     D8    D9
 *   ENABLE (common, active LOW): A0
 *   LIMIT  X/Y/Z (optional, active LOW): A1 / A2 / A3
 *
 * Line protocol (one reply per request, '\n' terminated, ASCII):
 *   MV x y z a b c u f absolute step targets + fastest axis steps/s
 *                      -> "ok" (queued) | "busy" (still moving) | "err"
 *   ?                  -> "ST I x y z a b c u"  (I = idle, M = moving)
 *   Z                  -> "ok" (zero counters, only when idle) | "busy"
 *   X                  -> "ok" (abort motion)
 *   E1 / E0            -> "ok" (drivers enabled / disabled)
 *   L                  -> "LK x,y,z" (1 = limit switch triggered)
 *
 * Stepping is non-blocking: loop() paces the pulses from micros(), so the
 * serial port stays responsive (status polls during a move are answered).
 * Units on the wire are STEPS; mm/deg conversion lives in the UNO Q bridge.
 */

#define N_AXES 7

static const uint8_t STEP_PINS[N_AXES] = {2, 4, 6, 8, 10, 12, A4};
static const uint8_t DIR_PINS[N_AXES] = {3, 5, 7, 9, 11, 13, A5};

static const int EN_PIN = A0;
static const bool EN_ACTIVE_LOW = true;

static const uint8_t LIMIT_PINS[3] = {A1, A2, A3};  // X, Y, Z
static const bool LIMITS_WIRED = false;             // set true once switches exist

static const uint8_t STEP_PULSE_US = 3;
static const uint32_t MAX_RATE = 8000;              // steps/s ceiling
static const uint32_t DEFAULT_RATE = 2000;

/* ---- motion state -------------------------------------------------- */
static long g_pos[N_AXES];
static long g_tgt[N_AXES];
static long g_abs_delta[N_AXES];
static int8_t g_dir_sign[N_AXES];
static long g_acc[N_AXES];
static long g_total = 0;        // steps of the fastest axis
static long g_index = 0;
static uint32_t g_base_us = 500;
static uint32_t g_ramp = 1;
static uint32_t g_rate = DEFAULT_RATE;
static unsigned long g_next_us = 0;
static bool g_moving = false;
static bool g_stop = false;
static bool g_enabled = false;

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
  if (g_base_us < 30UL) g_base_us = 30UL;

  g_ramp = g_base_us * 4UL;
  if (g_ramp > (uint32_t)(g_total / 3)) g_ramp = (uint32_t)(g_total / 3);
  if (g_ramp < 1) g_ramp = 1;

  g_index = 0;
  g_stop = false;
  g_next_us = micros();
  g_moving = true;
}

static uint32_t intervalFor(long k) {
  uint32_t us = g_base_us;
  uint32_t boost = g_base_us * 3UL / 2UL;   // 150 % slower at the ramp ends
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
/*  serial protocol                                                    */
/* ------------------------------------------------------------------ */

static void reply(const char *s) {
  Serial.println(s);
}

static void replyStatus() {
  Serial.print(g_moving ? F("ST M") : F("ST I"));
  for (uint8_t i = 0; i < N_AXES; i++) {
    Serial.print(' ');
    Serial.print(g_pos[i]);
  }
  Serial.print('\n');
}

static bool parseMv(const char *line, long tgt[N_AXES], uint32_t *rate_out) {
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
  while (*end == ' ' || *end == '\t') end++;
  if (*end != '\0') return false;
  *rate_out = (uint32_t)rate;
  return true;
}

static void handleLine(char *line) {
  if (line[0] == 'M' && line[1] == 'V') {
    long parsed[N_AXES];
    uint32_t rate = 0;
    if (!parseMv(line, parsed, &rate)) {
      reply("err");
      return;
    }
    if (g_moving) {
      reply("busy");
      return;
    }
    if (rate > 0) g_rate = rate;
    for (uint8_t i = 0; i < N_AXES; i++) g_tgt[i] = parsed[i];
    g_stop = false;
    startMove();
    reply("ok");
    return;
  }

  if (line[0] == '?') {
    replyStatus();
    return;
  }

  if (line[0] == 'Z') {
    if (g_moving) {
      reply("busy");
      return;
    }
    for (uint8_t i = 0; i < N_AXES; i++) { g_pos[i] = 0; g_tgt[i] = 0; }
    reply("ok");
    return;
  }

  if (line[0] == 'X') {
    g_stop = true;   // loop() finishes the current move at the next pulse slot
    reply("ok");
    return;
  }

  if (line[0] == 'E') {
    setEnable(line[1] == '1');
    reply("ok");
    return;
  }

  if (line[0] == 'L') {
    Serial.print(F("LK "));
    for (uint8_t i = 0; i < 3; i++) {
      bool trig = LIMITS_WIRED ? (digitalRead(LIMIT_PINS[i]) == LOW) : false;
      Serial.print(trig ? '1' : '0');
      if (i < 2) Serial.print(',');
    }
    Serial.print('\n');
    return;
  }

  reply("err");
}

/* ------------------------------------------------------------------ */

static char rx_buf[96];
static uint8_t rx_len = 0;

void setup() {
  Serial.begin(115200);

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

  for (uint8_t i = 0; i < N_AXES; i++) { g_pos[i] = 0; g_tgt[i] = 0; }
}

void loop() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      rx_buf[rx_len] = '\0';
      if (rx_len > 0) handleLine(rx_buf);
      rx_len = 0;
    } else if (rx_len < sizeof(rx_buf) - 1) {
      rx_buf[rx_len++] = c;
    }
  }

  stepEngine();
}
