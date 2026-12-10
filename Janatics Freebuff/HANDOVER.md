# JANATICS UNO Q — Handover

Written 2026-12-04 for a fresh agent/engineer picking this up (moving to Antigravity).
Companion docs: `README.md` (architecture + user-facing reference) and the code comments.

---

## 1. TL;DR — where things stand

The bearing-cell HMI, the vision pipeline and a GRBL-over-TCP motion bridge are
**deployed and running on the UNO Q** at `http://192.168.0.104:8000`. The board
boots them by itself from cron and needs no PC to operate.

Motion currently goes to the **UNO Q's own STM32 step engine** (fallback), because
no Arduino Mega has ever been plugged in. The Mega firmware **compiles but has
never been flashed or run**. No motors or drivers are wired. The ESP32-CAM has
never been on the network, so vision reports `ERROR` with zero frames.

So: software path proven end-to-end on the board, hardware path proven only
against simulators (`bridge/fake_mega.py` and the UNO Q MCU self-test).

---

## 2. What the system is

```
Browser ──http://192.168.0.104:8000──► HMI (FastAPI + React, MODE=real)
                                         │
      ESP32-CAM ──MJPEG/Wi-Fi──►  vision pipeline (7 balls + spacer crown)
                                         │
                                         │ GrblController
                                         │ serial_port = socket://127.0.0.1:8890
                                         ▼
                                GRBL bridge (bridge/)
                                         │ USB serial 115200, ASCII line protocol
                                         ▼
                           Arduino Mega 2560 (firmware/mega6)   ← not connected yet
                                         │ STEP/DIR ×7 (+ common ENABLE)
                                         ▼
                           seven stepper drivers ──► motors X Y Z A B C U
```

`--mcu auto` only takes the Mega if the port answers the `?`/`ST` handshake;
otherwise it falls back to the UNO Q's own MCU over the Arduino Router RPC socket.
An unrelated `ttyACM` device is never grabbed.

---

## 3. Where the code lives

There is **no git repository** in either folder — nothing is versioned. Copy
before you refactor.

### `E:\JANATICS` (the HMI project)
| Path | Role |
|---|---|
| `backend/main.py` | FastAPI app factory, WebSocket hub, SPA + `/img` static serving |
| `backend/api/routes.py` | every REST endpoint (see §8) |
| `backend/core/` | `config.py` (ConfigManager, REPO_ROOT), `recipes.py`, `sequence.py`, `state_machine.py`, `alarms.py`, `logger.py` |
| `backend/drivers/vision.py` | `MjpegVisionSource`, opens `vision.stream_url` in a thread |
| `backend/vision/pipeline.py` | presence / engagement / orientation verdicts |
| `backend/config/machine.yaml` | the single source of truth for axes, pins, thresholds |
| `bearing_vision/bearing_cv.py` | OpenCV detection (metallic-blob mode) |
| `frontend/` | React HMI, built to `frontend/dist` |
| `recipes/*.yaml` | `default.yaml` (20-step) and `aa.yaml` (a small test program) |

### `E:\JANATICS\Janatics Freebuff` (what runs on the board)
| Path | Role |
|---|---|
| `bridge/unoq_motion_bridge.py` | 733 lines — GRBL dialect, `RouterMcu` / `SerialMcu` / `MockMcu`, discovery |
| `bridge/fake_mega.py` | 147 lines — speaks the Mega line protocol over a pty |
| `bridge/bench_test.py` | 206 lines — GRBL protocol tests, no hardware |
| `bridge/mcu_selftest.py` | 56 lines — UNO Q MCU RPC self-test |
| `firmware/mega6/mega6.ino` | 276 lines — non-blocking 6-axis step engine (Mega 2560) |
| `firmware/unoq6/unoq6.ino` | same engine for the UNO Q's STM32U585 (2.1: non-blocking, `provide_safe`, mask homing) |
| `deploy/install-on-unoq.sh` | PC-side provisioning (adb) |
| `deploy/start-on-unoq.sh` | installed as `/home/arduino/janatics/start.sh` |
| `deploy/flash-mega.sh` | compile + upload `mega6` from the board |
| `README.md` | architecture, wiring, GRBL dialect, verification log |

