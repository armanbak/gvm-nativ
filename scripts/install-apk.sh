#!/usr/bin/env bash
# Install the release APK on a connected emulator or phone and launch it.
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/android-env.sh

APK="${1:-}"
if [[ -z "$APK" ]]; then
  for candidate in dist/wortschatz.apk android/app/build/outputs/apk/release/app-release.apk; do
    if [[ -f "$candidate" ]]; then
      APK="$candidate"
      break
    fi
  done
fi

if [[ -z "$APK" || ! -f "$APK" ]]; then
  echo "No APK found. Run 'npm run build:apk' first, or pass an APK path." >&2
  exit 1
fi

if ! adb get-state >/dev/null 2>&1; then
  echo "No Android device connected." >&2
  echo "Start the emulator with 'npm run emulator', or attach a phone with USB debugging." >&2
  exit 1
fi

echo "Installing $APK ..."
adb install -r "$APK"

echo "Launching Wortschatz ..."
adb shell monkey -p com.wortschatz.app -c android.intent.category.LAUNCHER 1 >/dev/null
echo "Done."
