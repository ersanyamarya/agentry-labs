# Testing GPUI views

These tests use the `Counter` view from `SKILL.md`. For an app built on `gpui-kit`, use the test in
[building-an-app.md](building-an-app.md) instead; the notes at the end apply to both.

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{TestAppContext, VisualTestContext};

    #[gpui::test]
    fn loads_in_background(cx: &mut TestAppContext) {
        let counter = cx.new(Counter::new);
        counter.update(cx, |counter, cx| counter.load(cx));
        cx.run_until_parked();
        assert_eq!(counter.read_with(cx, |counter, _| counter.count), 5050);
    }

    #[gpui::test]
    async fn up_key_increments(cx: &mut TestAppContext) {
        cx.update(|cx| cx.bind_keys([KeyBinding::new("up", Increment, Some("Counter"))]));
        let window = cx
            .update(|cx| cx.open_window(Default::default(), |_, cx| cx.new(Counter::new)))
            .await
            .unwrap();
        let mut cx = VisualTestContext::from_window(window.into(), cx);
        let counter = window.root(&mut cx).unwrap();
        cx.update(|window, cx| {
            let focus_handle = counter.read(cx).focus_handle.clone();
            window.focus(&focus_handle, cx);
        });
        cx.simulate_keystrokes("up");
        assert_eq!(counter.read_with(&cx, |counter, _| counter.count), 1);
    }
}
```

- `TestAppContext` has no `entity.read(cx)`; use `read_with`.
- Async work runs only after a call to `cx.run_until_parked()`. Timers also need `cx.executor().advance_clock(duration)`.
  Never sleep or use a wall-clock timer: the test scheduler cannot see it.
- `Parking forbidden` means a task waits on something the scheduler does not control. Rerun with
  `PENDING_TRACES=1` to see which one.
- Flaky test: `ITERATIONS=100 cargo test <name>`, then rerun the printed seed with `SEED=<n>`.
