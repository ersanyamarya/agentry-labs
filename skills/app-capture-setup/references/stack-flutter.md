# Flutter

Driver `flutter`, on `ios-simulator` and `mac-window` devices. Android emulators and Flutter web are refused by the tool for now.

## capture.yaml to start from

```yaml
version: 1
app: <name>
driver: flutter
demo:
  method: fakes
  wipesAppData: false
devices:
  iphone: { kind: ios-simulator } # add `simulator: <name>` when several iPhones are booted
themes: [light]
screens:
  - { name: home, open: /, waitMs: 1500 }
journeys:
  - name: tour
    steps:
      - open: /
      - wait: 1500
      - tap: { text: Settings }
      - wait: 2000
    outputs:
      - { profile: web-clip, device: iphone, theme: light }
```

## Files to add in the app folder

1. `integration_test/capture_harness_test.dart`: copy from the package's `harnesses/dart/` and leave it unchanged.
2. `integration_test/capture_app.dart`: copy from the same folder and change it for the app (below). The `package:my_app/...` imports take the `name:` of `pubspec.yaml`, and `MyApp` and `appRouter` are placeholders.
3. `test_driver/integration_test.dart`: the host side that saves the pictures.

```dart
import 'dart:io';

import 'package:integration_test/integration_test_driver_extended.dart';

/// Writes each screenshot the capture test takes to `$CAPTURE_DIR/<name>.png`.
Future<void> main() async {
  final outDir = Directory(Platform.environment['CAPTURE_DIR'] ?? 'captures')..createSync(recursive: true);
  await integrationDriver(
    onScreenshot: (name, bytes, [args]) async {
      File('${outDir.path}/$name.png')
        ..parent.createSync(recursive: true)
        ..writeAsBytesSync(bytes);
      return true;
    },
  );
}
```

4. `pubspec.yaml` dev dependencies `integration_test`, `flutter_driver` and `flutter_test`, each `sdk: flutter`. Ask before changing dependencies.

## capture_app.dart

| Function | Get this right |
|---|---|
| `startApp` | Build the same root `main()` builds, with its wrappers (localisation, providers). Call `main()` without awaiting and let `isReady` wait, or build the root here to pass in made-up services. |
| `isReady` | True only when the first real screen is built: signed in, data loaded, off any welcome or splash route. A check for the app widget alone passes on the launch screen. |
| `openRoute` | Use the app's router. When it lives inside a widget's state: `GoRouter.of(tester.element(find.byType(Scaffold).first)).go(route)`. Return false for an unknown route. |
| `setTheme` | Change the app's own theme preference or `themeMode`. A device test cannot change the platform brightness. |
| `captureActions` | Named functions for `do`, only for what `tap`, `type` and `scroll` cannot reach. |

## Before the first run

- Debug pictures carry a DEBUG ribbon: set `debugShowCheckedModeBanner: !kDemo` (the app's `bool.fromEnvironment('DEMO')`) on the `MaterialApp`.
- The status bar shows the real clock and battery. **Ask** whether that is acceptable.
- Manifest signs miss data read through the app's own native code: search `lib/` for `MethodChannel`.

## App ID for a demo build that clears data

Give the Runner target of iOS and macOS `PRODUCT_BUNDLE_IDENTIFIER = $(APP_BUNDLE_ID:default=<real id>)`, and set `FLUTTER_XCODE_APP_BUNDLE_ID: <demo id>` in `demo.env` and the same ID in `demo.appId`. Do not override `PRODUCT_BUNDLE_IDENTIFIER` itself from the environment: that renames every embedded framework too. Confirm a normal build still has the real ID.

## Running

- The user boots one simulator for each iOS device. The tool never boots one.
- A Mac capture needs Accessibility to resize the window, and Screen Recording for videos, both for the terminal. Ask the user to leave the Mac alone while it runs.
- Data from a backend can arrive late: give such screens `waitMs` of 3000 to 5000, or a `waitFor` step.
- Videos: `scroll: { by }` moves exactly that far. Use `tap` by `text` or `label`; add a semantics identifier when neither is stable.

## Failures seen

| Symptom | Cause and fix |
|---|---|
| `ended without "done"` | Often the harness did not build. Read the printed output; if it is not enough, run `flutter build` for that platform. |
| The same picture for every screen | Intermittent on simulators. Look in `<output>/rejected/`, then run once more before changing anything. |
| Mac run stalls | A hidden window stops drawing. The tool keeps it in front; do not cover or minimise it. |
| A card covers the top of a screen | A one-time prompt. Mark it as seen in the seed. |
