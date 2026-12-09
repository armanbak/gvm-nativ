#!/usr/bin/env bash
# Build and install the native development build on an emulator or connected phone.
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/android-env.sh

exec npx expo run:android "$@"
