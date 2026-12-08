"""Sequence step executor supporting all bearing cell recipe actions and timeout policies."""

from __future__ import annotations

import asyncio
from contextlib import suppress
import time
from typing import TYPE_CHECKING, Any

from backend.core.recipes import RecipeStep, extract_move_targets
from backend.drivers.base import ControllerError

if TYPE_CHECKING:
    from backend.core.state_machine import MachineEngine


class StepFailure(RuntimeError):
    """Structured step failure mapped to an alarm code."""

    def __init__(self, alarm_code: str, message: str) -> None:
        super().__init__(message)
        self.alarm_code = alarm_code
        self.message = message


class SequenceExecutor:
    """Executes individual RecipeStep items against logical axes, I/O, and vision."""

    def __init__(self, engine: MachineEngine) -> None:
        self.engine = engine

    async def execute_step(self, step: RecipeStep) -> None:
        policy, max_retries = step.parse_on_timeout()
        attempts = 0

        while True:
            attempts += 1
            try:
                await asyncio.wait_for(self._run_action(step), timeout=step.timeout)
                return
            except asyncio.CancelledError:
                raise
            except (asyncio.TimeoutError, StepFailure, ControllerError) as exc:
                alarm_code = self._classify_alarm(step, exc)
                detail = str(exc) or f"Step {step.id} ({step.name}) timed out after {step.timeout}s"

                if policy == "retry" and attempts <= max_retries:
                    self.engine.logger.log_event(
                        "WARN",
                        "sequence",
                        "STEP_RETRY",
                        f"Retrying step {step.id} ({step.name}) attempt {attempts}/{max_retries}: {detail}",
                    )
                    await asyncio.sleep(0.1)
                    continue

                if policy == "skip":
                    self.engine.logger.log_event(
                        "WARN",
                        "sequence",
                        "STEP_SKIPPED",
                        f"Skipped step {step.id} ({step.name}) on timeout/error: {detail}",
                    )
                    return

                raise StepFailure(alarm_code, detail) from exc

    def _classify_alarm(self, step: RecipeStep, exc: BaseException) -> str:
        if isinstance(exc, StepFailure):
            return exc.alarm_code
        if step.action in ("move", "home"):
            return "MOVE_TIMEOUT"
        if step.action == "wait_input":
            return "SENSOR_TIMEOUT"
        if step.action == "vision_inspect":
            return "VISION_TIMEOUT"
        if step.action == "valve" and step.params.get("confirm_input"):
            return "SENSOR_TIMEOUT"
        return "MOVE_TIMEOUT"

    async def _wait_while_paused(self) -> None:
        while self.engine.is_paused():
            await asyncio.sleep(0.05)

    async def _run_action(self, step: RecipeStep) -> None:
        await self._wait_while_paused()
        p = step.params

        if step.action == "move":
            targets = extract_move_targets(p)
            feed = float(p.get("feed", 3000.0))
            await self.engine.move_logical_axes(targets, feed, wait=True)

        elif step.action == "home":
            axes = p.get("axes")
            if isinstance(p.get("axis"), str):
                axes = [p["axis"]]
            await self.engine.home_axes(axes)

        elif step.action == "delay":
            secs = float(p.get("seconds", p.get("duration_s", 0.2)))
            await self._interruptible_sleep(secs)

        elif step.action == "wait_input":
            in_name = str(p["input"])
            expected = bool(p.get("state", True))
            while True:
                await self._wait_while_paused()
                inputs = await self.engine.io.refresh_inputs()
                if inputs.get(in_name) == expected:
                    return
                await asyncio.sleep(0.04)

        elif step.action == "valve":
            out_name = str(p["output"])
            raw_state = p.get("state", True)
            confirm_in = p.get("confirm_input")
            confirm_timeout = float(p.get("confirm_timeout_s", step.timeout))

            if str(raw_state).lower() == "pulse":
                dur = float(p.get("duration_s", 0.3))
                await self.engine.io.set_output(out_name, True)
                try:
                    if confirm_in:
                        await self._wait_for_confirmation(str(confirm_in), confirm_timeout, out_name)
                    else:
                        await self._interruptible_sleep(dur)
                finally:
                    await self.engine.io.set_output(out_name, False)
                    await self._interruptible_sleep(0.08)
            else:
                target_state = bool(raw_state)
                await self.engine.io.set_output(out_name, target_state)
                if confirm_in:
                    await self._wait_for_confirmation(str(confirm_in), confirm_timeout, out_name)
                dwell = float(p.get("dwell_s", 0.1))
                if dwell > 0:
                    await self._interruptible_sleep(dwell)

        elif step.action == "servo":
            out_name = str(p.get("output", "servo_ball_gate"))
            angle = int(p.get("angle", 95))
            await self.engine.io.set_servo_angle(out_name, angle)
            dwell = float(p.get("dwell_s", p.get("settle_s", 0.2)))
            await self._interruptible_sleep(dwell)
            if "return_angle" in p and p["return_angle"] is not None:
                await self.engine.io.set_servo_angle(out_name, int(p["return_angle"]))
                await self._interruptible_sleep(float(p.get("settle_s", 0.15)))

        elif step.action == "vision_inspect":
            led_out = str(p.get("led_output", self.engine.cfg.vision.led_output))
            settle_s = float(p.get("settle_s", self.engine.cfg.vision.led_settle_ms / 1000.0))
            if led_out and led_out in self.engine.cfg.outputs:
                await self.engine.io.set_output(led_out, True)
            try:
                await self._interruptible_sleep(settle_s)
                await self.engine.run_vision_inspection(from_cycle=True)
            finally:
                if led_out and led_out in self.engine.cfg.outputs:
                    with suppress(Exception):
                        await self.engine.io.set_output(led_out, False)

        elif step.action == "divert":
            out_name = str(p.get("output", "valve_diverter"))
            pass_state = bool(p.get("pass_state", False))
            fail_state = bool(p.get("fail_state", True))
            verdict = self.engine.last_vision_verdict or "FAIL"
            target_state = pass_state if verdict == "PASS" else fail_state
            await self.engine.io.set_output(out_name, target_state)
            await self._interruptible_sleep(float(p.get("dwell_s", 0.3)))
            # Return diverter back to neutral pass position after dwell
            if target_state != pass_state:
                await self.engine.io.set_output(out_name, pass_state)

        elif step.action == "counter":
            return_axis = p.get("return_axis")
            if return_axis:
                to_val = float(p.get("return_to", 0.0))
                feed = float(p.get("return_feed", 6000.0))
                await self.engine.move_logical_axes({str(return_axis): to_val}, feed, wait=True)
            self.engine.record_completed_cycle()

    async def _wait_for_confirmation(self, input_name: str, timeout_s: float, output_name: str) -> None:
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            await self._wait_while_paused()
            inputs = await self.engine.io.refresh_inputs()
            if inputs.get(input_name, False):
                return
            await asyncio.sleep(0.03)
        raise StepFailure("SENSOR_TIMEOUT", f"Output '{output_name}' was not confirmed by '{input_name}' within {timeout_s}s")

    async def _interruptible_sleep(self, duration_s: float) -> None:
        remaining = max(0.0, duration_s)
        while remaining > 0.0:
            await self._wait_while_paused()
            chunk = min(0.05, remaining)
            await asyncio.sleep(chunk)
            remaining -= chunk
