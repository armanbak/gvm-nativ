#!/usr/bin/env bash
# Build a release APK and print where it landed.
# Extra arguments are forwarded to Gradle, e.g. -PreactNativeArchitectures=arm64-v8a.
set -euo pipefail

cd "$(dirname "$0")/../android"

export JAVA_HOME="${JAVA_HOME:-$HOME/.local/jdk/17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

./gradlew assembleRelease "$@"

echo "APK: $(pwd)/app/build/outputs/apk/release/app-release.apk"