`.freebuff/` is agent tooling state, not part of the application.

### Real 3D view (URDF)

| Item | Where |
|---|---|
| ROS 2 source package | `Janatics Freebuff/urdf/janatics_description/` (from `Urdf.zip`: xacro, meshes, launch, gazebo) |
| Web model | `E:\JANATICS\frontend\public\model\janatics\janatics.urdf` + `meshes/*.stl` |
| Served at | `/model/janatics/...` — the existing `/model` static mount in `backend/main.py`, no backend change |
| Loaded by | `frontend/src/twin/ThreeTwin.tsx` with `urdf-loader`; the joint/axis map is the table at the top of that file |

The URDF is generated from `janatics.xacro` with inertial/collision blocks dropped and mesh paths made relative. `base_link.stl` is 15 MB, so `frontend/dist` is ~20 MB and the first model load on the board is slow over Wi-Fi.

---

## 4. Board state

| | |
|---|---|
| Host | Arduino UNO Q, Debian 13, hostname `swarmiji`, `192.168.0.104` |
| User | `arduino` (password known to the owner; not stored in this repo) |
| adb | `C:\Users\Admin\AppData\Local\Arduino15\packages\arduino\tools\adb\32.0.0\adb.exe`, serial `2410937309` |
| App root | `/home/arduino/janatics` (`bridge/ firmware/ deploy/ backend/ recipes/ bearing_vision/ frontend/dist/ start.sh logs/`) |
| HMI | uvicorn `backend.main:app` on `0.0.0.0:8000` (`logs/hmi.log`, `logs/hmi.pid`) |
| Bridge | `bridge/unoq_motion_bridge.py` on `127.0.0.1:8890` (`logs/bridge.log`, `logs/bridge.pid`) |
| Boot | cron `@reboot /bin/bash /home/arduino/janatics/start.sh >> logs/boot.log 2>&1` |
| Python | 3.13 system; `opencv`, `numpy`, `pyserial` from apt |
| pip `--user` | `fastapi`, `uvicorn[standard]`, `pydantic`, `PyYAML`, `pyserial-asyncio`, `arduino-router-bridge` (image has no venv, so `--break-system-packages`) |
| Toolchain | `arduino-cli` on the board, cores `arduino:avr` + `arduino:zephyr`, lib `Arduino_RouterBridge` |
| Flashed | `unoq6` 79 048 B over SWD. `mega6` only compiled (6 816 B flash / 413 B RAM) |

`arduino` **is** in group `arduino-router` (gid 107) — see §11, this was the bug
that made the fallback engine unreachable.

---

## 5. Boot and restart flow

`start.sh` (from `deploy/start-on-unoq.sh`):

* `cd`s to its own directory — both services therefore share that cwd.
* Detects a running service by **listening port** (`:8890`, `:8000`), not by name.
* `kill_pidfile` deletes the PID file, then only kills the PID **if
  `/proc/<pid>/cwd` still equals the app root**. This exists because PID files
  survive a reboot and a recycled PID could otherwise hit an unrelated process.
* `start.sh --restart` stops both first; this is the one command used after any
  code/MCU change. `install-on-unoq.sh` calls it, and `flash-mega.sh` prints it.
* Env passed to the bridge: `MCU` (default `auto`), `MEGA_SERIAL` (`auto`),
  `MEGA_BAUD` (`115200`), `STEPS_PER_UNIT` (`80,80,80,80,80,80`).
  `MODE` defaults to `real` here — this is what makes the deployed HMI live
  despite `mode: sim` in `machine.yaml`.

