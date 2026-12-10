#!/usr/bin/env bash
# Start the JANATICS HMI + the 7-axis GRBL bridge on the UNO Q.
# Installed at /home/arduino/janatics/start.sh and run at boot from cron
# (@reboot). Safe to re-run: it never starts a second copy.
#
#   start.sh             start whatever is not running
#   start.sh --restart   stop both, then start them on the current code
#
# Services are detected by listening port, not by process name. A PID file is
# only trusted while that process still runs a command from this tree, so a
# stale file after a reboot cannot make us kill an unrelated process with a
# reused PID.
set -u

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"                     # both services then share this cwd (see kill_pidfile)
LOG="$ROOT/logs"
mkdir -p "$LOG"

export PATH="$HOME/.local/bin:$PATH"
export PYTHONUNBUFFERED=1
export MODE="${MODE:-real}"

listening() { ss -ltn 2>/dev/null | grep -qF -- "$1"; }

kill_pidfile() {
  [ -f "$1" ] || return 0
  local pid
  pid="$(cat "$1" 2>/dev/null || true)"
  rm -f "$1"
  [ -n "$pid" ] || return 0
  # Trust the pid only while its command line names this tree. The cwd is not
  # used: a service started over adb keeps the adb cwd, and a reused pid from
  # another program cannot carry our path in its argv.
  tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | grep -qF -- "$ROOT" || return 0
  kill "$pid" 2>/dev/null || return 0
  for _ in 1 2 3; do
    kill -0 "$pid" 2>/dev/null || return 0
    sleep 1
  done
  kill -9 "$pid" 2>/dev/null || true
}

if [ "${1:-}" = "--restart" ]; then
  kill_pidfile "$LOG/bridge.pid"
  kill_pidfile "$LOG/hmi.pid"
fi

# --- 7-axis stepper bridge (GRBL over TCP -> Mega serial / UNO Q MCU) ------
if listening ":8890"; then
  echo "bridge already running"
else
  kill_pidfile "$LOG/bridge.pid"
  nohup python3 "$ROOT/bridge/unoq_motion_bridge.py" \
      --host 127.0.0.1 --port 8890 \
      --mcu "${MCU:-auto}" \
      --serial "${MEGA_SERIAL:-auto}" \
      --baud "${MEGA_BAUD:-115200}" \
      --steps-per-unit "${STEPS_PER_UNIT:-80,80,80,80,80,80,80}" \
      >>"$LOG/bridge.log" 2>&1 &
  echo $! >"$LOG/bridge.pid"
  echo "bridge started pid=$!"
fi

sleep 1

# --- HMI backend (serves the built React HMI + WebSocket) -----------------
if listening ":8000"; then
  echo "hmi already running"
else
  kill_pidfile "$LOG/hmi.pid"
  nohup python3 -m uvicorn backend.main:app --host 0.0.0.0 --port 8000 \
      >>"$LOG/hmi.log" 2>&1 &
  echo $! >"$LOG/hmi.pid"
  echo "hmi started pid=$!"
fi
