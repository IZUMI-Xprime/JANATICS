"""Simulated discrete I/O (safety E-stop loop) & unified actuator bridge."""

from __future__ import annotations

import asyncio
from contextlib import suppress
from typing import Any

from backend.core.config import MachineConfig
from backend.drivers.base import Controller


class IOControllerBridge:
    """Bridges logical outputs (valves, MOSFETs, servo) and discrete inputs in sim or real mode."""

    def __init__(
        self,
        cfg: MachineConfig,
        marlin: Controller,
        grbl: Controller,
        *,
        sim_mode: bool = True,
    ) -> None:
        self.cfg = cfg
        self.marlin = marlin
        self.grbl = grbl
        self.sim_mode = sim_mode

        self.outputs: dict[str, Any] = {}
        self.inputs: dict[str, bool] = {}
        self._overrides: dict[str, bool] = {}

        self._init_defaults()

    def _init_defaults(self) -> None:
        for name, out_cfg in self.cfg.outputs.items():
            if out_cfg.kind == "servo":
                self.outputs[name] = out_cfg.closed_angle
            else:
                self.outputs[name] = False

        for name in self.cfg.inputs:
            self.inputs[name] = False

    def update_config(self, cfg: MachineConfig) -> None:
        self.cfg = cfg

    def set_sim_estop(self, active: bool) -> None:
        self.inputs["estop"] = active
        if active:
            # Hardware safety drops valve/MOSFET power immediately
            for name, out_cfg in self.cfg.outputs.items():
                if out_cfg.kind != "servo":
                    self.outputs[name] = False

    def set_sim_input_override(self, name: str, value: bool | None) -> None:
        if value is None:
            self._overrides.pop(name, None)
        else:
            self._overrides[name] = value
            self.inputs[name] = value

    async def set_output(self, name: str, state: bool) -> None:
        if name not in self.cfg.outputs:
            raise KeyError(f"Unknown output: {name}")
        out_cfg = self.cfg.outputs[name]
        ctrl = self.marlin if out_cfg.controller == "marlin" else self.grbl

        if out_cfg.kind == "servo":
            angle = out_cfg.open_angle if state else out_cfg.closed_angle
            await ctrl.set_servo(out_cfg.pin, angle)
            self.outputs[name] = angle
            return

        effective = state if out_cfg.active_high else (not state)
        await ctrl.set_output(out_cfg.pin, effective)
        self.outputs[name] = state

    async def set_servo_angle(self, name: str, angle: int) -> None:
        if name not in self.cfg.outputs:
            raise KeyError(f"Unknown servo output: {name}")
        out_cfg = self.cfg.outputs[name]
        ctrl = self.marlin if out_cfg.controller == "marlin" else self.grbl
        await ctrl.set_servo(out_cfg.pin, angle)
        self.outputs[name] = int(angle)

    async def pulse_output(self, name: str, duration_s: float) -> None:
        await self.set_output(name, True)
        await asyncio.sleep(max(0.02, duration_s))
        await self.set_output(name, False)

    async def refresh_inputs(self) -> dict[str, bool]:
        if not self.sim_mode and any(i.endstop_key for i in self.cfg.inputs.values()):
            for ctrl_name, ctrl in (("marlin", self.marlin), ("grbl", self.grbl)):
                if not getattr(self.cfg.controllers, ctrl_name).enabled:
                    continue
                with suppress(Exception):
                    es = await ctrl.read_endstops()
                    for in_name, in_cfg in self.cfg.inputs.items():
                        if in_cfg.endstop_key and in_cfg.controller == ctrl_name and in_cfg.endstop_key in es:
                            self.inputs[in_name] = es[in_cfg.endstop_key]

        for k, v in self._overrides.items():
            self.inputs[k] = v
        return dict(self.inputs)
