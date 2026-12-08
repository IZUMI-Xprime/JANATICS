"""Alarm catalog, severity rules, and active alarm state registry."""

from __future__ import annotations

from dataclasses import dataclass, asdict
import time
from typing import Any, Callable


@dataclass(frozen=True)
class AlarmTemplate:
    code: str
    level: str                 # CRITICAL | ALARM | WARN
    text: str
    suggested_action: str
    halts_sequence: bool = True


ALARM_CATALOG: dict[str, AlarmTemplate] = {
    "ESTOP_ACTIVE": AlarmTemplate(
        code="ESTOP_ACTIVE",
        level="CRITICAL",
        text="Hardware Emergency Stop circuit is active.",
        suggested_action="Verify cell is clear, release physical E-Stop button, then press RESET and HOME.",
        halts_sequence=True,
    ),
    "CONTROLLER_LOST_MARLIN": AlarmTemplate(
        code="CONTROLLER_LOST_MARLIN",
        level="ALARM",
        text="USB serial link to Marlin motion/I-O controller lost.",
        suggested_action="Inspect USB-C powered hub and Marlin USB cable, wait for READY, then RESET and HOME.",
        halts_sequence=True,
    ),
    "CONTROLLER_LOST_GRBL": AlarmTemplate(
        code="CONTROLLER_LOST_GRBL",
        level="ALARM",
        text="USB serial link to Arduino Mega GRBL controller lost.",
        suggested_action="Inspect USB-C powered hub and Mega USB cable, wait for READY, then RESET and HOME.",
        halts_sequence=True,
    ),
    "CAMERA_LOST": AlarmTemplate(
        code="CAMERA_LOST",
        level="ALARM",
        text="ESP32-CAM vision stream unavailable or timed out.",
        suggested_action="Check ESP32-CAM power and Wi-Fi signal on local router, verify stream in Vision tab.",
        halts_sequence=True,
    ),
    "HOMING_FAILED": AlarmTemplate(
        code="HOMING_FAILED",
        level="ALARM",
        text="Axis homing sequence failed or timed out.",
        suggested_action="Check mechanical obstructions and endstop indicators in I/O Diagnostics, then retry HOME.",
        halts_sequence=True,
    ),
    "MOVE_TIMEOUT": AlarmTemplate(
        code="MOVE_TIMEOUT",
        level="ALARM",
        text="Motion step did not reach idle within timeout.",
        suggested_action="Check axis mechanics and controller status in Diagnostics, RESET and re-home.",
        halts_sequence=True,
    ),
    "SENSOR_TIMEOUT": AlarmTemplate(
        code="SENSOR_TIMEOUT",
        level="ALARM",
        text="Expected discrete input sensor did not transition in time.",
        suggested_action="Check magazine stock (rings/balls/spacer) and sensor LED in I/O Diagnostics.",
        halts_sequence=True,
    ),
    "VISION_TIMEOUT": AlarmTemplate(
        code="VISION_TIMEOUT",
        level="ALARM",
        text="Vision inspection did not complete within step timeout.",
        suggested_action="Verify camera stream and LED trigger in Vision tab.",
        halts_sequence=True,
    ),
    "GRBL_ALARM": AlarmTemplate(
        code="GRBL_ALARM",
        level="ALARM",
        text="GRBL controller reported an alarm condition.",
        suggested_action="Check GRBL alarm code in Diagnostics, clear fault, RESET ($X), and re-home ($H).",
        halts_sequence=True,
    ),
    "MARLIN_ERROR": AlarmTemplate(
        code="MARLIN_ERROR",
        level="ALARM",
        text="Marlin controller reported an Error response.",
        suggested_action="Review Marlin serial log in I/O Diagnostics, resolve fault, RESET, and re-home.",
        halts_sequence=True,
    ),
    "RECIPE_INVALID": AlarmTemplate(
        code="RECIPE_INVALID",
        level="WARN",
        text="Active recipe failed validation checks.",
        suggested_action="Open Recipe editor as Engineer, fix highlighted step/parameter errors, and save.",
        halts_sequence=True,
    ),
}


