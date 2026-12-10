# JANATICS UNO Q — HMI, ESP32-CAM vision and Mega stepper control

The Arduino UNO Q (`swarmiji`, Debian 13, 192.168.0.104) runs the **JANATICS
bearing-cell HMI** (the Antigravity project in the parent folder `E:\JANATICS`),
does the **vision inspection** on frames coming from the **ESP32-CAM over Wi-Fi**,
and sends **motion commands over USB serial to an Arduino Mega 2560**, which owns
the seven stepper drivers.

```
Browser ──http://192.168.0.104:8000──► HMI (FastAPI + React, MODE=real)
                                         │
      ESP32-CAM ──MJPEG/Wi-Fi──►  vision pipeline (7 balls + spacer crown)
                                         │
                                         │ GrblController
                                         │ serial_port = socket://127.0.0.1:8890
                                         ▼
                                GRBL bridge (bridge/)
                                         │ USB serial 115200, line protocol
                                         ▼
                           Arduino Mega 2560 (firmware/mega6)
                                         │ STEP/DIR ×7 (+ common ENABLE)
                                         ▼
                           seven stepper drivers ──► motors X Y Z A B C U
```

The UNO Q's own STM32U585 step engine (`firmware/unoq6`) is still flashed and is
used automatically as a **fallback** when no Mega is plugged in, so the HMI keeps
working while the Mega is being wired (`--mcu auto`).

**State on 2026-12-10:** HMI and bridge run on the board. No Mega, motors,
drivers, limit switches or camera are fitted yet, so motion, homing and vision
are proven only against simulators. Full detail, bring-up order and the
verification log are in `HANDOVER.md`. Source: `github.com/IZUMI-Xprime/JANATICS`.

## What is installed on the board

| Path | Content |
|---|---|
| `/home/arduino/janatics/backend`, `recipes`, `bearing_vision`, `frontend/dist` | the HMI from `E:\JANATICS` |
| `/home/arduino/janatics/bridge/` | GRBL bridge, Mega line-protocol driver, fake Mega, bench test |
| `/home/arduino/janatics/firmware/unoq6/` | UNO Q MCU sketch (flashed, fallback engine) |
| `/home/arduino/janatics/firmware/mega6/` | Mega 2560 sketch (compiled for `arduino:avr:mega`) |
| `/home/arduino/janatics/deploy/` | `install-on-unoq.sh`, `flash-mega.sh`, `start-on-unoq.sh` |
| `/home/arduino/janatics/start.sh` | starts bridge + HMI (`--restart` stops both first); run at boot from cron (`@reboot`) |
| `/home/arduino/janatics/logs/` | `bridge.log`, `hmi.log`, `boot.log`, `*.pid` |

Python packages use `pip --user` (no `python3-venv` on this image); `opencv`,
`numpy` and `pyserial` come from the system Python 3.13. `arduino-cli` and the
`arduino:avr` + `arduino:zephyr` cores are installed for firmware work.

### Re-deploying from the PC

```bash
cd "E:/JANATICS/Janatics Freebuff"
./deploy/install-on-unoq.sh                    # adb auto-detected, one board
SERIAL=2410937309 ./deploy/install-on-unoq.sh   # choose one of several boards
```

`adb` must be on `PATH` or passed as the first argument. The script stages one
tar and pushes it with a single `adb push` (adb's tree push aborts with
`std::bad_alloc` at this file count), then installs the Python packages, checks
the router group, compiles the Mega sketch, compiles/flashes the UNO Q sketch,
installs `/start.sh` plus the `@reboot` cron line, and restarts both services so
they run the uploaded code. The final step prints the listening ports and the
HMI's HTTP status, so a non-zero exit means the restart did not come up.

### Router socket permission (one-time)

The router's RPC socket (`/var/run/arduino-router.sock`) is
`root:arduino-router 0660`, so the service user must be in that group:

```bash
sudo usermod -aG arduino-router arduino   # on the board, then reboot
id -nG | tr ' ' '\n' | grep -x arduino-router
```

Without it the bridge logs `Failed to connect to router: [Errno 13] Permission
denied`, the UNO Q MCU fallback is unreachable and motion is unavailable until
the group is fixed or a Mega is plugged in. `install-on-unoq.sh` checks this on
every run.

## Vision: 7 balls + spacer crown

Everything runs on the UNO Q; the ESP32-CAM only streams JPEG frames.

1. `backend/drivers/vision.py` — `MjpegVisionSource` opens
   `vision.stream_url` (default `http://TBD_ESP32_CAM_IP:81/stream`) in a
   background thread and keeps the newest frame.
