# Welcome to your Expo app 👋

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
phone reaches Metro through the cable and no incoming firewall rule is needed. If
`adb` is not on your `PATH`, use the full path to the Android SDK's
`platform-tools/adb` in the first command, then run `npx expo start --go --localhost`.

The app keeps its SQLite database inside its own storage, so profiles survive app restarts
and reloads. To see the first-run profile screen again, open **Settings → Account**, sign out,
then delete the profiles there.

### Native development build

Use this only when you need native code changes (config plugins, a new native module):

```bash
npx expo run:android
```

That path requires JDK 17 and the Android SDK, with `ANDROID_HOME` pointing at the SDK.
If those are missing, Expo Go above is the easy option.

### Build an installable APK

To create a release APK locally:

```bash
npm run build:apk
```

The script uses `JAVA_HOME` and `ANDROID_HOME` when they are set, and falls back to
`~/.local/jdk/17` and `~/Android/Sdk`. For a smaller phone-only build:

```bash
npm run build:apk -- -PreactNativeArchitectures=arm64-v8a
```

The APK is written to `android/app/build/outputs/apk/release/app-release.apk` and the
script prints the full path when it finishes. Install it with
`adb install -r <path>`. It is signed with the debug keystore, so it is meant for testing
and sideloading, not for publishing.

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
