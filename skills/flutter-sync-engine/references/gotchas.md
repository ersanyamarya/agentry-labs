# Generated-client gotchas

## Numeric class suffixes

Names such as `Auth2` or `Members5` mean the OpenAPI document repeated an inline shape. Register the shape—and nested leaf shapes—in `components/schemas` and reuse it with `$ref`. Counters depend on traversal order and are not stable identifiers.

## Stale files

`swagger_parser` writes but does not remove obsolete files. The generation script clears only generated clients, models, root clients, and the generated barrel before rebuilding. Keep authored `api_providers.dart`, README files, mappers, and extensions outside that cleanup set.

## Formatting

Generation is deterministic but may be unformatted. Always run `dart format` on generated output so identical schemas produce clean diffs and pass formatting checks.

## Enums

An integer enum becomes a Dart enum, not an `int`. Map every known value plus `$unknown` and null explicitly. Do not coerce by index or silently default all unrecognized values.

## Create responses

A create must answer with the record's `id` and `version`. The engine stores the id as `serverId`; the row's id on the
phone never changes. Without both, the answer counts as unreadable and the row is retried.

## Update arrays

A non-nullable array is always serialized. If the backend treats it as replacement rather than patch data, an empty list can detach every relationship. Send the full ids currently attached or change the API contract.

## Defaults

Inbound mapping follows documented wire defaults, which may differ from local constructor defaults.

## Name collisions

Generated DTOs commonly share names with local models. Import the generated barrel with an `api` prefix in the mapper instead of renaming backend schemas.

## Errors

Typed error envelopes are optional. When present, switch on HTTP status, parse the matching metadata defensively, and fall back without throwing from error handling. For status-only backends, map directly from `DioException.response?.statusCode`; never assume metadata fields exist.