@dataclass
class ActiveAlarm:
    id: str
    code: str
    level: str
    text: str
    suggested_action: str
    halts_sequence: bool
    ts: float
    ack: bool = False
    ack_ts: float | None = None
    active: bool = True

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class AlarmManager:
    """Manages active alarms, acknowledgment state, and persistence callbacks."""

    def __init__(self, on_alarm_event: Callable[[str, ActiveAlarm], None] | None = None) -> None:
        self._alarms: dict[str, ActiveAlarm] = {}
        self._seq = 0
        self._on_alarm_event = on_alarm_event

    def set_callback(self, cb: Callable[[str, ActiveAlarm], None]) -> None:
        self._on_alarm_event = cb

    def raise_alarm(
        self,
        code: str,
        detail: str | None = None,
        *,
        level_override: str | None = None,
        halts_override: bool | None = None,
        dedup_key: str | None = None,
    ) -> ActiveAlarm:
        """Raise an alarm using catalog metadata (supports GRBL_ALARM(n) / MARLIN_ERROR(text))."""
        base_code = code.split("(", 1)[0]
        template = ALARM_CATALOG.get(base_code)
        if template is None:
            template = AlarmTemplate(
                code=code,
                level="ALARM",
                text=detail or code,
                suggested_action="Inspect Diagnostics and resolve fault before resetting.",
                halts_sequence=True,
            )

        key = dedup_key or code
        # Avoid duplicate active un-cleared alarm with identical dedup key
        for existing in self._alarms.values():
            if existing.active and existing.code == key:
                if detail and detail not in existing.text:
                    existing.text = f"{template.text} ({detail})"
                return existing

        self._seq += 1
        alarm_id = f"A{self._seq:04d}"
        text = template.text if not detail else f"{template.text} — {detail}"
        alarm = ActiveAlarm(
            id=alarm_id,
            code=key,
            level=level_override or template.level,
            text=text,
            suggested_action=template.suggested_action,
            halts_sequence=template.halts_sequence if halts_override is None else halts_override,
            ts=time.time(),
            ack=False,
            active=True,
        )
        self._alarms[alarm_id] = alarm
        if self._on_alarm_event:
            self._on_alarm_event("RAISED", alarm)
        return alarm

    def acknowledge(self, alarm_id: str | None = None) -> list[ActiveAlarm]:
        now = time.time()
        acked: list[ActiveAlarm] = []
        for alarm in list(self._alarms.values()):
            if alarm_id is None or alarm.id == alarm_id:
                if not alarm.ack:
                    alarm.ack = True
                    alarm.ack_ts = now
                    acked.append(alarm)
                    if self._on_alarm_event:
                        self._on_alarm_event("ACK", alarm)
        return acked

    def clear_code(self, code_prefix: str) -> None:
        """Mark condition cleared (keeps in list if unacked, removes once acked)."""
        for alarm_id, alarm in list(self._alarms.items()):
            if alarm.code == code_prefix or alarm.code.startswith(f"{code_prefix}("):
                alarm.active = False
                if alarm.ack:
                    del self._alarms[alarm_id]
                    if self._on_alarm_event:
                        self._on_alarm_event("CLEARED", alarm)

    def clear_acknowledged(self) -> list[ActiveAlarm]:
        """Clear acknowledged alarms on operator RESET (unless hardware condition still held)."""
        cleared: list[ActiveAlarm] = []
        for alarm_id, alarm in list(self._alarms.items()):
            if alarm.ack:
                alarm.active = False
                del self._alarms[alarm_id]
                cleared.append(alarm)
                if self._on_alarm_event:
                    self._on_alarm_event("CLEARED", alarm)
        return cleared

    def has_halting_alarm(self) -> bool:
        return any(a.active and a.halts_sequence for a in self._alarms.values())

    def has_unacked(self) -> bool:
        return any(not a.ack for a in self._alarms.values())

    def list_active(self) -> list[dict[str, Any]]:
        return [a.to_dict() for a in sorted(self._alarms.values(), key=lambda x: x.ts, reverse=True)]
