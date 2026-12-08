# JANATICS Automated Bearing Assembly Cell — HMI & Master Control

Complete offline-first industrial HMI and master-control application for the ~700 x 500 mm automated bearing assembly, glass-bed vision inspection, and Accept/Reject segregation cell.

## Architecture
- **Master (Arduino UNO Q — Debian Linux):** Python 3.11+ FastAPI backend (`backend/main.py`) with 10 Hz WebSocket (`/ws`), REST API, explicit state machine, YAML recipe engine, OpenCV vision pipeline, and SQLite + rotating serial logs.
- **Motion & I/O Controllers:**
  - `MarlinController`: USB serial G-code (`G28`, `G1`, `M400`, `M114`, `M119`, `M42`, `M280`, `M410`, `M112`, `M503`) with single command queue and `echo:busy` handling.
  - `GrblController`: Arduino Mega GRBL USB serial (`$H`, `$X`, `G0/G1`, `$$`, real-time `?`, `!`, `~`, `0x18`) with tolerant 3–6 axis parser.
- **Vision:** Threaded MJPEG reader + pluggable OpenCV checks (`presence`, `engagement`, `orientation`) integrating `bearing_vision/bearing_cv.py` + live calibration UI.
- **Frontend HMI:** Vite + React + TypeScript, ISA-101 dark industrial theme (locally bundled `@fontsource/inter`, `@fontsource/jetbrains-mono`, inline SVG icons, zero CDN dependencies), Three.js 3D digital twin (`machine.glb` binding with procedural cell fallback) + 2D top-view SVG fallback.

---

## Quick Start (Simulation Mode — No Hardware Required)

### 1. Backend
```bash
cd E:\JANATICS
python -m pip install -r backend/requirements.txt
# Run backend in simulation mode (default in machine.yaml, or set MODE=sim)
uvicorn backend.main:app --host 0.0.0.0 --port 8000
```
Optional faster demo speed: `SIM_SPEED=4.0 uvicorn backend.main:app --host 0.0.0.0 --port 8000`.

### 2. Frontend
```bash
cd E:\JANATICS\frontend
npm install
npm run build
```
Once built into `frontend/dist`, FastAPI serves the entire HMI directly at `http://localhost:8000` with zero internet dependency. For hot-reload development, run `npm run dev` on port `5173` (proxied to port `8000`).

### 3. Run Automated Tests
```bash
python -m pytest -v backend/tests
```

---

## Deployment on Arduino UNO Q (`MODE=real`)
1. Identify USB serial devices via `/dev/serial/by-id/*` (`ls -l /dev/serial/by-id/`) and update `backend/config/machine.yaml`.
2. Replace all `TBD_` placeholders listed below with commissioned hardware values.
3. Install systemd service:
   ```bash
   sudo cp deploy/bearing-hmi.service /etc/systemd/system/
   sudo systemctl enable --now bearing-hmi.service
   ```
4. Launch tablet kiosk browser:
   ```bash
   chmod +x deploy/kiosk-launch.sh
   ./deploy/kiosk-launch.sh http://<UNO_Q_IP>:8000
   ```
5. Export Fusion assembly to `frontend/public/model/machine.glb` (rebuild frontend) and update `twin.nodes` / `twin.actuators` node names in `machine.yaml`.

---

## Default Engineer PIN
- Default PIN in `backend/config/machine.yaml`: `1234` (unlocks Manual Jog/Outputs, Recipe Editor, Vision Calibration, Raw Serial Console, and Settings Save/Restore).

---

## Open Hardware Items (`TBD_` Placeholders in `backend/config/machine.yaml`)
All unconfirmed specifications are marked with `TBD_` in `backend/config/machine.yaml` (and viewable live under **Settings -> Pending Hardware TBD Items**):
- **Tablet & Network:** `machine.tablet_screen_size` (`TBD_TABLET_SCREEN_SIZE`), `network.uno_q_ip` (`TBD_UNO_Q_LAN_IP`), `network.ssid` (`TBD_PRIVATE_ROUTER_SSID`).
- **Controllers:** `controllers.marlin.serial_port` (`/dev/serial/by-id/TBD_MARLIN_BOARD_USB_ID`), `controllers.marlin.board_model` (`TBD_MARLIN_BOARD_MODEL`), `controllers.grbl.serial_port` (`/dev/serial/by-id/TBD_GRBL_MEGA_USB_ID`), `controllers.grbl.board_model` (`TBD_MEGA_GRBL_FORK`), baudrates.
- **Logical Axes & Motor Specs:** `axes.*.physical_axis`, `axes.*.hardware_tag` (`TBD_MOTOR_SPEC_*`), `steps_per_mm`, `max_travel`, `home_dir`, `speed_limits.max_feed`.
- **Cylinder / Output Pin Allocation:** `outputs.valve_inner_shift` (`TBD_MARLIN_PIN_INNER_SHIFT`, `TBD_CYLINDER_INNER_SHIFT`), `outputs.gripper_jaw` (`TBD_MARLIN_PIN_GRIPPER_JAW`, `TBD_ACTUATOR_SPACER_GRIPPER`), `outputs.valve_press` (`TBD_MARLIN_PIN_PRESS`, `TBD_CYLINDER_SPACER_PRESS`), `outputs.valve_diverter` (`TBD_MARLIN_PIN_DIVERTER`, `TBD_CYLINDER_SEGREGATION_DIVERTER`), `outputs.inspection_led` (`TBD_MARLIN_PIN_VISION_LED`), `outputs.servo_ball_gate` (`TBD_SERVO_INDEX_BALL_GATE`, angles).
- **Sensors & Endstops:** `inputs.*.pin_tag` (`TBD_PIN_ESTOP_SENSE`, `TBD_PIN_LIMIT_*`, `TBD_PIN_SENSOR_*`).
- **Vision Hardware & Tunings:** `vision.camera_model` (`TBD_ESP32_CAM_MODEL`), `vision.stream_url` (`http://TBD_ESP32_CAM_IP:81/stream`), `led_settle_ms`, ROI & threshold defaults.
- **Digital Twin GLB:** `twin.glb_file_status` (`TBD_FUSION_GLB_EXPORT`) and `twin.nodes.*.glb_node` / `twin.actuators.*.glb_node` (`TBD_GLB_NODE_*`).
