#!/usr/bin/env bash
# Build a release APK and copy it to dist/wortschatz.apk.
# Extra arguments are forwarded to Gradle, e.g. -PreactNativeArchitectures=arm64-v8a.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
source scripts/android-env.sh

cd android
./gradlew assembleRelease "$@"

APK="app/build/outputs/apk/release/app-release.apk"
mkdir -p "$ROOT/dist"
cp -f "$APK" "$ROOT/dist/wortschatz.apk"

echo "APK: $ROOT/dist/wortschatz.apk ($(du -h "$ROOT/dist/wortschatz.apk" | cut -f1))"
