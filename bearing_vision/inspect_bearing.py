"""Host-side ball bearing inspection loop with 5-frame consensus debouncing."""

from __future__ import annotations

import argparse
from collections import deque
import json
from pathlib import Path
import sys
from typing import Any

import cv2
import numpy as np

try:
    from .bearing_cv import (
        BALL_MODE_METALLIC,
        EXPECTED_BALL_COUNT,
        FrameSource,
        analyze_bearing,
        fit_display_size,
        window_closed,
    )
except ImportError:
    from bearing_cv import (
        BALL_MODE_METALLIC,
        EXPECTED_BALL_COUNT,
        FrameSource,
        analyze_bearing,
        fit_display_size,
        window_closed,
    )

# Replace with an ESP32-CAM MJPEG stream URL (e.g., "http://192.168.1.50:81/stream") when ready.
SOURCE = "bearing_test.mp4"

INSPECTOR_WINDOW = "Host Bearing Inspector"
CONSENSUS_FRAMES = 5

# Paste the calibrated dictionary from calibrate.py and tune min_presence_edges as needed.
# Defaults are set for a black spacer crown and crown-occluded steel balls (ball_mode=1).
CONFIG: dict[str, int] = {
    "cx": 320,
    "cy": 240,
    "r_inner": 84,
    "r_outer": 119,
    "ball_mode": BALL_MODE_METALLIC,
    "ball_r_min": 3,
    "ball_r_max": 26,
    "hough_p2": 22,
    "ball_v_min": 115,
    "ball_s_max": 140,
    "h_min": 0,
    "h_max": 179,
    "s_min": 0,
    "s_max": 120,
    "v_min": 0,
    "v_max": 75,
    "min_crown_area": 3500,
    "min_presence_edges": 500,
}

STATE_COLORS: dict[str, tuple[int, int, int]] = {
    "P": (0, 210, 0),
    "F": (0, 0, 255),
    "IDLE": (200, 200, 0),
}


def emit_signal(state: str) -> None:
    """Emit the debounced bearing inspection signal (placeholder for hardware output)."""
    print(f"[SIGNAL -> {state}]", flush=True)


def inspect_frame(frame: np.ndarray, config: dict[str, Any]) -> dict[str, Any]:
    """Inspect a single BGR frame and return classification ('IDLE', 'P', or 'F') and metrics."""
    return analyze_bearing(frame, config, check_presence=True)


def update_consensus(
    history: deque[str], raw_state: str, last_emitted: str | None
) -> tuple[str | None, str | None]:
    """Apply 5-frame consensus debounce and emit a signal only on confirmed state transitions."""
    history.append(raw_state)
    if len(history) == history.maxlen and len(set(history)) == 1:
        confirmed = history[0]
        if confirmed != last_emitted:
            emit_signal(confirmed)
            last_emitted = confirmed
        return confirmed, last_emitted
    return None, last_emitted


