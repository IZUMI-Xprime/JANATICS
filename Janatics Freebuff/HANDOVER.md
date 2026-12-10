# JANATICS Bearing Cell — Handover

Last updated: 2026-12-10. This file replaces all earlier handover notes.
Read it top to bottom before you change anything.

Related docs:

| File | Content |
|---|---|
| `../README.md` | HMI project overview, simulation start, tests |
| `README.md` | The board side: architecture, wiring, line protocol, tests |
| `firmware/README.md` | Mega 2560 wiring table, pin map, bench test |
| `../docs/PROTOCOL.md` | Serial / network protocol rules |

Git: `https://github.com/IZUMI-Xprime/JANATICS`, branch `main`, root `E:\JANATICS`.
The folder `E:\JANATICS\Janatics Freebuff` (this one) is a subfolder of that repo.

---

## 1. Short status

The bearing-cell HMI, the vision pipeline and the GRBL motion bridge run on the
Arduino UNO Q at `http://192.168.0.104:8000`. The board starts them at boot from
cron and needs no PC.

| What | State |
|---|---|
| HMI (FastAPI + React) | Deployed, running, mode `real` |
| Bridge (`127.0.0.1:8890`) | Deployed, running |
| Mega firmware (`mega6` 2.0) | Compiles clean, **never flashed** — no Mega fitted |
| UNO Q firmware (`unoq6` 2.1) | Flashed, runs as the fallback step engine |
| Motors, drivers, limit switches | **Not fitted** |
| ESP32-CAM | **Not on the network**; `stream_url` is still a `TBD_` placeholder |
| Camera pipeline | Code complete and unit-tested, no real frame yet |
| Backend tests | 9 pass (`python -m pytest backend/tests -q`) |
| Frontend build | `npm run build` passes |

So: the software path is proven on the board. The hardware path is proven only
against a simulator (`bridge/fake_mega.py`) and the UNO Q's own MCU.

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
                           Arduino Mega 2560 (firmware/mega6)
                                         │ STEP/DIR x7, common ENABLE, 8 outputs, servo
                                         ▼
                           seven stepper drivers ──► motors X Y Z A B C U
