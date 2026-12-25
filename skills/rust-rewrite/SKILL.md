---
name: rust-rewrite
description: Port an existing codebase or module to Rust from TypeScript, JavaScript, Python or Swift, choosing gradual or full replacement, redesigning shared state for ownership, and proving the new code behaves like the old by running both. Use when the user asks to rewrite, port, convert or migrate existing code to Rust. Not for new Rust code.
argument-hint: "[path to the code to port]"
---

# Rewrite in Rust

The old program is the specification. Passing its tests is required but not enough: also run old and new on the same
inputs and compare. Keep behavior the same, including odd behavior; list bugs found and let the user decide.

Load the `rust` skill for project setup and checks. For a user interface built with GPUI, load `gpui` as well.

## 1. Choose how to replace it

Say so before starting if Rust will not fix the actual problem: slow database queries or network calls, a UI that is
mostly web content, or a needed library with no Rust equivalent. Porting one slow or fragile module is often enough.

**Gradual is the default**: replace one part at a time and keep the product working.

| Old code | Connect old and new with |
| --- | --- |
| Node | `napi-rs` for functions, or a separate process or HTTP service |
| Browser | `wasm-bindgen` |
| Python | `pyo3` with `maturin` |
| Swift | `uniffi` |
| A command-line tool or server | Move one command or route at a time |

**All at once** suits a small program, or one with strong tests, no feature work during the port and a trial release.

Pass plain data in few, large calls across the boundary, not shared objects or many small calls. Remove the bridge when done.

## 2. Capture the old behavior

1. Run the old tests and note failures before porting.
2. Collect real inputs, plus edge cases: empty, zero, negative, beyond 64 bits, non-English text, emoji, missing fields,
   malformed data. Save the old program's exact outputs, errors and exit codes for them.
3. For anything larger than one file, write `docs/PORTING.md`: scope, order of work, library replacements, and decisions
   about numbers, text, dates and errors. Ask the user about anything hard to reverse.

## 3. Redesign shared state before translating

| Old code | Rust |
| --- | --- |
| Objects that refer to each other | A collection owned by one struct, with ids as references |
| Class hierarchy | Enum when the variants are known; trait when others add their own |
| Global or singleton | A value created in `main` and passed down |
| Callback or observer list | Return a value or an event; use a channel between threads or tasks |
| `null`, `undefined`, missing key | `Option<T>`; keep "missing" and "null" apart if the old code does |
| `throw`, `raise` | `Result`; list every place the old code catches |

## 4. Port

1. Read [references/languages.md](references/languages.md) for the source language before the first file. It lists what changes silently.
2. Start with parts that depend on nothing else: types, then pure functions, then storage and network, then the UI or CLI.
3. In a large codebase, first take 2 or 3 files through porting, tests and comparison, then correct the plan.
4. Port a part's tests with it. Keep names and order close to the original until it is proven, then tidy.
5. Mark anything unfinished with `todo!()`, never a guessed value, and remove every one before the part is done. Copy
   constants; do not retype them.

## 5. Prove it

- Run both programs on the saved inputs, then on a few thousand random valid and invalid ones, and compare output and exit code exactly.
- Test the release build as well as the debug build.
- Never delete or loosen a test, round a difference away or swallow an error to get a match.
- In a large port, have a fresh context review each part beside the old source for dropped branches and changed errors.
- Measure speed and memory if they were a reason for the port.

Report every difference that remains. For software in use, release to a few users first and keep the old version ready.

---
Method partly based on [Fldicoahkiin/rust-rewrite](https://github.com/Fldicoahkiin/rust-rewrite) (MIT, see `LICENSE`).
