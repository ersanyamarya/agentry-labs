---
name: gpui
description: Write, port, fix and test Rust desktop UI code built on GPUI (Zed's UI framework) and gpui-kit, covering setup, views, entities, async tasks, actions, focus and tests. Use when a project depends on `gpui` or `gpui-kit`, or the user asks to start a GPUI app, move a React, Electron or SwiftUI interface to GPUI, build a view, or fix a GPUI compile error, panic or UI that does not update.
argument-hint: "[view, screen or error]"
---

# GPUI

Checked against `gpui` 0.3.0. GPUI is pre-1.0 and most code online targets older versions, so
check the version in `Cargo.lock` first. When an API here does not match it, trust the crate source
in `~/.cargo/registry/src/*/gpui-<version>/` (its `examples/` folder is the best reference), then
<https://gpui.rs/docs/>. Finish with the checks in the `rust` skill. Do not guess method names from Tailwind or CSS.

**Whole app, or any text field, dialog, table or menu:** read [references/building-an-app.md](references/building-an-app.md)
first. It covers `gpui-kit` (ready-made controls), app structure, and what React and SwiftUI ideas become.
This page is the GPUI underneath, and applies to both.

## Set up with GPUI alone

```sh
cargo add gpui gpui_platform --features gpui_platform/font-kit,gpui_platform/wayland,gpui_platform/x11
cargo add --dev gpui --features test-support
```

- Upgrade `gpui` and `gpui_platform` together. Without `font-kit`, macOS draws no text.
- macOS needs full Xcode. If the build fails with `metal shader compilation failed`, run
  `xcodebuild -downloadComponent MetalToolchain`, or add the `gpui_platform/runtime_shaders` feature.

## A complete view

```rust
use gpui::{
    App, Context, FocusHandle, FontWeight, KeyBinding, QuitMode, SharedString, Task, TaskExt, Window,
    WindowOptions, actions, div, prelude::*, rgb,
};

actions!(counter, [Increment]);

struct Counter {
    count: usize,
    status: SharedString,
    focus_handle: FocusHandle,
    load: Option<Task<()>>,
}

impl Counter {
    fn new(cx: &mut Context<Self>) -> Self {
        Self { count: 0, status: "Ready".into(), focus_handle: cx.focus_handle(), load: None }
    }

    fn increment(&mut self, _: &Increment, _: &mut Window, cx: &mut Context<Self>) {
        self.count += 1;
        cx.notify();
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        // Replacing the stored task cancels the previous load.
        self.load = Some(cx.spawn(async move |this, cx| {
            let sum = cx.background_spawn(async { (1..=100).sum::<usize>() }).await;
            this.update(cx, |this, cx| {
                this.count = sum;
                this.status = "Loaded".into();
                cx.notify();
            })
            .ok(); // Err only means the view is gone.
        }));
    }
}

impl Render for Counter {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .track_focus(&self.focus_handle)
            .key_context("Counter")
            .on_action(cx.listener(Self::increment))
            .size_full()
            .flex()
            .flex_col()
            .gap_2()
            .child(format!("{}: {}", self.status, self.count))
            .child(
                div()
                    .id("load")
                    .px_4()
                    .border_1()
                    .border_color(rgb(0x4a4a4a))
                    .font_weight(FontWeight::BOLD)
                    .hover(|style| style.bg(rgb(0x2563eb)))
                    .when(self.load.is_none(), |this| this.cursor_pointer())
                    .on_click(cx.listener(|this, _, _, cx| this.load(cx)))
                    .child("Load"),
            )
    }
}

fn main() {
    gpui_platform::application().with_quit_mode(QuitMode::LastWindowClosed).run(|cx: &mut App| {
        cx.bind_keys([KeyBinding::new("up", Increment, Some("Counter"))]);
        cx.open_window(WindowOptions::default(), |window, cx| {
            let view = cx.new(Counter::new);
            let focus_handle = view.read(cx).focus_handle.clone();
            window.focus(&focus_handle, cx);
            view
        })
        .detach_and_log_err(cx);
        cx.activate(true);
    });
}
```

Use a `Render` entity for anything with state. For a stateless piece, `#[derive(IntoElement)]` on a
struct and implement `RenderOnce` (`fn render(self, &mut Window, &mut App)`).

## Rules that prevent most bugs

**State**
- Call `cx.notify()` after any change that affects rendering. Nothing redraws without it.
- Inside `entity.update(cx, |this, cx| ...)`, use the closure's `this` and `cx`. Reading or updating
  the same entity through its handle there panics, even indirectly. Use `cx.defer` to do it afterwards.
- Point back to a parent with `WeakEntity`. Two entities holding `Entity` handles to each other leak.
- `cx.observe` and `cx.subscribe` return a `Subscription`. Store it or `.detach()` it; a dropped one
  stops firing. Events need `impl EventEmitter<MyEvent> for T {}` and `cx.emit`, which does not redraw.
- `render` runs often. Do not start tasks, subscribe or create entities in it. For state local to an
  element use `window.use_state`, or `window.use_keyed_state` with a stable key in list rows.

**Async**
- A dropped `Task` is cancelled. Store it when the view owns the work, await it, or `.detach()` it.
  For a `Result` task use `.detach_and_log_err(cx)`, or show the error in the view.
- `cx.spawn` runs on the UI thread. Put blocking or heavy work in `cx.background_spawn`.
- Wait with `cx.background_executor().timer(duration).await`. `tokio::time`, `reqwest` and other
  Tokio-only futures panic here because GPUI's executor is not a Tokio runtime.
- To touch the window after an await, use `cx.spawn_in(window, ...)` and `this.update_in(cx, ...)`.

**Input and focus**
- Key actions only reach handlers on the path from the focused element up to the root. If a shortcut does
  nothing, check `.track_focus`, that something is focused, and the `key_context` name.
- `on_action` stops the action; call `cx.propagate()` to let parents see it. For mouse events call
  `cx.stop_propagation()`.
- An action with fields: `#[derive(Clone, PartialEq, Action)] #[action(namespace = app, no_json)]`.
- There is no built-in text field. Use `gpui-kit`, or start from `examples/input.rs` in the crate.

**Lists and overlays**
- Many rows of equal height: `uniform_list`. Varying heights: `list`. Both draw only visible rows.
- Popovers and menus: `deferred(anchored().child(...))` so they paint on top, with `.occlude()` so
  clicks do not reach what is behind them.

## Compile errors and their fixes

| Written | Correct |
| --- | --- |
| `div().on_click(..)`, `.active(..)`, `.overflow_y_scroll()` | Add `.id("name")` first |
| `.when(..)` not found | `use gpui::prelude::*;` |
| `recursion limit reached while expanding #[test]` | `use gpui::*` replaced `#[test]` with `gpui::test`. Import names one by one |
| `.border()`, `.border_t()` | `.border_1()`, `.border_t_1()` |
| `.font_bold()` | `.font_weight(FontWeight::BOLD)` |
| `.v_flex()`, `.h_flex()` | `.flex().flex_col()`, `.flex()`. Only valid with `gpui-kit` |
| `rgb(59, 130, 246)`, `rgba(59, 130, 246, 0.5)` | `rgb(0x3b82f6)`, `rgba(0x3b82f680)`; `hsla` takes 0.0 to 1.0 for all four |
| `.on_mouse_down(\|e, w, cx\| ..)` | `.on_mouse_down(MouseButton::Left, \|e, w, cx\| ..)` |
| `div().on_focus(..)` | `cx.on_focus(&handle, window, ..)` in the entity, and keep the `Subscription` |
| `handle.focus(cx)` | `handle.focus(window, cx)` |
| `Application::new()` | `gpui_platform::application()` |
| `cx.open_window(..)?` | It returns a task: `.await` it or `.detach_and_log_err(cx)` |
| `impl_actions!` | `#[derive(Action)]` |

## Tests

Read [references/testing.md](references/testing.md) before writing or fixing one. It has working examples for background
work and key presses, and what to do about `Parking forbidden` and flaky tests.