def draw_inspection_overlay(
    frame: np.ndarray,
    result: dict[str, Any],
    confirmed_state: str | None,
    last_emitted: str | None,
    history: deque[str],
) -> np.ndarray:
    """Render raceway geometry, ball detections, and debounced state HUD."""
    canvas = frame.copy()
    cfg = result["cfg"]
    cx, cy = cfg["cx"], cfg["cy"]
    raw_state = result["state"]
    balls = result["balls"]

    ring_color = STATE_COLORS.get(raw_state, (255, 255, 255))
    cv2.circle(canvas, (cx, cy), cfg["r_inner"], (255, 220, 0), 2)
    cv2.circle(canvas, (cx, cy), cfg["r_outer"], (255, 220, 0), 2)
    cv2.drawMarker(canvas, (cx, cy), (0, 255, 255), cv2.MARKER_CROSS, 14, 1)

    for idx, (bx, by, br) in enumerate(balls, start=1):
        cv2.circle(canvas, (bx, by), br, ring_color, 2)
        cv2.circle(canvas, (bx, by), 2, (255, 255, 255), -1)
        cv2.putText(
            canvas,
            str(idx),
            (bx - 5, by - br - 5),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.42,
            ring_color,
            1,
            cv2.LINE_AA,
        )

    hud = np.full((62, canvas.shape[1], 3), 24, dtype=np.uint8)
    active_label = last_emitted if last_emitted is not None else "WARMUP"
    active_color = STATE_COLORS.get(active_label, (180, 180, 180))
    consensus_tag = "LOCKED" if confirmed_state is not None else f"{len(history)}/{history.maxlen}"
    crown_status = "OK" if result["crown_present"] else "MISSING"

    line1 = (
        f"SIGNAL: {active_label} ({consensus_tag}) | "
        f"Frame: {raw_state} | Balls: {len(balls)}/{EXPECTED_BALL_COUNT}"
    )
    line2 = (
        f"Crown: {crown_status} ({result['crown_area']} px / min {cfg['min_crown_area']}) | "
        f"Edges: {result['edge_count']} (min {cfg['min_presence_edges']})"
    )
    cv2.putText(
        hud, line1, (8, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.50, active_color, 2, cv2.LINE_AA
    )
    cv2.putText(
        hud, line2, (8, 50), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (215, 215, 215), 1, cv2.LINE_AA
    )
    return np.vstack([hud, canvas])


def run_inspection(
    source: str | int, config: dict[str, Any], max_frames: int | None = None
) -> int:
    """Run the main bearing inspection loop."""
    try:
        frame_source = FrameSource(source)
    except (FileNotFoundError, RuntimeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    history: deque[str] = deque(maxlen=CONSENSUS_FRAMES)
    last_emitted: str | None = None
    frames_processed = 0
    window_sized = False

    with frame_source:
        cv2.namedWindow(INSPECTOR_WINDOW, cv2.WINDOW_NORMAL)
        wait_ms = 1 if frame_source.is_stream else 30

        try:
            while True:
                ok, frame = frame_source.read()
                if not ok or frame is None:
                    print("Stream ended or failed to yield a frame.", file=sys.stderr)
                    break

                result = inspect_frame(frame, config)
                confirmed_state, last_emitted = update_consensus(
                    history, result["state"], last_emitted
                )
                overlay = draw_inspection_overlay(
                    frame, result, confirmed_state, last_emitted, history
                )
                if not window_sized:
                    disp_w, disp_h = fit_display_size(overlay.shape[:2])
                    cv2.resizeWindow(INSPECTOR_WINDOW, disp_w, disp_h)
                    window_sized = True

                cv2.imshow(INSPECTOR_WINDOW, overlay)

                frames_processed += 1
                if max_frames is not None and frames_processed >= max_frames:
                    break

                key = cv2.waitKey(wait_ms) & 0xFF
                if key in (ord("q"), ord("Q")):
                    break
                if window_closed(INSPECTOR_WINDOW):
                    break
        finally:
            cv2.destroyAllWindows()

    return 0


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse optional CLI arguments while keeping SOURCE as default."""
    parser = argparse.ArgumentParser(description="Host-side ball bearing inspection pipeline.")
    parser.add_argument(
        "--source",
        default=SOURCE,
        help=f"Video file, image file, or stream URL (default: {SOURCE!r}).",
    )
    parser.add_argument(
        "--config",
        default=None,
        help="Optional JSON file overriding keys in CONFIG.",
    )
    parser.add_argument(
        "--max-frames",
        type=int,
        default=None,
        help="Optional frame limit for automated verification runs.",
    )
    return parser.parse_args(argv)


def load_runtime_config(config_path: str | None) -> dict[str, int]:
    """Load default CONFIG and optionally merge overrides from a JSON file."""
    merged = dict(CONFIG)
    if config_path is not None:
        overrides = json.loads(Path(config_path).read_text(encoding="utf-8"))
        merged.update({key: int(val) for key, val in overrides.items()})
    return merged


def main() -> int:
    args = parse_args()
    try:
        runtime_config = load_runtime_config(args.config)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        print(f"Error loading config: {exc}", file=sys.stderr)
        return 1
    return run_inspection(args.source, runtime_config, max_frames=args.max_frames)


if __name__ == "__main__":
    raise SystemExit(main())
