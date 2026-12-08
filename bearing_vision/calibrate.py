"""Interactive calibration tool for ball bearing raceway, HSV crown, and ball detection."""

from __future__ import annotations

import argparse
import sys
from typing import Any

import cv2
import numpy as np

try:
    from .bearing_cv import (
        BALL_MODE_METALLIC,
        DEFAULT_CONFIG,
        EXPECTED_BALL_COUNT,
        FrameSource,
        analyze_bearing,
        fit_display_size,
        format_config_block,
        window_closed,
    )
except ImportError:
    from bearing_cv import (
        BALL_MODE_METALLIC,
        DEFAULT_CONFIG,
        EXPECTED_BALL_COUNT,
        FrameSource,
        analyze_bearing,
        fit_display_size,
        format_config_block,
        window_closed,
    )

SOURCE = "bearing_test.mp4"

CALIBRATION_WINDOW = "Calibration View"
CROWN_MASK_WINDOW = "Crown Mask"
BALL_CONTROLS_WINDOW = "Ball & Raceway"
CROWN_CONTROLS_WINDOW = "Crown HSV"


def _noop(_val: int) -> None:
    """Required callback placeholder for OpenCV trackbars."""


def create_trackbars(frame_shape: tuple[int, ...], initial: dict[str, int]) -> None:
    """Create calibration trackbars split cleanly across two compact control windows."""
    h, w = frame_shape[:2]
    max_radius = max(300, max(w, h) // 2)
    max_ball_radius = max(120, max_radius // 2)
    max_crown_area = max(20000, int(w * h * 0.25))

    ball_specs = [
        ("R_INNER", min(initial["r_inner"], max_radius), max_radius),
        ("R_OUTER", min(initial["r_outer"], max_radius), max_radius),
        ("Ball_Mode", initial["ball_mode"], 1),
        ("Ball_R_Min", min(initial["ball_r_min"], max_ball_radius), max_ball_radius),
        ("Ball_R_Max", min(initial["ball_r_max"], max_ball_radius), max_ball_radius),
        ("Hough_P2", min(initial["hough_p2"], 150), 150),
        ("Ball_V_Min", initial["ball_v_min"], 255),
        ("Ball_S_Max", initial["ball_s_max"], 255),
    ]
    for name, value, maximum in ball_specs:
        cv2.createTrackbar(name, BALL_CONTROLS_WINDOW, int(value), int(maximum), _noop)

    crown_specs = [
        ("H_Min", initial["h_min"], 179),
        ("H_Max", initial["h_max"], 179),
        ("S_Min", initial["s_min"], 255),
        ("S_Max", initial["s_max"], 255),
        ("V_Min", initial["v_min"], 255),
        ("V_Max", initial["v_max"], 255),
        ("Crown_Area", min(initial["min_crown_area"], max_crown_area), max_crown_area),
    ]
    for name, value, maximum in crown_specs:
        cv2.createTrackbar(name, CROWN_CONTROLS_WINDOW, int(value), int(maximum), _noop)


def read_trackbar_config(center_state: dict[str, int]) -> dict[str, int]:
    """Read current trackbar positions and bearing center into a config dict."""
    return {
        "cx": center_state["cx"],
        "cy": center_state["cy"],
        "r_inner": cv2.getTrackbarPos("R_INNER", BALL_CONTROLS_WINDOW),
        "r_outer": cv2.getTrackbarPos("R_OUTER", BALL_CONTROLS_WINDOW),
        "ball_mode": cv2.getTrackbarPos("Ball_Mode", BALL_CONTROLS_WINDOW),
        "ball_r_min": cv2.getTrackbarPos("Ball_R_Min", BALL_CONTROLS_WINDOW),
        "ball_r_max": cv2.getTrackbarPos("Ball_R_Max", BALL_CONTROLS_WINDOW),
        "hough_p2": cv2.getTrackbarPos("Hough_P2", BALL_CONTROLS_WINDOW),
        "ball_v_min": cv2.getTrackbarPos("Ball_V_Min", BALL_CONTROLS_WINDOW),
        "ball_s_max": cv2.getTrackbarPos("Ball_S_Max", BALL_CONTROLS_WINDOW),
        "h_min": cv2.getTrackbarPos("H_Min", CROWN_CONTROLS_WINDOW),
        "h_max": cv2.getTrackbarPos("H_Max", CROWN_CONTROLS_WINDOW),
        "s_min": cv2.getTrackbarPos("S_Min", CROWN_CONTROLS_WINDOW),
        "s_max": cv2.getTrackbarPos("S_Max", CROWN_CONTROLS_WINDOW),
        "v_min": cv2.getTrackbarPos("V_Min", CROWN_CONTROLS_WINDOW),
        "v_max": cv2.getTrackbarPos("V_Max", CROWN_CONTROLS_WINDOW),
        "min_crown_area": cv2.getTrackbarPos("Crown_Area", CROWN_CONTROLS_WINDOW),
    }


def build_controls_banner(text: str, width: int = 520, height: int = 38) -> np.ndarray:
    """Create a compact header image so each trackbar window stays wide and readable."""
    banner = np.full((height, width, 3), 30, dtype=np.uint8)
    cv2.putText(
        banner,
        text,
        (10, 24),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.44,
        (220, 220, 220),
        1,
        cv2.LINE_AA,
    )
    return banner


def draw_calibration_overlay(frame: np.ndarray, result: dict[str, Any], paused: bool) -> np.ndarray:
    """Render raceway boundaries, detected balls, and parameter telemetry."""
    canvas = frame.copy()
    cfg = result["cfg"]
    cx, cy = cfg["cx"], cfg["cy"]
    balls = result["balls"]
    crown_area = result["crown_area"]
    crown_ok = result["crown_present"]

    cv2.circle(canvas, (cx, cy), cfg["r_inner"], (255, 220, 0), 2)
    cv2.circle(canvas, (cx, cy), cfg["r_outer"], (255, 220, 0), 2)
    cv2.drawMarker(canvas, (cx, cy), (0, 255, 255), cv2.MARKER_CROSS, 16, 2)

    ball_color = (0, 220, 0) if len(balls) == EXPECTED_BALL_COUNT else (0, 165, 255)
    for idx, (bx, by, br) in enumerate(balls, start=1):
        cv2.circle(canvas, (bx, by), br, ball_color, 2)
        cv2.circle(canvas, (bx, by), 2, (0, 0, 255), -1)
        cv2.putText(
            canvas,
            str(idx),
            (bx - 5, by - br - 5),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.42,
            ball_color,
            1,
            cv2.LINE_AA,
        )

    cv2.rectangle(canvas, (0, 0), (canvas.shape[1], 56), (20, 20, 20), -1)
    crown_tag = "OK" if crown_ok else "LOW"
    mode_tag = "Metal" if cfg["ball_mode"] == BALL_MODE_METALLIC else "Hough"
    pause_tag = " [PAUSED]" if paused else ""
    line1 = (
        f"Balls: {len(balls)}/{EXPECTED_BALL_COUNT} ({mode_tag}) | "
        f"Crown px: {crown_area} ({crown_tag}, min {cfg['min_crown_area']}) | "
        f"Edges: {result['edge_count']}{pause_tag}"
    )
    line2 = (
        f"C:({cx},{cy}) R:[{cfg['r_inner']},{cfg['r_outer']}] "
        f"HSV:[{cfg['h_min']}..{cfg['h_max']}, S:{cfg['s_min']}..{cfg['s_max']}, "
        f"V:{cfg['v_min']}..{cfg['v_max']}]"
    )
    cv2.putText(
        canvas,
        line1,
        (8, 22),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.48,
        (0, 255, 0) if (len(balls) == EXPECTED_BALL_COUNT and crown_ok) else (255, 255, 255),
        1,
        cv2.LINE_AA,
    )
    cv2.putText(
        canvas,
        line2,
        (8, 44),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.42,
        (200, 200, 200),
        1,
        cv2.LINE_AA,
    )
    return canvas


def run_calibration(source: str | int, max_frames: int | None = None) -> int:
    """Run the interactive calibration loop."""
    try:
        frame_source = FrameSource(source)
    except (FileNotFoundError, RuntimeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    with frame_source:
        ok, first_frame = frame_source.read()
        if not ok or first_frame is None:
            print("Error: Could not read an initial frame from source.", file=sys.stderr)
            return 1

        h, w = first_frame.shape[:2]
        disp_w, disp_h = fit_display_size((h, w))
        center_state = {"cx": w // 2, "cy": h // 2}

        def on_mouse(event: int, x: int, y: int, _flags: int, _userdata: Any) -> None:
            if event == cv2.EVENT_LBUTTONDOWN:
                center_state["cx"] = x
                center_state["cy"] = y

        cv2.namedWindow(CALIBRATION_WINDOW, cv2.WINDOW_NORMAL)
        cv2.namedWindow(CROWN_MASK_WINDOW, cv2.WINDOW_NORMAL)
        cv2.resizeWindow(CALIBRATION_WINDOW, disp_w, disp_h)
        cv2.resizeWindow(CROWN_MASK_WINDOW, disp_w, disp_h)
        cv2.namedWindow(BALL_CONTROLS_WINDOW, cv2.WINDOW_AUTOSIZE)
        cv2.namedWindow(CROWN_CONTROLS_WINDOW, cv2.WINDOW_AUTOSIZE)
        cv2.setMouseCallback(CALIBRATION_WINDOW, on_mouse)

        initial_cfg = dict(DEFAULT_CONFIG)
        initial_cfg["cx"] = center_state["cx"]
        initial_cfg["cy"] = center_state["cy"]
        create_trackbars(first_frame.shape, initial_cfg)

        ball_banner = build_controls_banner("Click image: center | Mode 0=Hough 1=Metal | Space: pause")
        crown_banner = build_controls_banner("Black crown: H=0..179 S<=120 V<=75 | s: CONFIG | q: quit")

        current_frame = first_frame
        paused = False
        frames_processed = 0

        try:
            while True:
                if not paused and frames_processed > 0:
                    ok, next_frame = frame_source.read()
                    if not ok or next_frame is None:
                        print("Stream ended or failed to yield a frame.", file=sys.stderr)
                        break
                    current_frame = next_frame

                cfg = read_trackbar_config(center_state)
                result = analyze_bearing(current_frame, cfg, check_presence=False)
                overlay = draw_calibration_overlay(current_frame, result, paused)

                cv2.imshow(CALIBRATION_WINDOW, overlay)
                cv2.imshow(CROWN_MASK_WINDOW, result["crown_mask"])
                cv2.imshow(BALL_CONTROLS_WINDOW, ball_banner)
                cv2.imshow(CROWN_CONTROLS_WINDOW, crown_banner)

                frames_processed += 1
                if max_frames is not None and frames_processed >= max_frames:
                    break

                key = cv2.waitKey(30) & 0xFF
                if key in (ord("q"), ord("Q")):
                    break
                if key in (ord("s"), ord("S")):
                    print("\n" + format_config_block(cfg, include_presence_edges=False), flush=True)
                elif key == ord(" "):
                    paused = not paused

                if any(
                    window_closed(win)
                    for win in (
                        CALIBRATION_WINDOW,
                        CROWN_MASK_WINDOW,
                        BALL_CONTROLS_WINDOW,
                        CROWN_CONTROLS_WINDOW,
                    )
                ):
                    break
        finally:
            cv2.destroyAllWindows()

    return 0


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse optional CLI arguments while keeping SOURCE as default."""
    parser = argparse.ArgumentParser(description="Interactive ball bearing CV calibrator.")
    parser.add_argument(
        "--source",
        default=SOURCE,
        help=f"Video file, image file, or stream URL (default: {SOURCE!r}).",
    )
    parser.add_argument(
        "--max-frames",
        type=int,
        default=None,
        help="Optional frame limit for automated verification runs.",
    )
    return parser.parse_args(argv)


def main() -> int:
    args = parse_args()
    return run_calibration(args.source, max_frames=args.max_frames)


if __name__ == "__main__":
    raise SystemExit(main())
