# What the server must support

The engine's rules call this "the write protocol".

| Need | Contract |
|---|---|
| Key and version | `create` and `update` take an `Idempotency-Key` header; `update` needs the record's `version`, `delete` may send it |
| Replay | A repeated key answers as the first call did, so only the server makes ids |
| Errors | The body has a `code`, and a `data.cause` such as `version_outdated`, `request_in_progress`, `idempotency_key_reused` or `not_a_member` |
| Lists | Cursor pages (`nextCursor`); no change feed or delete log is needed |
| Keys kept | Long enough for K7: the app stops resending a create after 29 days |
| From a browser | CORS allows the `idempotency-key` header, and `Retry-After` is readable |
