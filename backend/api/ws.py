"""WebSocket hub pushing machine state at 10 Hz and immediate events."""

from __future__ import annotations

import asyncio
from contextlib import suppress
import json
import time
from typing import TYPE_CHECKING, Any

from fastapi import WebSocket, WebSocketDisconnect

if TYPE_CHECKING:
    from backend.core.state_machine import MachineEngine


class WsHub:
    """Broadcasts 10 Hz state telemetry and immediate asynchronous machine events."""

    def __init__(self, engine: MachineEngine, rate_hz: float = 10.0) -> None:
        self.engine = engine
        self.rate_hz = max(1.0, rate_hz)
        self._clients: set[WebSocket] = set()
        self._lock = asyncio.Lock()
        self._task: asyncio.Task[None] | None = None
        self._event_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=256)

        engine.add_event_listener(self.enqueue_event)

    def enqueue_event(self, event: dict[str, Any]) -> None:
        with suppress(asyncio.QueueFull):
            self._event_queue.put_nowait({"kind": "event", **event})

    async def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._broadcast_loop(), name="ws-10hz")

    async def stop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            with suppress(asyncio.CancelledError):
                await self._task
        async with self._lock:
            for ws in list(self._clients):
                with suppress(Exception):
                    await ws.close()
            self._clients.clear()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self._clients.add(ws)
        # Immediately push initial snapshot on connect
        await self._send_safe(ws, json.dumps(self.engine.build_state_snapshot()))

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            self._clients.discard(ws)

    async def _send_safe(self, ws: WebSocket, payload: str) -> bool:
        try:
            await ws.send_text(payload)
            return True
        except Exception:
            return False

    async def _broadcast(self, payload: str) -> None:
        async with self._lock:
            targets = list(self._clients)
        if not targets:
            return
        results = await asyncio.gather(*(self._send_safe(ws, payload) for ws in targets), return_exceptions=True)
        dead = [ws for ws, ok in zip(targets, results) if ok is not True]
        if dead:
            async with self._lock:
                for ws in dead:
                    self._clients.discard(ws)

    @staticmethod
    def _snapshot_sig(snap: dict[str, Any]) -> str:
        details = snap.get("controllers", {}).get("details", {})
        masked_details = {
            k: {
                **v,
                "last_rx_age_s": None,
                "last_frame_age_s": None,
                "tx_count": 0,
                "rx_count": 0,
                "frame_count": 0,
            }
            for k, v in details.items()
        }
        comparable = {
            **snap,
            "t": 0,
            "controllers": {**snap.get("controllers", {}), "details": masked_details},
        }
        return json.dumps(comparable, sort_keys=True, separators=(",", ":"))

    async def _broadcast_loop(self) -> None:
        interval = 1.0 / self.rate_hz
        last_sig: str | None = None
        last_sent = 0.0
        while True:
            try:
                has_clients = bool(self._clients)
                while not self._event_queue.empty():
                    ev = self._event_queue.get_nowait()
                    if has_clients:
                        await self._broadcast(json.dumps(ev))

                if has_clients:
                    snapshot = self.engine.build_state_snapshot()
                    sig = self._snapshot_sig(snapshot)
                    now = time.monotonic()
                    if sig != last_sig or (now - last_sent) >= 1.0:
                        await self._broadcast(json.dumps(snapshot))
                        last_sig = sig
                        last_sent = now
                else:
                    last_sig = None
            except asyncio.CancelledError:
                raise
            except Exception:
                pass
            await asyncio.sleep(interval)

    async def handle_client(self, ws: WebSocket) -> None:
        await self.connect(ws)
        try:
            while True:
                # Keep socket open and ignore/ping incoming keepalives
                await ws.receive_text()
        except WebSocketDisconnect:
            pass
        except Exception:
            pass
        finally:
            await self.disconnect(ws)
