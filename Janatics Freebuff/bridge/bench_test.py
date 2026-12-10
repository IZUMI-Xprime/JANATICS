#!/usr/bin/env python3
"""Bench test for the GRBL bridge (no HMI required).

    python bench_test.py                 # against a running bridge on 127.0.0.1:8890
    python bench_test.py --mock          # spawns its own mock bridge first

Checks the real `$$` settings block and that the session position is
re-synchronised from the MCU counters after a feed hold and after M410,
so relative moves keep counting from where the machine actually stopped.
"""

from __future__ import annotations

import argparse
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
N_AXES = 7
MPOS_RE = re.compile(r"MPos:" + ",".join([r"([-\d.]+)"] * N_AXES))


class Grbl:
    def __init__(self, host: str, port: int) -> None:
        self.sock = socket.create_connection((host, port), timeout=5)
        self.sock.settimeout(5)
        self.buf = b""
        time.sleep(0.3)

    def send_line(self, line: str) -> list[str]:
        self.sock.sendall((line + "\n").encode())
        return self.read_until("ok")

    def send_line_error(self, line: str) -> list[str]:
        """Send a line that the bridge must reject and read the error reply."""
        self.sock.sendall((line + "\n").encode())
        return self.read_until("error", 5.0)

    def send_rt(self, data: bytes) -> None:
        self.sock.sendall(data)

    def read_until(self, needle: str, timeout: float = 15.0) -> list[str]:
        deadline = time.time() + timeout
        out: list[str] = []
        while time.time() < deadline:
            try:
                chunk = self.sock.recv(4096)
            except socket.timeout:
                continue
            if not chunk:
                break
            self.buf += chunk
            while b"\n" in self.buf:
                line, self.buf = self.buf.split(b"\n", 1)
                text = line.decode("ascii", "replace").strip()
                if not text:
                    continue
                out.append(text)
                if text.startswith(needle):
                    return out
        raise TimeoutError(f"no {needle!r} in {out}")

    def _drain(self) -> None:
        """Discard queued replies so a status read is never a stale report."""
        self.sock.settimeout(0.02)
        try:
            while self.sock.recv(4096):
                pass
        except (socket.timeout, OSError):
            pass
        finally:
            self.sock.settimeout(5)
            self.buf = b""

    def status(self) -> dict:
        self._drain()
        self.send_rt(b"?")
        deadline = time.time() + 3.0
        while time.time() < deadline:
            try:
                chunk = self.sock.recv(4096)
            except socket.timeout:
                continue
            if not chunk:
                break
            self.buf += chunk
            while b"\n" in self.buf:
                raw, self.buf = self.buf.split(b"\n", 1)
                line = raw.decode("ascii", "replace").strip()
                if line.startswith("<") and line.endswith(">"):
                    state = line[1:].split("|")[0]
                    m = MPOS_RE.search(line)
                    coords = [float(v) for v in m.groups()] if m else [0.0] * N_AXES
                    return {"state": state, "pos": coords}
        raise TimeoutError("no status report received")

    def wait_idle(self, timeout: float = 20.0) -> dict:
        deadline = time.time() + timeout
        st = self.status()
        while time.time() < deadline and st["state"] != "Idle":
            time.sleep(0.1)
            st = self.status()
        return st

    def close(self) -> None:
        self.sock.close()


