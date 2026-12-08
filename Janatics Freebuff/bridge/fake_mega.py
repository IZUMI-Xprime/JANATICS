#!/usr/bin/env python3
"""Fake Arduino Mega 7-axis engine on a pty pair (no hardware needed).

    python3 fake_mega.py --link /tmp/mega.pty
    # prints the pty path and then serves until killed

Speaks exactly the line protocol of `firmware/mega6/mega6.ino`, so the bridge
can be tested end to end with `--mcu serial --serial /tmp/...`:

    MV x y z a b c u f -> ok | busy | err
    ?                  -> ST I|M x y z a b c u
    Z                  -> ok | busy
    X                  -> ok
    E1 / E0            -> ok
    L                  -> LK x,y,z
"""

from __future__ import annotations

import argparse
import os
import pty
import select
import termios
import time
import tty

N_AXES = 7


class Engine:
    def __init__(self) -> None:
        self.pos = [0.0] * N_AXES
        self.start = [0] * N_AXES
        self.target = [0] * N_AXES
        self.t0 = 0.0
        self.dur = 0.0
        self.moving = False
        self.enabled = True

    def _advance(self) -> None:
        if not self.moving:
            return
        frac = (time.monotonic() - self.t0) / self.dur if self.dur else 1.0
        frac = min(max(frac, 0.0), 1.0)
        self.pos = [s + (t - s) * frac for s, t in zip(self.start, self.target)]
        if frac >= 1.0:
            self.moving = False
            self.pos = [float(t) for t in self.target]

    def stop(self) -> None:
        self._advance()
        self.moving = False
        self.pos = [float(int(round(p))) for p in self.pos]
        self.target = [int(round(p)) for p in self.pos]

    def status(self) -> str:
        self._advance()
        tag = "M" if self.moving else "I"
        body = " ".join(str(int(round(p))) for p in self.pos)
        return f"ST {tag} {body}"

    def handle(self, line: str) -> str:
        if not line:
            return ""
        if line.startswith("MV "):
            try:
                vals = [int(float(v)) for v in line.split()[1 : 2 + N_AXES]]
            except ValueError:
                return "err"
            if len(vals) != N_AXES + 1:
                return "err"
            if self.moving:
                return "busy"
            rate = max(1, vals[N_AXES])
            self.start = [int(round(p)) for p in self.pos]
            self.target = vals[:N_AXES]
            n = max(abs(t - s) for s, t in zip(self.start, self.target))
            self.dur = n / rate if n else 0.0
            self.t0 = time.monotonic()
            self.moving = self.dur > 0.0
            if not self.moving:
                self.pos = [float(t) for t in self.target]
            return "ok"
        if line == "?":
            return self.status()
        if line == "Z":
            if self.moving:
                return "busy"
            self.pos = [0.0] * N_AXES
            self.target = [0] * N_AXES
            return "ok"
        if line == "X":
            self.stop()
            return "ok"
        if line == "E1":
            self.enabled = True
            return "ok"
        if line == "E0":
            self.enabled = False
            return "ok"
        if line == "L":
            return "LK 0,0,0"
        return "err"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--link", default="/tmp/mega.pty", help="file that receives the pty path")
    args = ap.parse_args()

    master, slave = pty.openpty()
    tty.setraw(slave)
    path = os.ttyname(slave)
    with open(args.link, "w", encoding="utf-8") as fh:
        fh.write(path + "\n")
    print(path, flush=True)

    engine = Engine()
    buf = b""
    try:
        while True:
            ready, _, _ = select.select([master], [], [], 0.05)
            if not ready:
                continue
            try:
                data = os.read(master, 1024)
            except OSError:
                break
            if not data:
                break
            buf += data
            while b"\n" in buf:
                raw, buf = buf.split(b"\n", 1)
                line = raw.decode("ascii", "replace").replace("\r", "").strip()
                reply = engine.handle(line)
                if reply:
                    os.write(master, (reply + "\n").encode("ascii"))
    except KeyboardInterrupt:
        pass
    finally:
        termios.tcflush(master, termios.TCIOFLUSH)
        os.close(master)
        os.close(slave)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
