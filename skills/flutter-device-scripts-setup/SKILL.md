---
name: flutter-device-scripts-setup
author: Sanyam Arya
description: Build, install and launch a Flutter app on every connected Android phone, iPhone and this Mac, as a debug build (run-all) or a release build for unplugged testing (build-release), using the gentlemans-stack flutter-run-all and flutter-build-release scripts. Use when the user asks to "run on all my phones", "set up run_all", "build release on all devices", "one command to install on all devices", or wants the debug/release install loop in a Flutter repo.
argument-hint: "[app] [--dry-run]"
---

# Flutter device scripts

The only implementation is the stack's `run-all` and `build-release` scripts. This skill only runs them and checks the result; it generates no shell files.

1. **Find the scripts**
   - Run from the repo root. Apps live under `apps/<app>`; without `[app]` the scripts use `defaultApp` from `gentlemans-stack.config.json`.
   - A project made from the stack has them as commands of its `@gentlemans-stack/scripts` package: `pnpm exec stack-scripts flutter-run-all` and `flutter-build-release`. The stack repo itself has `node scripts/flutter/run-all.mjs` and `build-release.mjs`. With neither, say so and stop; do not recreate the logic.

2. **Check what they will touch**
   - Run `pnpm exec stack-scripts flutter-run-all <app> --dry-run` (or `flutter-build-release`; in the stack repo, the `node` form). It prints every command and the ids it read from the app: Android `applicationId` (plus a debug `applicationIdSuffix`) and launch activity, iOS bundle id, macOS product name. A device list that is empty gets a placeholder so the plan still prints.
   - Show the user the ids. A missing platform means its folder or id could not be read (computed `applicationId`, flavors, custom Xcode configs); read the file named in `docs/flutter-targets.md` and fix the app, not the script.
   - `adb devices` and `xcrun devicectl list devices` show which real devices will be used.

3. **Run**
   - Running installs on real hardware and opens the app on this Mac, so ask first. On approval run the script without `--dry-run` and report the result per device. Through Nx: `pnpm nx run <app>:run-all` and `:build-release`.

4. **Caveats**
   - iOS debug keeps `flutter run` alive in the background (pid and log under `dist/<app>/run/`); stop it with `kill $(cat dist/<app>/run/<udid>.pid)`. Release builds install and launch directly, so unplug afterwards.
   - macOS launches with `open`, never `flutter run` (camera and microphone permission would be denied). Release installs to the user's Applications folder, replacing the old copy.
   - Only iPhones with a connected tunnel are used. Android release signs with the debug key unless the app configures signing.
