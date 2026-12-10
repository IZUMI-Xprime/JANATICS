#!/usr/bin/env bash
# Compile and flash firmware/mega6 to the Arduino Mega 2560 that is wired to the
# seven stepper drivers and plugged into the UNO Q's USB port.
#
#   /bin/bash /home/arduino/janatics/deploy/flash-mega.sh [PORT]
#
# PORT defaults to the first USB serial device (auto-detect). The AVR core is
# installed by install-on-unoq.sh; if it is missing run once:
#   arduino-cli core install arduino:avr
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${1:-auto}"

if [ "$PORT" = "auto" ]; then
  PORT=$(ls /dev/serial/by-id/*Arduino*Mega* /dev/serial/by-id/*Arduino* 2>/dev/null | head -1 || true)
  [ -n "${PORT:-}" ] || PORT=$(ls /dev/ttyACM* /dev/ttyUSB* 2>/dev/null | head -1 || true)
fi

if [ -z "${PORT:-}" ]; then
  echo "No Arduino Mega found on USB (looked for /dev/serial/by-id/*Arduino*, /dev/ttyACM*, /dev/ttyUSB*)." >&2
  echo "Check the cable and that the Mega is powered." >&2
  exit 1
fi

echo "Flashing $ROOT/firmware/mega6  ->  $PORT  (arduino:avr:mega)"
cd "$ROOT/firmware/mega6"
arduino-cli compile --fqbn arduino:avr:mega .
arduino-cli upload --fqbn arduino:avr:mega -p "$PORT" .
echo "Done. Restart the services so the bridge picks the Mega up:"
echo "  /bin/bash $ROOT/start.sh --restart"
