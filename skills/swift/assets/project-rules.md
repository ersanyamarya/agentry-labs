## Swift

- One root `Package.swift`: `Domain` and `Application` are pure Swift (no SwiftUI/AppKit), `Infrastructure` holds adapters, features depend on `Application`, and `App` is the only composition root.
- Features never import each other. Shared logic goes in Domain or Application.
- Pass dependencies through `init`; no singletons. Wrap `Date`, `UUID`, `FileManager`, `URLSession`, `Locale` and third-party SDKs behind injected closures or protocols.
- Errors are values: throw typed errors; no `try!` or force unwrapping outside tests.
- Use Swift Testing (`@Test`, `@Suite`, `#expect`), in-memory fakes and one test target per module.
- Before calling work done: `swift format lint --recursive --strict Sources Tests`, `swift build`, `swift test`.
