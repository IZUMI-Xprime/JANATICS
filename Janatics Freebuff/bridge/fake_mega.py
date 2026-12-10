#!/usr/bin/env python3
"""Fake Arduino Mega 7-axis engine on a pty pair (no hardware needed).

    python3 fake_mega.py --link /tmp/mega.pty
    # prints the pty path and then serves until killed

Speaks exactly the line protocol of `firmware/mega6/mega6.ino`, so the bridge
can be tested end to end with `--mcu serial --serial /tmp/...`:

    MV x y z a b c u f [acc] -> ok | busy | err
    ?                  -> ST I|M x y z a b c u Pn:
    Z                  -> ok | busy
    X                  -> ok
    E1 / E0            -> ok
    L                  -> LK x,y,z,a,b,c,u
    S <idx> <0|1>      -> ok | err
    P                  -> OUT 0 1 ...
    SV <deg>           -> ok | err
    H [mask]           -> ok
    V                  -> VER fake_mega 2.0 ...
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
N_OUT = 8


class Engine:
    def __init__(self) -> None:
        self.pos = [0.0] * N_AXES
        self.start = [0] * N_AXES
        self.target = [0] * N_AXES
        self.t0 = 0.0
        self.dur = 0.0
        self.moving = False
        self.enabled = True
        self.out = [False] * N_OUT
        self.servo = 15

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
        return f"ST {tag} {body} Pn:"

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
            return "LK " + ",".join(["0"] * N_AXES)
        if line.startswith("S ") and not line.startswith("SV"):
            parts = line.split()
            if len(parts) != 3:
                return "err"
            try:
                idx, val = int(parts[1]), int(parts[2])
            except ValueError:
                return "err"
            if not 0 <= idx < N_OUT:
                return "err"
            self.out[idx] = val != 0
            return "ok"
        if line == "P":
            return "OUT " + " ".join("1" if v else "0" for v in self.out)
        if line.startswith("SV"):
            try:
                self.servo = max(0, min(180, int(line[2:].strip())))
            except ValueError:
                return "err"
            return "ok"
        if line == "H" or line.startswith("H "):
            # no switches here: soft home, like the Mega with LIMIT_WIRED_MASK 0
            if self.moving:
                return "busy"
            self.pos = [0.0] * N_AXES
            self.target = [0] * N_AXES
            return "ok"
        if line == "V":
            return f"VER fake_mega 2.0 axes={N_AXES} out={N_OUT} limits=0x00"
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
