#!/usr/bin/env bash
# Provision an Arduino UNO Q for the JANATICS 6-axis bearing-cell HMI.
#
# PC-side script (Git Bash on Windows), board attached by USB-C:
#
#   ./deploy/install-on-unoq.sh [/path/to/adb]
#
#   SERIAL=<serial>    pick one board when several are attached
#   HMI_ROOT=<dir>     HMI checkout (default: the folder above this repo)
#
# Uploads bridge + firmware + deploy + the HMI in one archive, installs the
# Python packages, checks the router socket group, compiles the Mega sketch,
# compiles/flashes the UNO Q sketch, installs the boot autostart and restarts
# both services on the new code.
set -euo pipefail

# --- tools and paths -------------------------------------------------------
if [ $# -ge 1 ]; then
  ADB="$(cygpath -u "$1" 2>/dev/null || printf '%s' "$1")"
else
  ADB="$(command -v adb 2>/dev/null || true)"
fi
ADB="${ADB:-$HOME/AppData/Local/Arduino15/packages/arduino/tools/adb/32.0.0/adb.exe}"
if [ ! -x "$ADB" ]; then
  echo "adb not found; pass its path: $0 /path/to/adb" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HMI_ROOT="${HMI_ROOT:-$ROOT/..}"
if [ ! -d "$HMI_ROOT/backend" ]; then
  echo "HMI not found at $HMI_ROOT (need backend/, recipes/, frontend/dist/); set HMI_ROOT=<dir>" >&2
  exit 1
fi

TARGET=/home/arduino/janatics
PAYLOAD=/tmp/janatics-payload.tgz
trap 'rm -f "$PAYLOAD"' EXIT

if [ -n "${SERIAL:-}" ]; then ADB_SEL=(-s "$SERIAL"); else ADB_SEL=(); fi

# `adb shell` takes remote POSIX paths, which Git Bash would mangle, so argument
# conversion is off for every call. Local paths are passed in Windows form.
adb_() { MSYS2_ARG_CONV_EXCL='*' "$ADB" "${ADB_SEL[@]}" "$@"; }

echo "== board check"
adb_ shell 'id; hostname; python3 -V'

echo "== upload project"
# One archive instead of several `adb push` directory trees: adb aborts with
# std::bad_alloc on trees with many small files, and this is far faster.
HMI_PARTS=(backend recipes frontend/dist)
if [ -d "$HMI_ROOT/bearing_vision" ]; then
  HMI_PARTS+=(bearing_vision)
fi
rm -f "$PAYLOAD"
tar -czf "$PAYLOAD" \
    --exclude='__pycache__' --exclude='*.pyc' --exclude='.pytest_cache' --exclude='*.log' \
    -C "$ROOT" bridge firmware deploy \
    -C "$HMI_ROOT" "${HMI_PARTS[@]}"
LOCAL_PAYLOAD="$PAYLOAD"
if command -v cygpath >/dev/null 2>&1; then
  LOCAL_PAYLOAD="$(cygpath -w "$PAYLOAD")"
fi
adb_ shell "mkdir -p $TARGET/logs"
adb_ push "$LOCAL_PAYLOAD" "$TARGET/payload.tgz"
adb_ shell "tar -xzf $TARGET/payload.tgz -C $TARGET && rm -f $TARGET/payload.tgz"

echo "== python packages (user site; this image has no venv)"
adb_ shell 'python3 -m pip install --user --break-system-packages -q \
    fastapi "uvicorn[standard]" pydantic PyYAML pyserial-asyncio arduino-router-bridge'

echo "== router socket group"
# /var/run/arduino-router.sock is root:arduino-router 0660, so the service user
# must be in that group or every RPC call fails with EACCES. usermod needs root,
# so this is the one manual step (then reboot):
#   sudo usermod -aG arduino-router arduino
adb_ shell 'id -nG | tr " " "\n" | grep -qx arduino-router \
    && echo "arduino is in arduino-router" \
    || echo "MISSING: run on the board: sudo usermod -aG arduino-router arduino  (then reboot)"'

echo "== compile sketches"
# Mega 2560 (drives the stepper drivers over USB serial). It needs the AVR core;
# the Mega itself is flashed separately with deploy/flash-mega.sh.
# mega6 includes Servo.h, so the Servo library must be installed too (a fresh
# board has only the UNO Q libraries). Best effort: it needs the library index.
adb_ shell 'arduino-cli core install arduino:avr >/dev/null 2>&1 || true; \
    arduino-cli lib install Servo >/dev/null 2>&1 || true; \
    arduino-cli compile --fqbn arduino:avr:mega /home/arduino/janatics/firmware/mega6'

# The upload runs ON the board over the internal SWD link; a network -p makes
# arduino-cli ask for the board login password.
# unoq6 2.1 needs the provide_safe API: upgrade an older library, install it
# when it is missing. The upgrade is best effort (needs the library index).
adb_ shell '(arduino-cli lib upgrade Arduino_RouterBridge \
      || arduino-cli lib install Arduino_RouterBridge) >/dev/null 2>&1 || true; \
    cd /home/arduino/janatics/firmware/unoq6 && \
    arduino-cli compile --fqbn arduino:zephyr:unoq . && \
    arduino-cli upload --fqbn arduino:zephyr:unoq .'

echo "== start.sh + boot autostart"
# install -m copies and sets the mode in one step. The old cron line is dropped
# first, so repeated runs stay idempotent; && keeps cron off a missing start.sh.
adb_ shell "install -m 0755 $TARGET/deploy/start-on-unoq.sh $TARGET/start.sh && \
    (crontab -l 2>/dev/null | grep -v 'janatics/start.sh'; \
      echo '@reboot /bin/bash $TARGET/start.sh >> $TARGET/logs/boot.log 2>&1') | crontab -"

echo "== restart on the new code"
# start.sh skips anything already listening, so --restart stops the running
# copies (guarded against stale PIDs) before starting the new code.
adb_ shell "/bin/bash $TARGET/start.sh --restart"

echo "== verify"
adb_ shell 'sleep 4; ss -ltn | grep -E ":(8000|8890)"; \
    curl -s -m 5 -o /dev/null -w "HMI http %{http_code}\n" http://127.0.0.1:8000/health'
