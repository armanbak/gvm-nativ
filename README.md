# Wortschatz

A local-first German vocabulary app built with Expo (SDK 58) and React Native.

## Quick start (this machine)

Everything needed to build Android is already installed under your home directory:
JDK 17 at `~/.local/jdk/17` and the Android SDK at `~/Android/Sdk`. No sudo is needed.
Run `source scripts/android-env.sh` in a shell to use `java`, `adb`, `emulator` and
`sdkmanager` directly.

| What you want | Command |
| --- | --- |
| Install the Android toolchain on a new machine | `npm run setup:android` |
| Start Metro for a development build | `npm start` |
| Run on the local Android emulator | `npm run emulator`, then `npm run android` |
| Build a release APK | `npm run build:apk` (writes `dist/wortschatz.apk`) |
| Install that APK on an emulator or phone | `npm run install:apk` |
| Test on a phone with Expo Go | `npm run start:go` |
| Test on a phone over USB | `npm run start:usb` |

The first `npm run setup:android` downloads about 3 GB and is only needed on a
fresh machine; everything is installed under your home directory. The first
`npm run emulator` creates the `wortschatz` AVD automatically. The first
`npm run android` compiles the native development build, so it takes a few minutes;
later runs are incremental.

Maven Central is heavily throttled on this network; the 275 MB React Native
debug AAR cannot finish downloading through Gradle. `scripts/init.gradle` is
linked into `~/.gradle/init.d/` and resolves artifacts from `~/.local/maven-local`
first. If a Gradle build ever fails with "Remote host terminated the handshake",
the missing artifact belongs there.

## Run on the local emulator

```bash
npm run emulator   # boot the AVD and wait until Android is ready
npm run android    # build, install and start the development app
```

The AVD is tuned for speed: hardware GPU rendering (`-gpu host`), 8 CPU
cores and 6 GB RAM. System animations stay at 1x — host rendering is smooth
enough, and turning them off makes transitions snap and apps switch to their
reduced-motion mode. The guest shares the host's connection through NAT, so
it is online as soon as the host is.

For a release build instead:

```bash
npm run build:apk
npm run install:apk
```

## Test on your Android phone

The quickest path needs no Android SDK, Java or USB cable:

1. Install **Expo Go** from the Play Store on the phone.
2. Run `npm run start:go` on the computer.
3. Scan the QR code with Expo Go (Android asks for camera permission the first time).

The phone and computer normally need to be on the same Wi-Fi. If they are not, run
`npm run start:tunnel` instead and scan the tunnel QR code.

If Expo Go cannot connect even on the same Wi-Fi, a firewall is probably dropping
Metro's port (8081). On a machine running ufw:

```bash
sudo ufw allow 8081/tcp
```

To limit access to your local network instead, replace the rule with
`sudo ufw allow from 192.168.0.0/16 to any port 8081 proto tcp` (adjust the subnet
to match your network). Remember to delete the rule with
`sudo ufw delete allow 8081/tcp` when you are done.

### No Wi-Fi or firewall access? Use USB

With USB debugging enabled and the phone connected:

```bash
npm run start:usb
```

That runs `adb reverse tcp:8081 tcp:8081` and starts Expo in localhost mode, so the
phone reaches Metro through the cable and no incoming firewall rule is needed. The
helper script adds the SDK's `platform-tools` to `PATH` for you.

The app keeps its SQLite database inside its own storage, so profiles survive app restarts
and reloads. To see the first-run profile screen again, open **Settings → Account**, sign out,
then delete the profiles there.

### Native development build

Use this only when you need native code changes (config plugins, a new native module):

```bash
npm run android
```

The wrapper points `JAVA_HOME` and `ANDROID_HOME` at the local toolchain, so it works
from any shell. You need a booted emulator or a connected phone (Expo Go cannot load
custom native code).

### Build an installable APK

To create a release APK locally:

```bash
npm run build:apk
```

The script uses `JAVA_HOME` and `ANDROID_HOME` when they are set, and falls back to
`~/.local/jdk/17` and `~/Android/Sdk`. It builds a universal APK (all Android ABIs) and
copies it to `dist/wortschatz.apk`, so that is the file to share. For a smaller
phone-only build:

```bash
npm run build:apk -- -PreactNativeArchitectures=arm64-v8a
```

Install the result on a booted emulator or connected phone with:

```bash
npm run install:apk
```

The script also leaves the original at `android/app/build/outputs/apk/release/app-release.apk`.
The APK is signed with the debug keystore, so it is meant for testing and sideloading,
not for publishing.

For a properly signed, shareable APK, use EAS with a `preview` profile in `eas.json`:

```json
{
  "build": {
    "preview": {
      "distribution": "internal",
      "android": { "buildType": "apk" }
    }
  }
}
```

```bash
npx eas-cli@latest build -p android --profile preview
```

### Focus lock

The strict focus lock is Android-only and needs the installed APK; Expo Go cannot run
the accessibility service. After installing:

1. Open the **Focus** tab in the bottom bar. If you hid it, restore it in
   **Settings → Navigation**.
2. Turn on **Wortschatz Focus Lock** in Android's accessibility settings.
3. On Android 13+, if the toggle is blocked for a sideloaded app, open the app's
   **App info**, tap the ⋮ menu and choose **Allow restricted settings**, then try again.

The timer and the allowed-app list are frozen when the lock starts. Release builds have
no early-exit control: the lock ends only when its timer does. Settings, app stores,
installers and launchers are excluded from the picker and blocked while the lock runs.
Emergency calls, the keyboard and essential system UI remain available. The blocker is
an accessibility overlay, so Home, Recents and “clear all” cannot dismiss it, and the
lock is restored after a reboot. Consecutive sessions work without toggling the
accessibility service again.

**Schedules** live on the same Focus tab. A schedule has a start and end time (an end at
or before the start runs overnight), repeats every day or on selected weekdays, and can
start a strict lock automatically. Scheduled locks only start while the accessibility
service is enabled; otherwise that window is skipped and the next occurrence is armed.
The schedule editor also lets you pick the apps allowed during that window.

### Offline downloads

YouTube publishes resolutions above 360p as separate picture and sound tracks. The app
downloads both and merges them on the phone, so the quality picker can offer the full
range. H.264 + AAC qualities are saved as MP4; VP9 + Opus qualities are saved as WebM on
Android 10 and newer. Merging uses Android's own `MediaExtractor`/`MediaMuxer`, so no
ffmpeg build or extra download is involved.

## Verification

```bash
npx tsc --noEmit     # typecheck
npm run lint         # lint
npx expo-doctor      # dependency and config checks
```

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **example** directory and create a blank **src/app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
