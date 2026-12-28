# Rust GPUI

Driver `harness`, on `offscreen` devices. A test draws the window with no screen, so it needs a Mac but no screen recording permission. A journey is filmed as numbered frames on virtual time.

## Set up

1. Copy `harnesses/rust/capture_harness.rs` from the package into the app crate's `src/`. It was written against `gpui-kit` 1.x and gpui 0.3.0; with another version, expect to adapt it and say so.
2. Add `src/demo.rs` with a type `App` that implements the harness's `Demo` trait.
3. Declare both as test-only modules in `main.rs`:

```rust
#[cfg(all(test, target_os = "macos"))]
mod capture_harness;
#[cfg(all(test, target_os = "macos"))]
mod demo;
```

4. Dev dependencies, after asking (try `CARGO_NET_OFFLINE=true` first): the app's GUI crate with its `test-support` feature, `serde_json = "1"`, and for macOS only `gpui_platform_apple` (same version as gpui, feature `font-kit`) and `image` (feature `png`, default features off). Check the versions in `Cargo.lock`.

A crate with only `main.rs` works: the harness is a unit test of the binary.

A `demo.rs` that works for a one-view app (`Tasks` is the app's root view):

```rust
use std::any::Any;
use std::path::Path;

use gpui_kit::component::Root;
use gpui_kit::{AnyWindowHandle, AppContext, HeadlessAppContext, px};

use crate::Tasks;
use crate::capture_harness::Demo;

pub struct App;

impl Demo for App {
    fn start(
        &self,
        cx: &mut HeadlessAppContext,
        _state: &Path,
        (width, height): (f32, f32),
    ) -> Result<(AnyWindowHandle, Box<dyn Any>), String> {
        cx.update(gpui_kit::init);
        let window = cx
            .open_window(gpui_kit::size(px(width), px(height)), |window, cx| {
                let view = cx.new(|cx| Tasks::new(window, cx));
                cx.new(|cx| Root::new(view, window, cx))
            })
            .map_err(|error| format!("{error:#}"))?;
        Ok((window.into(), Box::new(())))
    }

    fn keys(&self, page: &str) -> Option<&'static [&'static str]> {
        (page == "tasks").then_some(&[])
    }
}
```

## The Demo trait

| Method | Returns |
|---|---|
| `start` | Writes made-up data under `state`, does the app's own setup (fonts, theme, menus), opens the window at `size`. Keep anything that must stay alive in the returned value. |
| `keys` | The keystrokes that show a page, or `None`. This is what `open: <page>` means. |
| `set_dark` | Leave it out when the app has no dark theme, and set `themes: [light]`. Otherwise switch the app and return `true`, as below. |

```rust
    fn set_dark(&self, cx: &mut HeadlessAppContext) -> bool {
        cx.update(|cx| Theme::change(ThemeMode::Dark, None, cx));
        true
    }
```

`Theme` and `ThemeMode` come from `gpui_kit::component`. An app with its own colours calls its own theme function here. Compare a dark and a light picture: they must differ.

Point every path, port and external program at made-up values. The app must not read the user's real config folder: check where the app resolves it and pass `state` instead. If the UI shows whether a server is running, listen on its port from `start` so it shows as running.

## capture.yaml

```yaml
driver: harness
harness:
  command: cargo test -p <crate> capture_harness -- --ignored --nocapture --test-threads=1
  steps: [open, tap, type, press, scroll, wait, waitFor, do]
devices:
  window: { kind: offscreen, size: [<w>, <h>], scale: 2 }
```

Use the app's real default window size, and the package name from `Cargo.toml` after `-p`.

## Targets and steps

- `id: x` is `ElementId::Name("x")`. Add an id to each element a step taps. `id` with `nth` is `ElementId::NamedInteger`; an id built as a pair such as `("done", row)` needs `nth`.
- A tap leaves the pointer on its target, so a screenshot taken after it shows the hover highlight.
- In a journey, `scroll` works with `by` only. Without `in`, the wheel turns at the window's centre.
- Before comparing two pictures, move the pointer over the scroll area first: a new hover highlight otherwise passes as movement.
- Videos: a journey with a `waitFor` has no fixed frame count, so prefer `wait` where the length matters.

## Failures seen

- The first run compiles the test build. Give a slow project a longer `timeouts.startup`.
- `not-demo`: the harness was run without the tool. Run it through `stack-capture`.
- A blank or unstyled picture: the app's fonts or theme are set up in `main` and not in `start`.
