# One action, every agent

Turning a skill, agent, rule or MCP server on or off through agentry (CLI, terminal UI or web UI) also applies it to every agent installed on the machine: Claude Code, GitHub Copilot and OpenCode. Claude's user-level config stays the source of truth. The per-agent commands, keys, columns and the per-repo Copilot trust toggle are gone. `setup.sh` wires every detected agent in one `config` part. When every phase is done, `agentry shelf on x --global` previews and applies the Claude link plus the Copilot link in one step. OpenCode reads Claude's skills itself, so it needs nothing. `agentry sync` makes every agent match Claude again after edits made outside agentry.

## How to use this plan

- One phase per coordinator session, in order. Tick a task's box (`[ ]` → `[x]`) in the commit that finishes it.
- Branching: work on the current branch, `main`. Make one commit per phase, adding files by explicit path (never `git add -A`), with no AI attribution in the message. Nothing is pushed or published.
- **Model column:** `claude-agent/haiku` mechanical, `claude-agent/sonnet` normal implementation, `claude-agent/opus` only for:
  - Phase 1 row 1 (`agents-reconcile.ts`): it writes, refreshes and deletes files in Copilot's and OpenCode's user config on every later mutation. An ownership mistake there deletes user-written config, and a diff review does not catch that reliably.
  - Phase 6 row 2 (setup uninstall over old manifests): it removes entries from users' agent configs, and installs made with 0.8 recorded `copilot` and `opencode` as separate manifest parts that must still uninstall exactly.