2. `backend/vision/pipeline.py` — three checks on each frame:
   * **presence** — raceway edge count ≥ `min_presence_edges` and exactly
     `expected_ball_count` (7) balls detected;
   * **engagement** — spacer-crown pixel area ≥ `min_crown_area` and all 7 balls
     inside the annular raceway (`r_inner`..`r_outer`);
   * **orientation** — angular uniformity of the balls ≥ `min_angular_uniformity`.
   Verdict is `PASS` only if all three pass; an annotated image is saved to
   `data/images` and served at `/img/...`.
3. Detection lives in `bearing_vision/bearing_cv.py` (metallic-blob mode by
   default: `ball_mode: 1`, `ball_v_min`, `ball_s_max`, dark crown via HSV).

Set the camera address once — HMI → **Vision** tab (or `PUT /config`), or edit
`backend/config/machine.yaml`:

```yaml
vision:
  stream_url: http://192.168.0.xxx:81/stream    # ESP32-CAM IP
```

Useful endpoints: `POST /vision/trigger` (one inspection),
`GET /vision/latest.jpg?annotated=1`, `GET /vision/mjpeg?annotated=1`,
`POST /vision/calibrate` (ROI + threshold sweep). The recipe step
`vision_inspect` calls the same pipeline during a cycle and stops the run on
`FAIL`. ROI (`cx, cy, r_inner, r_outer`) and thresholds are per camera mount —
calibrate them with the real part under the lens.

## Motion: UNO Q → Mega

`firmware/mega6/mega6.ino` is a **non-blocking** seven-axis step engine (plus 8 valve outputs and a servo): `loop()`
paces STEP pulses from `micros()`, so status polls are answered *during* a move.
The bridge (`bridge/unoq_motion_bridge.py`) exposes GRBL to the HMI and forwards
motion as short ASCII lines:

| Request | Reply | Meaning |
|---|---|---|
| `MV x y z a b c u f [acc]` | `ok` / `busy` / `err` | absolute step targets + fastest axis steps/s |
| `?` | `ST I\|M\|H x y z a b c u Pn:` | idle / moving / homing + step counters + limit pins |
| `Z` | `ok` / `busy` | zero counters |
| `X` | `ok` | abort motion or homing (feeds back to GRBL `!`, `M410`, `M112`) |
| `E1` / `E0` | `ok` | driver enable / disable |
| `S <0..7> <0\|1>` | `ok` / `err` | valve / MOSFET output (GRBL `M42`) |
| `SV <0..180>` | `ok` / `err` | servo angle (GRBL `M280`) |
| `H [mask]` | `ok` | home on the limit switches, or zero counters if none are wired (GRBL `$H`) |
| `L` | `LK x,y,z,a,b,c,u` | limit switches, all off while `LIMIT_WIRED_MASK=0` |
| `V` | `VER mega6 2.0 ...` | firmware version and output/limit count |

Backends: `--mcu auto` (Mega only if the port answers the `?`/`ST` handshake,
else the UNO Q MCU - an unrelated `ttyACM` device is never grabbed),
`--mcu serial` (Mega, `--serial auto|/dev/ttyACM0`, `--baud 115200`),
`--mcu router` (UNO Q MCU), `--mock` (simulation). `start.sh` passes `MCU`,
`MEGA_SERIAL`, `MEGA_BAUD`, `STEPS_PER_UNIT` from the environment.

### Mega wiring (`firmware/mega6/mega6.ino`, editable pin table)

| Slot | STEP | DIR | | Slot | STEP | DIR |
|---|---|---|---|---|---|---|
| X | D2 | D3 | | A | D8 | D9 |
| Y | D4 | D5 | | B | D10 | D11 |
| Z | D6 | D7 | | C | D12 | D13 |
| U | A4 | A5 | | | | |

* Common driver enable: **A0** (active LOW, enabled at boot).
* Valve / MOSFET outputs 0..7: **D22 … D29**, all LOW at boot. The HMI uses
  0–6 (`pin_tag: MEGA_OUT_D..` in `machine.yaml`): 0 inner shift, 1 gripper jaw,
  2 press, 3 diverter, 4 accept push, 5 reject push, 6 vision LED. D29 is spare.
* 7-ball servo gate: **D44** (15° closed, 95° open).
* Limit switches X Y Z A B C U: **D30 … D36** (active LOW, pull-up). Off while
  `LIMIT_WIRED_MASK = 0`.
* `STEP_PULSE_US = 3`, `MAX_RATE = 8000` steps/s, ramp length from the
  acceleration (`rate² / 2a` steps). Wiring and the bench test: `firmware/README.md`.
* **Common ground** between Mega, drivers and their supplies. USB serial also
  ties the Mega's ground to the UNO Q — feed the Mega from its own USB/VIN.

### Flashing the Mega

