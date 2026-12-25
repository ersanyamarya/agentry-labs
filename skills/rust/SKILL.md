---
name: rust
description: Set up, write and check Rust code, covering toolchain install, project lints, error and ownership rules, and the commands to run before calling work done. Use when creating a Rust project, writing or reviewing Rust, or fixing clippy, borrow checker or async problems. For porting existing code use rust-rewrite as well; for GPUI views use gpui as well.
argument-hint: "[file, crate or task]"
---

# Rust

## Set up once per project

If `cargo` is missing, ask before installing: `mise use -g rust@stable` when mise is present, otherwise <https://rustup.rs>.
In a new or ported project use `edition = "2024"` and add this to `Cargo.toml`. In an existing project keep its own settings.

```toml
[lints.rust]
unsafe_code = "deny"

[lints.clippy]
unwrap_used = "warn"
todo = "warn"
unimplemented = "warn"
dbg_macro = "warn"
allow_attributes_without_reason = "warn"
undocumented_unsafe_blocks = "warn"

[profile.release]
overflow-checks = true
```

- In a workspace put the lints under `[workspace.lints.rust]` and `[workspace.lints.clippy]`, and add
  `[lints] workspace = true` to every crate.
- Put `allow-unwrap-in-tests = true` in `clippy.toml`.
- `overflow-checks` stops a release build on integer overflow instead of continuing with a wrong number.

## Run before saying it is done

```sh
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Fix the cause of a warning. If a lint is wrong for one place, use `#[expect(lint_name, reason = "...")]` there.

## Rules the tools do not check

- `.expect("why this cannot fail")` is only for a broken invariant, never for input, files or network.
- Libraries return an error enum (`thiserror`). Applications use `anyhow` with `.context("...")`.
- Do not reach for `Rc<RefCell<T>>` or `Arc<Mutex<T>>` to imitate a language with garbage collection. Give each
  value one owner and refer to it by id or index.
- Match the project's own enums without `_`, so a new variant becomes a compile error.
- Use async only for many concurrent waits. Never block inside it; use `tokio::task::spawn_blocking`.
- A future does nothing until awaited or spawned, and dropping it cancels the work at its last `.await`.
- Add crates with `cargo add`, which picks the current version, then read their docs instead of recalling the API.
- Any `unsafe` needs a `// SAFETY:` comment and a `cargo +nightly miri test` run (Miri cannot run C code).
- Before publishing or shipping, run `cargo deny check` for security notices and licences.