After a restart the HMI shows `HOMING_REQUIRED`; restarting the bridge alone also
raises `CONTROLLER_LOST_GRBL` on the HMI. Clear it with
`POST /cmd/ack_alarm` then `/cmd/reset`, and `/cmd/home` to home.

---

## 6. Deploy pipeline (`deploy/install-on-unoq.sh`)

Run from Git Bash on the PC:

```bash
cd "E:/JANATICS/Janatics Freebuff"
./deploy/install-on-unoq.sh                    # adb auto-detected
SERIAL=2410937309 ./deploy/install-on-unoq.sh   # several boards attached
HMI_ROOT=/e/JANATICS ./deploy/install-on-unoq.sh  # non-default HMI location
```

Steps: board check → **one tar** → push → extract → pip packages → router group
check → compile Mega sketch → compile + **flash** UNO Q sketch → install
`start.sh` + cron → `start.sh --restart` → verify ports and `/health`.

Design decisions worth keeping:

* **Single archive, not `adb push` of directories.** Pushing the tree made adb
  abort with `std::bad_alloc` at this file count (≈273 files); also much faster.
  Excludes `__pycache__`, `*.pyc`, `.pytest_cache`, `*.log`.
* **Restart is delegated to `start.sh --restart`** so the stop/start logic, and
  the PID guard, exist in exactly one place.
* **`install -m 0755` + `&&` before cron**, so cron never points at a `start.sh`
  that failed to install, and repeated runs stay idempotent (`grep -v` drops the
  old line).
* **HMI_ROOT is validated** (`backend/` must exist) before anything is uploaded.

### Git Bash / MSYS2 quirks (these cost real debugging time)

| Symptom | Cause / fix |
|---|---|
| Remote paths arrive mangled | Git Bash converts `/home/...` args to Windows paths. `adb_()` sets `MSYS2_ARG_CONV_EXCL='*'` |
| `adb push` rejects the local file | adb.exe is a native Windows binary; the **local** side must be `cygpath -w` |
| `$$`, `$1`, `$X` in an `adb shell` payload get eaten | unquoted heredocs and double quotes expand locally — prefer single-quoted remote commands |
| `arduino-cli` cannot be installed on the PC | Windows Application Control blocks the download; use the board's `arduino-cli` |
| `sudo` fails | not passwordless. Only `arduino-passwd`, ssh/avahi toggles, keyboard layout, sysupgrade apt are NOPASSWD. Ask the owner |

---

## 7. Firmware

### `firmware/mega6/mega6.ino` (Mega 2560, `arduino:avr:mega`) — compiled only

Non-blocking: `loop()` paces STEP pulses from `micros()`, so status polls are
answered *during* a move. Line protocol:

| Request | Reply | Meaning |
|---|---|---|
| `MV x y z a b c u f [acc]` | `ok` / `busy` / `err` | absolute step targets + fastest axis steps/s |
| `?` | `ST I\|M\|H ... Pn:` | idle / moving / homing + step counters + limit pins |
| `Z` | `ok` / `busy` | zero counters |
| `X` | `ok` | abort motion or homing |
| `E1` / `E0` | `ok` | driver enable / disable |
| `S <0..7> <0\|1>` | `ok` / `err` | valve / MOSFET output (GRBL `M42`) |
| `SV <0..180>` | `ok` / `err` | servo angle (GRBL `M280`) |
| `H [mask]` | `ok` | home on the limit switches, or zero counters if none are wired (GRBL `$H`) |
| `L` | `LK x,y,z,a,b,c,u` | limit switches, off while `LIMIT_WIRED_MASK = 0` |
| `V` | `VER mega6 2.0 ...` | firmware version |

Wiring: X D2/D3, Y D4/D5, Z D6/D7, A D8/D9, B D10/D11, C D12/D13, U A4/A5,
common ENABLE A0 (active LOW). Valve outputs 0..7 on D22–D29 (all LOW at boot,
`pin_tag: MEGA_OUT_D..` in `machine.yaml`), servo D44, limits X…U on D30–D36.
`STEP_PULSE_US = 3`, `MAX_RATE = 8000` steps/s, ramp from `rate² / 2a` steps.
Full wiring table and bench test: `firmware/README.md`.

