#!/usr/bin/env bash
# Start Metro for Expo Go over a USB-connected phone.
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/android-env.sh

adb reverse tcp:8081 tcp:8081
exec npx expo start --go --localhost "$@"
