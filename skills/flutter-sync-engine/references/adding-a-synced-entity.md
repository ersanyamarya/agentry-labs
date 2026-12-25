# Add a synced entity

Read [architecture.md](architecture.md) first. Use this checklist for handwritten code only; regenerate API DTOs and Hive adapters instead of editing them.

The example is a `Note` that belongs to a `Notebook`.

## 1. Add the Hive model

- choose the next unused, append-only `typeId`
- append `@HiveField` indices; never reorder or reuse them
- include stable id, parent id when needed, timestamps, and `SyncState`
- default a newly created row to `pendingCreate`

```dart
@HiveType(typeId: 18)
class Note {
  @HiveField(0)
  final String id;
  @HiveField(1)
  final String notebookId;
  @HiveField(2)
  final String body;
  @HiveField(3)
  final DateTime updatedAt;
  @HiveField(4)
  final SyncState syncState;

  const Note({
    required this.id,
    required this.notebookId,
    required this.body,
    required this.updatedAt,
    this.syncState = SyncState.pendingCreate,
  });
}
```

Register its box in `local_store.dart`, then run `dart run build_runner build -d`. Do not edit the generated adapter or registrar.

## 2. Map both directions

Keep inbound, create, and update mappings together in the authored API mapper:

```dart
Note mapNote(api.Note dto, String notebookId) => Note(
  id: dto.id,
  notebookId: notebookId,
  body: dto.body ?? '',
  updatedAt: dto.updatedAt,
  syncState: SyncState.synced,
);

api.CreateNote toCreateNote(Note note) => api.CreateNote(body: note.body);
api.UpdateNote toUpdateNote(Note note) => api.UpdateNote(
  id: note.id,
  body: note.body,
);
```

Use explicit enum switches and schema defaults. Check [gotchas.md](gotchas.md) for generated-type traps.

## 3. Add repository reads

Open the typed box through the repository. Filter tombstones from every normal read and sort only when the product requires ordering.

```dart
List<Note> notesFor(String notebookId) => _notes.values
    .where((note) =>
        note.notebookId == notebookId && !note.syncState.isDeleted)
    .toList();
```

## 4. Stage writes locally

On save, derive state from the stored row, write to Hive, notify once, then attempt the entity push. A new row is `pendingCreate`; an existing row uses `afterLocalEdit`.

On delete, hard-delete local-only rows. Turn rows known to the backend into `pendingDelete` tombstones, notify, then attempt the deletion drain.

Reuse small helpers only for identical mechanics such as timestamp guards or tombstone staging. Keep entity-specific API calls and parent requirements explicit.

## 5. Push and adopt

The entity push must:

- defer create while its parent is local-only
- send the generated create/update DTO
- require an affected id from create before marking success
- re-key a created row to the backend id
- clear pending only when `updatedAt` still matches the pushed row
- leave transient failures pending

If the project implements terminal/auth failure classes, apply [advanced-patterns.md](advanced-patterns.md) rather than copying a simplified catch block.

## 6. Reconcile hydration

Fetch the entity with the smallest existing request set. If it is nested under its parent, map it from that response rather than adding another round trip.

Apply the snapshot through the repository's pending-safe reconciliation helper. A failed independent list request must skip reconciliation for that entity, not apply an empty snapshot.

## 7. Preserve ordering

Add the entity to the explicit batch order:

- parent create/update before child create/update
- child delete before parent delete
- re-read children after parent id adoption when adoption rewrites their parent ids

## 8. Expose a thin state adapter

Providers, Bloc, or `ChangeNotifier` should call repository reads and mutations and re-read on the repository change stream. They must not import Hive or generated DTOs.

## 9. Test behavior

Using a fake Dio `HttpClientAdapter` and temporary Hive directory, prove:

- pending edits survive hydrate
- create adopts the backend id
- a slow push does not clear a newer edit
- transient failure stays pending
- child create waits for its parent
- deletes remove only confirmed ids
- parent/child ordering is correct

Add advanced failure, account, and merge cases only when the host project implements those patterns.
