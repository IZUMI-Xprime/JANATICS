#!/usr/bin/env bash
# Deploy JANATICS HMI + 7-axis bridge + unoq6 sketch into Arduino App Lab
# (/home/arduino/ArduinoApps/janatics) on an attached Arduino UNO Q via adb.
set -euo pipefail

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
  echo "HMI not found at $HMI_ROOT (need backend/, recipes/, frontend/dist/)" >&2
  exit 1
fi

TARGET=/home/arduino/ArduinoApps/janatics
PAYLOAD=/tmp/janatics-applab.tgz
trap 'rm -f "$PAYLOAD"' EXIT

if [ -n "${SERIAL:-}" ]; then ADB_SEL=(-s "$SERIAL"); else ADB_SEL=(); fi
adb_() { MSYS2_ARG_CONV_EXCL='*' "$ADB" "${ADB_SEL[@]}" "$@"; }

echo "== upload into $TARGET"
HMI_PARTS=(backend recipes frontend/dist)
if [ -d "$HMI_ROOT/bearing_vision" ]; then
  HMI_PARTS+=(bearing_vision)
fi
rm -f "$PAYLOAD"
tar -czf "$PAYLOAD" \
    --exclude='__pycache__' --exclude='*.pyc' --exclude='.pytest_cache' --exclude='*.log' \
    --exclude='backend/tests' --exclude='backend/data' --exclude='backend/config/backups' \
    -C "$ROOT/applab" app.yaml python \
    -C "$ROOT" bridge firmware \
    -C "$HMI_ROOT" "${HMI_PARTS[@]}"
LOCAL_PAYLOAD="$PAYLOAD"
if command -v cygpath >/dev/null 2>&1; then
  LOCAL_PAYLOAD="$(cygpath -w "$PAYLOAD")"
fi

adb_ shell "arduino-app-cli app stop user:janatics >/dev/null 2>&1 || true; \
    pkill -f '[u]noq_motion_bridge.py' >/dev/null 2>&1 || true; \
    pkill -f '[u]vicorn backend.main:app' >/dev/null 2>&1 || true; \
    (crontab -l 2>/dev/null | grep -v 'janatics/start.sh' | crontab -) || true; \
    mkdir -p $TARGET/sketch $TARGET/logs"
adb_ push "$LOCAL_PAYLOAD" "$TARGET/payload.tgz"
adb_ shell "tar -xzf $TARGET/payload.tgz -C $TARGET && rm -f $TARGET/payload.tgz && \
    cp $TARGET/firmware/unoq6/unoq6.ino $TARGET/sketch/sketch.ino"

echo "== set default and start App Lab app"
adb_ shell "arduino-app-cli properties set default user:janatics && \
    arduino-app-cli app start user:janatics"

echo "== verify"
adb_ shell 'sleep 3; arduino-app-cli app ps; ss -ltn | grep -E ":8000"; \
    curl -s -m 5 http://127.0.0.1:8000/health; echo ""'
