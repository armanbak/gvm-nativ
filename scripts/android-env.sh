#!/usr/bin/env bash
# Shared Android toolchain environment for this machine.
# Source from other scripts: source "$(dirname "$0")/android-env.sh"
#
# The toolchain lives under the user's home directory, so no sudo is needed.

export JAVA_HOME="${JAVA_HOME:-$HOME/.local/jdk/17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
# Keep AVDs in the classic location so avdmanager and the emulator agree.
# (avdmanager follows XDG_CONFIG_HOME otherwise and puts them in ~/.config/.android.)
export ANDROID_USER_HOME="${ANDROID_USER_HOME:-$HOME/.android}"

dirs=(
  "$JAVA_HOME/bin"
  "$ANDROID_HOME/platform-tools"
  "$ANDROID_HOME/emulator"
  "$ANDROID_HOME/cmdline-tools/latest/bin"
)

if [[ -d "$ANDROID_HOME/build-tools" ]]; then
  latest_build_tools="$(ls -1 "$ANDROID_HOME/build-tools" 2>/dev/null | sort -V | tail -1)"
  [[ -n "$latest_build_tools" ]] && dirs+=("$ANDROID_HOME/build-tools/$latest_build_tools")
fi

for dir in "${dirs[@]}"; do
  case ":$PATH:" in
    *":$dir:"*) ;;
    *) PATH="$dir:$PATH" ;;
  esac
done
export PATH
