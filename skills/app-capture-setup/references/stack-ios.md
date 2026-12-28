# Native iOS apps (SwiftUI, UIKit, React Native)

Driver `maestro`, on `ios-simulator` devices. [Maestro](https://maestro.dev) taps and types in the built app, so no test code goes into it. The only code change is the demo data. Physical iPhones are not supported.

## Set up

1. Maestro 2 and Xcode are needed (`maestro --version`). **Ask** before installing: `brew tap mobile-dev-inc/tap && brew install mobile-dev-inc/tap/maestro`. Plain `brew install maestro` is a different program.
2. Find the scheme, the bundle ID, where data is saved, and every outside service (network, account, location, camera).
3. Make a **demo build**: a build configuration or setting that sets a compile condition and its own app ID.
4. Give the elements the journeys use an `accessibilityIdentifier`, when their visible text is not unique.

## Demo build

In Xcode: duplicate the Debug configuration as `Demo`, set `SWIFT_ACTIVE_COMPILATION_CONDITIONS = DEMO` and a bundle ID ending in `.demo`. With XcodeGen:

```yaml
configs: { Debug: debug, Demo: debug, Release: release }
targets:
  Notes:
    settings:
      configs:
        Demo:
          PRODUCT_BUNDLE_IDENTIFIER: com.example.notes.demo
          SWIFT_ACTIVE_COMPILATION_CONDITIONS: DEMO
```

```swift
#if DEMO
func makeWeatherService() -> any WeatherService { FakeWeatherService() }
#else
func makeWeatherService() -> any WeatherService { WebWeatherService() }
#endif
```

- **The demo build must not reach the network:** nothing blocks it here. Put every outside call, a plain `URLSession` one too, behind the fake.
- **Made-up data** (`storage`): write it where the app reads it, before the first view does:

```swift
@main struct NotesApp: App {
	init() {
		#if DEMO
		let notes = [Note(title: "Groceries"), Note(title: "Trip plan")]
		UserDefaults.standard.set(try? JSONEncoder().encode(notes), forKey: "notes") // the app's own key and type
		#endif
	}
	var body: some Scene { WindowGroup { ContentView() } }
}
```
- A compile condition in a Swift package needs its own flag there; check that the fake is really in the build.
- `wipesAppData: true` clears the app's data before each screen and journey. That is safe only because of the separate ID.

## capture.yaml to start from

```yaml
version: 1
app: notes
driver: maestro
maestro:
  build: xcodebuild -project Notes.xcodeproj -scheme Notes -configuration Demo -destination 'generic/platform=iOS Simulator' -derivedDataPath build -quiet build
  appFile: build/Build/Products/Demo-iphonesimulator/Notes.app
demo:
  method: fakes
  appId: com.example.notes.demo # must be the ID inside appFile
  wipesAppData: true
devices:
  iphone: { kind: ios-simulator }
screens:
  - name: home
    open: /
    steps:
      - waitFor: { id: note-list }
  - name: new-note
    open: /
    steps:
      - tap: { id: add }
      - type: { into: { id: title }, text: Groceries }
journeys:
  - name: preview
    steps:
      - open: /
      - waitFor: { id: note-list }
      - wait: 1000
      - tap: { id: add }
      - type: { into: { id: title }, text: Groceries }
      - wait: 1000
    outputs:
      - { profile: app-store-iphone, device: iphone, theme: light }
```

- Add `build/` to `.gitignore` too.
- **Themes:** screens are taken in light and dark unless `themes` says otherwise. A video has the theme of its `outputs` entry.
- **Tab bar items** do not take an `accessibilityIdentifier`: tap them by `text`.
- **Targets:** `id` is the accessibility identifier. `text` and `label` match the whole string, case included. Two matches need `nth`.
- **Keys:** only `enter` and `backspace`. Use `tap` for everything else.
- **`open`** is `/` (start the app fresh) or a link with a scheme that the app handles. An unknown scheme fails; iOS may ask before opening a link.
- **Clip length:** Maestro adds about a second to each step, so the clip is longer than the waits add up to. An App Store preview must be 15 to 30 s: run once, then change the waits.
- **Time:** each screen and journey is a Maestro run of 15 to 40 s, for every theme and device. Say so before a long list.

## React Native

The same driver. **Not tested on a real React Native app yet**: tell the user that.

- `testID` is the `id`.
- There is no compile condition in JavaScript. Set `DEMO=true` in `demo.env` and have the build read it (for example `EXPO_PUBLIC_DEMO` or a Babel inline variable), and give the demo build its own bundle ID.
- Build a release-like configuration, so the app does not need Metro and shows no developer overlay.
