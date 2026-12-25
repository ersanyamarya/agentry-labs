# Building or porting a whole app

Read this when the app needs text fields, dialogs, tables, menus or themes, or when porting a UI from
React, Electron or SwiftUI. Checked against `gpui-kit` 1.1.0 and `gpui` 0.3.0.

## Is GPUI the right target?

Tell the user before starting if the app needs one of these:

- A tray or menu bar icon, installers or auto-update: GPUI has none of them. Tauri does.
- Mostly web content, or a rich web-only library (maps, web editors): Tauri keeps that UI and moves only the
  logic to Rust. `gpui-webview` exists, but a web view defeats the purpose.
- A stable API, or a mobile version: GPUI is pre-1.0 and its iOS support is experimental.
- For a Swift app: widgets, system extensions, iCloud, StoreKit and similar Apple frameworks have no GPUI
  equivalent. A Rust core under the existing SwiftUI is often the better port.

## Structure

```text
crates/core   models, parsing, storage, network. No gpui dependency. Ported and tested first.
crates/app    GPUI views that call core.
```

## Use gpui-kit for controls

GPUI alone has no text field, button, dialog or table. `gpui-kit` adds them and re-exports a matching GPUI, so
depend on it instead of `gpui` and `gpui_platform`, and import from `gpui_kit`:

```toml
[dependencies]
gpui-kit = "1"

[dev-dependencies]
gpui-kit = { version = "1", features = ["test-support"] }
```

```rust
use gpui_kit::component::{
    ActiveTheme, Root, Theme,
    button::Button,
    input::{Input, InputEvent, InputState},
};
use gpui_kit::{
    App, Context, Entity, KeyBinding, Menu, MenuItem, PathPromptOptions, SharedString, Subscription,
    TaskExt, TestSupportExt, Window, WindowOptions, actions, div, prelude::*,
};

actions!(notes, [Quit]);

pub struct Notes {
    draft: Entity<InputState>,
    notes: Vec<SharedString>,
    _subscriptions: Vec<Subscription>,
}

impl Notes {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let draft = cx.new(|cx| InputState::new(window, cx).placeholder("New note"));
        let on_enter = cx.subscribe_in(&draft, window, |this, _, event, window, cx| {
            if matches!(event, InputEvent::PressEnter { .. }) {
                this.add(window, cx);
            }
        });
        // Follow the system's light or dark mode.
        let on_appearance = cx.observe_window_appearance(window, |_, window, cx| {
            Theme::sync_system_appearance(Some(window), cx);
        });
        Self { draft, notes: Vec::new(), _subscriptions: vec![on_enter, on_appearance] }
    }

    fn add(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let text = self.draft.read(cx).value();
        if !text.is_empty() {
            self.notes.push(text);
            self.draft.update(cx, |draft, cx| draft.set_value("", window, cx));
            cx.notify();
        }
    }

    fn import(&mut self, cx: &mut Context<Self>) {
        let paths = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: false,
            prompt: None,
        });
        cx.spawn(async move |this, cx| {
            let Some(path) = paths.await??.and_then(|paths| paths.into_iter().next()) else {
                return anyhow::Ok(()); // The user cancelled.
            };
            let text = cx.background_spawn(async move { std::fs::read_to_string(path) }).await?;
            this.update(cx, |this, cx| {
                this.notes.extend(text.lines().map(|line| line.to_string().into()));
                cx.notify();
            })
        })
        .detach_and_log_err(cx);
    }
}

impl Render for Notes {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .flex()
            .flex_col()
            .gap_2()
            .p_4()
            .bg(cx.theme().background)
            .text_color(cx.theme().foreground)
            .child(Input::new(&self.draft))
            .child(
                Button::new("import")
                    .label("Import…")
                    .on_click(cx.listener(|this, _, _, cx| this.import(cx))),
            )
            .children(self.notes.iter().enumerate().map(|(index, note)| {
                div()
                    .id(("note", index))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.notes.remove(index);
                        cx.notify();
                    }))
                    .child(note.clone())
                    .test_support() // Last in the chain. Lets tests find and click this element.
            }))
    }
}

fn main() {
    gpui_kit::application().with_assets(gpui_kit::assets::Assets).run(|cx: &mut App| {
        gpui_kit::init(cx); // Before any component is used.
        Theme::sync_system_appearance(None, cx);
        cx.on_action(|_: &Quit, cx| cx.quit());
        cx.bind_keys([KeyBinding::new("cmd-q", Quit, None)]);
        cx.set_menus([Menu::new("Notes").items([MenuItem::action("Quit", Quit)])]);
        gpui_kit::open_window(WindowOptions::default(), cx, |window, cx| {
            cx.new(|cx| Notes::new(window, cx))
        })
        .detach_and_log_err(cx);
    });
}
```

