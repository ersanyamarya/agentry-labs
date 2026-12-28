# Native macOS apps (`driver: harness`)

A test in the app's own test target draws the real SwiftUI or AppKit views with fakes and takes its own pictures. It needs no Screen Recording permission, for pictures or for video. Its windows show briefly on screen; say so before the first run. Video needs a Retina display (scale 2).

## What to write

1. Copy `CaptureHarness.swift` from the package's `harnesses/swift/` into the test target. Never edit it.
2. Add one app file beside it: a `@MainActor` class conforming to `CaptureDemo`, and the test that starts it:

```swift
@MainActor
@Suite(.enabled(if: ProcessInfo.processInfo.environment["CAPTURE_PLAN_FILE"] != nil))
struct CaptureHarnessTests {
    @Test func capture() async {
        await CaptureHarness.run(MyDemo())
    }
}
```

| `CaptureDemo` member | Does |
|---|---|
| `window(name, size:, stateDirectory:)` | Builds the named view in a new window and returns it; `nil` for a name it does not have. Keep saved data under `stateDirectory`. |
| `didShow(name, window:)` | Optional. Work that needs the window on screen, such as choosing a tab of a `TabView` (find the `NSTabView` among the subviews). |
| `actions`, `perform(action)` | Optional. The `do` steps: change the view's model, as the app itself would. |

Use `CaptureWindow` for windows that should look focused.

## `capture.yaml`

```yaml
version: 1
app: my-app
driver: harness
harness:
  command: swift
  args: [test, --filter, CaptureHarness]
  steps: [open, wait, do]
demo:
  method: fakes
  wipesAppData: false
themes: [light, dark]
devices:
  window:          # no size: each window keeps its own
    kind: mac-window
  stage:           # 1920x1080 at 2x, for video
    kind: mac-window
    size: [960, 540]
screens:
  - { name: settings, open: settings, devices: [window] }
journeys:
  - name: tour
    steps:
      - open: home          # a name your CaptureDemo knows, not a device
      - wait: 3000
      - do: start
      - wait: 13000
    outputs:
      - { profile: app-store-mac, device: stage, theme: light }
```

## Fakes and data

- Put a fake behind every seam that reaches outside: permissions, hotkeys, microphone, speech, network, updates. A fake that must never be called can `fatalError`.
- `UserDefaults.standard.register(defaults:)` sets settings for this process only; `set` would change the user's real ones. Check that nothing writes to the real Keychain, Application Support or pasteboard.
- A view that builds its own Keychain, network or file access has no seam. Leave it out, or **ask** before adding one to the app.
- Dates come from `Date()`, so that nothing in a picture looks old or lies in the future.

## Windows and video

- A journey's frames must all be one size. Give `stage` a window of exactly the device's size: borderless, no shadow, the real view inside on a plain background. A hosting view resizes its window to fit its content unless you set `sizingOptions = []` or give the view a fixed `.frame` of the device's size. A settings window is too small for 1920x1080.
- `open` inside a journey may switch views only if the new window has the same size.
- Animations run on the real clock. After a `do`, add a `wait` long enough to see the change.
- A screen for one theme only (an overlay that is always dark) sets `themes: [dark]`.
- An App Store preview (`app-store-mac`) must be 15 to 30 s.

## What it cannot do

- Only `open`, `wait` and `do`: no `tap`, `type` or `scroll`. Change the model in `do` instead.
- Menu bar menus and other system windows are not the app's views and are not captured. Draw a popover's content view in its own window.

## Code in an executable or Xcode target

`@testable import` also works on a SwiftPM executable target. For an Xcode project, `xcodebuild test` passes the variables to the test only as `TEST_RUNNER_CAPTURE_PLAN_FILE` and `TEST_RUNNER_DEMO`. This reference was tried with a Swift package only, so run one screen first and tell the user.