```bash
# on the board, Mega plugged into the UNO Q USB port
/bin/bash /home/arduino/janatics/deploy/flash-mega.sh        # auto-detects the port
# or explicitly:
arduino-cli upload --fqbn arduino:avr:mega -p /dev/ttyACM0 /home/arduino/janatics/firmware/mega6
```

Then restart the services (`/bin/bash /home/arduino/janatics/start.sh --restart`);
the log line `GRBL bridge listening on 127.0.0.1:8890 (Mega serial /dev/ttyACM0)`
confirms the Mega took over from the fallback engine.

## HMI axis mapping (machine.yaml)

`controllers.marlin.enabled: false` — no Marlin board; all seven axes are one GRBL
controller (`socket://127.0.0.1:8890`).

| HMI axis | slot | Units | Default steps/unit | Travel |
|---|---|---|---|---|
| `transfer_x` | X | mm | 80 | 0–620 |
| `dispenser_arm` | Y | deg | 80 | 0–360 |
| `ball_distancer` | Z | deg | 80 | 0–360 |
| `gripper_y` | A | mm | 80 | 0–250 |
| `gripper_z` | B | mm | 400 | 0–120 |
| `pick_place_arm` | C | deg | 80 | 0–180 |
| `rail_2_x` | U | mm | 80 | 0–300 |

Set the real numbers in `backend/config/machine.yaml` **and** pass the same
`--steps-per-unit X,Y,Z,A,B,C,U` to the bridge (`STEPS_PER_UNIT` in `start.sh`), so
`$$` (`$100`..`$106`) and the HMI agree.

## How to operate

```bash
ssh arduino@192.168.0.104          # or ADB from the PC
curl http://192.168.0.104:8000/health
/bin/bash /home/arduino/janatics/start.sh
tail -f /home/arduino/janatics/logs/bridge.log
```

In the HMI: **Home all** → IDLE → MANUAL for jog, AUTO + START for the program.
Default engineer PIN `1234`.

## GRBL dialect details

* `$$` returns real settings: `$100`..`$105` = steps per unit for X Y Z A B C.
* `!` stops the move and reports `Hold`; `~` clears Hold and keeps the position.
  `M410`/`M112` abort the move and leave the machine `Idle`.
* After any stop and at the start of every move the session position is re-read
  from the engine's step counters, so `G91` relative moves and `G92` offsets
  always reference the real machine position.
* If the engine cannot be reached the status report becomes `<Alarm|...>` and
  commands answer `error:20`; the reason is in `logs/bridge.log`.

## Tests

```bash
# on the board - UNO Q MCU RPC + step engine (fallback backend)
python3 /home/arduino/janatics/bridge/mcu_selftest.py --move

# on the PC - GRBL protocol without hardware
python bridge/bench_test.py --mock

# on the board - Mega protocol through a pty (no Mega attached)
python3 bridge/fake_mega.py --link /tmp/mega.pty &
python3 bridge/unoq_motion_bridge.py --port 8901 --mcu serial --serial "$(cat /tmp/mega.pty)" &
python3 bridge/bench_test.py --port 8901
```

## Verified in this bring-up

* UNO Q MCU sketch flashes and responds (`mv_steps`/`status`/`zero`) — fallback engine.
* Mega sketch **compiles** for `arduino:avr:mega` (6 816 B flash, 413 B RAM).
* GRBL bridge over the **serial backend** (fake Mega on a pty): `$$` → `$100..$105`,
  absolute move, feed hold (`Hold`, stopped short), resume, `M410` → `Idle`, and
  the following `G91 +1` continues from the real stopped position. `PASS`.
* Live board, `--mcu auto` with no Mega: log shows
  `(UNO Q MCU (router; no Mega on USB serial))`; HMI home + jog ±5 still work,
  `/health` `{"ok":true,"mode":"real","state":"IDLE"}`.
* HMI reachable from the PC at `http://192.168.0.104:8000`.

## Not verified / open points

* **No Mega connected yet** (no `/dev/ttyACM*` on the board): the serial path is
  proven against the pty fake, not against the physical Mega; the sketch is
  compiled but never flashed/run on hardware.
* **No motors/drivers connected**: motion is proven by step counters, not movement.
* **ESP32-CAM not on the network**: a scan of `192.168.0.0/24` found only the
  router and the PC, so `stream_url` is still the `TBD` placeholder and the camera
  reports ERROR. Power it, join it to the same Wi-Fi, then put its IP in the
  Vision tab; the 7-ball/crown thresholds must then be calibrated for the mount.
* Valves, the vision LED and the servo gate go to the Mega over the bridge, but
  no load has been switched yet: the outputs are proven in the firmware and the
  bridge only, not on hardware.
* Limit switches not fitted: `$H` zeroes counters, it does not search for switches.