Test it by wrapping the view in `Root`, which the components need:

```rust
#[cfg(test)]
extern crate gpui_kit as gpui; // The test macro looks for a crate named `gpui`.

#[cfg(test)]
mod tests {
    use super::*;
    use gpui_kit::{TestAppContext, test::TestWindowExt};

    #[gpui_kit::test]
    fn enter_adds_a_note_and_a_click_removes_it(cx: &mut TestAppContext) {
        cx.update(gpui_kit::init);
        let mut notes = None;
        let (_root, cx) = cx.add_window_view(|window, cx| {
            let view = cx.new(|cx| Notes::new(window, cx));
            notes = Some(view.clone());
            Root::new(view, window, cx)
        });
        let notes = notes.unwrap();
        cx.update(|window, cx| {
            let draft = notes.read(cx).draft.clone();
            draft.update(cx, |draft, cx| draft.focus(window, cx));
        });
        cx.simulate_input("milk");
        cx.simulate_keystrokes("enter");
        notes.read_with(cx, |notes, _| assert_eq!(notes.notes, ["milk"]));

        cx.update(|window, cx| window.draw(cx).clear(cx)); // Draw first, so the new row can be clicked.
        cx.update(|window, cx| window.click(("note", 0_usize), cx));
        notes.read_with(cx, |notes, _| assert!(notes.notes.is_empty()));
    }
}
```

Compile errors to expect when splitting `render` into helper methods:

- A helper that returns `impl IntoElement` keeps `self` and `cx` borrowed. Return `AnyElement` with `.into_any_element()`.
- An iterator that uses `cx` and is passed around lazily has the same problem. `collect` it into a `Vec` first.
- A literal in an id tuple needs a type: `("row", 0_usize)`.
- `Button` has no `.test_support()` and does not need it: tests find it by its id. Plain `div`s do need it.

Take colours from `cx.theme()`, not literals. For other components read the source of
`gpui-component`, which `gpui-kit` pulls in: `~/.cargo/registry/src/*/gpui-component-<version>/src/`, or <https://gpui-kit.com>.

## Network and Tokio

- Simplest: a blocking client such as `ureq` inside `cx.background_spawn`.
- If the core needs Tokio, own one `tokio::runtime::Runtime` for the life of the app, start work with
  `runtime.spawn(future)` and await the returned handle inside `cx.spawn`. Awaiting the handle is safe on GPUI's
  executor; awaiting the Tokio future directly panics.

## Where things go

| React | SwiftUI | GPUI |
| --- | --- | --- |
| Component with state | View with `@State` | Struct that implements `Render`, held as `Entity<T>` |
| Component with only props | Plain `View` | `RenderOnce` struct |
| `useState` setter | `@State` assignment | Change the field, then `cx.notify()` |
| Shared store (Redux, Zustand) | `ObservableObject`, `@Observable` | `Entity<Store>` passed to views, which call `cx.observe` |
| Context provider | `@Environment` | `impl Global`, `cx.set_global`, `cx.global::<T>()`; app-wide, not per subtree |
| `useEffect` on mount or change | `.task`, `.onChange` | Do it in `new`, or in the method that makes the change |
| `useEffect` cleanup | `.onDisappear` | Drop the stored `Task` or `Subscription` |
| Callback prop | Closure, delegate | `cx.emit` in the child, `cx.subscribe` in the parent |
| `useMemo` | Computed property | Compute when the data changes and store it; do not compute heavy values in `render` |
| `key` in a list | `id` in `ForEach` | `.id(..)` built from the item's own id, not its position |

Settings, translations and window position are not saved for you: keep them in `core`.

## Shipping on macOS

`cargo-bundle` makes the `.app`. Sign with a Developer ID using
`codesign --sign "Developer ID Application: ..." --options runtime --timestamp`, then
`xcrun notarytool submit --keychain-profile <name> --wait`, then `xcrun stapler staple`.
