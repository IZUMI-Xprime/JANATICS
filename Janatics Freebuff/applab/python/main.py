"""Arduino App Lab entrypoint: launches the 7-axis GRBL bridge and FastAPI HMI."""

from __future__ import annotations

import os
from pathlib import Path
import socket
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.chdir(ROOT)
os.environ.setdefault("MODE", "real")
os.environ.setdefault("PYTHONUNBUFFERED", "1")


def _wait_port(host: str, port: int, timeout_s: float = 5.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.25):
                return
        except OSError:
            time.sleep(0.1)


def main() -> int:
    log_dir = ROOT / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    with open(log_dir / "bridge.log", "a", encoding="utf-8") as bridge_log:
        bridge = subprocess.Popen(
            [
                sys.executable,
                str(ROOT / "bridge" / "unoq_motion_bridge.py"),
                "--host",
                "127.0.0.1",
                "--port",
                "8890",
                "--mcu",
                os.getenv("MCU", "auto"),
                "--serial",
                os.getenv("MEGA_SERIAL", "auto"),
                "--baud",
                os.getenv("MEGA_BAUD", "115200"),
                "--steps-per-unit",
                os.getenv("STEPS_PER_UNIT", "80,80,80,80,80,80,80"),
            ],
            stdout=bridge_log,
            stderr=subprocess.STDOUT,
        )
        _wait_port("127.0.0.1", 8890, timeout_s=5.0)
        try:
            import uvicorn

            uvicorn.run("backend.main:app", host="0.0.0.0", port=8000, reload=False)
        finally:
            if bridge.poll() is None:
                bridge.terminate()
                try:
                    bridge.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    bridge.kill()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
