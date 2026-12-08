"""Simulated Marlin controller with smooth kinematics, M42/M280 I/O, and disconnect injection."""

from __future__ import annotations

import asyncio
from contextlib import suppress
import inspect
import re
import time
from typing import Any

from backend.core.logger import SerialLogBuffer
from backend.drivers.base import ConnState, Controller, ControllerError, Response

_COORD_RE = re.compile(r"([XYZABCDE])\s*(-?\d+(?:\.\d+)?)", re.IGNORECASE)
_FEED_RE = re.compile(r"F\s*(\d+(?:\.\d+)?)", re.IGNORECASE)
_M42_RE = re.compile(r"M42\s+P(-?\d+)\s+S(\d+)", re.IGNORECASE)
_M280_RE = re.compile(r"M280\s+P(\d+)\s+S(\d+)", re.IGNORECASE)


class SimMarlinController(Controller):
    """Realistic simulation of a 5-driver Marlin board (motion + MOSFETs/valves + servo)."""

    def __init__(
        self,
        log_buffer: SerialLogBuffer | None = None,
        *,
        speed_multiplier: float = 1.0,
        name: str = "marlin",
    ) -> None:
        super().__init__(name=name)
        self.log_buffer = log_buffer
        self.speed_multiplier = max(0.1, speed_multiplier)
        self._lock = asyncio.Lock()

        self._pos: dict[str, float] = {"X": 0.0, "Y": 0.0, "Z": 0.0, "E": 0.0}
        self._start_pos: dict[str, float] = dict(self._pos)
        self._target_pos: dict[str, float] = dict(self._pos)
        self._move_start_t: float = 0.0
        self._move_duration: float = 0.0
        self._moving: bool = False
        self._held: bool = False
        self._hold_progress: float = 0.0
        self._absolute_mode: bool = True

        self._pins: dict[int, int] = {}
        self._servos: dict[int, int] = {0: 15}
        self._endstops: dict[str, bool] = {"x_min": True, "x_max": False, "y_min": True, "e_min": True}
        self._settings: dict[str, str] = {
            "M92": "M92 X80.00 Y80.00 Z400.00 E80.00 ; TBD_STEPS_PER_MM",
            "M203": "M203 X150.00 Y100.00 Z25.00 E100.00 ; TBD_MAX_FEEDRATES",
            "M201": "M201 X1000.00 Y800.00 Z200.00 E800.00 ; TBD_MAX_ACCEL",
            "FW": "Marlin 2.1.x-SIM (Bearing Cell Mock)",
        }

    def _log(self, direction: str, line: str) -> None:
        if self.log_buffer:
            self.log_buffer.record(direction, line)

    def get_serial_log(self, limit: int = 150) -> list[dict[str, Any]]:
        return self.log_buffer.recent(limit) if self.log_buffer else []

    def _advance_kinematics(self) -> None:
        if not self._moving or self._held:
            return
        if self._move_duration <= 0.0:
            self._pos = dict(self._target_pos)
            self._moving = False
            self._update_endstops()
            return
        elapsed = time.monotonic() - self._move_start_t
        frac = min(1.0, max(0.0, elapsed / self._move_duration))
        for ax, tgt in self._target_pos.items():
            start = self._start_pos.get(ax, 0.0)
            self._pos[ax] = start + (tgt - start) * frac
        if frac >= 1.0:
            self._moving = False
        self._update_endstops()

    def _update_endstops(self) -> None:
        self._endstops["x_min"] = self._pos.get("X", 0.0) <= 0.05
        self._endstops["x_max"] = self._pos.get("X", 0.0) >= 619.95
        self._endstops["y_min"] = self._pos.get("Y", 0.0) <= 0.05
        self._endstops["e_min"] = self._pos.get("E", 0.0) <= 0.05

    def is_moving(self) -> bool:
        self._advance_kinematics()
        return self._moving

    def state_label(self) -> str:
        self._advance_kinematics()
        if self.status != ConnState.READY:
            return self.status.value
        if self._held:
            return "HOLD"
        return "MOVING" if self._moving else "READY"

    async def connect(self) -> None:
        self.status = ConnState.CONNECTING
        await asyncio.sleep(0.02)
        self.status = ConnState.READY
        self.last_error = None
        self._log("SYS", "SIM Marlin connected (mock 5-driver board)")

    async def close(self) -> None:
        self._moving = False
        self.status = ConnState.DISCONNECTED
        self._log("SYS", "SIM Marlin closed")

    async def simulate_disconnect(self) -> None:
        """Simulate USB cable unplug mid-operation to trigger CONTROLLER_LOST_MARLIN."""
        self.status = ConnState.DISCONNECTED
        self._moving = False
        self.error_count += 1
        self.last_error = "Simulated USB disconnect"
        self._log("SYS", "SIMULATED USB UNPLUG")
        if self._on_disconnect:
            res = self._on_disconnect(self.name)
            if inspect.isawaitable(res):
                await res

    async def simulate_reconnect(self) -> None:
        await self.connect()

    async def inject_error(self, message: str) -> None:
        self.error_count += 1
        self.last_error = f"Error:{message}"
        self._log("RX", self.last_error)
        if self._on_fault:
            res = self._on_fault("MARLIN_ERROR", message)
            if inspect.isawaitable(res):
                await res

    async def send(self, cmd: str, timeout: float = 5.0) -> Response:
        if self.status != ConnState.READY:
            raise ControllerError(f"{self.name} is not READY (status={self.status.value})")
        async with self._lock:
            t0 = time.monotonic()
            clean = cmd.strip()
            self.tx_count += 1
            self._log("TX", clean)
            await asyncio.sleep(0.005)
            self._advance_kinematics()

            upper = clean.upper()
            lines: list[str] = []

            if upper.startswith("G90"):
                self._absolute_mode = True
            elif upper.startswith("G91"):
                self._absolute_mode = False
            elif upper.startswith("G28"):
                tokens = upper.split()[1:]
                axes = [t for t in tokens if t in self._pos] or list(self._pos.keys())
                for ax in axes:
                    self._pos[ax] = 0.0
                    self._target_pos[ax] = 0.0
                self._moving = False
                self._update_endstops()
                await asyncio.sleep(0.12 / self.speed_multiplier)
            elif upper.startswith(("G0", "G1")):
                feed_m = _FEED_RE.search(upper)
                feed = float(feed_m.group(1)) if feed_m else 3000.0
                self._start_pos = dict(self._pos)
                max_dist = 0.0
                for ax, val_s in _COORD_RE.findall(upper):
                    ax_u = ax.upper()
                    val = float(val_s)
                    target = val if self._absolute_mode else self._pos.get(ax_u, 0.0) + val
                    dist = abs(target - self._pos.get(ax_u, 0.0))
                    max_dist = max(max_dist, dist)
                    self._target_pos[ax_u] = target
                speed_per_s = max(1.0, (feed / 60.0) * self.speed_multiplier)
                self._move_duration = max(0.05, min(2.5, max_dist / speed_per_s))
                self._move_start_t = time.monotonic()
                self._moving = True
                self._held = False
            elif upper.startswith("M400"):
                while self._moving and not self._held and self.status == ConnState.READY:
                    self._advance_kinematics()
                    await asyncio.sleep(0.02)
            elif upper.startswith("M114"):
                pos_str = " ".join(f"{k}:{v:.2f}" for k, v in self._pos.items())
                lines.append(f"{pos_str} Count X:0 Y:0 Z:0")
            elif upper.startswith("M119"):
                for k, trig in self._endstops.items():
                    lines.append(f"{k}: {'TRIGGERED' if trig else 'open'}")
            elif upper.startswith("M42"):
                m = _M42_RE.search(upper)
                if m:
                    self._pins[int(m.group(1))] = int(m.group(2))
            elif upper.startswith("M280"):
                m = _M280_RE.search(upper)
                if m:
                    self._servos[int(m.group(1))] = int(m.group(2))
            elif upper.startswith("M410"):
                self._advance_kinematics()
                self._target_pos = dict(self._pos)
                self._moving = False
            elif upper.startswith("M503"):
                lines.extend(self._settings.values())
            elif upper.startswith("M999"):
                self.last_error = None
                self._held = False

            for ln in lines:
                self._log("RX", ln)
            self._log("RX", "ok")
            self.rx_count += 1
            self.last_rx_ts = time.time()
            self.last_latency_ms = (time.monotonic() - t0) * 1000.0
            return Response(ok=True, lines=lines, raw="\n".join(lines + ["ok"]), latency_ms=self.last_latency_ms)

    async def home(self, axes: list[str] | None = None) -> None:
        cmd = "G28" if not axes else "G28 " + " ".join(a.upper() for a in axes)
        await self.send(cmd, timeout=20.0)

    async def move(self, axes: dict[str, float], feed: float) -> None:
        if not axes:
            return
        parts = [f"{k.upper()}{v:.3f}" for k, v in axes.items()]
        await self.send(f"G1 {' '.join(parts)} F{feed:.1f}", timeout=15.0)

    async def wait_idle(self, timeout: float = 30.0) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.status != ConnState.READY:
                raise ControllerError(f"{self.name} disconnected during move")
            if self._held:
                await asyncio.sleep(0.03)
                continue
            self._advance_kinematics()
            if not self._moving:
                return
            await asyncio.sleep(0.02)
        raise ControllerError(f"{self.name} wait_idle timed out")

    async def get_position(self) -> dict[str, float]:
        self._advance_kinematics()
        return dict(self._pos)

    async def set_output(self, pin: int, value: bool) -> None:
        # In sim mode, allow negative TBD pins to still log cleanly in virtual pin map
        s_val = 255 if value else 0
        self._pins[pin] = s_val
        await self.send(f"M42 P{pin} S{s_val}", timeout=2.0)

    async def set_servo(self, index: int, angle: int) -> None:
        clamped = max(0, min(180, int(angle)))
        self._servos[index] = clamped
        await self.send(f"M280 P{index} S{clamped}", timeout=2.0)

    async def read_endstops(self) -> dict[str, bool]:
        self._advance_kinematics()
        return dict(self._endstops)

    async def read_settings(self, *, force: bool = True) -> dict[str, str]:
        return dict(self._settings)

    async def hold(self) -> None:
        self._advance_kinematics()
        self._held = True
        if self._moving and self._move_duration > 0:
            self._hold_progress = min(1.0, (time.monotonic() - self._move_start_t) / self._move_duration)
        self._log("TX", "M410 ; sim hold")

    async def resume(self) -> None:
        if self._held:
            self._held = False
            if self._moving and self._move_duration > 0:
                self._move_start_t = time.monotonic() - (self._hold_progress * self._move_duration)

    async def estop_reset(self) -> None:
        self._held = False
        self._moving = False
        if self.status != ConnState.READY:
            await self.connect()
        else:
            await self.send("M999", timeout=2.0)
