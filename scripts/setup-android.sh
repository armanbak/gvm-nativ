#!/usr/bin/env bash
# Install the user-local Android toolchain this project needs:
#   JDK 17, Android SDK 37, build-tools, NDK, CMake, emulator and a system image.
# Everything goes under $HOME, so no sudo is required. Safe to re-run.
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/android-env.sh
ROOT="$(pwd)"

JDK_VERSION="17"
CMDLINE_TOOLS_BUILD="14742923"
SDK_PACKAGES=(
  "platform-tools"
  "emulator"
  "platforms;android-37.0"
  "build-tools;37.0.0"
  "ndk;27.1.12297006"
  "cmake;3.22.1"
  "system-images;android-37.0;google_apis;x86_64"
)
AVD_NAME="${AVD_NAME:-wortschatz}"
SYSTEM_IMAGE="system-images;android-37.0;google_apis;x86_64"
WORKDIR="${TMPDIR:-/tmp}/android-setup"

# dl.google.com sometimes 404s on this network while Google's CDN mirror keeps
# working. sdkmanager talks to the mirror through SDK_TEST_BASE_URL.
SDK_MIRROR="${SDK_MIRROR:-https://redirector.gvt1.com/edgedl/android/repository/}"
if ! curl -sfI --max-time 15 'https://dl.google.com/android/repository/repository2-3.xml' >/dev/null; then
  export SDK_TEST_BASE_URL="$SDK_MIRROR"
  echo "dl.google.com is unreachable; using mirror $SDK_MIRROR"
fi

mkdir -p "$WORKDIR"

if [[ ! -x "$JAVA_HOME/bin/java" ]]; then
  echo "Installing Temurin JDK $JDK_VERSION ..."
  mkdir -p "$HOME/.local/jdk"
  curl -fL --retry 3 -o "$WORKDIR/jdk.tar.gz" \
    "https://api.adoptium.net/v3/binary/latest/$JDK_VERSION/ga/linux/x64/jdk/hotspot/normal/eclipse?project=jdk"
  rm -rf "$HOME/.local/jdk/$JDK_VERSION"
  mkdir -p "$HOME/.local/jdk/$JDK_VERSION"
  tar -xzf "$WORKDIR/jdk.tar.gz" -C "$HOME/.local/jdk/$JDK_VERSION" --strip-components=1
else
  echo "JDK already installed: $("$JAVA_HOME/bin/java" -version 2>&1 | head -1)"
fi

if [[ ! -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]]; then
  echo "Installing Android command-line tools ..."
  curl -fL --retry 3 -o "$WORKDIR/cmdline-tools.zip" \
    "https://redirector.gvt1.com/edgedl/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_BUILD}_latest.zip"
  rm -rf "$WORKDIR/cmdline-tools"
  mkdir -p "$WORKDIR/cmdline-tools" "$ANDROID_HOME/cmdline-tools"
  unzip -q "$WORKDIR/cmdline-tools.zip" -d "$WORKDIR/cmdline-tools"
  rm -rf "$ANDROID_HOME/cmdline-tools/latest"
  mv "$WORKDIR/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
else
  echo "Command-line tools already installed."
fi

# shellcheck source=/dev/null
source scripts/android-env.sh

yes | sdkmanager --licenses >/dev/null
sdkmanager --install "${SDK_PACKAGES[@]}"

# The AAR for React Native's debug variant is ~275 MB; Maven Central throttles
# and drops it on this network. Resolve artifacts from a local repository first
# (populated by hand when a download fails this way).
mkdir -p "$HOME/.local/maven-local" "$HOME/.gradle/init.d"
ln -sf "$ROOT/scripts/init.gradle" "$HOME/.gradle/init.d/wortschatz-local-maven.gradle"

if ! avdmanager list avd -c | grep -qx "$AVD_NAME"; then
  echo "Creating AVD '$AVD_NAME' ..."
  echo no | avdmanager create avd --name "$AVD_NAME" --package "$SYSTEM_IMAGE" --device pixel_7
else
  echo "AVD '$AVD_NAME' already exists."
fi

echo
echo "Android toolchain is ready. Next:"
echo "  npm run emulator   # boot the AVD"
echo "  npm run android    # build and install the development app"
echo "  npm run build:apk  # build dist/wortschatz.apk"
