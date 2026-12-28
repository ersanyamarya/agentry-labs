# Testing

Swift Testing is the default framework in Swift 6 toolchains (`import Testing`). One test target per module under `Tests/<Target>Tests/`.

## Basics

```swift
import Testing
@testable import Application
@testable import Domain

@Suite("AddTask")
struct AddTaskTests {
    @Test func savesTheTask() async throws {
        let repository = InMemoryTaskRepository()
        let addTask = AddTask(repository: repository)

        try await addTask(TaskItem(id: UUID(), title: "Ship"))

        let saved = try await repository.all()
        #expect(saved.count == 1)
        #expect(saved.first?.title == "Ship")
    }
}
```

- `@Suite` groups related tests; `@Test` marks a test function.
- `#expect` reports the expression that failed; `#require` unwraps an optional or stops the test.
- Parameterize with `@Test(arguments: ["", "   ", "\n"]) func rejectsBlank(_ title: String)`.
- Async tests are just `async throws` functions; no expectations or `wait` needed for `await` calls.
- Use `withKnownIssue` only for a known, linked bug; never sleep to wait for work — await the work or use a confirmation.

## Seams to inject before writing tests

Replace these with a closure, a struct such as `Clock` / `IDGenerator`, or a protocol:

| Ambient API | Injected replacement |
|---|---|
| `Date()` | `Clock.now` |
| `UUID()` | `IDGenerator.next` |
| `URLSession.shared` | a `NetworkClient` protocol or `URLProtocol` stub |
| `FileManager.default` | a temp directory URL or a `FileStore` protocol |
| `Locale.current`, `TimeZone.current` | injected `Locale` / `TimeZone` |
| `NotificationCenter.default` | protocol or injected center |
| `ProcessInfo.processInfo.environment` | injected configuration value |
| Core Data / SwiftData / SQLite | an in-memory repository implementing the Domain port |

## Fakes over mocks

- Write small **fakes**: real behaviour in memory, such as `actor InMemoryTaskRepository: TaskRepository` storing an array.
- Use a **spy** only when the effect is the thing under test (an email was sent once); never assert every collaborator call.
- Do not mock what you do not own. Wrap a framework in your own protocol and fake that; fake the boundary, not `URLSession` itself, unless you need real request shaping.
- Put shared fakes in the test target that uses them or in a `TestSupport` target; keep production targets free of test doubles.
- For a protocol with several implementations (fake and real), write a **contract test** suite and run the same assertions against both.

```swift
actor InMemoryTaskRepository: TaskRepository {
    private var tasks: [TaskItem] = []

    func all() async throws -> [TaskItem] { tasks }
    func save(_ task: TaskItem) async throws { tasks.append(task) }
}
```

## What to test at each layer

| Layer | Test | Tools |
|---|---|---|
| Domain | use cases and pure rules, fastest | in-memory fakes, fixed `Clock` and `IDGenerator` |
| Application | orchestration across ports | fakes; one test per branch and error path |
| Infrastructure | adapters, mapping, persistence | temp directory or in-memory store, `URLProtocol` for HTTP, contract suite |
| Feature | view models and state transitions | fakes for ports, assert emitted state and outputs |
| App | composition root smoke test | build the container, assert every concrete adapter conforms and starts |

- Test behaviour through the public API, not private helpers; a refactor inside a module should not break its tests.
- Assert on returned values and observable state, not the order of internal calls.
- Cover error paths (`#expect(throws:)`) and boundary values (empty input, nil optional, limits) as deliberately as the happy path.
- Keep UI snapshot or interaction tests to a few critical flows; everything else belongs in view-model tests.
- Tests must not touch the real home directory, network, clock or database. Pass temp paths explicitly and clean them up in `deinit` or a trait.
