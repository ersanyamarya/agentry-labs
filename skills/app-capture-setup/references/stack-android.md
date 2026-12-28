# Native Android and Android TV apps (Kotlin, Java, Compose)

Driver `maestro`, on `android-emulator` devices. [Maestro](https://maestro.dev) taps and presses keys in the built app, so no test code goes into it. The only code change is the demo data. Phones are never used.

Flutter apps also run on emulators: keep `driver: flutter` and read `references/stack-flutter.md`.

## Set up

1. Needed: Maestro 2 (`maestro --version`), `adb`, the Android SDK build tools (`ANDROID_HOME`), and `scrcpy` for videos. **Ask** before installing: `brew tap mobile-dev-inc/tap && brew install mobile-dev-inc/tap/maestro`, `brew install scrcpy`. Plain `brew install maestro` is a different program.
2. An emulator must already be running (`adb devices`; `adb -s <serial> emu avd name` says which AVD a serial is). **Ask** before creating or starting one. A TV app needs a TV-sized one.
3. Find the application ID, where data is saved, and every outside service (network, account, location, local network search).

## Demo build

A build type of its own, with its own app ID and a flag:

```kotlin
android {
    buildFeatures { buildConfig = true }
    buildTypes {
        create("demo") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".demo"
            buildConfigField("boolean", "DEMO", "true")
        }
    }
}
```

Add `buildConfigField("boolean", "DEMO", "false")` to `defaultConfig`, so the code compiles for the other types.

- **The demo build must not reach the network:** nothing blocks it here. Fake every integration, and make the HTTP client fail on any request a fake did not answer.
- **Made-up data** (`storage`): write it on every start, before anything reads it. Then `wipesAppData: true` is safe: before each screen and journey the tool clears the app's data, as `adb shell pm clear` does.
- **Mixed sources** (own settings plus network panels) need both: seed what is saved, fake what is fetched.
- **Values from the system** show too: online status, the installed app list, storage. Fix them in the demo build, or tell the user they are the emulator's own.
- **Hint and placeholder text** in empty fields is in the pictures. Seed the field, or check that the hint holds no real host or address.
- **The clock:** the tool pins the status bar to 9:41. If the app draws its own clock or greeting, fix it to 9:41 in the demo build.

## capture.yaml to start from

```yaml
version: 1
app: notes
driver: maestro
maestro:
  build: ./gradlew assembleDemo
  appFile: app/build/outputs/apk/demo/app-demo.apk
demo:
  method: fakes
  appId: com.example.notes.demo # must be the ID inside appFile
  wipesAppData: true
devices:
  phone: { kind: android-emulator }
screens:
  - name: home
    open: /
    steps:
      - waitFor: { text: Notes }
  - name: new-note
    open: /
    steps:
      - tap: { label: New note }
      - type: { into: { text: Title }, text: Groceries }
journeys:
  - name: tour
    steps:
      - open: /
      - waitFor: { text: Notes }
      - wait: 1000
      - tap: { label: New note }
      - wait: 1500
    outputs:
      - { profile: web-clip, device: phone, theme: light }
```

- Add `build/` and `dist/` to `.gitignore`.
- **Targets:** `text` and `label` (content description) match the whole string, case included. `id` is the resource ID without its package; a Compose `testTag` needs `testTagsAsResourceId = true`.
- **`emulator`** (the AVD name) is needed only when several emulators run.
- **One APK per file:** `appFile` is one app, so iOS and Android need a `capture.yaml` each.
- **Themes:** screens are taken in light and dark unless `themes` says otherwise. An app with one theme sets `themes: [dark]`, or the two pictures fail as identical.

## TV remote

No `tap` on a TV. Use `press`: `up`, `down`, `left`, `right`, `center`, `back`, `menu`, `play-pause`.

- **Start from a known focus.** Put a `waitFor` before the first press; presses sent while the app is still starting go astray.
- **Do not trust the focus order you read in the code or design notes.** Try it on the emulator first: `adb shell input keyevent KEYCODE_DPAD_LEFT`, then `adb exec-out screencap -p > look.png`.
- **End each path with a `waitFor`** on text only the wanted screen has, so that a press that lands elsewhere fails the run instead of saving the wrong picture.
- Do not press buttons that change the system (wireless debugging, settings toggles).
