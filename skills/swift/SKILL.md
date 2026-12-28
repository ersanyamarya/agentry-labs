---
name: swift
description: Set up, structure and test a Swift or macOS project with dependency inversion — a root Package.swift of layer and feature targets, a thin app target as composition root, injectable I/O seams and Swift Testing. Use when creating a Swift or macOS project, organizing Swift folders or targets, or making Swift code testable. When porting Swift to Rust use rust-rewrite as well.
argument-hint: "[project, file or task]"
---

# Swift

Give a Swift project a layout the compiler can enforce and tests that run without the network, a clock or a database.

## Set up once per project

- Check the toolchain with `swift --version`. Ask before installing when it is missing: Xcode's command line tools, or the toolchain from <https://swift.org>. `swift format` ships with Swift 6 toolchains.
- In a new project use `// swift-tools-version: 6.0` (Swift 6 language mode and strict concurrency by default). Copy `${CLAUDE_SKILL_DIR}/assets/Package.swift.template` to the repository root as `Package.swift` and rename `MyApp`.
- Do not make a monorepo or one package per feature. One root `Package.swift`; each layer and feature is a target inside it.

1. **Pick the layout before writing code**
   - New project: read `references/structure.md` and follow its tree.
   - Existing project: keep its layout and extract one real feature at a time. Do not restructure the whole app in one change, and do not start with a `Core` module; let the first feature show the boundary.

2. **Wire dependencies inward**
   - Domain and Application are pure Swift: no `import SwiftUI`, no `import AppKit`. Declare the protocols they need next to the consumer that uses them.
   - Infrastructure conforms to those protocols (Core Data, SwiftData, URLSession, files). Features hold views and view models; the App target builds concrete services and passes narrow protocols down.
   - Features never import each other. Shared logic belongs in Domain.
   - Inject through `init` with a production default, e.g. `init(tasks: any TaskRepository, now: @escaping @Sendable () -> Date = Date.init)`. No singletons or service locators. Expose one public entry point per feature.

3. **Keep code clean**
   - `struct` and `enum` for models, `let` by default; isolate mutable shared state in an `actor`.
   - Wrap ambient I/O behind injected closures or protocols: `Date()`, `UUID()`, `FileManager`, `URLSession`, `Locale`, `ProcessInfo`.
   - Model failures with `throw` and typed errors; no `try!`, no force unwrapping outside tests.
   - Introduce a protocol only where a boundary is crossed or a second implementation exists; use concrete structs for pure logic.

4. **Write the tests**
   - Read `references/testing.md` for Swift Testing, fakes and seams.
   - One test target per module under `Tests/<Target>Tests/`. Use an in-memory fake for persistence and injected clock/ids so every test is deterministic.
   - Assert behaviour and outputs, not private helpers or every collaborator call.

5. **Verify before saying it is done**

   ```sh
   swift format --in-place --recursive Sources Tests
   swift format lint --recursive --strict Sources Tests
   swift build
   swift test
   ```

   Fix the cause of each warning. Run `swiftlint --strict` only when the project already has a `.swiftlint.yml`; when a lint is wrong for one line, add a scoped disable comment with the reason.

6. **Offer project-level rules**
   - When the project has a `CLAUDE.md` or `AGENTS.md`, offer the rules block in `${CLAUDE_SKILL_DIR}/assets/project-rules.md` once. Edit the file only after the user agrees.

## Rules the tools do not check

- Domain and Application import no UI framework.
- No peer feature imports.
- No singletons; everything outside the App target takes its dependencies through `init`.
- Every ambient `Date()`, `UUID()`, `FileManager` and `URLSession` is injected.
- No `try!` or force unwraps outside tests.
- One public entry point per feature; routes, subviews and concrete services stay internal.
- Errors are values: throw a typed error, do not crash on input, files or network.
