# Wire the engine into the app

With Riverpod, `lib/core/sync/start_sync.dart` does the wiring: it opens the store, follows the network and the app's life
cycle, and offers retry or delete when saved data cannot be read (S6). `sync_providers.dart` exposes `syncProvider` (null when
the store could not open) and `syncHolderProvider`. It logs to `appLog` in `lib/core/logging/app_logger.dart`; the installer
writes the stack's when the app has none: call its `initLogging()` first in `main`, or the engine's warnings are lost.

`main` calls this before `runApp`:

```dart
await startSyncOrOffer(
  container,
  session: authSyncSession(container),
  types: [parentType(...), childType(...)],
);
```

The app writes the `SyncSession`, a record of three members:

| Member | Does |
| --- | --- |
| `checkSession()` | Asks your auth service whether the session still exists, after a 401 (F3) |
| `connect(controller)` | Calls `controller.setUser(id, guest: …)` now and on every change of who is signed in, with your own service's user id |
| `signOut()` | Ends the session |

`install-engine.mjs --wiring` adds the stack's `lib/core/auth/sync_session.dart` (`authSyncSession`). It compiles only with
`authProvider` (`user?.id`, and `checkSession` and `signOut` on its notifier) in `core/auth/auth_controller.dart` and
`guestProvider` (`bool`, `enter()`, `leave()`) in `core/auth/guest.dart`.

Without Riverpod, write your own start file from the same steps: open `LocalStore.openOnDevice(typeNames)`, build
`SyncController` with `SyncRepository`, then connect the session, `setOnline`, `paused` and `resumed`.

In both cases:

- Route sign-out through `controller.signOut`, which returns the number of unsent changes before it loses any (A3).
- Ask `controller.question` (`addToAccount`, `deleteSavedData`) from a widget above the pages (A2).
