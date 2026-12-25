# Checks

Each line: ID, severity, title. **Applies** is the tags plus the condition that must hold; every tag joined by "and" is required, otherwise Not applicable. **Pass** is the outcome to look for.

## Fast

- **F1 · Medium · Cache repeated expensive reads.** Applies: `api`, and the same costly read or external call runs on many requests. Pass: cached (Redis, in-process, HTTP or CDN) with an expiry or invalidation, and no per-user data shared across users. Fail only with a named read that is costly and repeated; a plain indexed lookup is not one. No such read: Not applicable.
- **F2 · Low · Debounce search and type-ahead.** Applies: `web-ui` or `mobile-ui` with input that triggers requests or heavy filtering. Pass: debounced or deferred, and stale responses are cancelled or ignored.
- **F3 · Low · Lazy-load offscreen images.** Applies: `web-ui` or `mobile-ui` with images below the fold or in long lists. Pass: offscreen images load on demand; the main above-the-fold image is not lazy.
- **F4 · Low · Serve images in efficient formats and sizes.** Applies: `web-ui` or `mobile-ui` with raster images. Pass: WebP, AVIF or an image pipeline, at about the displayed size.
- **F5 · High · Paginate list results.** Applies: `api` or `database` with a list that grows with use. Pass: a limit with cursor or page, and a server-side maximum.
- **F6 · High · No N+1 queries.** Applies: `database`. Pass: no query inside a loop over query results, including lazy relations in serializers; joins or batch loading instead.
- **F7 · Low · Compress text responses.** Applies: `web-ui` or `api` over HTTP. Pass: Brotli or gzip in the server, proxy or CDN. Platform default with no config: Can't verify.

## Looks good

- **U1 · Low · Loading states hold the shape of the content.** Applies: `web-ui` or `mobile-ui` that fetches data. Pass: skeletons or placeholders sized like the result; a spinner is fine for short actions.
- **U2 · Low · Optimistic updates for frequent small actions.** Applies: `web-ui` or `mobile-ui` with likes, toggles, reorders or similar. Pass: the UI updates at once and rolls back with a message on failure. Never required for payments or deletions.
- **U3 · Medium · No layout shifts.** Applies: `web-ui` or `mobile-ui`. Pass: images, embeds and late content have reserved space; measured CLS of 0.1 or less when measurable.
- **U4 · Medium · Responsive layout.** Applies: `web-ui` or `mobile-ui`. A fixed width wider than a phone screen fails. Pass: works from small to large screens with no sideways page scroll or clipped text, including larger font settings.
- **U5 · Medium · Real empty and error states.** Applies: `web-ui` or `mobile-ui` with lists or fetched data. Pass: empty says what to do next, errors offer a retry, and neither looks like the other.
- **U6 · Low · Smooth page transitions.** Applies: `web-ui` or `mobile-ui` with several screens. Pass: no blank flash between screens and reduced-motion settings are respected. No animation is fine.

## Secure

- **S1 · High · Passwords hashed with a slow, salted algorithm.** Applies: `accounts` where the app stores passwords. Pass: Argon2id preferred; scrypt, bcrypt or high-iteration PBKDF2 are acceptable. Plain, encrypted or fast hashes (MD5, SHA) fail. Delegated sign-in: Not applicable.
- **S2 · High · Secret keys stay on the server.** Applies: `every`. Pass: no secret in client bundles, app binaries, public env prefixes or the repo and its history. Publishable keys are not secrets.
- **S3 · High · Access checked on the server.** Applies: `accounts`. Pass: every protected route checks identity, and role or ownership of the record, on the server. Open each route that takes a record ID, updates and deletes included: a signed-in check alone fails when the query does not also restrict the record to its owner or an allowed role. Named roles (RBAC) are needed only when there is more than one kind of user.
- **S4 · High · No SQL or query injection.** Applies: `database`. Pass: parameterised queries or safe builders; no user input concatenated into SQL, raw ORM calls or query operators.
- **S5 · High · Rate limiting.** Applies: `api` reachable by the public. Pass: limits on sign-in, reset, sign-up, message sending and costly endpoints, in code or at the edge. A per-instance counter fails when `multi-instance`.
- **S6 · High · Secure cookies.** Applies: `accounts` with cookie sessions. Pass: HttpOnly, Secure in production and SameSite set, with an expiry and CSRF protection where needed. A flag left unset takes the library default, so check the default for the installed library instead of answering Can't verify.
- **S7 · High · Validate input and escape output.** Applies: `api`, `web-ui` or `mobile-ui` that takes input from users or clients. Pass: the server checks type and range and works out prices, totals, roles and owners itself instead of trusting the request; user content is escaped or sanitised before it is shown, so no unescaped `innerHTML` or equivalent.

## Scalable

- **C1 · Medium · Can scale horizontally.** Applies: `api` and `multi-instance`. Pass: a second instance can start without breaking scheduled jobs, websockets, uploads or migrations.
- **C2 · Medium · Heavy work runs in a job queue.** Applies: `api` with slow work in requests (email, media, reports, AI calls not streamed to the user). Pass: queued with retries and a failure path.
- **C3 · Medium · Stateless servers.** Applies: `api` and `multi-instance`. Pass: sessions, uploads, caches that must agree and locks live outside the process and its disk.
- **C4 · Medium · Load balancing with health checks.** Applies: `multi-instance` and `production`. Pass: traffic is spread and unhealthy instances are removed. Managed by the platform and not visible: Can't verify.
- **C5 · Low · Circuit breakers or equivalent.** Applies: `api` that depends on remote services in request paths. Pass: a failing dependency cannot tie up all requests (breaker, bounded concurrency, or short timeouts with fallback).
- **C6 · High · Idempotency for retried writes.** Applies: `api` with payments, orders, webhooks or queue consumers. Pass: an idempotency key or unique constraint stops a repeat from acting twice.

## Reliable

- **R1 · High · Automated backups.** Applies: `database` and `production`. Pass: scheduled, kept off the primary, and a restore has been tried. Dashboard-only settings: Can't verify.
- **R2 · Medium · Structured logging.** Applies: `api` and `production`. Pass: machine-readable logs with level and request ID, and no passwords, tokens or personal data in them.
- **R3 · Low · Tracing.** Applies: `api` and `production` with more than one service or slow remote calls. Pass: request traces (OpenTelemetry or any equivalent).
- **R4 · High · Timeouts on outbound calls and requests.** Applies: `api`, or any client that calls a server. Pass: explicit or verified default timeouts on HTTP, database and third-party calls.
- **R5 · Medium · Integration tests.** Applies: `every`. Pass: tests cover the main flows across real boundaries (route to database) and run in CI.
- **R6 · Medium · Safe rollback.** Applies: `production`. Pass: a failed release can be reverted automatically or in one documented step, and migrations stay compatible with the previous version. Store-distributed apps: staged rollout or remote switch.
- **R7 · Medium · p95 latency is monitored.** Applies: `api` and `production`. Pass: p95 per endpoint is visible and has an alert. Only visible in a vendor dashboard: Can't verify.
