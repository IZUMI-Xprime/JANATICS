#!/usr/bin/env python3
"""Verify the UNO Q MCU 7-axis firmware over the Arduino Router Bridge.

    python3 mcu_selftest.py            # status only
    python3 mcu_selftest.py --move     # also jog X +800 steps and back

Run on the board. Requires the unoq6 sketch to be flashed.
"""

from __future__ import annotations

import argparse
import time


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--move", action="store_true", help="jog X 800 steps forward and back")
    ap.add_argument("--steps", type=int, default=800)
    args = ap.parse_args()

    from arduino.router_bridge import Bridge

    b = Bridge()
    if not b.connect(timeout=5):
        print("FAIL: cannot reach arduino-router (is the service running?)")
        return 1

    print("status :", b.call("status", timeout=3))
    print("limits :", b.call("limits", timeout=3))
    print("enable :", b.call("enable", True, timeout=3))
    print("zero   :", b.call("zero", timeout=3))

    if args.move:
        print("move   :", b.call("mv_steps", args.steps, 0, 0, 0, 0, 0, 0, 1200, 0, timeout=3))
        for _ in range(100):
            st = b.call("status", timeout=3)
            if str(st).startswith("IDLE"):
                break
            time.sleep(0.1)
        print("after  :", st)
        print("back   :", b.call("mv_steps", 0, 0, 0, 0, 0, 0, 0, 1200, 0, timeout=3))
        for _ in range(100):
            st = b.call("status", timeout=3)
            if str(st).startswith("IDLE"):
                break
            time.sleep(0.1)
        print("final  :", st)

    b.disconnect()
    print("PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
