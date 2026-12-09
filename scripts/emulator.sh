#!/usr/bin/env bash
# Boot the local Android emulator, creating its AVD on first use.
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/android-env.sh

AVD_NAME="${AVD_NAME:-wortschatz}"
SYSTEM_IMAGE="${SYSTEM_IMAGE:-system-images;android-37.0;google_apis;x86_64}"

# Keep system animations at 1x: host GPU rendering is fast enough, and
# disabled animations hide transitions (and trigger reduce-motion in apps).
# Captive-portal probes are off because they show a false "no internet".
tune_emulator() {
  if [[ "$(adb shell getprop ro.kernel.qemu 2>/dev/null | tr -d '\r')" != "1" ]]; then
    return 0
  fi
  adb shell settings put global window_animation_scale 1 >/dev/null 2>&1 || true
  adb shell settings put global transition_animation_scale 1 >/dev/null 2>&1 || true
  adb shell settings put global animator_duration_scale 1 >/dev/null 2>&1 || true
  adb shell settings put global captive_portal_mode 0 >/dev/null 2>&1 || true
  adb shell settings put global captive_portal_detection_enabled 0 >/dev/null 2>&1 || true
}

if adb devices | awk 'NR > 1 && $2 == "device" { found = 1 } END { exit !found }'; then
  echo "A device is already connected:"
  adb devices
  tune_emulator
  exit 0
fi

if ! command -v emulator >/dev/null 2>&1; then
  echo "The Android emulator is not installed." >&2
  echo "Install it with: sdkmanager --install emulator '$SYSTEM_IMAGE'" >&2
  exit 1
fi

if ! avdmanager list avd -c 2>/dev/null | grep -qx "$AVD_NAME"; then
  echo "Creating AVD '$AVD_NAME' ..."
  echo no | avdmanager create avd --name "$AVD_NAME" --package "$SYSTEM_IMAGE" --device pixel_7
fi

# The AVD hardware profile is created with conservative defaults; raise it to
# values that suit this machine.
configure_avd() {
  local cfg="$HOME/.android/avd/$AVD_NAME.avd/config.ini"
  [[ -f "$cfg" ]] || return 0
  set_kv() {
    local key="$1" value="$2"
    if grep -q "^$key=" "$cfg"; then
      sed -i "s|^$key=.*|$key=$value|" "$cfg"
    else
      printf '%s=%s\n' "$key" "$value" >>"$cfg"
    fi
  }
  set_kv hw.gpu.enabled yes
  set_kv hw.gpu.mode host
  set_kv hw.cpu.ncore 8
  set_kv hw.ramSize 6144
  set_kv hw.keyboard yes
  set_kv showDeviceFrame no
}
configure_avd

LOG_FILE="${TMPDIR:-/tmp}/wortschatz-emulator.log"
echo "Booting AVD '$AVD_NAME' (log: $LOG_FILE) ..."
# The GPU compatibility check rejects this NVIDIA/Wayland setup even though
# host rendering works, so skip it; "host" is several times faster than the
# llvmpipe fallback. Full network speed keeps DNS and downloads responsive.
export ANDROID_EMU_SKIP_GPU_CHECKS=1
nohup emulator -avd "$AVD_NAME" \
  -gpu host \
  -no-boot-anim \
  -netdelay none \
  -netspeed full \
  >"$LOG_FILE" 2>&1 &
disown || true

adb wait-for-device
printf "Waiting for Android to finish booting"
for _ in $(seq 1 180); do
  if [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == "1" ]]; then
    echo
    tune_emulator
    echo "Emulator is ready."
    exit 0
  fi
  printf "."
  sleep 2
done

echo
echo "Emulator did not finish booting; see $LOG_FILE" >&2
exit 1
