---
name: flutter-sync-engine
description: Scaffolds or extends an offline-first Flutter sync layer backed by an OpenAPI-generated Dart client and Hive. Use for OpenAPI client generation, offline caching, queued local-first writes, schema regeneration, or adding a synced entity. Also use to explain or extend an existing instance of this pattern.
argument-hint: "App folder, schema URL or the entity to sync"
---

# Flutter Sync Engine

> Run `flutter`/`dart` commands from the Flutter app's folder (the one whose `pubspec.yaml` has `flutter:`); `lib/`, `test/` and `schemes/` paths are relative to it. The `assets/…` sources in the table below are this skill's own files (`${CLAUDE_SKILL_DIR}/assets/`). The sync script belongs where the project keeps its scripts (the repo root in a monorepo).

Generate the REST client, persist domain rows in Hive, and keep network reconciliation inside one repository. Generated API and Hive adapter files are outputs: regenerate them, never refactor them by hand.

## Choose the smallest scope

| Need | Action |
| --- | --- |
| Generate or refresh a REST client only | Configure `swagger_parser`, run the generation script, and stop. Do not add Hive or a repository. |
| Read cached data or accept writes offline | Use the full init flow below. |
| Existing sync layer; schema changed | Use the update flow. |
| Existing sync layer; add one entity | Follow [adding-a-synced-entity.md](references/adding-a-synced-entity.md). |
| Explain design or production edge cases | Read [architecture.md](references/architecture.md) and [advanced-patterns.md](references/advanced-patterns.md). |

Confirm `pubspec.yaml` exists and contains `flutter:` before continuing.

## Init flow

1. **Inspect before scaffolding.** Check `pubspec.yaml`, `swagger_parser.yaml`, `schemes/*.json` (one per backend; `schemes/openapi.json` when there is one), `lib/data/api/`, and any existing schema sync script or task. Reuse existing conventions.
2. **Derive names.** Read the package name. Strip a trailing `_app`, `_client`, or `_flutter`, convert to PascalCase, and append `Api`. It becomes `generation.root_api_class_name`, the class that wraps every generated client (`ShopApi(dio).<client>.list(...)`). Ask the user to confirm the derived name.
3. **Confirm both URLs.** Get the OpenAPI schema URL and runtime API base URL. They may differ. Never guess a working endpoint. Find the schema path in the backend's code or docs and the command that serves it locally; the sync script's default and `.env.example`'s `API_BASE_URL` should match what you confirmed.
4. **Choose integration.** Use the Riverpod provider template when `flutter_riverpod` or `riverpod` exists; otherwise use the plain template and let the host app wrap it.
5. **Add only missing packages.**
   - dependencies: `dio`, `hive_ce`, `hive_ce_flutter`, `flutter_dotenv`
   - dev dependencies: `build_runner`, `hive_ce_generator`, `swagger_parser`
   - `swagger_parser` 2.x with `http_client: dio` and `serializer: plain` (the template) generates concrete Dio methods and
     plain codecs with no build step, so a client-only app needs just `dio` and `swagger_parser`. Add `retrofit`,
     `retrofit_generator`, `json_annotation` and `json_serializable` only if the project picks the Retrofit client or the
     json_serializable serializer. Read the installed version's `CONFIGURATION.md` first: 2.x config differs from 1.x.
   - add Riverpod only when the project already chose it
6. **Create missing directories.** `lib/data/models/`, `lib/data/local/`, `lib/data/repositories/`, and `schemes/`. The generator creates `lib/data/api/`.
7. **Render missing authored files.** Resolve every `__TOKEN__` before writing. Never place unresolved templates in the project.

| Source | Destination | Ownership |
| --- | --- | --- |
| `assets/swagger_parser.yaml.template` | `swagger_parser.yaml` | Authored configuration |
| `assets/sync_state.dart.template` | `lib/data/models/sync_state.dart` | Authored model; its `.g.dart` is generated |
| `assets/local_store.dart.template` | `lib/data/local/local_store.dart` | Authored bootstrap |
| `assets/api_providers_plain.dart.template` or `assets/api_providers_riverpod.dart.template` | `lib/data/api/api_providers.dart` | Authored integration beside generated files |
| `assets/env_snippet.txt` | `.env.example`, and existing local `.env` | Authored configuration |

For `SyncState`, use the next unused Hive `typeId`; never reuse a retired id. `Hive.initFlutter('hive')` already uses `path_provider` through `hive_ce_flutter`, so do not add `path_provider` directly. Choose the subdirectory before release; changing it later requires migrating existing boxes.

8. **Ensure the central workflow exists.** Reuse the project's schema sync script when there is one. Otherwise create it in the project's scripting language (for example `scripts/sync-api-schema.mjs`). It reads the spec names from `swagger_parser.yaml` (`schema_path: schemes/<name>.json`), takes `--url <name>=<url>` (a bare `--url <url>` when there is one spec), downloads each schema, runs `swagger_parser`, then `build_runner` only when the pubspec has it, then `dart format`, and removes only generated API outputs first. Keep it there as the single executable source of truth; do not duplicate it inside this skill.
9. **Generate.** Run the sync script with `--url <name>=<schema-url>`, or give it that default URL. If the project runs tasks through a task runner (Nx, Melos, Make), add a `sync-api` task that calls it.
10. **Verify.** Run `flutter analyze`. If the user requested offline behavior for a concrete entity, continue with [adding-a-synced-entity.md](references/adding-a-synced-entity.md); otherwise stop before inventing repository code.

The flow is idempotent for authored files: add missing dependencies and files, but never overwrite files a project may have extended. Client regeneration intentionally replaces only generated API outputs.

## Update flow

1. Run the sync script (or the project's `sync-api` task), passing `--url <name>=<url>` only when a schema location changed.
2. Run `flutter analyze`; repair handwritten mappings and repository calls, not generated files.
3. For a new entity, follow [adding-a-synced-entity.md](references/adding-a-synced-entity.md).
4. Check [gotchas.md](references/gotchas.md) before treating changed generated shapes as generator bugs.
5. Run focused sync tests and then the project quality gate.