```

`--mcu auto` uses the Mega only if the port answers the `?` / `ST` handshake.
If no Mega answers it falls back to the UNO Q's own MCU over the Arduino Router
RPC socket. It never grabs an unrelated `ttyACM` device.

---

## 3. Code layout

There is one git repo now. Nothing in this tree is unversioned.

### `E:\JANATICS` (HMI project)

| Path | Role |
|---|---|
| `backend/main.py` | FastAPI app factory, WebSocket hub, SPA + `/img` static serving |
| `backend/api/routes.py` | every REST endpoint (Section 7) |
| `backend/core/` | `config.py`, `recipes.py`, `sequence.py`, `state_machine.py`, `alarms.py`, `logger.py` |
| `backend/drivers/` | `grbl.py`, `marlin.py`, `vision.py`, `disabled.py`, `io_mock.py`, `sim/` |
| `backend/vision/pipeline.py` | presence / engagement / orientation verdicts |
| `backend/config/machine.yaml` | the single source of truth for axes, pins, outputs, thresholds |
| `backend/tests/` | 3 test files, 9 tests |
| `bearing_vision/bearing_cv.py` | OpenCV detection (metallic-blob mode) |
| `frontend/` | React HMI, built to `frontend/dist` |
| `frontend/public/model/janatics/` | URDF + STL meshes for the 3D twin (18 MB) |
| `recipes/default.yaml` | the 29-step line cycle |
| `deploy/bearing-hmi.service`, `deploy/kiosk-launch.sh` | optional systemd unit and kiosk starter |

### `E:\JANATICS\Janatics Freebuff` (this folder — what runs on the board)

| Path | Role |
|---|---|
| `bridge/unoq_motion_bridge.py` | GRBL dialect, `RouterMcu` / `SerialMcu` / `MockMcu`, discovery |
| `bridge/fake_mega.py` | speaks the Mega line protocol over a pty |
| `bridge/bench_test.py` | GRBL protocol tests, no hardware |
| `bridge/mcu_selftest.py` | UNO Q MCU RPC self-test |
| `firmware/mega6/mega6.ino` | non-blocking 7-axis step engine, 8 outputs, servo (v2.0) |
| `firmware/unoq6/unoq6.ino` | same engine for the STM32U585 (v2.1) |
| `deploy/install-on-unoq.sh` | PC-side provisioning over adb |
| `deploy/start-on-unoq.sh` | installed as `/home/arduino/janatics/start.sh` |
| `deploy/flash-mega.sh` | compile + upload `mega6` from the board |
| `applab/` | empty App Lab scaffold from an early experiment — not used |

`Urdf.zip` holds the raw ROS 2 CAD source. The meshes it contains are already
committed under `frontend/public/model/janatics/meshes/`, so the zip is not in
git and is ignored.

---

## 4. Board state

| Item | Value |
|---|---|
| Host | Arduino UNO Q, Debian 13, hostname `swarmiji` |
| Address | `192.168.0.104` (DHCP — ask the owner to add a router reservation; board MAC `14:B5:CD:F1:BC:3D`, `wlan0`) |
| User | `arduino` (password held by the owner, not in this repo) |
| adb | `%LOCALAPPDATA%\Arduino15\packages\arduino\tools\adb\32.0.0\adb.exe`, serial `2410937309` |
| App root | `/home/arduino/janatics` |
| HMI | uvicorn `backend.main:app` on `0.0.0.0:8000`, `logs/hmi.log` |
| Bridge | `bridge/unoq_motion_bridge.py` on `127.0.0.1:8890`, `logs/bridge.log` |
| Boot | cron `@reboot /bin/bash /home/arduino/janatics/start.sh >> logs/boot.log 2>&1` |
| State now | mode `real`, state `HOMING_REQUIRED`, bridge on the UNO Q MCU |

Python: system 3.13, packages installed with `pip --user --break-system-packages`
(no venv on this image). `opencv`, `numpy`, `pyserial` come from apt.
`arduino-cli` and the `arduino:avr` + `arduino:zephyr` cores are on the board.

One-time system setting (cannot be done by any script without root):

```bash
sudo usermod -aG arduino-router arduino   # on the board, then reboot
id -nG | tr ' ' '\n' | grep -x arduino-router
```

Without that group the bridge logs `Failed to connect to router: [Errno 13]
Permission denied` and the fallback engine is unreachable.
`install-on-unoq.sh` checks it on every run.

---

## 5. Deploy and restart

```bash
cd "E:/JANATICS/Janatics Freebuff"
./deploy/install-on-unoq.sh                       # adb auto-detected
SERIAL=2410937309 ./deploy/install-on-unoq.sh      # choose one of several boards
HMI_ROOT=/e/JANATICS ./deploy/install-on-unoq.sh   # non-default HMI location
```

The script stages one tar (aborts with `std::bad_alloc` if you push the tree
file by file), pushes it, extracts, installs the Python packages, checks the
router group, compiles `mega6`, compiles and flashes `unoq6`, installs
`start.sh` and the cron line, then calls `start.sh --restart` and checks the
ports and `/health`.

Restart after a code change:

```bash
adb shell "/bin/bash /home/arduino/janatics/start.sh --restart"
```

**Known trap:** `start.sh --restart` skips a service whose port is still
listening. After you push new backend code, kill the process on `:8000` by hand,
then run `--restart`. Check `logs/hmi.log` for the start time.

Git Bash quirks that cost time:

| Symptom | Fix |
|---|---|
| Remote paths arrive mangled | `MSYS2_ARG_CONV_EXCL='*'` on every adb call |
| `adb push` rejects the local path | the local side must be `cygpath -w` |
| `$$`, `$1` in an `adb shell` payload are eaten | use single-quoted remote commands |
| `arduino-cli` will not install on the PC | Windows Application Control blocks it; build on the board |
| `sudo` asks for a password | only a few commands are NOPASSWD; ask the owner |

SSH from the PC may fail with `Host key verification failed` because an old key
is stored for `.105`. Run `ssh-keyscan 192.168.0.104 >> ~/.ssh/known_hosts`.

---

## 6. Firmware

### `mega6` 2.0 — Mega 2560, `arduino:avr:mega`

Non-blocking engine: `loop()` paces STEP pulses from `micros()`, so status polls
are answered during a move.

| Request | Reply | Meaning |
|---|---|---|
| `MV x y z a b c u f [acc]` | `ok` / `busy` / `err` | absolute step targets, fastest axis steps/s, optional steps/s² |
| `?` | `ST I\|M\|H … Pn:` | idle / moving / homing, step counters, limit pins |
| `Z` | `ok` / `busy` | zero counters |
| `X` | `ok` | abort motion or homing |
| `E1` / `E0` | `ok` | driver enable / disable |
| `S <0..7> <0\|1>` | `ok` / `err` | valve or MOSFET output (GRBL `M42`) |
| `SV <0..180>` | `ok` / `err` | servo angle (GRBL `M280`) |
| `H [mask]` | `ok` | home on limit switches, or zero counters if none are wired (GRBL `$H`) |
| `L` | `LK x,y,z,a,b,c,u` | limit switches, all off while `LIMIT_WIRED_MASK = 0` |
| `V` | `VER mega6 2.0 axes=7 out=8 limits=0x..` | version line |

Wiring (pin table is at the top of the sketch and easy to edit):

| Slot | STEP | DIR | | Slot | STEP | DIR |
|---|---|---|---|---|---|---|
| X | D2 | D3 | | A | D8 | D9 |
| Y | D4 | D5 | | B | D10 | D11 |
| Z | D6 | D7 | | C | D12 | D13 |
| U | A4 | A5 | | | | |

* Common driver ENABLE: A0, active LOW, enabled at boot.
* Outputs 0–7: D22 … D29, all LOW at boot. The HMI uses 0–6:
  inner shift D22, gripper jaw D23, press D24, diverter D25,
  accept push D26, reject push D27, vision LED D28. D29 is spare.
* Servo (7-ball gate): D44, 15° closed, 95° open.
* Limit switches X…U: D30 … D36, active LOW with pull-up. Off while
  `LIMIT_WIRED_MASK = 0x00`.
* `STEP_PULSE_US = 3`, `MAX_RATE = 8000` steps/s, ramp length `rate² / 2a`.

### `unoq6` 2.1 — STM32U585, `arduino:zephyr:unoq`

Same engine, called over the Arduino Router Bridge (MessagePack-RPC) instead of
serial. Every method is registered with `Bridge.provide_safe`, so callbacks run
in `loop()` where pin writes are safe. `home(mask)` honours the mask.

Flash the Mega when it is plugged into the UNO Q USB port:

```bash
/bin/bash /home/arduino/janatics/deploy/flash-mega.sh
/bin/bash /home/arduino/janatics/start.sh --restart
grep -i "Mega serial" /home/arduino/janatics/logs/bridge.log | tail -2
```

---

## 7. HMI API (port 8000)

`GET /health` · `POST /auth/verify-pin` ·
`POST /cmd/{start,pause,resume,stop,reset,home,mode,ack_alarm}` ·
`GET /alarms`, `/alarms/history` · `POST /manual/jog`, `/manual/output` ·
`GET|POST|PUT|DELETE /recipes`, `/recipes/{name}/activate|duplicate` ·
`GET|PUT /config`, `/config/backups`, `/config/restore`, `/config/tbd` ·
`POST /vision/calibrate`, `/vision/trigger` · `GET /vision/latest.jpg?annotated=1`,
`/vision/mjpeg?annotated=1` · `GET /logs`, `/production`, `/production/export.csv`,
`/diagnostics`, `/diagnostics/serial/{controller}` · `/sim/*` (only with `MODE=sim`) ·
WebSocket `/ws` at `network.ws_rate_hz` (10 Hz).

Engineer PIN is `1234` (`machine.engineer_pin`).

---

## 8. Axes and outputs

`controllers.marlin.enabled: false`. There is no Marlin board. All seven axes are
one GRBL controller at `socket://127.0.0.1:8890`, and all valves, the LED and the
servo go to the Mega over the same bridge.

| HMI axis | Slot | Units | Steps/unit | Travel |
|---|---|---|---|---|
| `transfer_x` | X | mm | 80 | 0–620 |
| `dispenser_arm` | Y | deg | 80 | 0–360 |
| `ball_distancer` | Z | deg | 80 | 0–360 |
| `gripper_y` | A | mm | 80 | 0–250 |
| `gripper_z` | B | mm | 400 | 0–120 |
| `pick_place_arm` | C | deg | 80 | 0–180 |
| `rail_2_x` | U | mm | 80 | 0–300 |

Keep `steps_per_mm` in `machine.yaml` and `STEPS_PER_UNIT` in `start.sh` equal,
or `$$` (`$100`…`)` and the HMI will disagree about position.

Outputs: `valve_inner_shift`, `gripper_jaw`, `valve_press`, `valve_diverter`,
`valve_accept_push`, `valve_reject_push`, `inspection_led`, `servo_ball_gate`.
`pin_tag` values `MEGA_OUT_D22`…`MEGA_OUT_D28` and `MEGA_SERVO_D44` name the
Mega pin directly.

---

## 9. Recipe and step timeouts

`recipes/default.yaml` is the 29-step line cycle:
settle → sorting pistons retracted → second rail to far end → dispenser arm
picks the outer ring → place on shuttle → shuttle to inner ring station →
lateral shift → shuttle to ball feeder → release 7 balls → index the distancer
→ return distancer → gripper to magazine → clamp spacer → carry to nest →
release → retract → shuttle to press → punch crown → shuttle to pick-place arm
→ arm swings 180° → bearing drops on rail 2 → rail 2 to vision station →
stop and inspect → accept or reject cylinder → shuttle home → count part and
reset arm and rail → arm back to 0°.

Each step has a `timeout`. A step that takes longer raises a `alarm` and stops
the run. The executor raises the limit when the recipe value is too small:

* A move step needs at least the travel time from the axis speed limits, plus
  `MOVE_MARGIN_S = 3.0` s.
* A servo step needs at least `SERVO_MIN_TIMEOUT_S = 6.0` s.
* The limit actually used is the one printed in the alarm text and logged as
  `STEP_TIMEOUT_FLOOR`.

Reason: `rail_2_x` 0 → 300 mm at F3000 takes 6.0 s, so a 6.0 s limit raised a
false `MOVE_TIMEOUT` every cycle. Step 4 now carries 12.0 s and the servo gate
6.0 s in the recipe, so an honest YAML and the floor agree.

The programs screen reads both single-axis (`axis` / `to`) and multi-axis
(`params.axes`) move steps, so a multi-axis step shows every axis target.

---

## 10. User interface

Two skins, one backend:

* Friendly skin (default) — `frontend/src/AppFriendly.tsx` with
  `FriendlyNav.tsx`, `FriendlyTopBar.tsx`, `screens/HomeScreen.tsx`,
  `theme/friendly.css`.
* Classic skin — `frontend/src/App.tsx`, open `http://<board>:8000/?ui=classic`.

The 3D twin (`components`/`twin/ThreeTwin.tsx`) loads
`/model/janatics/janatics.urdf` with `urdf-loader`; the joint map is the table at
the top of that file. `DigitalTwin.tsx` and `SvgTwin.tsx` follow the same
7-axis set. `base_link.stl` is 15 MB, so `frontend/dist` is about 20 MB and the
first model load over Wi-Fi is slow.

Build after any frontend change, then push, because the board serves `dist`:

```bash
cd E:/JANATICS/frontend && npm run build
```

---

## 11. GRBL dialect and bridge flags

`$$` returns real settings (`$100`…`$106` = steps/unit). `!` holds, `~` resumes,
`M410` / `M112` abort and leave the machine `Idle`. Position is re-read from the
engine step counters at the start of every move and after any stop, so `G91`
moves and `G92` offsets follow the real machine. If the engine cannot be
reached, status becomes `<Alarm|…>` and commands answer `error:20`, with the
reason in `logs/bridge.log`.

Flags: `--host`, `--port`, `--steps-per-unit`, `--max-rate` (4000),
`--mcu auto|serial|router`, `--serial auto|/dev/ttyACM0`, `--baud`, `--mock`,
`--verbose`. `start.sh` passes `MCU`, `MEGA_SERIAL`, `MEGA_BAUD`,
`STEPS_PER_UNIT` from the environment.

---

## 12. Tests and checks

```bash
# PC, backend unit tests
cd /e/JANATICS && python -m pytest backend/tests -q

# PC, frontend build
cd /e/JANATICS/frontend && npm run build

# PC, GRBL protocol without hardware
python bridge/bench_test.py --mock

# board, Mega line protocol through a pty
python3 bridge/fake_mega.py --link /tmp/mega.pty &
python3 bridge/unoq_motion_bridge.py --port 8901 --mcu serial --serial "$(cat /tmp/mega.pty)" &
python3 bridge/bench_test.py --port 8901

# board, UNO Q MCU RPC and step engine
python3 /home/arduino/janatics/bridge/mcu_selftest.py --move
```

`bench_test.py --mock` and the pty run must both stay `PASS` after any bridge or
firmware change.

---

## 13. What is verified, and what is not

Verified by running it:

* `/health` returns `{"ok":true,"mode":"real","state":"HOMING_REQUIRED"}`;
  HMI loads on the board and from the PC.
* `mcu_selftest.py` → `PASS` (status, limits, enable, zero).
* GRBL over the serial backend against `fake_mega.py`: `$$`, absolute move,
  feed hold stopping short, resume, `M410` → `Idle`, `G91 +1` continuing from the
  real stopped position. `PASS`.
* Live `--mcu auto` with no Mega: log names the UNO Q MCU; home and jog work.
* `install-on-unoq.sh` full run: exit 0, packages installed, both sketches
  compiled, `unoq6` flashed, services restarted, 29-step recipe on the board.
* Backend tests: 9 pass. Frontend: `npm run build` passes.
* Timeout floor, by direct call: a 2.0 s recipe limit becomes 9.0 s; a 3.0 s
  servo step becomes 6.0 s; step 4 with 12.0 s stays 12.0 s.
* Programs screen: a multi-axis step shows both axis targets, no "Unknown axis".

Not verified — no hardware:

* `mega6` has never run on a physical Mega.
* No motors or drivers, so motion is proven by step counters, not movement.
* No limit switches, so `$H` zeroes counters and does not search switches.
* ESP32-CAM never joined the LAN, so no real frame has reached the pipeline and
  no threshold has been calibrated with a real part.
* Valve, servo and LED outputs have never switched a real load.

---

## 14. Next steps, in order

1. Fit the Mega, run `deploy/flash-mega.sh`, restart, and confirm the log line
   names `/dev/ttyACM0`.
2. Wire one driver, jog ±10 from the HMI, fix DIR polarity, then set the real
   `steps_per_mm` in `machine.yaml` **and** `STEPS_PER_UNIT`.
3. Fit the limit switches, set `LIMIT_WIRED_MASK` in `mega6.ino`, reflash, and
   check `$H` homes instead of only zeroing.
4. Wire the valves, the LED and the servo gate; test each one from the I/O
   screen before the first automatic cycle.
5. Put the ESP32-CAM on the same Wi-Fi, set `vision.stream_url`, confirm
   `READY`, then calibrate the ROI and thresholds with a real part.
6. Run one full cycle and confirm no `MOVE_TIMEOUT` and a correct
   accept / reject decision.

---

## 15. Command cheat sheet

```bash
# deploy everything from the PC (Git Bash)
cd "E:/JANATICS/Janatics Freebuff" && ./deploy/install-on-unoq.sh

# restart services after a code change
adb shell "/bin/bash /home/arduino/janatics/start.sh --restart"

# on the board
tail -f /home/arduino/janatics/logs/bridge.log
curl -s localhost:8000/health
/bin/bash /home/arduino/janatics/deploy/flash-mega.sh

# clear the alarm left by a restart, then home
curl -X POST localhost:8000/cmd/ack_alarm
curl -X POST localhost:8000/cmd/reset
curl -X POST localhost:8000/cmd/home
```

---

## 16. Things that are not what they look like

* **Arduino App Lab is unrelated.** The deployment is a plain service tree at
  `/home/arduino/janatics` started by cron, so it never shows in App Lab. The
  `janatics` entry there is an empty scaffold from an early test. Do not move the
  app into `/home/arduino/ArduinoApps/` without re-testing router access.
* **`mode: sim` in `machine.yaml` does not mean the board simulates** —
  `start.sh` exports `MODE=real`.
* **`frontend/dist` is built output but it is committed**, because the board
  serves it and the deploy script copies it. Rebuild after a UI change.
* **The D29 output is spare.** The HMI uses 0–6 only.
* **The PC is needed only to deploy.** Once flashed, the board runs alone and
  any browser on the LAN can use the HMI.

---

## Appendix A — Bring-up checklist

Run the phases in order. Do not continue while a success check is red.

### Pre-flight

| Check | Do | Success looks like |
|---|---|---|
| HMI up | open `http://192.168.0.104:8000` | Overview loads, no red banner |
| Backend live | `curl -s localhost:8000/health` | `{"ok":true,"mode":"real",…}` |
| Alarms clear | Alarms screen → Ack, then Reset | list empty, state not `ALARM` |

### Phase A — Flash the Mega

| # | Do exactly | Success check |
|---|---|---|
| A1 | Plug the Mega into the UNO Q USB port, powered | `ls /dev/ttyACM*` lists one device |
| A2 | `/bin/bash /home/arduino/janatics/deploy/flash-mega.sh` | ends with `Done.`, no `avrdude` error |
| A3 | `/bin/bash /home/arduino/janatics/start.sh --restart` | prints `bridge started pid=` and `hmi started pid=` |
| A4 | `grep -i "Mega serial" logs/bridge.log \| tail -2` | `GRBL bridge listening on 127.0.0.1:8890 (Mega serial /dev/ttyACM0)` |
| A5 | HMI → Home all | state reaches `IDLE`, counters move |

If A4 still names the UNO Q MCU, the Mega is not answering. Check the cable,
that A2 really flashed, and that no other program holds the port.

### Phase B — Direction and steps/unit, one axis at a time

| # | Do exactly | Success check |
|---|---|---|
| B1 | 24 V on, HMI → Jog | motor holds torque |
| B2 | axis `transfer_x`, Slow, jog `+10` | carriage moves, HMI reads +10.0 |
| B3 | jog `-10` | returns the same distance |
| B4 | wrong way: power off, swap that driver's DIR wire or its `DIR_PINS` entry, reflash, restart, repeat B2 | `+10` moves in the + direction |
| B5 | repeat B2–B4 for all seven axes | every axis moves the commanded way |
| B6 | command 100 mm on X, measure it | real ≈ commanded; scale `steps_per_mm` **and** `STEPS_PER_UNIT`, restart |
| B7 | `$$` over the bridge | `$100`…`$106` equal the YAML values |

### Phase C — ESP32-CAM

| # | Do exactly | Success check |
|---|---|---|
| C1 | flash `CameraWebServer` with the SSID/password and `CAMERA_MODEL_AI_THINKER` | serial prints `Camera Ready! Use 'http://192.168.0.x'` |
| C2 | `curl -sI http://192.168.0.x:81/stream` | `200`, `Content-Type: multipart/x-mixed-replace` |
| C3 | Vision tab → `stream_url` → Save (machine `IDLE`) | save banner, backup file named |
| C4 | Vision tab | live view shows the raceway, no `ERROR` |

If C2 gives 404 or refuses, the sketch streams on another port — use that port.

### Phase D — Vision calibration

| # | Do exactly | Success check |
|---|---|---|
| D1 | set `cx`, `cy`, `r_inner`, `r_outer` | ROI overlay sits on the raceway |
| D2 | good part in the jig → Trigger | `PASS`, all three checks green |
| D3 | remove one ball → Trigger | `FAIL` on presence |
| D4 | cover the crown → Trigger | `FAIL` on engagement |
| D5 | scatter the balls → Trigger | `FAIL` on orientation |
| D6 | Save changes | values survive a page reload |
| D7 | Programs → activate `default` → Auto Run → Start | pass part runs, fail part stops the cycle |

### Sign-off

Record the final numbers here before you hand the cell over:

| Value | Set to |
|---|---|
| `STEPS_PER_UNIT` / `$100`–`$106` | |
| `vision.stream_url` | |
| ROI `cx, cy, r_inner, r_outer` | |
| Ball count / `min_crown_area` / `min_angular_uniformity` | |
| Limit mask / homing result | |