def check(cond: bool, label: str, detail: str = "") -> None:
    if not cond:
        raise AssertionError(f"{label} FAILED {detail}")
    print(f"  ok   {label} {detail}".rstrip())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8890)
    ap.add_argument("--spu", type=float, default=80.0)
    ap.add_argument("--mock", action="store_true", help="spawn a mock bridge for the test")
    args = ap.parse_args()

    proc = None
    if args.mock:
        proc = subprocess.Popen(
            [sys.executable, str(HERE / "unoq_motion_bridge.py"), "--mock",
             "--port", str(args.port), "--steps-per-unit", str(args.spu)],
        )
        time.sleep(1.5)

    try:
        c = Grbl(args.host, args.port)
        print("banner   :", c.read_until("Grbl", 2.0))
        st = c.status()
        check(st["state"] == "Idle", "initial state Idle", str(st))
        c.send_line("$H")
        c.send_line("G90")

        # --- absolute move -------------------------------------------------
        c.send_line("G1 X10.000 F600")
        st = c.wait_idle()
        check(abs(st["pos"][0] - 10.0) < 0.05, "absolute move X=10", f"-> {st['pos'][0]:.3f}")

        # --- 7th axis move -------------------------------------------------
        c.send_line("G1 U5.000 F600")
        st = c.wait_idle()
        check(abs(st["pos"][6] - 5.0) < 0.05, "absolute move U=5", f"-> {st['pos'][6]:.3f}")

        # --- $$ settings ---------------------------------------------------
        settings = [ln for ln in c.send_line("$$") if ln.startswith("$")]
        keys = [ln.split("=")[0] for ln in settings]
        check(keys == [f"${100 + i}" for i in range(N_AXES)], "settings keys $100..$106", str(keys))
        check(all("+i" not in ln for ln in settings), "no bogus '+i' keys")
        check(all(abs(float(ln.split("=")[1]) - args.spu) < 1e-6 for ln in settings),
              "settings carry configured steps/unit", settings[0])

        # --- valve output (M42) and servo (M280) ---------------------------
        check(c.send_line("M42 P4 S255")[-1] == "ok", "M42 turns output 4 on")
        check(c.send_line("M42 P4 S0")[-1] == "ok", "M42 turns output 4 off")
        bad = c.send_line_error("M42 P99 S255")[-1]
        check(bad.startswith("error"), "M42 rejects an unknown output index", bad)
        check(c.send_line("M280 P0 S95")[-1] == "ok", "M280 sets the servo angle")

        # --- feed hold must resync the session position --------------------
        c.send_line("G91")
        c.send_line("G1 X50.000 F600")          # long move
        time.sleep(1.3)
        c.send_rt(b"!")
        c.read_until("ok", 5.0)
        st = c.status()
        held = st["pos"][0]
        check(st["state"] == "Hold", "feed hold reports Hold")
        check(10.0 < held < 60.0, "hold stopped short of target", f"held X={held:.3f}")

        c.send_rt(b"~")                       # resume -> Idle, position kept
        c.read_until("ok", 5.0)
        check(c.status()["state"] == "Idle", "resume clears Hold")

        c.send_line("G91")
        c.send_line("G1 X1.000 F600")           # relative move from the hold point
        st = c.wait_idle()
        check(abs(st["pos"][0] - (held + 1.0)) < 0.2,
              "relative move continues from held position",
              f"{held:.3f}+1 -> {st['pos'][0]:.3f}")

        # --- M410 must resync too ------------------------------------------
        c.send_line("G91")
        c.send_line("G1 Y20.000 F600")
        time.sleep(0.7)
        c.send_line("M410")
        st = c.wait_idle()
        stopped_y = st["pos"][1]
        check(st["state"] == "Idle", "M410 leaves the machine Idle")
        check(0.0 <= stopped_y < 20.0, "M410 stopped short", f"Y={stopped_y:.3f}")

        c.send_line("G91")
        c.send_line("G1 Y1.000 F600")
        st = c.wait_idle()
        check(abs(st["pos"][1] - (stopped_y + 1.0)) < 0.2,
              "relative move after M410 uses real position",
              f"{stopped_y:.3f}+1 -> {st['pos'][1]:.3f}")

        # --- back to origin, G90 absolute from real position ----------------
        c.send_line("G90")
        c.send_line("G1 X0.000 Y0.000 U0.000 F1200")
        st = c.wait_idle()
        check(abs(st["pos"][0]) < 0.1 and abs(st["pos"][1]) < 0.1 and abs(st["pos"][6]) < 0.1,
              "absolute return to origin", str([round(p, 3) for p in st["pos"]]))

        c.close()
        print("PASS")
        return 0
    finally:
        if proc:
            proc.terminate()
            proc.wait(timeout=5)


if __name__ == "__main__":
    raise SystemExit(main())
