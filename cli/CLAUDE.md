# CLAUDE.md

Guidance for working on the `agentry` CLI in `cli/`. The repo-wide guidance is in the root `CLAUDE.md`.

## Commands

Run from `cli/` (the npm workspace root; one `npm install` links every package):

```bash
npm install                  # deps for the CLI and all packages/*
npm run build                # builds the web app (vite) into dist/web, then esbuild bundles src/bin/agentry.ts plus workspace code -> dist/bin/ (lazy TUI and web chunks)
npm test                     # builds dist/ once (globalSetup), then vitest runs the cli, core, tui and web projects
npx vitest run --project core   # one package's tests (cli | core | tui | web)
npm run typecheck            # tsc -p packages/core && tsc -p packages/tui && tsc -p packages/web && tsc -p .  (noEmit; esbuild does the emit)
npm run lint                 # biome lint .
npm run format               # biome format --write .
npm run check                # biome check . (includes the package boundary rules)
npm run pack:check           # builds, packs, checks the size budget, installs the tarball into a temp prefix, runs agentry --help/--version/status, and starts agentry ui from the install
npm link                     # puts `agentry` on PATH from dist/ (run npm run build first)
```

The CLI subprocess tests spawn the built `dist/bin/agentry.js`, which `npm test` builds first.

## Layout

npm workspaces. One published package (`@ersanyamarya/agentry-cli`, this folder). The `packages/*` are private and
their `exports` point at TypeScript source. They reach the tarball only by being bundled into `dist/bin`, never as
`node_modules` entries. Only `cli/package.json` carries the release version; the workspaces stay `private: true` at `0.0.0` (`pack:check` asserts `private`).

