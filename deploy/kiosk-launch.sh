#!/usr/bin/env bash
# Chromium Kiosk Launcher for Landscape 16:10 Industrial Tablet
# Usage: ./kiosk-launch.sh [UNO_Q_HOST:PORT]

set -euo pipefail

HMI_URL="${1:-http://127.0.0.1:8000}"

# Disable screen blanking on X11 if running desktop session
if command -v xset >/dev/null 2>&1 && [ -n "${DISPLAY:-}" ]; then
  xset s off || true
  xset -dpms || true
  xset s noblank || true
fi

exec chromium \
  --kiosk \
  --app="$HMI_URL" \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --disable-pinch \
  --overscroll-history-navigation=0 \
  --touch-events=enabled \
  --autoplay-policy=no-user-gesture-required \
  --check-for-update-interval=31536000