### `firmware/unoq6/unoq6.ino` (STM32U585, `arduino:zephyr:unoq`) — flashed

Same engine, exposed over the Arduino Router Bridge (MessagePack-RPC) instead of
serial. The bridge calls `mv_steps` / `status` / `zero` through the router socket.
Version 2.1 registers every method with `Bridge.provide_safe`, so the callbacks
run in `loop()` where pin writes are safe, and the step engine no longer blocks
`loop()`. `home(mask)` now honours the mask; 2.0 homed every wired axis.

Flash the Mega, once it is plugged into the UNO Q's USB port:

```bash
/bin/bash /home/arduino/janatics/deploy/flash-mega.sh   # auto-detects the port
/bin/bash /home/arduino/janatics/start.sh --restart
```

Success looks like `GRBL bridge listening on 127.0.0.1:8890 (Mega serial /dev/ttyACM0)`
in `logs/bridge.log`.

---

## 8. HMI API (all on `:8000`)

`GET /health` · `POST /auth/verify-pin` · `/cmd/{start,pause,resume,stop,reset,home,mode,ack_alarm}`
· `/alarms`, `/alarms/history` · `/manual/jog`, `/manual/output`
· `/recipes` CRUD + `/{name}/activate|duplicate` · `/config` GET/PUT,
`/config/backups`, `/config/restore`, `/config/tbd`
· `/vision/calibrate`, `/vision/trigger`, `/vision/latest.jpg?annotated=1`,
`/vision/mjpeg?annotated=1`
· `/logs`, `/production`, `/production/export.csv`, `/diagnostics`,
`/diagnostics/serial/{controller}` · `/sim/*` (only useful with `MODE=sim`)
· WebSocket `/ws` at `network.ws_rate_hz` (10 Hz).

Engineer PIN is `1234` (`machine.engineer_pin`).

---

## 9. Configuration

`backend/config/machine.yaml` holds everything: axes, pins, thresholds, recipes,
network. `mode: sim` in the file is overridden to `real` by `start.sh`.

| HMI axis | slot | units | steps/unit | travel |
|---|---|---|---|---|
| `transfer_x` | X | mm | 80 | 0–620 |
| `dispenser_arm` | Y | deg | 80 | 0–360 |
| `ball_distancer` | Z | deg | 80 | 0–360 |
| `gripper_y` | A | mm | 80 | 0–250 |
| `gripper_z` | B | mm | 400 | 0–120 |
| `pick_place_arm` | C | deg | 80 | 0–180 |
| `rail_2_x` | U | mm | 80 | 0–300 |

`controllers.marlin.enabled: false` — there is no Marlin board; all seven axes are
the one GRBL controller at `socket://127.0.0.1:8890`. Pneumatics/servo/LED outputs
still target that disabled controller, so they are no-ops.

Keep `steps_per_mm` in the YAML and `--steps-per-unit` (`STEPS_PER_UNIT`) in sync,
or `$$` (`$100`..`$106`) and the HMI will disagree.

---

## 10. GRBL dialect and bridge backends

`$$` returns real settings (`$100`..`$105` = steps/unit). `!` holds, `~` resumes,
`M410`/`M112` abort and leave the machine `Idle`. Positions are re-read from the
engine's step counters at the start of every move and after any stop, so `G91`
relative moves and `G92` offsets reference the real machine position. If the
engine is unreachable the status becomes `<Alarm|...>` and commands answer
`error:20`, with the reason in `logs/bridge.log`.

Bridge flags: `--host`, `--port`, `--steps-per-unit`, `--max-rate` (4000),
`--mcu auto|serial|router`, `--serial auto|/dev/ttyACM0`, `--baud`, `--mock`,
`--verbose`.

---

