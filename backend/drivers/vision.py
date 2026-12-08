"""Real ESP32-CAM MJPEG background reader (never blocks asyncio event loop)."""

from __future__ import annotations

import threading
import time
from typing import Any

import cv2
import numpy as np

from backend.core.config import VisionConfig
from backend.drivers.base import ConnState


class MjpegVisionSource:
    """Dedicated background thread consuming ESP32-CAM HTTP MJPEG stream."""

    def __init__(self, cfg: VisionConfig) -> None:
        self.cfg = cfg
        self.status: ConnState = ConnState.DISCONNECTED
        self.last_error: str | None = None
        self.frame_count: int = 0
        self.last_frame_ts: float = 0.0

        self._lock = threading.Lock()
        self._latest_frame: np.ndarray | None = None
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def update_config(self, cfg: VisionConfig) -> None:
        self.cfg = cfg

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._capture_loop, name="esp32-mjpeg", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)
        self.status = ConnState.DISCONNECTED

    def _capture_loop(self) -> None:
        backoff = 1.0
        while not self._stop_event.is_set():
            url = self.cfg.stream_url
            if not url or "TBD_" in url:
                self.status = ConnState.ERROR
                self.last_error = f"Camera stream URL is still a placeholder: {url}"
                time.sleep(2.0)
                continue

            self.status = ConnState.CONNECTING
            cap = cv2.VideoCapture(url)
            if not cap.isOpened():
                self.status = ConnState.DISCONNECTED
                self.last_error = f"Unable to open ESP32-CAM stream at {url}"
                cap.release()
                time.sleep(backoff)
                backoff = min(10.0, backoff * 2.0)
                continue

            backoff = 1.0
            self.status = ConnState.READY
            self.last_error = None
            try:
                while not self._stop_event.is_set():
                    ok, frame = cap.read()
                    if not ok or frame is None:
                        self.status = ConnState.DISCONNECTED
                        self.last_error = "ESP32-CAM stream read interrupted"
                        break
                    with self._lock:
                        self._latest_frame = frame
                        self.last_frame_ts = time.time()
                        self.frame_count += 1
            finally:
                cap.release()

    def get_latest_frame(self) -> np.ndarray | None:
        if self.status != ConnState.READY:
            return None
        with self._lock:
            return None if self._latest_frame is None else self._latest_frame.copy()

    def get_stats(self) -> dict[str, Any]:
        return {
            "status": self.status.value,
            "stream_url": self.cfg.stream_url,
            "frame_count": self.frame_count,
            "last_frame_age_s": round(time.time() - self.last_frame_ts, 2) if self.last_frame_ts else None,
            "last_error": self.last_error,
        }