- **Roster:** small = `claude-agent/haiku`, mid = `claude-agent/sonnet`, large = `claude-agent/opus`.
- **The coordinator runs on `claude-agent/sonnet` and never switches model** (the prompt cache is per model). `claude-agent/sonnet` rows run inline.
- **`claude-agent/haiku` and `claude-agent/opus` rows run as subagents.** In OpenCode, call the subagent tool with `model` set to the row's ID (for example `claude-agent/opus`). The brief must stand alone: give the task row, the files, the phase's "Done when" check, the Design section below and, for `claude-agent/opus`, its reason. The coordinator reviews the diff, runs `cd cli && npm run check && npm run typecheck && npm test` (plus the script tests in Phase 6), then ticks the box.
- **Batch:** consecutive `claude-agent/haiku` rows on nearby files go to one subagent; a lone one-file `claude-agent/haiku` row runs inline. Subagents on the same files run one after another.
- A task runs in its own session (a new OpenCode session with the tier's model) only if the user wants to steer it.
- Phase 6 (`scripts/`) shares no files with Phases 3 to 5 (`cli/`) and may run in parallel with them; ask the user before creating a worktree.
- Ask before going beyond a phase's tasks. Log decisions and surprises in "Decisions log".

## Design

Verified against the code on 2026-12-04.

- **What each agent gets from a Claude user item** (the engines stay as they are inside):

  | Claude user item | Copilot (`copilot-share.ts`, store `copilot-shares.json`) | OpenCode (`opencode-share.ts`, store `opencode-shares.json`) |
  |---|---|---|
  | skill in `~/.claude/skills/<name>` | link `<ch>/skills/<name>`. Copilot does not read `~/.claude/skills`, and `~/.agents/skills` is skipped under a non-default `COPILOT_HOME` (`docs/copilot-config-sources.md`) | nothing: OpenCode reads `~/.claude/skills` itself |
  | agent `~/.claude/agents/<name>.md` | link `<ch>/agents/<name>.md` | generated `<oc>/agents/<name>.md` (`opencode-agents.ts`), owned by sha256 |
  | rule `~/.claude/rules/<name>.md` | written `<ch>/instructions/<name>.instructions.md` | one literal `instructions` entry in `opencode.json(c)` |
  | MCP server in `~/.claude.json` top-level `mcpServers` | translated entry in `<ch>/mcp-config.json` (`copilot-mcp.ts`) | translated entry in `opencode.json(c)` (`opencode-mcp.ts`) |

- **Reconcile, not share.** A new core module, `packages/core/src/agents-reconcile.ts` (`createReconcile(paths, options)`), makes each present agent match Claude for a given scope. Each Claude user item ends up in one of these outcomes:
  - present and not shared, so it gets shared;
  - shared but changed in Claude (drift `outdated`), so it gets unshared and shared again;
  - recorded as shared but gone from Claude (drift `gone`), so it gets unshared.
  - It reuses `copilotDrift` and `opencodeDrift` (`share-drift.ts`), `shareState` and `mcpShareState` (`copilot-share.ts`), `opencodeRuleStates`, `opencodeAgentStates` and `opencodeMcpStates` (`opencode-share.ts`), and the engines' `share`/`unshare`.
  - It never touches an item whose state is `other` (something agentry did not write) or `setup` (setup's manifest owns it), or whose drift is `changed` (edited outside agentry). It reports these, the same way `sync` does today.
- **Scope.** `scope` is a list of `{ kind, name, after: "present" or "absent" }` from the mutation, or `"all"`, which `agentry sync` uses. In a dry run the Claude change has not happened yet, so the plan uses `after` instead of reading that item from disk. An apply reads disk, because the Claude write has already happened.
- **Refusals are notes, not failures.** Some agent steps are refused: a secret in `command`/`url`, a model alias, a Copilot repo agent of the same name, or an `other` copy. Reconcile prints "Copilot: skipped mcp/foo: <why>" and the mutation still exits 0. Only a failed write gives exit 1.
- **Absent agent = skipped silently.** Copilot counts as present when `paths.copilotDir` (`$COPILOT_HOME` or `~/.copilot`) exists, and OpenCode when `paths.opencodeDir` exists. This is the same test `sync` uses today. Copilot no longer has to be signed in (the UIs gated on `signedIn`).
- **Only user scope reconciles.** Project items need nothing: Copilot and OpenCode read `.claude/skills` and `.mcp.json` in the repo themselves. Plugins and hooks do not reconcile either: the engines refuse plugin items, and neither agent takes Claude hooks or plugins.
- **Mutations that reconcile** (router `cli/src/bin/agentry.ts` and facade `packages/core/src/data.ts`):
  - **Skills and library agents:** `shelf on`, `shelf off` and `shelf off --all`, each with `--global` (shelf links `skills` and `agents`). `shelf shelve`, `unshelve`, `promote`, `demote` and `remove` without `--project`. `scan --remove-skill --global`. In the facade: `toggleShelf` with `global`, `moveSkill`, `shelveSkill`, `unshelveSkill`, `promoteSkill`, `demoteSkill` and `removeSkill`.
  - **MCP servers:** `mcp add` (user scope), `mcp set`, `mcp remove`, `mcp enable` and `mcp disable`. In the facade: `applyMcp`, `applyMcpRemove`, `applyMcpAdd` and `applyMcpSet`, with the matching `preview*` methods.
  - **Catalog and rules:** `catalog add` (agent, rule, user-scope MCP), `catalog update` (agent, rule, MCP; content changes make Copilot's rule copies and OpenCode's agents `outdated`) and `catalog remove agent/...` without `--project`. `rules remove` on a user rule. `backups restore` of a user skill, agent or rule. In the facade: `addFromCatalog`, `updateFromCatalog`, `removeAgent`, `removeRule` and `restoreBackup`.
  - **Fixes and undo:** `fix`, `scan --fix` and `fix --undo`, with scope taken from the files the set wrote: `~/.claude.json` means every user MCP server, and a path under `~/.claude/skills`, `agents` or `rules` means that item. In the facade: `applyFix` and `applyUndo`.
- **Preview and backups.** The mutation's own preview is followed by the agent lines ("Copilot: link skill x", "OpenCode: add MCP server y"). `--yes`, `--dry-run` and the confirm question cover both. Agent writes keep going through the engines' fix runs (backup, verify). They are marked `origin: "reconcile"` in the backup manifest. A bare `fix --undo` skips reconcile sets, undoes the newest other set and then reconciles its scope, so agents stay derived state. A reconcile set can still be undone by its timestamp.
- **`agentry sync`** is `reconcile({ scope: "all" })`. It now also shares Claude user items that were never shared, and it loses `--to`. Its JSON keeps `version: 1` and the `targets` array.
- **Removed:**
  - **CLI:** `agentry copilot` (status, share, unshare, trust, untrust) and `agentry opencode` (status, share, unshare). The files go too: `copilot-command.ts`, `opencode-command.ts`, `copilot-trust.ts`, and the facade's trust path and `isCopilotRunning`.
  - **Terminal UI:** the `C`, `T` and `O` keys, the Copilot and OpenCode cells, `copilot-flow.tsx` and `opencode-flow.tsx`.
  - **Web UI:** the `components/copilot.tsx` and `components/opencode.tsx` columns and keys, the sidebar switch, and the contract groups `copilot` and `opencode`.
  - In their place, both UIs and `agentry status` show one line per present agent, such as "Copilot: in sync" or "OpenCode: 2 items differ (agentry sync)".
- **Setup:** `ALL_PARTS` becomes `agentry trail context-mode config`.
  - `config` also runs the Copilot apply step, context-mode for `copilot-cli` and the OpenCode apply step, each only when that agent is detected (the current checks stay).
  - `--only copilot` and `--only opencode` still work as aliases for `config`, with a one-line notice. `--trust <dir>` stays and goes with `config`.
  - The manifest keeps its `copilot` and `opencode` keys, so 0.8 installs still uninstall.

## Ground rules

- **Stack:** Node 24.15+, TypeScript strict with ESM `.js` specifiers, npm workspaces in `cli/` (`packages/core`, `packages/tui`, `packages/web`), and Biome through Ultracite. Setup is bash (it must run under macOS `/bin/bash` 3.2) plus Node `.mjs` in `scripts/`.
- **Layout:**
  - **Core:** new core code goes in `packages/core/src/` (imported as `@agentry/core/<file>`). The router only parses.
  - **UIs:** user-facing words go in `packages/core/src/messages/en.ts`. `src/test/messages-guard.test.ts` fails on hard-coded text in tui or web. Keys are listed in `cli/README.md`, and change there and in the footer and help together.
- **Testing:**
  - **CLI:** `cd cli && npm run check && npm run typecheck && npm test` (one package: `npx vitest run --project core`), plus `npm run pack:check` at the end of each phase that changes the bundle.
  - **Scripts:** `node scripts/check-bundles.mjs && node --test scripts/test/*.mjs`, `bash scripts/test/setup.test.sh`, `/bin/bash scripts/test/setup.test.sh`, `sh scripts/test/trail-autobuild.test.sh`.
  - **Fixtures:** tests use `src/test/helpers/fixture.ts` with temp `AGENTRY_HOME`, `CLAUDE_CONFIG_DIR`, `COPILOT_HOME` and `XDG_CONFIG_HOME`. They never read the real `~/.claude`, `~/.copilot` or `~/.config/opencode`.
- **Safety:**
  - **Ownership:** only items recorded in `copilot-shares.json` or `opencode-shares.json` that still match are ever changed or removed, and setup removes only manifest entries that are unchanged.
  - **Writes:** every write goes through the fix engine (preview, backup under `~/.claude/backups/agentry`, verify).
  - **Secrets:** they never reach Copilot or OpenCode files as literals, and previews go through `mask.ts`.
- **Facts already verified, and their specs:** Copilot's load paths are in `cli/docs/copilot-config-sources.md` and OpenCode's in `cli/docs/opencode-support.md`. The fix manifest format is in `fix.ts` (`tool`, `createdAt`) and its ordering in `fix-undo.ts`, which sorts by `createdAt` and undoes the newest. `FixOptions` is in `packages/core/src/types.ts`.

## Phase 1: Reconcile engine and `agentry sync` for every agent

**Value:** `agentry sync` makes Copilot and OpenCode match Claude's user skills, agents, rules and MCP servers. It shares new items, refreshes changed ones, removes gone ones and leaves user-written config alone. A bare `fix --undo` no longer lands on an agent-only backup set.
**Done when:**
- With a fixture home holding a Claude skill, agent, rule and MCP server: `agentry sync --dry-run` lists the Copilot and OpenCode steps, and `agentry sync --yes` applies them. A second `sync` reports "nothing to do".
- Deleting the Claude rule and running `sync --yes` removes only agentry's copies, and a hand-written `<ch>/instructions/x.instructions.md` survives.
- `sync --to opencode` exits 2.
- `npx vitest run --project core` and `src/test/sync.test.ts` pass.

| Done | Task | Model |
|---|---|---|
| [x] | Add `packages/core/src/agents-reconcile.ts`: `createReconcile(paths, options)` with `plan({ scope })` (scope is a list of `{kind, name, after}` or `"all"`), `previewLines(plan)` and `apply(plan, { yes, dryRun })`, exactly as the Design section says. Agent detection, the per-item outcome, the `other`/`setup`/`changed` items left alone, refusals as notes and the exit-code rule all live here; the two share engines are called unchanged. | claude-agent/opus |
| [x] | Add an optional `origin` to `FixOptions` (`types.ts`) that `fix.ts` writes into the manifest. Reconcile passes `origin: "reconcile"` through to both engines' `createFix`. `fix-undo.ts`: a bare undo skips reconcile sets (an explicit timestamp still selects them), and `--list` and `backups list` show them as "agents". Tests in `src/test/fix-undo.test.ts`. | claude-agent/sonnet |
| [x] | Tests `packages/core/src/test/agents-reconcile.test.ts`: share on add, refresh on change, unshare on gone, an absent agent skipped, `other` and `setup` copies untouched, `changed` left alone, a refused MCP server reported with exit 0, and the dry-run `after` hint with no source on disk. | claude-agent/sonnet |
| [x] | Rewrite `sync-command.ts` as `reconcile({ scope: "all" })`, keeping its JSON shape and exit codes. Remove `--to`, `SYNC_TARGETS` and the `to` value in `runSync` (`src/bin/agentry.ts`), and update `SYNC_USAGE` and the `sync` help lines. Update `packages/core/src/test/sync-command.test.ts` and `src/test/sync.test.ts`, including the new "shares unshared items" case. | claude-agent/sonnet |

## Phase 2: Every CLI and facade mutation brings the other agents along

**Value:**
- `agentry shelf on x --global` links the skill for Claude and Copilot in one previewed step.
- `mcp disable y` takes the server out of Copilot's and OpenCode's config too, and `mcp enable y` puts it back.
- The same goes for catalog, rules, backups restore, fix and undo, from the CLI and from both UIs (through `createData`).

**Done when:**
- In a fixture home with `~/.copilot` and `~/.config/opencode`:
  - `shelf on <skill> --global --dry-run` prints the Claude link line and "Copilot: link skill <skill>".
  - `mcp disable <srv> --yes` removes agentry's entries from `<ch>/mcp-config.json` and `opencode.json`.
  - A bare `fix --undo --yes` restores the server in Claude and the agents.
- Without either agent folder, the output is byte-identical to today's.
- Plugin and hook commands write nothing outside Claude.
- `npm test` passes.

| Done | Task | Model |
|---|---|---|
| [x] | Add `withAgents(paths, scope, run)` to `agents-reconcile.ts`: it prints the agent preview lines after the mutation's own preview, applies reconcile only when the mutation returned 0 and was not a dry run, and merges exit codes per the Design. Wire it in `runShelf` (`src/bin/agentry.ts`) for `on`, `off` and `off --all` with `--global`, and for `shelve`, `unshelve`, `promote`, `demote` and `remove` without `--project`. Scope comes from the resolved `ShelfItem`s (`shelf.ts` `resolveTarget`). Tests in `src/test/shelf.test.ts` and `shelf-scope.test.ts`. | claude-agent/sonnet |
| [x] | Wire `withAgents` for `mcp add` (user scope only), `set`, `remove`, `enable` and `disable` in the router's `mcp` branch (`mcp-edit.ts`, `mcp-toggle.ts` unchanged). Tests in `src/test/mcp-toggle.test.ts` and `mcp-edit.test.ts`, including a project-scope add that reconciles nothing. | claude-agent/sonnet |
| [x] | Wire `withAgents` for `runCatalog` (`add`, `update`, `remove`, user scope only), `runRules` (`remove` of a user rule), `runBackups` (`restore` of a user skill, agent or rule; read the copy's `meta.json` for kind and name) and `scan --remove-skill --global`. Tests in `src/test/catalog.test.ts`, `backups.test.ts` and `scan-skill.test.ts`. | claude-agent/sonnet |
| [x] | Reconcile after `fix`, `scan --fix` and `fix --undo`, with scope derived from the files the applied or undone set wrote (Design: `~/.claude.json` means every user MCP server, and a path under `skills/`, `agents/` or `rules/` means that item). Tests in `src/test/fix.test.ts`, `fix-undo.test.ts` and `scan-fix.test.ts`. | claude-agent/sonnet |
| [x] | Use `withAgents` in `packages/core/src/data.ts` for `toggleShelf` (when `global`), `moveSkill`, `shelveSkill`, `unshelveSkill`, `promoteSkill`, `demoteSkill`, `removeSkill`, `addFromCatalog`, `updateFromCatalog`, `removeAgent`, `removeRule`, `restoreBackup`, `previewMcp`, `applyMcp`, `previewMcpRemove`, `applyMcpRemove`, `previewMcpAdd`, `applyMcpAdd`, `previewMcpSet`, `applyMcpSet`, `applyFix` and `applyUndo`, so the preview lines include the agents. Add `agents: { name: "copilot" or "opencode", differ: number }[]` to `load()` (present agents only). Facade tests in `packages/core/src/test/`. | claude-agent/sonnet |

## Phase 3: One way in: remove the per-agent CLI commands

**Value:** The per-agent commands and the trust toggle are gone. `agentry copilot ...` and `agentry opencode ...` say "Unknown command" (exit 2), `agentry status` shows one line per present agent, and doctor hints name `agentry sync` and setup's `--trust`.
**Done when:**
- `agentry copilot status` and `agentry opencode share x` exit 2, and `agentry --help` lists neither, nor `--to`.
- `agentry status` prints "Copilot: in sync" or "Copilot: N items differ (agentry sync)" for each present agent.
- `grep -rn "agentry copilot\|agentry opencode" cli/packages cli/src` finds nothing.
- `npm run check && npm run typecheck && npm test` pass.

| Done | Task | Model |
|---|---|---|
| [x] | Delete `packages/core/src/copilot-command.ts`, `opencode-command.ts` and `copilot-trust.ts`, with their tests (`src/test/copilot.test.ts` and `src/test/opencode.test.ts` spawn tests, and `packages/core/src/test/copilot-trust.test.ts`). Delete the trust branch and `isCopilotRunning` in `data.ts` (`copilotRun`). In `src/bin/agentry.ts`, delete `runCopilot`, `runOpenCode`, `COPILOT_USAGE`, `OPENCODE_USAGE`, `COPILOT_ACTIONS`, `OPENCODE_ACTIONS`, their `listing` entries and their `USAGE` and example lines. Keep the reader tests (`packages/core/src/test/opencode.test.ts`, `copilot.test.ts`). Fix `src/test/router.test.ts` expectations. | claude-agent/haiku |
| [x] | Doctor hints in `doctor-rules.ts`. Change these and keep every finding message, because `fix-rules.ts` parses them:<ul><li>`copilot-untrusted-hooks`: `agentry copilot trust` becomes `setup.sh install --trust <dir>`.</li><li>`copilot-cannot-see` (both hints): name `agentry sync`.</li><li>The `opencode-stale-share` text: "agentry opencode unshare" becomes "agentry sync".</li></ul>Update the matching `share-drift.ts` why texts and `messages/en.ts` strings. Tests: `doctor-rules.test.ts`, `messages.test.ts`, `share-drift.test.ts`. | claude-agent/sonnet |
| [x] | `status.ts`: one line per present agent built from reconcile's `plan({ scope: "all" })` count. The `--json` output gains an additive `agents` array, and the existing `copilot` block is unchanged. Test in `src/test/inventory.test.ts`. | claude-agent/sonnet |

## Phase 4: Terminal UI without per-agent columns or keys

**Value:** In `agentry tui`, enabling or disabling a skill, MCP server, agent or rule shows and applies the agent lines in the normal preview. There are no `C`, `T` or `O` keys and no Copilot or OpenCode cells, and the sidebar shows one line per present agent.
**Done when:**
- `npx vitest run --project tui` passes, with the `tui-copilot.test.ts` and `tui-opencode.test.ts` cases removed and a new case: shelving a skill on globally shows "Copilot: link skill ..." in the preview.
- `src/test/tui-pty.test.ts` and `tui-widths.test.ts` pass.
- The footer, `?` help and `cli/README.md` key table agree.

| Done | Task | Model |
|---|---|---|
| [x] | Remove `packages/tui/src/copilot-flow.tsx` and `opencode-flow.tsx`, `copilotOf`, `copilotKeys`, `opencodeOf`, `opencodeKeys`, `opencodeHeader` and `opencodeShareOf` from `rows.ts`, and their cells and key handling in `skills-tab.tsx`, `inventory-tab.tsx`, `agents-tab.tsx`, `rules-tab.tsx`, `app.tsx`, `footer.tsx` and `help.tsx`. Restore the column widths used before the cells were added. Delete `tui-copilot.test.ts` and `tui-opencode.test.ts`, and update `tui-footer-keys.test.ts`, `tui-widths.test.ts` and `tui-sidebar.test.ts`. | claude-agent/sonnet |
| [x] | Sidebar (`components/sidebar.tsx`): one line per entry of `load().agents` ("Copilot: in sync" or "OpenCode: 2 differ"), words from `messages/en.ts`. Add a TUI test that the shelf preview shows the agent lines from the facade. | claude-agent/sonnet |
| [x] | Update the key table and Copilot/OpenCode paragraphs in `cli/README.md` and the terminal UI bullets in `cli/CLAUDE.md` to the new behaviour. | claude-agent/haiku |

## Phase 5: Web UI without per-agent columns, switch or contract groups

**Value:** `agentry ui` matches the terminal UI. Previews show the agent lines, there are no share checkboxes, columns or Copilot switch, and the sidebar shows one line per present agent. The facade no longer exposes per-agent share methods.
**Done when:**
- `npx vitest run --project web` passes, including `parity.test.ts` against `createData`.
- `copilot.test.tsx` and `opencode.test.tsx` are removed, and `screens.test.tsx` covers the agent lines in an MCP disable preview.
- `npm run pack:check` passes.
- `grep -rn "previewCopilot\|applyOpenCode\|copilotState\|opencodeState" cli/packages` finds nothing outside readers.

| Done | Task | Model |
|---|---|---|
| [x] | Remove `packages/web/src/components/copilot.tsx` and `opencode.tsx`, and their use in `skills-screen.tsx`, `mcp-screen.tsx`, `agents-screen.tsx`, `rules-screen.tsx` and `app-sidebar.tsx` (the switch). Show `load().agents` lines in the sidebar. Delete `copilot.test.tsx` and `opencode.test.tsx`, and update `screens.test.tsx`, `shell.test.tsx` and `skills.test.tsx`. | claude-agent/sonnet |
| [x] | Contract and server: drop the `copilot` and `opencode` groups (`contract/copilot.ts`, `contract/opencode.ts`, `contract/index.ts`). In `contract/load.ts`, replace the `copilot` and `opencode` state fields with an `agents` schema and keep `copilotStatusSchema` for status. Update `server/router.ts`, `test/router.test.ts`, `test/parity.test.ts` and `test/fixtures.ts`. | claude-agent/sonnet |
| [x] | `data.ts`: delete `copilotState`, `opencodeState`, `copilotRun`, `previewCopilot`, `applyCopilot`, `opencodeRun`, `previewOpenCode`, `applyOpenCode`, `CopilotCall` and `OpenCodeCall`, and drop their fields from `load()`. Delete `packages/core/src/test/data-copilot.test.ts`, or move its still-valid load cases to a facade test of `agents`. | claude-agent/haiku |

## Phase 6: `setup.sh` wires every detected agent in one `config` part

**Value:** One install sets up Claude, Copilot and OpenCode together: `setup.sh install --all` (or `--only config`) wires every detected agent, and `uninstall --only config` removes exactly what was recorded for all of them, including on machines installed with 0.8.
**Done when:**
- `bash scripts/test/setup.test.sh` and `/bin/bash scripts/test/setup.test.sh` pass with these cases:
  - `config` with only `~/.copilot` present, with only OpenCode present, and with both.
  - `--only copilot` printing the alias notice.
  - `--trust` with `config`.
  - An old manifest with separate `config`, `copilot` and `opencode` parts uninstalling cleanly while a user-edited entry survives.
- `node --test scripts/test/*.mjs` and `node scripts/check-bundles.mjs` pass.
- `setup.sh status` shows the agents under `config`.

| Done | Task | Model |
|---|---|---|
| [x] | `scripts/setup.sh`: `ALL_PARTS="agentry trail context-mode config"`.<ul><li>`step_apply_copilot`, `step_wire_context_mode_copilot` and `step_apply_opencode` gate on `has_part config` plus their existing detection.</li><li>`--only copilot` and `--only opencode` map to `config` with a one-line notice.</li><li>The `--trust` help says it goes with `config`, and `ask_trust` runs when `config` is selected and Copilot is detected.</li><li>The help text drops the two parts.</li><li>`status` prints the Copilot (with its context-mode line) and OpenCode lines under `config`.</li><li>The verify block and next-steps lines follow.</li></ul>`apply-global.mjs` keeps its `--copilot` and `--opencode` targets and manifest keys. | claude-agent/sonnet |
| [x] | Uninstall: removing `config` also runs `step_remove_copilot` and the OpenCode removal for manifest parts `copilot` and `opencode` when recorded (old and new installs alike). It forgets those keys afterwards, removes only unchanged entries, and keeps the `--remove-tools` behaviour for context-mode's `copilot-cli` wiring. Tests in `scripts/test/setup.test.sh` and `apply-global-remove.test.mjs` with a 0.8-style manifest. | claude-agent/opus |
| [x] | Update the existing `setup.test.sh` cases that name `--only copilot` or `--only opencode` or count parts, and the `scripts/README.md` part list. | claude-agent/haiku |

## Phase 7: Docs, release notes and a full verification pass

**Value:** The docs describe one action for every agent, the release is ready for the user to publish, and the whole repo passes its checks.
**Done when:**
- `node skills/skill-architect/scripts/validate.mjs skills/*/` passes.
- The full CLI and script test runs from Ground rules pass, and so does `npm run pack:check`.
- A manual pass in a temp home (with `~/.copilot` and `~/.config/opencode` folders) shows `shelf on --global`, `mcp disable`, `fix --undo` and `sync` behaving as in the Design.
- `grep -rn "agentry copilot\|agentry opencode\|only copilot\|only opencode" README.md CLAUDE.md cli skills scripts` finds only the alias notice and the changelog history.

| Done | Task | Model |
|---|---|---|
| [ ] | Update `README.md` (installer one-liners: drop `--only copilot` and `--only opencode`, keep `--trust`), `CLAUDE.md` (architecture and common commands), `cli/README.md` (commands, `sync`), `cli/CLAUDE.md` (layout: the removed modules, `agents-reconcile.ts`) and `skills/agentry/SKILL.md`, to match what shipped. | claude-agent/haiku |
| [ ] | Bump `cli/package.json` to 0.9.0 and add a `cli/CHANGELOG.md` 0.9.0 entry. Breaking: the `agentry copilot` and `agentry opencode` commands, `sync --to` and the UI share keys are removed. New: every enable and disable applies to all present agents, `sync` also shares new items, and setup has one `config` part. | claude-agent/haiku |
| [ ] | Add an "agentry: one action, every agent" section to `docs/decisions.md` from this plan's Decisions log, mark the superseded UI and command sections of `cli/docs/opencode-support.md` as replaced, then delete this plan file (`cli/docs/all-agents-plan.md`). | claude-agent/haiku |
| [ ] | Full verification: the Ground rules test commands and `pack:check`, then the manual temp-home pass from "Done when" with `npm link`, never touching the real home. Log the results and any surprise in `docs/decisions.md`. | claude-agent/sonnet |

## Out of scope

- A generic `Target` adapter layer or plugin system for more agents. The two engines stay side by side (YAGNI).
- New agents (Codex, Gemini and others) and per-agent opt-outs or a "share with only some agents" setting.
- Reconciling project-scope items, hooks or plugins.
- Two-way sync: reading edits made in Copilot or OpenCode back into Claude.
- Grouping doctor's Copilot and OpenCode rules under a new heading, or changing finding messages.
- A per-repo trust command or UI toggle of any kind. Setup's `--trust <dir>` is the only trust path.
- Merging the two `jsonc-edit` copies or the setup and core MCP translators.

## Decisions log

| Date | Decision |
|---|---|
| 2026-12-04 | Every enable and disable through agentry (skills, agents, rules and instructions, MCP servers) applies to every detected agent at once. There are no per-agent commands, toggles, columns or keys. Claude stays the source of truth. |
| 2026-12-04 | Disabling or removing an item also removes it from the other agents, but only what agentry created (recorded in `copilot-shares.json` or `opencode-shares.json` and still matching). Items in state `other` or `setup`, or with drift `changed`, are never touched. |
| 2026-12-04 | The per-repo Copilot trust toggle (`agentry copilot trust` and `untrust`, the TUI `T` key, the web sidebar switch) is removed. Only setup's `--trust <dir>` remains. `copilot-trust.ts` is deleted. |
| 2026-12-04 | `setup.sh` parts `copilot` and `opencode` fold into `config`, which wires every detected agent. `--only copilot` and `--only opencode` stay as aliases with a notice, so existing one-liners keep working. Manifest keys stay separate, so 0.8 installs uninstall. |
| 2026-12-04 | Correction to the earlier draft: Copilot does not read Claude's skills itself. It reads `<ch>/skills` and `~/.agents/skills`, and the latter only with the default `COPILOT_HOME`. So a user skill still gets a per-skill link in `<ch>/skills`. OpenCode is native for skills. |
| 2026-12-04 | Correction to the earlier draft: plugin commands do not reconcile, because neither engine can take plugin items. The full list of mutations that reconcile is in the Design section, verified against the router and `data.ts`. It adds shelve, unshelve, promote, demote, remove, catalog, rules remove, backups restore, `scan --remove-skill --global`, fix and undo. |
| 2026-12-04 | Refused agent steps (secrets in `command`/`url`, model aliases, repo-name clashes) are printed as notes and do not fail the Claude change. Only failed writes exit 1. |
| 2026-12-04 | Undo: reconcile backup sets carry `origin: "reconcile"`. A bare `fix --undo` skips them, undoes the newest other set and then reconciles, so agent files stay derived from Claude. |
| 2026-12-04 | `agentry sync` becomes the full reconcile: it now also shares never-shared Claude user items, and `--to` is removed. Its JSON shape is unchanged. Agent presence is "its folder exists", and Copilot need not be signed in. |
| 2026-12-04 | Release as 0.9.0 with one changelog entry, since commands are removed (pre-1.0 minor bump). Work on `main`, one commit per phase by explicit path, no attribution, nothing pushed. |
| 2026-12-04 | Phase 1 surprises: (a) `sync --json` items are `{kind, name, drift?, action}` with action `share`, `unshare`, `refresh`, `leave`, `skipped` or `failed`; ok items are no longer listed and a new share has no `drift`. (b) Without a TTY or after a declined confirm, `--json` reports `dryRun: true` (as before), inferred from "no step ran"; non-agent lines (rerun, declined) go to stderr in `--json` mode so stdout stays one JSON document. (c) `ReconcileApplyArgs` gained `sink(agent)` so `sync --json` can collect each agent's engine output. (d) `fix --undo --list` appends `agents` to a reconcile set's row, and `backups list` appends `, agents` to its detail (`messages.backups.fixSet` has an optional third argument). (e) The old `sync` tests that shared first through `agentry opencode share` now share through `sync --yes`, so they survive Phase 3. |
| 2026-12-04 | Phase 2 surprises: (a) `load()` already has an `agents` field (the Claude agent files), so the new present-agents list is `load().otherAgents: { name, differ }[]`; Phases 4 and 5 read `otherAgents`, not `agents`. Its `differ` is read sync from disk (`agentDiffer`: recorded shares not ok, Copilot links whose Claude source is gone, never-shared items), so an item an engine would refuse still counts; `sync` lists those as notes. (b) `withAgents(paths, scope, run, { dryRun, yes, confirms, ...ReconcileOptions })`: `scope` may be a function read after `run` (fix, `scan --fix` and undo take it from `scopeSince`, the files of the backup sets made or undone since a `setsSnapshot`). A dry run, or a preview-only run of a command that confirms (`confirms: true`, no `--yes`, no TTY), prints the agent lines from the `after` hints; a real run plans from disk (`reconcile.current`), prints the lines and applies with `yes: true`, because the mutation's own confirm already covered it. With no agent folder `withAgents` is exactly `run()`. (c) Scope items accept `name: "*"` (`ANY_NAME`) for every user item of a kind: `~/.claude.json` in a set means every MCP server. (d) The `after` hint cannot show a `refresh` in a `catalog update` dry run (disk still has the old copy, so the drift is `ok`); the real run does it. A fix, `scan --fix` or undo dry run prints no agent lines (the files are unknown before the run). (e) Scope helpers live next to the data they read: `shelf.scopeFor`, `catalog.scopeFor`, `rules.scopeFor`, `createMcpToggle().scopeFor` (a project-off switch or a project server is not an agent item), `backups.restoreTarget` plus `scopeOfFiles`. `loadSets` and `BackupSet` are exported from `fix-undo.ts`. (f) `main()` in the router hit the complexity limit, so the `mcp` and `scan` branches moved into `runMcp` and `runScan`; `runShelf` is async now. (g) Tests for catalog sit in `catalog-kinds.test.ts` (it has the agent and rule fixtures); fix and undo tests use the `shelf-duplicate` fix (a global skill identical to a shelf copy) as the Claude change that touches `skills/`; no contract change was needed, since parity still passes with `otherAgents` unlisted.
| 2026-12-04 | Phase 3 rows 2-3 surprises: (a) `status.ts` uses the sync `agentsStatus` (the same count as `load().otherAgents`) instead of async `plan({ scope: "all" })`, so `run` and `collect` stay sync; the count is the same measure, but it includes items an engine would refuse. (b) `--json` always carries `agents` (`[]` without agent folders), so the key-list test gained `agents`; the human output is unchanged without agent folders. (c) `messages.reconcile`-style words live in a new `agentStatus` block of `en.ts`. (d) `entryMoved` lost its unused `name` argument (the new text says only `agentry sync`). (e) The untrusted-hooks hint is `setup.sh install --trust <project root>`, with the real root filled in. (f) Removed the unused trust strings (`copilot.trust`, `keys.trust*`, `preview.trust/untrust`); the help line `T` in `copilot.help` is left for Phase 4. |
| 2026-12-04 | Phase 4 surprises: (a) The TUI work was reverted by reverse-applying the Copilot and OpenCode TUI commits (`git apply -R`), which restored the old widths (info column 9, no Copilot/OpenCode cells); one rows.ts hunk needed hand removal. (b) Sidebar words are new `sidebar.agentNames/agentInSync/agentDiffer` in `en.ts` ("OpenCode: 2 differ"), not `agentStatus.differ`, which ends in "(agentry sync)" and is too long for the rail. (c) The TUI applies shelf toggles directly with no preview step, so the new test checks the notice after `g` ("Copilot: link skill trim") and the rail line. (d) The `copilot` and `opencode` message blocks in `en.ts` (help, keys, cell, detail, column) were left: web and `messages.test.ts` still import them until Phase 5. (e) The README sentence "the terminal UI and the web UI show the Copilot column..." was removed, though the web still has it until Phase 5. (f) The plan says `load().agents`; the field is `otherAgents`. |

| 2026-12-04 | Phase 5 surprises: (a) Reverse-applying the web commits whole (`84d2fbe`, `cb15e41`, `babae55`, `78ff7fa`) worked for `components/` only; `babae55` also holds the Skills-only scope switch and `78ff7fa` the `table-fixed` fix, so both were kept by hand (never reverse the sidebar and `list-screen.tsx` blindly), and the contract, server and tests were edited by hand. (b) `lib/copilot.ts` and `lib/opencode.ts` were deleted with their components; nothing else used them. (c) `copilotStatusSchema` was already in `load.ts`; nothing to move. (d) `skills.test.tsx` needed no change. (e) The web router test for `copilot` and `opencode` groups became two `otherAgents` load tests; `data-copilot.test.ts` was deleted (its load cases are covered by `data-agents.test.ts`) and the `opencode.test.ts` facade block went with it. (f) In `en.ts`, only UI-only keys were removed (web blocks, copilot column/cell/detail/keys/help/preview, `opencode.ui`); `states`, `kinds`, `whyNot` and the engine words stay because `agents-reconcile.ts` and the share engines use them. |