## 11. Bug that was found and fixed (do not "simplify" it away)

`/var/run/arduino-router.sock` is `root:arduino-router 0660`. The service user was
not in `arduino-router`, so every RPC call died with
`Failed to connect to router: [Errno 13] Permission denied` and the UNO Q MCU
fallback was unreachable.

Fixed with `sudo usermod -aG arduino-router arduino` + reboot; `id -nG` now shows
`107(arduino-router)`. `install-on-unoq.sh` re-checks it on every run and prints
the exact command when it is missing. After re-provisioning the OS image, check
this first — it is the one step no script can do without root.

---

## 12. Verified vs not verified

**Verified (actually run)**
* Board and LAN checks: `:8000` and `:8890` listening; `/health` →
  `{"ok":true,"mode":"real","state":"HOMING_REQUIRED"}`; HMI 200 on the board and
  from the PC at `http://192.168.0.104:8000`.
* `bridge/mcu_selftest.py` → `PASS` (status, limits, enable, zero).
* GRBL over the **serial** backend against `fake_mega.py` on a pty: `$$`, absolute
  move, feed hold stopping short, resume, `M410` → `Idle`, and `G91 +1` continuing
  from the real stopped position — `PASS`.
* Live `--mcu auto` with no Mega: log shows `(UNO Q MCU (router; no Mega answering
  on serial))`; home + jog work; `$I` → `[VER:1.1h.UNOQ6:JANATICS]`.
* `install-on-unoq.sh` full run: exit 0, 273 files, pip deps installed, both
  sketches recompiled, `unoq6` reflashed, services restarted.
* `deploy/*.sh` pass `bash -n`; the PID guard was exercised both ways on a copy of
  `start.sh` (unrelated cwd survives, app-cwd process is stopped and its PID file
  cleared); the tar staging builds 3.4 MB with zero `.pyc`.

**Not verified (no hardware)**
* `mega6` has never run on a physical Mega; the serial path is proven only against
  the pty fake.
* No motors/drivers wired — motion is proven by step counters, not movement.
* ESP32-CAM never on the LAN (`vision.stream_url` is still
  `http://TBD_ESP32_CAM_IP:81/stream`), so no real frame has been through the
  pipeline; ROI and thresholds are uncalibrated.
* Limit switches not fitted: `$H` zeroes counters, it does not search switches.
* Valve/servo/LED outputs are no-ops (see §9).
* No board-side run of the new `--restart` path against real services.

---

## 13. Next steps, in order

Step-by-step version with a success check per row: **Appendix A** at the end.

1. Plug the Mega into the UNO Q, run `deploy/flash-mega.sh`, then
   `start.sh --restart`, and confirm the log line names `/dev/ttyACM0`.
2. Wire one driver, jog ±10 from the HMI, fix DIR polarity, then set real
   `steps_per_mm` in `machine.yaml` **and** `STEPS_PER_UNIT`.
3. Power the ESP32-CAM on the same Wi-Fi (its sketch needs the SSID/password
   compiled in — that is the `CameraWebServer` example, not part of this repo),
   put `http://<ip>:81/stream` in the HMI Vision tab, confirm `READY` and
   `/vision/latest.jpg`, then calibrate ROI/thresholds with the real part.
4. Only then consider pneumatics/I-O and a limit-switch homing routine.

---

## 14. Things that are *not* what they look like

* **Arduino App Lab is unrelated.** Apps it lists come from
  `/home/arduino/ArduinoApps/` and follow its `app.yaml` + `python/main.py` +
  `sketch/` format. The JANATICS deployment is a plain service tree at
  `/home/arduino/janatics`, started by cron, so it never appears in App Lab. The
  `janatics` entry you see there is an **empty scaffold** (`ports: []`,
  `bricks: []`) left from an earlier experiment. Do not "fix" the HMI by moving it
  into `ArduinoApps/` without testing — the router/serial access and uvicorn
  startup would have to be re-validated inside App Lab's managed runtime.
