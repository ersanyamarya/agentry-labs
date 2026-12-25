# Advanced sync patterns

Add these only when the product needs them. They are correctness features, not default scaffolding.

## Account isolation

Store the authenticated account's stable id beside cached profile state and pass the current id into hydration.

- different stored and current ids: wipe all local rows, including tombstones
- null stored id: treat as an older unknown owner and adopt it rather than wiping
- equal ids: reconcile normally

The three-valued check prevents an upgrade from deleting existing users' data. Test every branch.

## Local work meeting an account

A guest's pending creates can migrate silently into an empty account. If the account already has data, hydration should return a merge decision and stop before pushing.

Keep the unanswered question derived from current state, but persist the answer before attempting the push. That makes process death safe and avoids asking again after an offline failure.

The presentation mechanism belongs outside the repository. The repository reports the decision; the UI chooses an overlay, route, dialog, or status affordance that fits its router.

## Failure policy

Classify push failures by what an identical retry would do:

- **Transient:** leave pending. Includes network failures and unknown responses.
- **Terminal request failure:** revert the local operation. Typical examples are deterministic validation, authorization, and missing target resources.
- **Authentication failure:** stop the entire batch and leave all rows pending; every remaining request has the same dead credential.

A rejected create never existed remotely, so delete it locally and drop local-only children that cannot outlive it. A rejected delete can be un-tombstoned. A rejected update usually lacks a pre-edit snapshot: clear pending with the timestamp guard, then hydrate once to retrieve the server value.

Immediate form saves and batch sync passes need different wiring:

- immediate save performs its own follow-up hydrate
- batch push returns a `needsFollowUpHydrate` flag so the controller performs one correction for the whole pass

## User-facing errors

Keep repository change notifications separate from error events. Report only errors the user can act on or must understand; routine offline retries should remain quiet.

When one user action drains related child and parent deletes, later drains may fail for the same permission boundary. Continue the operations, but suppress duplicate messages after the first user-facing error.

## Async controllers

A sync controller must ignore stale work after auth or dependency changes. Use a monotonically increasing session/generation token captured before each async run and checked after awaits. Do not use a permanently latched disposed boolean in frameworks that rebuild and reuse notifier instances.

Preserve current state with `copyWith` when asynchronous error events can arrive after an awaited repository call. Replacing the entire state object can race away a legitimate error.

## Tests

Cover account switching, null-owner adoption, merge parking, newer edits during an in-flight push, rejected-update correction, authentication abort, parent/child ordering, partial delete confirmation, and duplicate error suppression.
