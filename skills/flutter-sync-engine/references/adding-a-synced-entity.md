# Add a synced type

The engine knows a record only through one `RecordType`. A new type needs that and its screen; no engine file changes.

1. Check the server gives the type what [server-contract.md](server-contract.md) lists. Stop if it does not.
2. Regenerate the client so `create`, `update`, `delete` and `list` exist for the type.
3. Write the record type from `assets/record_type.dart.template` in the owning feature. Each call returns the server's
   record as JSON with `id` and `version` (`recordJson`).
4. Add it to the list passed to the engine at startup, **parents before children**. `LocalStore` opens one box per name, so a
   name is permanent once released.
5. Screen: show `repository.visible(type, parentId: …)` and read fields from `row.shown`. Write with `repository.create`,
   `edit` (pass `baseVersion`, the version the form was filled from) and `delete` (ask first and name `unsentChildren`).
   Show an empty list only when `repository.isLoaded(…)` (P4). Call `controller.open(parentId)` for the open parent.
6. Show the change in the changes list and the status (P1 to P3 in `docs/sync-engine-rules.md`).

## Limits of the engine as shipped

- Children are loaded for one open parent at a time, and `controller.open` takes that parent's id on the phone.
- One level of parent and child is what the stack tests.
- A delete of a type without a parent (`deleteParent`) treats `not_a_member` as done.

## Test

With a fake server that can hold, drop and repeat answers: an offline create survives a restart, a lost answer is retried
with the same key, a child waits for its parent, and a refused version keeps both texts. The full list is under "Tests" in
the app's `docs/sync-engine-rules.md`.