* **`MODE=sim` in `machine.yaml` does not mean the board is simulating**;
  `start.sh` exports `MODE=real`.
* **Nothing is under version control.** No git in `E:\JANATICS` or this folder. (Corrected 2026-12-09: `E:\JANATICS` is now a git repo pushed to `github.com/IZUMI-Xprime/JANATICS`.)
* **The PC is only needed to deploy.** Once flashed, the board runs standalone;
  the HMI is a web page reachable from any browser on the LAN.

---

## 15. Command cheat sheet

```bash
# deploy / update everything from the PC (Git Bash)
cd "E:/JANATICS/Janatics Freebuff" && ./deploy/install-on-unoq.sh

# on the board (ssh arduino@192.168.0.104)
/bin/bash /home/arduino/janatics/start.sh --restart
tail -f /home/arduino/janatics/logs/bridge.log
curl -s localhost:8000/health
/bin/bash /home/arduino/janatics/deploy/flash-mega.sh
python3 /home/arduino/janatics/bridge/mcu_selftest.py --move

# hardware-free tests (PC)
python bridge/bench_test.py --mock
python3 bridge/fake_mega.py --link /tmp/mega.pty &
python3 bridge/unoq_motion_bridge.py --port 8901 --mcu serial --serial "$(cat /tmp/mega.pty)" &
python3 bridge/bench_test.py --port 8901

# clear the post-restart alarm
curl -X POST localhost:8000/cmd/ack_alarm
curl -X POST localhost:8000/cmd/reset
curl -X POST localhost:8000/cmd/home
```

---

## 16. Picking this up in Antigravity

* **Open `E:\JANATICS\Janatics Freebuff`** as the workspace (that is what runs on
  the board). Add `E:\JANATICS` as an extra folder, or open the parent and keep
  both, because `bearing_vision/`, `backend/`, `recipes/` and `frontend/` live
  there and the deploy script copies them in.
* Read `README.md`, then this file, then `deploy/install-on-unoq.sh` and
  `bridge/unoq_motion_bridge.py` — those three are the operational core.
* There is no build step for the bridge or the deploy scripts; there is one for the
  frontend (`frontend/dist` is committed output and is what gets uploaded).
* Validation without hardware costs nothing and is worth running before any
  change to the bridge or the firmware: `bench_test.py --mock` and
  `bench_test.py` against `fake_mega.py` must both stay `PASS`.
* Anything that touches motion must keep `--mcu auto`'s handshake behaviour:
  only a port answering `?`/`ST` may be selected, and `--mcu serial` stays strict.
* Do not commit or print board passwords, and do not move the app into
  `/home/arduino/ArduinoApps/` without re-testing there (see §14).

---

## Appendix A — Bring-up checklist (one page)

Print this. Run the phases in order and do not continue while a success check is
red — each phase assumes the previous one passed. Board commands are run over
`ssh arduino@192.168.0.104` unless the row names a PC tool.

### Pre-flight

| Check | Do | Success looks like |
|---|---|---|
| HMI up | open `http://192.168.0.104:8000` | Overview screen loads, no red banner |
| Backend live | `curl -s localhost:8000/health` | `{"ok":true,"mode":"real",...}` |
| Alarms clear | HMI → **Alarms** → Ack, then **Reset** | alarm list empty, state not `ALARM` |

### Phase A — Flash the Mega

| # | Do exactly | Success check |
|---|---|---|
| A1 | Plug the Mega into the UNO Q's USB port, powered | `ls /dev/ttyACM* /dev/ttyUSB*` lists one device |
| A2 | `/bin/bash /home/arduino/janatics/deploy/flash-mega.sh` | ends with `Done.` and no `avrdude` error |
| A3 | `/bin/bash /home/arduino/janatics/start.sh --restart` | prints `bridge started pid=` and `hmi started pid=` |
| A4 | `grep -i "Mega serial" /home/arduino/janatics/logs/bridge.log \| tail -2` | `GRBL bridge listening on 127.0.0.1:8890 (Mega serial /dev/ttyACM0)` |
| A5 | HMI → **Overview** → Home all | state reaches `IDLE`, position counters move |

