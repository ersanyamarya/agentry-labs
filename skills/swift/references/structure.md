# Structure and dependency inversion

One root `Package.swift`, one target per layer and feature. The compiler rejects an import that breaks a boundary, which is stronger than any folder convention.

## Tree

```
MyApp/
├── Package.swift
├── Sources/
│   ├── Domain/            # pure Swift: entities, value types, use cases, ports
│   │   ├── Entities/
│   │   ├── UseCases/
│   │   └── Ports/         # protocols owned by the consumer
│   ├── Application/       # app services and coordinators; depends on Domain
│   ├── Infrastructure/    # adapters: persistence, networking, platform
│   ├── DesignSystem/      # shared SwiftUI primitives; no domain types
│   ├── FeatureHome/       # views, view models, feature-local models
│   │   ├── HomeView.swift
│   │   └── HomeModel.swift
│   └── App/               # @main, AppContainer, top-level routing
├── Tests/
│   ├── DomainTests/
│   ├── ApplicationTests/
│   ├── InfrastructureTests/
│   └── FeatureHomeTests/
└── ...
```

| Target | May import | Owns |
|---|---|---|
| `Domain` | Foundation only | entities, value types, use cases, consumer-owned protocols |
| `Application` | `Domain` | services, coordinators, cross-feature workflows |
| `Infrastructure` | `Domain`, `Application`, frameworks | Core Data / SwiftData / URLSession / file adapters |
| `DesignSystem` | SwiftUI only | reusable views and tokens, no domain models |
| `FeatureHome` | `Application`, `DesignSystem`, SwiftUI | one feature's screens and view models |
| `App` | everything | `@main`, building concrete services, routing |

- A feature never imports another feature. Shared behaviour goes down to Domain or Application.
- `public` only for a feature's entry point and shared models. Everything else stays `internal`.
- When the app needs signing, entitlements, an `Info.plist` or an app bundle, keep the Xcode app target thin and let it import these library targets; do not move logic into it. For plain CLI or simple macOS apps `swift run App` from the executable target is enough.

## Dependency inversion

The consumer declares the protocol; the adapter conforms from the outside.

```swift
// Sources/Domain/Ports/TaskRepository.swift — owned by Domain
public protocol TaskRepository: Sendable {
    func all() async throws -> [TaskItem]
    func save(_ task: TaskItem) async throws
}
```

```swift
// Sources/Domain/UseCases/AddTask.swift
public struct AddTask: Sendable {
    private let repository: any TaskRepository

    public init(repository: any TaskRepository) {
        self.repository = repository
    }

    public func callAsFunction(_ task: TaskItem) async throws {
        try await repository.save(task)
    }
}
```

```swift
// Sources/Infrastructure/Persistence/CoreDataTaskRepository.swift
import Domain

struct CoreDataTaskRepository: TaskRepository {
    let context: NSManagedObjectContext

    func all() async throws -> [TaskItem] { /* fetch and map */ }
    func save(_ task: TaskItem) async throws { /* map and save */ }
}
```

The App target is the only place that names concrete adapters:

```swift
// Sources/App/AppContainer.swift
@MainActor
struct AppContainer {
    let tasks: any TaskRepository
    let clock: Clock

    static func live() -> AppContainer {
        AppContainer(tasks: CoreDataTaskRepository(context: .live()), clock: .live)
    }
}
```

Views and models receive the narrow pieces they need, never the whole container.

## Injectable seams

Keep ambient APIs behind small injected values so tests can replace them without touching production code.

```swift
// Sources/Domain/Clock.swift
public struct Clock: Sendable {
    public var now: @Sendable () -> Date
    public static let live = Clock(now: Date.init)

    public init(now: @escaping @Sendable () -> Date) {
        self.now = now
    }
}

public struct IDGenerator: Sendable {
    public var next: @Sendable () -> UUID
    public static let live = IDGenerator(next: UUID.init)

    public init(next: @escaping @Sendable () -> UUID) {
        self.next = next
    }
}
```

Inject `Clock` and `IDGenerator` the same way as repositories, with a production default on the `init`. Wrap `URLSession`, `FileManager`, notifications and third-party SDKs behind a protocol at the boundary; only the Infrastructure adapter imports the framework.

## Concurrency

- Tools version 6.0 builds in Swift 6 language mode: value types crossing tasks must be `Sendable`.
- Isolate mutable shared state in an `actor`; UI state lives on `@MainActor`.
- `async`/`await` for I/O; do not block a task with semaphores or `DispatchSemaphore`.

## Adding a feature to an existing app

1. Pick one real feature and list what it needs from the rest of the app.
2. Put its screens and view models in a new target that depends on `Application` and `DesignSystem`.
3. Move the protocols it needs into `Domain` (or `Application`); let existing concrete services conform.
4. Route from the App target. Repeat with the next feature; keep the rest of the app untouched until then.
