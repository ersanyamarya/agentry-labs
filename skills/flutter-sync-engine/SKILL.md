---
name: flutter-sync-engine
description: Scaffolds or extends an offline-first Flutter sync layer backed by an OpenAPI-generated Dart client and Hive, with queued writes, idempotency keys and version checks. Use for OpenAPI client generation, offline caching, local-first writes, schema regeneration, or adding a synced entity. Also use to explain or extend an existing instance of this engine.
argument-hint: "App folder, schema URL or the type to sync"
---

# Flutter Sync Engine

The engine, its tests and its rules are [gentlemans-stack](https://github.com/ersanyamarya/gentlemans-stack)'s, fetched from a
pinned release at install time; this skill keeps no copy.

Run every command from the Flutter app's folder (the one whose `pubspec.yaml` has `flutter:`). Stop if there is none.
Generated API files are outputs: regenerate them, never edit them.

## Choose the smallest scope

| Need | Action |
| --- | --- |
| Generate or refresh a REST client only | Do "Client" below and stop. No Hive, no engine. |
| Read saved data offline or accept offline writes | "Client", then "Engine". |
| Engine exists; add a type | Use the project's `add-synced-record` skill if it has one. Else follow [adding-a-synced-entity.md](references/adding-a-synced-entity.md). |
| Schema changed | Run the sync script or task, then `flutter analyze` and fix the record types and screens. |
| Explain behavior or an edge case | Read the app's `docs/sync-engine-rules.md` (without the engine, `install-engine.mjs --dry-run` names the release). |

## Client

1. Inspect `pubspec.yaml`, `swagger_parser.yaml`, `schemes/*.json`, `lib/data/api/` and any schema sync script or task, and
   reuse what is there.
2. Confirm the OpenAPI schema URL and the runtime API base URL with the user; never guess them. The root client class is the
   package name without `_app`, `_client` or `_flutter`, in PascalCase, plus `Api`.
3. Add only missing packages: `dio`, `retrofit`, `json_annotation`, `flutter_dotenv`; dev: `swagger_parser`,
   `build_runner`, `retrofit_generator`, `json_serializable`. Read the installed `swagger_parser` `CONFIGURATION.md` first.
4. Write the missing files, resolving every `__TOKEN__`:

| Source in `${CLAUDE_SKILL_DIR}/` | Destination |
| --- | --- |
| `assets/swagger_parser.yaml.template` | `swagger_parser.yaml` |
| `assets/build.yaml.template` | `build.yaml` |
| `assets/api_providers_riverpod.dart.template` if the app has Riverpod, else `assets/api_providers_plain.dart.template` | `lib/data/api/api_providers.dart`, unless the app already builds its clients elsewhere |
| `assets/env_snippet.txt` | `.env.example` and an existing `.env`, unless the app already configures base URLs |

5. Reuse the project's sync script, or write one in its scripting language: take `--url <name>=<url>`, download each schema
   to `schemes/`, remove only generated API outputs, run `swagger_parser`, `build_runner` and `dart format`.
6. Run it, then `flutter analyze`. Check [gotchas.md](references/gotchas.md) before calling a generated shape a bug.

## Engine

1. Read [server-contract.md](references/server-contract.md) and check the backend's schema and code. The engine
   needs idempotency keys and record versions. If they are missing, tell the user what the server must add and stop.
2. Ask whether the app may be used without signing in (G1 to G6).
3. `flutter pub add dio hive_ce hive_ce_flutter logging connectivity_plus`, plus `flutter_riverpod` for the app wiring. No Hive adapters or `hive_ce_generator`: rows are
   JSON text.
4. `node ${CLAUDE_SKILL_DIR}/scripts/install-engine.mjs` fetches a pinned gentlemans-stack release (the tag is `REF` in the
   script) and writes the engine into `lib/core/sync/`, its tests into `test/sync/` and its rules into
   `docs/sync-engine-rules.md`. It needs the network; if it fails it writes nothing, so report the error and do not write the
   engine by hand. It keeps existing files: compare and ask before `--force`. `--ref <tag>` takes another release, which can
   differ from what this skill describes. `--dry-run` lists the files. Without `flutter_riverpod` it leaves out
   `start_sync.dart` and `sync_providers.dart`.
5. Follow [wiring.md](references/wiring.md) to write the app's `SyncSession` (`--wiring` adds the stack's).
6. Follow [adding-a-synced-entity.md](references/adding-a-synced-entity.md) for each type the user named (starting from
   `assets/record_type.dart.template`). Invent none.
7. Add tests for the new types and the wiring from the "Tests" list in `docs/sync-engine-rules.md`, then run `flutter analyze` and
   `flutter test`.

Rows are not encrypted (S8), and on the web they live in memory, so a reload loses unsent changes (S7). Say so to the user.