If A4 still says `UNO Q MCU (router; ...)`, the Mega is not answering: check the
cable, that A2 actually flashed, and that no other program holds the port.

### Phase B — Driver polarity and steps/unit (one drive at a time)

| # | Do exactly | Success check |
|---|---|---|
| B1 | 24 V on, HMI → **Jog** | motor holds torque (ENABLE A0 is active at boot) |
| B2 | select axis `transfer_x`, speed **Slow**, jog `+10` | carriage moves; HMI position changes by 10.0 |
| B3 | jog `-10` | returns the same distance |
| B4 | wrong direction: power off, swap that driver's DIR wire (or its entry in `DIR_PINS` in `firmware/mega6/mega6.ino`), reflash (A2), restart (A3), repeat B2 | `+10` moves in the + direction |
| B5 | repeat B2–B4 for `dispenser_arm`, `ball_distancer`, `gripper_y`, `gripper_z`, `pick_place_arm`, `rail_2_x` | every axis moves the commanded way |
| B6 | command 100 mm on X, measure the real distance | real ≈ commanded; scale `steps_per_mm` in `backend/config/machine.yaml` **and** `STEPS_PER_UNIT` in `start.sh`, then restart |
| B7 | `python3 -c 'import socket;s=socket.create_connection(("127.0.0.1",8890));s.sendall(b"$$\n");print(s.recv(4096).decode())'` | `$100`..`$105` equal the YAML values |

### Phase C — ESP32-CAM on Wi-Fi and the stream URL

| # | Do exactly | Success check |
|---|---|---|
| C1 | Flash the camera (Arduino IDE → Examples → ESP32 → Camera → `CameraWebServer`): set SSID/password and `#define CAMERA_MODEL_AI_THINKER` | serial monitor at 115200 prints `Camera Ready! Use 'http://192.168.0.x'` |
| C2 | note that IP, keep the camera powered | `curl -sI http://192.168.0.x:81/stream` → `200` and `Content-Type: multipart/x-mixed-replace` |
| C3 | HMI → **Settings** → `stream_url` = `http://192.168.0.x:81/stream` → **Save changes** (machine must be `IDLE`) | save banner appears; `/config` response names a backup file |
| C4 | HMI → **Vision** | live view shows the raceway; no `ERROR` badge |

If C2 returns 404/connection refused, the sketch is streaming on another port
(some examples use 80) — put that port in `stream_url` instead.

### Phase D — Vision calibration

| # | Do exactly | Success check |
|---|---|---|
| D1 | HMI → **Vision** → *ROI & Threshold Calibration*: set `cx`, `cy`, `r_inner`, `r_outer` | ROI overlay sits on the raceway in the live view |
| D2 | good part in the jig → **Trigger inspection** | `PASS`, with presence / engagement / orientation all green |
| D3 | remove one ball → Trigger | `FAIL` on presence (ball count ≠ 7) |
| D4 | cover the spacer crown → Trigger | `FAIL` on engagement (crown area below minimum) |
| D5 | scatter the balls → Trigger | `FAIL` on orientation (angular uniformity below minimum) |
| D6 | **Save changes** | values persist after a page reload; config backup written |
| D7 | HMI → **Programs & I/O** → activate `default` → **Auto Run** → Start | `vision_inspect` passes on a good part and halts the run on a `FAIL` part |

### Sign-off

Phases A–D all green → the cell can be operated from the HMI alone. Record the
final numbers here before handover:

| Value | Set to |
|---|---|
| `STEPS_PER_UNIT` / `$100`–`$105` | |
| `vision.stream_url` | |
| ROI `cx, cy, r_inner, r_outer` | |
| Ball count / `min_crown_area` / `min_angular_uniformity` | |
