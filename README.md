# JANATICS Automated Bearing Assembly Cell — HMI & Master Control

Offline-first industrial HMI and master control for the ~700 x 500 mm bearing
assembly cell: ring and ball assembly, glass-bed vision inspection, and
accept / reject segregation.

## Status (2026-12-10)

| Item | State |
|---|---|
| Board | Arduino UNO Q, Debian 13, `192.168.0.104`, HMI at `http://192.168.0.104:8000` |
| HMI + GRBL bridge | Deployed and running, mode `real` |
| Mega firmware `mega6` 2.0 | Compiles, **not flashed** — no Mega fitted |
| UNO Q firmware `unoq6` 2.1 | Flashed, runs as the fallback step engine |
| Motors, drivers, limit switches | Not fitted |
| ESP32-CAM | Not on the network, `vision.stream_url` is still a `TBD_` placeholder |
| Backend tests | 9 pass (`python -m pytest backend/tests -q`) |
| Frontend build | `npm run build` passes |

The software path is proven on the board. The hardware path is proven only
against simulators. Read `Janatics Freebuff/HANDOVER.md` for the full handover,
the bring-up checklist and the verification log.

Git: `https://github.com/IZUMI-Xprime/JANATICS`, branch `main`.

## Architecture

- **Master (Arduino UNO Q, Debian Linux):** FastAPI backend (`backend/main.py`)
  with a 10 Hz WebSocket (`/ws`), REST API, explicit state machine, YAML recipe
  engine, OpenCV vision pipeline, SQLite and rotating serial logs.
- **Motion and I/O:** one GRBL controller at `socket://127.0.0.1:8890`, served by
  `Janatics Freebuff/bridge/unoq_motion_bridge.py`, which talks to the Mega over
  USB serial 115200 (or to the UNO Q MCU over the Arduino Router when no Mega
  answers). `MarlinController` exists but is disabled (`controllers.marlin.enabled:
  false`) because there is no Marlin board.
- **Vision:** threaded MJPEG reader plus pluggable OpenCV checks (`presence`,
  `engagement`, `orientation`) built on `bearing_vision/bearing_cv.py`, with a
  live calibration screen.
- **Frontend HMI:** Vite + React + TypeScript. Two skins: a friendly default and
  the classic ISA-101 dark theme at `?ui=classic`. Three.js twin loads the URDF in
  `frontend/public/model/janatics/`; `SvgTwin.tsx` and `DigitalTwin.tsx` are the
  2D and procedural fallbacks. No CDN dependency.

## Repository layout

| Path | Content |
|---|---|
| `backend/` | FastAPI app, state machine, recipes, drivers, vision pipeline, tests |
| `frontend/` | React HMI source and the committed build in `frontend/dist` |
| `recipes/` | `default.yaml` — the 29-step line cycle |
| `bearing_vision/` | OpenCV ball and crown detection |
| `deploy/` | optional `bearing-hmi.service` and `kiosk-launch.sh` |
| `docs/PROTOCOL.md` | serial and network protocol rules |
| `Janatics Freebuff/` | what runs on the board: bridge, firmware, deploy scripts, handover |

## Quick start (simulation, no hardware)

```bash
cd E:\JANATICS
python -m pip install -r backend/requirements.txt
uvicorn backend.main:app --host 0.0.0.0 --port 8000
```

Optional faster demo: `SIM_SPEED=4.0 uvicorn backend.main:app --host 0.0.0.0 --port 8000`.

## Frontend build

```bash
cd E:\JANATICS\frontend
npm install
npm run build
```

FastAPI serves `frontend/dist` at `http://localhost:8000`. For hot reload, run
`npm run dev` on port 5173; it proxies to port 8000. Rebuild after a UI change,
because the board serves the committed `dist` folder.

## Tests

```bash
python -m pytest backend/tests -q          # 9 tests, no hardware
python Janatics\ Freebuff/bridge/bench_test.py --mock
```

## Deployment on the UNO Q

```bash
cd "E:/JANATICS/Janatics Freebuff"
./deploy/install-on-unoq.sh
```

The script pushes the tree as one tar over adb, installs the Python packages,
checks the `arduino-router` group, compiles `mega6`, compiles and flashes
`unoq6`, installs `start.sh` and the `@reboot` cron line, restarts both services
and checks the ports and `/health`. Details, traps and the SSH/adb quirks are in
`Janatics Freebuff/HANDOVER.md` section 5.

## Motion, I/O and the Mega

Seven axes: X `transfer_x`, Y `dispenser_arm`, Z `ball_distancer`, A `gripper_y`,
B `gripper_z`, C `pick_place_arm`, U `rail_2_x`. Steps/unit 80 on every axis
except `gripper_z` (400). Keep `steps_per_mm` in `backend/config/machine.yaml`
and `STEPS_PER_UNIT` in `start.sh` equal.

Mega outputs 0–6 on D22–D28 (inner shift, gripper jaw, press, diverter,
accept push, reject push, vision LED), servo gate D44, limits D30–D36.
Wiring table and line protocol: `Janatics Freebuff/firmware/README.md`.

## Recipe and step timeouts

`recipes/default.yaml` is the 29-step cycle. The executor raises a step timeout
when the recipe value is too small: a move needs its travel time plus 3 s, and a
servo step needs at least 6 s. The limit actually used appears in the alarm text
and as `STEP_TIMEOUT_FLOOR` in the log.

## Engineer PIN

Default `1234` (`machine.engineer_pin`). It unlocks manual jog, outputs, recipe
editing, vision calibration and settings changes.

## Open hardware items (`TBD_` placeholders)

All unconfirmed values are marked `TBD_` in `backend/config/machine.yaml` and are
listed live under **Settings → Pending Hardware TBD Items**:

- **Tablet and network:** `machine.tablet_screen_size`, `network.uno_q_ip`,
  `network.ssid`.
- **Controllers:** `controllers.grbl.serial_port`, `controllers.grbl.board_model`,
  baudrates. The Marlin entry stays disabled.
- **Axes:** `axes.*.hardware_tag` (`TBD_MOTOR_SPEC_*`), `steps_per_mm`,
  `max_travel`, `home_dir`, `speed_limits.max_feed`.
- **Cylinders and outputs:** `outputs.*.cylinder_spec`
  (`TBD_CYLINDER_*`, `TBD_ACTUATOR_SPACER_GRIPPER`), servo gate angles.
- **Sensors and endstops:** `inputs.*.pin_tag` (`TBD_PIN_ESTOP_SENSE`,
  `TBD_PIN_LIMIT_*`, `TBD_PIN_SENSOR_*`).
- **Vision:** `vision.camera_model`, `vision.stream_url` (still
  `http://TBD_ESP32_CAM_IP:81/stream`), `led_settle_ms`, ROI and thresholds.
- **Digital twin:** `twin.glb_file_status`, `twin.nodes.*.glb_node`,
  `twin.actuators.*.glb_node` — only used by the GLB twin; the URDF twin does
  not need them.

## Documentation

| File | Content |
|---|---|
| `Janatics Freebuff/HANDOVER.md` | handover, board state, bring-up checklist, verification log |
| `Janatics Freebuff/README.md` | board-side architecture, wiring, GRBL dialect |
| `Janatics Freebuff/firmware/README.md` | Mega pin map and bench test |
| `docs/PROTOCOL.md` | serial and network protocol |
| `CHANGELOG_UI.md` | history of the HMI screens |