- `src/bin/agentry.ts`: command router; imports `@agentry/core/*` and lazily `@agentry/tui`
- `packages/core/` (`@agentry/core`, imported per file as `@agentry/core/<file>`): command modules; `types.ts` holds config shapes; `version.ts` finds the CLI's `package.json` by walking up; `renames.json` is imported as JSON (inlined by the bundle); `data.ts` (`createData`) is the facade both UIs call
- `packages/core/src/agents-reconcile.ts`: makes each present agent (Copilot when `$COPILOT_HOME` or `~/.copilot` exists, OpenCode when its folder exists) match Claude's user skills, agents, rules and MCP servers for a scope. `createReconcile(paths, options)` gives `plan({ scope })`, `previewLines(plan)` and `apply(plan, { yes, dryRun })`; the scope is a list of `{ kind, name, after }` or `"all"` (`agentry sync`). `withAgents(paths, scope, run, options)` wraps a Claude mutation: it prints the agent lines after the mutation's own preview and reconciles only when the mutation exited 0 and was not a dry run. Agent writes go through the two share engines (`copilot-share.ts`, `opencode-share.ts`) and the fix engine, with `origin: "reconcile"` in the backup manifest, so a bare `fix --undo` skips those sets. `other`, `setup` and `changed` items are never touched; refusals are notes, and only a failed write exits 1. Tests: `packages/core/src/test/agents-reconcile.test.ts`, `src/test/sync.test.ts` (spawn)
- `packages/core/src/sync-command.ts` (`createSyncCommand`, `(SYNC_USAGE, runSync)` in the router): `agentry sync` is `reconcile({ scope: "all" })`, with `--dry-run`, `--yes` and `--json` (`version: 1`, `targets`). `share-drift.ts` gives the read-only drift of each recorded share (`gone`, `changed`, `outdated`, `ok`) and `agentsStatus`, the per-agent count behind `status` and the sidebar. Tests: `packages/core/src/test/share-drift.test.ts`, `sync-command.test.ts` and `src/test/sync.test.ts` (spawn)
- Other coding agents: `harnesses.ts` (the table; a new agent is one entry), `harness-detect.ts` (what is installed), `harness-choices.ts` (`harnesses.json`: which are on, which differences to keep), `harness-skills.ts` (skill folders, links, drift and engine; store `skill-links.json`; never writes into a folder that resolves to Claude's) `harness-instructions.ts` (CLAUDE.md and the user rules as one marked section in each agent's own file; store `instructions.json`; bytes outside the markers never change), `harness-mcp.ts` (user MCP servers in the files of Codex, Antigravity and Cursor; store `harness-mcp.json`; entries only name variables; facts in `docs/harness-config-sources.md`), `toml-edit.ts` (one `[mcp_servers.<name>]` table as text, checked by parsing) and `harness-toggle.ts` (`agentry harness on|off`). `agents-reconcile.ts` tells agents apart only in `targetsOf`. Tests: `harness-detect.test.ts`, `harness-toggle.test.ts`, `harness-instructions.test.ts`, `harness-mcp.test.ts`
- `packages/core/src/mcp-cost.ts` (`createMcpCost`, `agentry mcp cost`): plans, previews and prints; `mcp-probe.ts` reads a server's instructions and tools (stdio, or HTTP through `mcp-http.ts`; `server/discover` first, `initialize` for older servers) and `mcp-cost-store.ts` keeps the last result for `status` and both UIs. Only `mcp cost` may start a server. Tests: `mcp-cost.test.ts`, `mcp-probe.test.ts` (with `helpers/fake-mcp-server.mjs`), `mcp-http.test.ts`
- `packages/core/src/context-load.ts` (`contextLoad`): what a session loads before the first prompt, by source; the load bar in both UIs (`components/load-bar.tsx` in tui and web)
- `packages/core/src/open-file.ts` (`openFile`, the web's "Open in editor"): opens a file `load` lists in a windowed editor and refuses any other path; `createData().openFile` builds the list. The terminal UI uses `tui/src/editor.ts` instead
- Copilot sharing core: `copilot-share.ts` (engine and state for skills, agents and rules; the `copilot-shares.json` ownership store in `<config dir>/agentry/`, next to `parked-mcp.json` and `parked-hooks.json`, lists only what agentry wrote, so unshare and undo never touch other files), `copilot-rules.ts` (rule to instructions mapping), `copilot-mcp.ts` (MCP translation) and `jsonc-edit.ts` (port of `scripts/lib/jsonc-edit.mjs`; keep the two in step). Trust is not in core: setup's `--trust <dir>` writes `trustedFolders` in `<ch>/config.json`
- OpenCode sharing core: `opencode-share.ts` (engine and state for MCP servers, rules and agents; store `opencode-shares.json`), `opencode-mcp.ts` (Claude→OpenCode MCP translation) and `opencode-agents.ts` (pure translation: `translateOpenCodeAgent`, mapped frontmatter, a why-not or a warning per field)
- `packages/core/src/inventory/`: readers for skills, MCP servers, hooks and plugins, `copilot.ts` for what GitHub Copilot loads (spec: `docs/copilot-config-sources.md`) and `opencode.ts` for what OpenCode loads (spec: `docs/opencode-support.md`)
- `packages/tui/` (`@agentry/tui`, exports `run` from `src/index.tsx`): Ink UI in TSX (`app.tsx`, `components/`, pure helpers such as `rows.ts`, `icons.ts`, `theme.ts`)
- Other agents in the TUI: no per-agent keys, columns or flows. Every Skills, MCP, Agents and Rules change goes through the facade, whose previews carry the agent lines ("Copilot: link skill x"). `components/sidebar.tsx` shows one line per entry of `load().otherAgents` ("Copilot: in sync", "OpenCode: 2 differ"; words in `messages().sidebar`).
- `packages/web/` (`@agentry/web`): TanStack Start app and its local server. `src/serve.ts` + `src/serve/` are the token/cookie/Host/Origin server the CLI imports as `@agentry/web/serve`; `src/contract/` is the oRPC contract, `src/server/router.ts` implements it over `createData`; `components/app-header.tsx` is the top bar and shows each present agent (`load().otherAgents`); `src/components/` the screens (shared `list-screen`, `details-panel`, `preview-flow`); `src/components/ui/` is shadcn output, kept as shipped. Design: `DESIGN.md` at the repo root (look) and `docs/web-ui-design.md` (layout, server)
- User-visible text: `packages/core/src/messages.ts` and `messages/en.ts` (the `terms` glossary and typed messages, English only today, read through `@agentry/core/messages`). TUI and web take every word from there; `src/test/messages-guard.test.ts` fails on new hard-coded user-facing text in tui and web
- Boundaries (Biome `noRestrictedImports` overrides plus `noUndeclaredDependencies` per `package.json`): core imports no `react`, `ink*` or `@tanstack/*`; tui and web import `@agentry/core/*` only, never each other
- Tests sit with the package whose code they import: `packages/core/src/test/` (in-process lib tests), `packages/tui/src/test/` (`tui-*.test.ts`, helper `helpers/tui.tsx`), `src/test/` (tests that spawn the CLI: router, scan, shelf and the other command tests, `tui-pty`, `tui-loader`)
- `src/test/helpers/`: shared by every package's tests: `fixture.ts` and `fake-claude.ts` build temp HOME and project dirs, `paths.ts` locates the CLI root and bin, `build.ts` is the vitest globalSetup, `pty-run.py` drives the TUI in a pty
- `vitest.config.ts` (projects `cli`, `core`, `tui`, `web`), `tsconfig.base.json` (shared options, `noEmit`) extended by each `tsconfig.json`, `biome.jsonc` covers all packages
- Usage: `usage-claude.ts` (Claude Code's logs) and `usage-opencode.ts` (OpenCode's SQLite database, read-only) take names, ids, times and folders only, never text from a session; `usage-store.ts` (cache per log and session in `<cacheDir>/usage.json`; `read` refreshes it, `cached` never opens a log), `usage-match.ts` (`withUsage`: puts the uses on skills and servers for `usage`, `status`, `doctor` and both UIs), `usage-words.ts` (wording, browser-safe), `usage.ts` (`agentry usage`). Only `agentry usage` and the UIs' background `refreshUsage` read logs. Count by call id, and say "no use found", never "unused".
- `docs/`: design docs; `claude-config-sources.md` and `copilot-config-sources.md` are the specs for the inventory readers; `harness-config-sources.md` is the same for MCP servers in Codex, Antigravity, Cursor and Hermes; `opencode-support.md` is the OpenCode facts and security rules; `web-ui-design.md` is the web UI spec
- `dist/`, `node_modules/`: generated, git-ignored

## Conventions

- **Strict TypeScript.** `tsconfig.base.json` sets `strict`, `module` and `moduleResolution` to `nodenext`, `noEmit`. Do not add `any` or `@ts-nocheck`; `any` is allowed only in test folders (`src/test/`, `packages/*/src/test/`), and each use outside them needs a one-line comment.
- **ESM `.js` specifiers.** Relative imports end in `.js` (`import { x } from "./paths.js"`), even though the source is `.ts`. Cross-package imports use the package name without an extension (`@agentry/core/paths`), never a relative path into another package.
- **Bundle externals match `dependencies`.** Every `--external:` in the `build` script is in the root `dependencies` and the reverse also holds; workspace packages are root devDependencies and get inlined. A package's shared dependency ranges match the root's exactly.
- **Injectable dependencies.** Anything that touches the outside world (`run`, `out`, `confirm`, `now`, `readDefaults`) is a parameter with an explicit function type, so tests pass a fake.
- **Tests never touch the real home.** Use `src/test/helpers/` to set `AGENTRY_HOME` and `CLAUDE_CONFIG_DIR` to temp dirs. Never read the real `~/.claude` or `~/.copilot` (tests also clear `COPILOT_HOME`).
- **Words and keys.** User-facing words are the terms in `docs/glossary.md` ("your library", never "the library"; MCP servers, hooks and plugins are on or off); command names, flags (`--global`, `--group`) and JSON fields keep their names. Key tables live in `cli/README.md`; change them there and in the footer and help text together
- **Behaviour first.** Refactors and type work do not change control flow. Changes to what a command does are a separate, reviewed change.
- **User files are backed up.** Writes to settings, `.mcp.json`, skills or `~/.claude.json` go through the fix or backup path; backups under `~/.claude/backups/agentry` are user data. Never print secrets; `mask.ts` masks them.
- **MCP secrets never reach `<ch>/mcp-config.json` as literals.** `copilot-mcp.ts` turns a secret in env, headers or args into a `${...}` reference (Copilot expands those fields; the user sets the variable in Copilot's environment). A secret in `command` or `url` is refused, since Copilot does not expand those. Previews go through `mask.ts`.
- **Lint and format with Biome.** `biome.jsonc` extends Ultracite (`ultracite/biome/core` and `ultracite/biome/react`). Run `npm run check` before committing. Rule exceptions in `biome.jsonc` have a comment saying why; add one for any new exception.
- **No `Co-Authored-By` or AI attribution** in commits or PR text.
