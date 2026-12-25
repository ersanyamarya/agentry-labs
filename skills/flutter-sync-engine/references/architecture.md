# Offline-first architecture

## Boundary

The UI reads and writes through one repository. The repository is the only authored layer that sees both Hive and the generated REST client; one mapper file is the only place that sees both generated DTOs and local models.

Generated clients, DTOs, barrels, Retrofit files, Hive adapters, and registrars are outputs. Change the OpenAPI schema, generator configuration, or annotated local model and regenerate them.

## Core invariant

**Reads always come from Hive.** Hydration writes server snapshots into Hive; screens never wait on the network to display domain data.

Every syncable row carries one state:

- `synced`: local row matches the backend
- `pendingCreate`: backend has never seen it
- `pendingUpdate`: local fields are newer
- `pendingDelete`: tombstone hidden from normal reads

Writes commit locally first, notify the UI, then attempt a push. A transient failure leaves the row pending.

## Hydration

For each remote row:

- overwrite an absent or `synced` local row
- preserve any pending local row

For each local row missing remotely:

- delete it when `synced`
- preserve it when pending

This makes refresh safe while edits are queued. Fetch independent resources concurrently, but never turn one failed list request into an empty snapshot that deletes cached rows.

## Push

Create and update one row at a time:

1. Dispatch from `SyncState`.
2. Map the local model to the generated request DTO.
3. On create, require the backend-assigned id and re-key the Hive row.
4. On update, clear pending only if the row still has the timestamp that was pushed.
5. On transient failure, leave it pending.

The timestamp guard prevents a slow response from marking a newer local edit as synced.

Deletes remain tombstones until the backend confirms them. For batch deletes, drop only confirmed ids; if the API defines an empty confirmed list as full success, encode that contract explicitly.

## Dependencies

For parent-child data:

- push creates and updates parent-first, so children can use backend parent ids
- reparent local children when a parent adopts its backend id
- push deletes child-first
- reject or defer a child create while its parent is local-only

Keep this ordering explicit in the batch pass. A generic dependency graph is unnecessary for a small, fixed entity set.

## Mapping

Use explicit mappings for generated enums, including null and `$unknown`. Generated and local types often share names, so import the API barrel with a prefix such as `api` in the mapper file.

Map wire defaults according to the schema, not according to convenient local defaults. Treat non-nullable arrays on update as potentially replacing the whole relationship.

## Storage

`Hive.initFlutter('hive')` resolves the platform application-documents directory through `hive_ce_flutter` and stores boxes under a stable subdirectory. Do not add `path_provider` directly unless the app needs unrelated filesystem paths. Changing the subdirectory after release is a data migration.

Use `shared_preferences` only for small, non-critical device settings that benefit from simple or synchronous cached reads. Domain rows, queued writes, credentials, and other critical data do not belong there.

See [advanced-patterns.md](advanced-patterns.md) for account isolation, guest merges, and terminal error recovery.
