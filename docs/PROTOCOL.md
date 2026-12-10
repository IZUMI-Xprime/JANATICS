# Serial & Network Protocol Specification (`docs/PROTOCOL.md`)

This document describes the communication protocols between the **Arduino UNO Q (Linux/Debian master)** and the field controllers (`Marlin`, `Arduino Mega + GRBL`, `ESP32-CAM`).

---

## 1. Physical Topology & Serial Port Identification

```
Tablet Browser (Kiosk) <-- Wi-Fi (Local Router) --> UNO Q (Debian Linux, FastAPI + OpenCV)
                                                       |-- USB Hub --> /dev/serial/by-id/<MARLIN>
                                                       |-- USB Hub --> /dev/serial/by-id/<GRBL_MEGA>
                                                       '-- Wi-Fi   <-- http://<ESP32_CAM_IP>:81/stream
```

- **Never guess `/dev/ttyACM0` or `/dev/ttyUSB0`.** Linux assigns device numbers dynamically across reboots or powered USB-C hub re-enumeration. Always configure persistent symlinks from `/dev/serial/by-id/*` in `backend/config/machine.yaml`.
- UNO Q exposes one USB-C port; use a **powered USB-C hub** to supply the Marlin board and Arduino Mega reliably.
- **Safety boundary:** The physical E-Stop loop cuts motor and valve power in hardware. Software drivers only monitor E-stop status and halt command dispatch; software is never the safety layer.

---

## 2. Marlin Controller Driver (`backend/drivers/marlin.py`)

### 2.1 Queue Discipline
- Marlin uses a planner ring buffer and responds line-by-line with `ok`.
- `MarlinController` enforces a **single `asyncio.Queue` command worker** with strict **send-and-wait-for-ok** sequencing. No second G-code line is transmitted until the current line yields `ok` (or `Error:` halt).
- Position polling (`M114`) runs at `poll_moving_hz` (~8 Hz) while axes are moving and `poll_idle_hz` (~1.5 Hz) when idle, and is **skipped whenever the queue is non-empty** so polling never blocks motion or output commands.

### 2.2 Commands & Parsing
| Purpose | G-code | Response / Parsing Rule |
| :--- | :--- | :--- |
| Valve / MOSFET via Mega | `M42 P<idx> S<0|255>` | Output index 0..7 of the Mega, see `firmware/README.md` |
| Servo via Mega | `M280 P<idx> S<angle>` | Clamped `0..180°` |
| Homing | `G28` or `G28 X E` | Wait for `ok`; handle `echo:busy: processing` without timing out |
| Absolute / Relative | `G90` / `G91` | Sent before `G1` moves |
| Linear / Rotary Move | `G1 X120.0 F3000` | Physical axis letters mapped from logical axes in `machine.yaml` |
| Wait Planner Idle | `M400` | Blocks until all buffered moves complete |
| Position Query | `M114` | Parses `X:.. Y:.. Z:.. E:..` **before `Count`** (ignores raw step counts) |
| Endstops | `M119` | Parses `<name>: open \| TRIGGERED` into boolean dict |
| Digital / MOSFET / Valve | `M42 P<idx> S<0\|255>` | Mega output index from `machine.yaml` (`MEGA_OUT_D..`) |
| Servo Gate | `M280 P<idx> S<angle>` | Clamped `0..180°`; used for 7-ball servo gate |
| Quickstop / Hold | `M410` | Aborts planned moves cleanly; marks axes unverified if mid-move |
| Emergency Stop | `M112` | Kills firmware immediately; requires `M999` / reconnect after fault cleared |
| Settings Viewer | `M503` | Read-only dump displayed in I/O Diagnostics |

### 2.3 Error & Busy Handling
- `echo:busy: processing`: Marlin emits this every ~2 s during blocking `G28` / `M400`. The driver keeps waiting until `ok` or the overall step timeout.
- `Error:<text>`: Immediately invokes `on_fault("MARLIN_ERROR", text)`, raising an operator alarm and halting any active sequence.

---

## 3. Stepper Engine (`firmware/mega6`) and GRBL Driver (`backend/drivers/grbl.py`)

### 3.0 Firmware line protocol
The Mega runs `firmware/mega6/mega6.ino` (see `firmware/README.md` for the wiring and the bench test). The bridge (`bridge/unoq_motion_bridge.py`) converts GRBL lines into these short commands:

| Line | Meaning |
| :--- | :--- |
| `MV x y z a b c u f [acc]` | absolute step targets, steps/s, optional steps/s² |
| `?` | `ST I\|M\|H … Pn:` status, idle / moving / homing, limit pins |
| `S <0..7> <0\|1>` | valve or MOSFET output (GRBL `M42`) |
| `P` | eight output states |
| `SV <0..180>` | servo angle (GRBL `M280`) |
| `H [mask]` | home on the limit switches, or zero the counters if none are wired |
| `L` | seven limit states |
| `Z` / `X` / `E1` / `E0` / `V` | zero / abort / enable / disable / version |


### 3.1 Dual Channel (Queued Lines vs Real-Time Bytes)
- **Queued G-code / `$` lines** (`$H`, `$X`, `G0/G1`, `$$`): strictly one line at a time, waiting for `ok` or `error:n`.
- **Single-byte real-time commands** (sent directly to transport without `\n` and without waiting for `ok`):
  - `?` — Status report poll
  - `!` — Feed hold (safe pause)
  - `~` — Cycle start / resume
  - `0x18` (`Ctrl-X`) — Soft reset

### 3.2 Tolerant Mega-GRBL Parser Assumptions
Arduino Mega GRBL forks (such as `grbl-Mega-5X` or `grbl-Mega` 7-driver builds) vary slightly from upstream 328p GRBL 1.1:
1. **Axis count:** `MPos:` / `WPos:` may report 3 to 7 comma-separated coordinates. The parser maps index `0..6` to `(X, Y, Z, A, B, C, U)` dynamically without failing on extra or fewer fields.
2. **Delimiter tolerance:** Accepts standard `|`-delimited GRBL 1.1 reports (`<Idle|MPos:0,0,0|FS:0,0>`) as well as legacy comma-delimited formats.
3. **Coordinate fallback:** Uses `MPos:` directly when present; if only `WPos:` is reported, computes `MPos = WPos + WCO` using the latest `WCO:` offset.
4. **State normalization:** Surfaces `Idle`, `Run`, `Hold`, `Alarm`, `Door`, `Home`, `Jog`, `Check`, `Sleep`.
5. **Interleaved RX demux:** A dedicated `_reader_loop()` separates asynchronous `<...>` status reports and `ALARM:n` lines from synchronous `ok`/`error:n` command replies.

### 3.3 GRBL Alarm & Error Codes
- `ALARM:1..11` (e.g. `ALARM:1` Hard limit triggered, `ALARM:8` Homing fail pull-off, `ALARM:9` Limit switch not found) map to `GRBL_ALARM(n)` alarms with readable descriptions and halt the cell until unlocked (`$X`) and re-homed (`$H`).
- `error:1..38` map to human-readable descriptions in serial logs and REST responses.

---

## 4. ESP32-CAM Vision Stream

- Streams HTTP MJPEG over local Wi-Fi (`vision.stream_url` in `machine.yaml`).
- Read in a dedicated background OS thread (`MjpegVisionSource`) so OpenCV frame decoding never stalls the FastAPI `asyncio` event loop.
- Top inspection LED (`outputs.inspection_led`) turns ON for `led_settle_ms` before snapshot evaluation and turns OFF in a `finally` block.
- Automatic reconnect loop with exponential backoff raises `CAMERA_LOST` if stream capture drops.
