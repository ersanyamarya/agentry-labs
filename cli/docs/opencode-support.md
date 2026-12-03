# OpenCode support

Design and phased plan for making `agentry` share Claude user items with OpenCode the way it already shares them with
GitHub Copilot. The Claude files stay the source of truth. This doc says what OpenCode reads natively, what needs a
translation, and the order to build it in.

Checked on 2026-12-03 against OpenCode 2.4.4 (desktop CLI, `opencode mcp list`) and the pages at
`opencode.ai/docs/{skills,instructions,config,agents,mcp-servers}`. Where the binary and the docs disagree, the binary
wins.

## How facts are marked

| Mark | Meaning |
|---|---|
| **[docs: skill]** | The Skills page. |
| **[docs: instructions]** | The Instructions page. |
| **[docs: config]** | The Config page (locations, precedence, variables). |
| **[docs: agents]** | The Agents page. |
| **[docs: mcp]** | The MCP servers page. |
| **[probe]** | A run on this machine with the real CLI (`opencode mcp list`, a temp config, `HOME` redirected). |
| **[file]** | Seen in the real files on this machine (shape only, no values). |
| **unconfirmed** | None of the above settles it. A safe default is given. |

`<oc>` below means the OpenCode config directory: `$XDG_CONFIG_HOME/opencode`, default `~/.config/opencode` on macOS
and Linux. `<repo>` is the git root.

## OpenCode home and overrides

- Global config, `AGENTS.md`, `agents/`, `commands/`, `skills/`, `plugins/` and themes all move with
  `XDG_CONFIG_HOME`. [docs: config] [docs: instructions] [file]
- `OPENCODE_CONFIG` points at an extra config file, loaded between the global and the project config. It is not the
  global file and does not move the global directory. [docs: config]
- `OPENCODE_CONFIG_DIR` is an extra directory searched like `.opencode` (agents, commands, plugins). It is loaded after
  the global config and `.opencode` directories, so it overrides them. It is not the global directory. [docs: config]
- The system directory (`/etc/opencode`, `/Library/Application Support/opencode` on macOS) overrides every user and
  project file. Managed preferences (MDM) override that. [docs: config]
- Project config is `opencode.json(c)` in the repo, or `.opencode/opencode.json(c)`. `.opencode` files override direct
  project files. [docs: config]
- `OPENCODE_DISABLE_CLAUDE_CODE=1` skips every `.claude` skill; `OPENCODE_DISABLE_CLAUDE_CODE_PROMPT=1` skips every
  `CLAUDE.md`. These two variables decide whether the compatibility below applies. [docs: instructions]

**Design consequence:** do not treat `OPENCODE_CONFIG_DIR` as the global directory. Write the global file at
`<oc>/opencode.json(c)`, and only touch `OPENCODE_CONFIG` when it is set and the user asks for it. Phase 1 must probe
the precedence before any write lands.

## What OpenCode reads from Claude files

| Claude file | Read by OpenCode | Mark |
|---|---|---|
| `~/.claude/skills`, `<repo>/.claude/skills` | yes, global compatibility / project compatibility | [docs: skill] |
| `~/.agents/skills`, `<repo>/.agents/skills` | yes | [docs: skill] |
| `~/.claude/CLAUDE.md` | global fallback, only when `<oc>/AGENTS.md` is absent | [docs: instructions] |
| `<repo>/CLAUDE.md` | fallback in a directory with no `AGENTS.md` | [docs: instructions] |
| `~/.claude/rules/*.md` | **no** | [docs: instructions] |
| `~/.claude/agents/*.md`, `<repo>/.claude/agents` | **no** (only `<oc>/agents` and `.opencode/agents`) | [docs: agents] |
| `~/.claude.json` → `mcpServers` | **no** | [docs: mcp] |
| `<repo>/.mcp.json` → `mcpServers` | **no** | [docs: mcp] |
| `~/.claude/settings.json` hooks | **no** (OpenCode has TS plugins, not shell hooks) | [docs: config] |

So skills and `CLAUDE.md` mostly work as they are. Rules, agents and MCP need help.

## User and repo locations

| What | User | Repo | Mark |
|---|---|---|---|
| Instructions | `<oc>/AGENTS.md`, plus `instructions[]` files/globs/URLs | `AGENTS.md`, `CLAUDE.md` fallback, `.opencode/AGENTS.md` | [docs: instructions] |
| Skills | `<oc>/skills/<id>/SKILL.md` or `<oc>/skills/<id>.md` | `.opencode/skills` | [docs: skill] |
| Agents | `<oc>/agents/<name>.md` | `.opencode/agents/<name>.md` | [docs: agents] |
| Commands | `<oc>/commands/<name>.md` | `.opencode/commands` | [docs: config] (**unconfirmed** for the user dir name) |
| MCP | `<oc>/opencode.json(c)` → `mcp.servers` | `opencode.json(c)` or `.opencode/opencode.json(c)` | [docs: mcp] [docs: config] |
| Plugins | `<oc>/plugins` | `.opencode/plugins` | [docs: config] |

Skill precedence, lowest to highest: built-ins, `.claude/skills`, `.agents/skills`, `<oc>/skills`, project
`.opencode/skills`, explicit `skills` entries. [docs: skill]

## Surface specs

### Skills: native, do not copy

OpenCode already advertises `~/.claude/skills` and `<repo>/.claude/skills`. [docs: skill] A share would duplicate the
skill and can shadow the Claude original, which is the opposite of what agentry wants.

- `agentry opencode status` reports these as `native` (loaded through Claude compatibility), not `shared`.
- `agentry opencode share <skill>` is a no-op with a clear line: nothing to copy, OpenCode already reads it.
- Offer `--copy` only if someone explicitly wants an OpenCode-owned copy. Do not build that in phase 1.

### Instructions and rules: one `instructions` entry per rule

OpenCode has no `rules/` directory. It loads `AGENTS.md` files and then the `instructions` array, which accepts files,
globs, `~/` paths, and HTTP(S) URLs. Entries from every config document are combined. [docs: instructions]

- Prefer `instructions` over writing a managed block into `<oc>/AGENTS.md`. A global `AGENTS.md` **shadows**
  `~/.claude/CLAUDE.md`; an `instructions` entry does not. [docs: instructions]
- `agentry opencode share <rule> --kind rule` adds `~/.claude/rules/<rule>.md` to `instructions` in the user config.
  Unshare removes exactly that entry.
- A `CLAUDE.md` share is the same mechanism: add `~/.claude/CLAUDE.md` to `instructions` if the user wants it even when
  a global `AGENTS.md` exists.
- Project rules are a project config change (`opencode.json` or `.opencode/opencode.json`), opt-in and committed by the
  user.

### Agents: copy or link, translate the frontmatter

OpenCode reads only `<oc>/agents/*.md` and `.opencode/agents/*.md`. [docs: agents] A share is a link (preferred) or a
generated file under `<oc>/agents/`.

Frontmatter mapping:

| Claude | OpenCode | Rule |
|---|---|---|
| `name` | path-derived ID, or `name` | Keep the file name stable; use `name` only if it differs. |
| `description` | `description` | Copy as is. |
| `model: sonnet\|opus\|haiku\|inherit` | `provider/model` | Needs a mapping table; omit to inherit when unknown. |
| `tools: Read, Grep, ...` | `permissions[]` | Translate allow/deny; unknown tools warn, never guess. |
| (body) | `system` (body) | Copy as is. |
| `mode` (none) | `mode: subagent` | Claude agents launched by Task are subagents. |

Do not silently drop an unsupported field: put the why-not in the preview, as `copilot-share.ts` does today.

### MCP: the real translation

OpenCode reads MCP only from its own config. V2 puts servers under `mcp.servers`; V1 put them directly under `mcp`
(still accepted). [docs: mcp] Trail 0.30.5 writes the V1 shape and OpenCode connects to it. [probe]

| Claude | OpenCode V2 |
|---|---|
| `{command, args, env}` | `{type:"local", command:[command, ...args], environment:env}` |
| `{type:"http", url, headers}` | `{type:"remote", url, headers}` |
| `{type:"sse", url, headers}` | `{type:"remote", url, headers}` (**unconfirmed** transport support) |
| entry absent from `mcpServers` | delete the agentry-owned entry |
| enabled | no `disabled` key |
| disabled | `disabled: true` |

Rules:

- Detect the shape already in the file (`mcp.servers` vs `mcp.<name>`) and preserve it. Never rewrite a user's V1 file
  into V2 as a side effect.
- Secrets: translate `${VAR}` (and a literal that names an env var) to `{env:VAR}`. OpenCode expands only `{env:...}`
  in JSON strings; `$VAR` is not expanded. [docs: mcp]
- Never write a literal secret into `environment`, `headers`, `command` or `url`. Refuse with the variable name and the
  `opencode service set env` hint, matching the Copilot rule.
- Set `oauth: false` when a header carries the credential, otherwise OpenCode starts an OAuth flow. [docs: mcp]
- Keep unknown keys (`cwd`, `pool`, `timeout`, `codemode`, `protocol`). Merge, do not replace the server object.
- Preserve comments and formatting: reuse `packages/core/src/jsonc-edit.ts`, which is already the port of
  `scripts/lib/jsonc-edit.mjs`. [file]
- After a write, tell the user the desktop service may need `opencode service restart`; the docs' own instruction
  examples say the server reads config at start. [docs: instructions]

### Hooks and plugins: not shareable

Claude hooks are shell commands in `settings.json`. OpenCode plugins are TypeScript modules loaded from `plugins/`.
[docs: config] There is no faithful translation, so report both as unsupported with a why-not, the way Copilot does for
project-only items. Do not generate a plugin from a hook.

### Commands: later, optional

Claude `commands/*.md` and OpenCode file commands both use a Markdown body as the prompt, but the frontmatter differs
(`allowed-tools` vs `permissions`, `argument-hint` vs `$ARGUMENTS` conventions). Treat commands as a later phase, after
agents, and only if users ask.

## Current agentry shape and the seam

`agentry` is Claude-first. Copilot support is a parallel share path:

- `packages/core/src/copilot-share.ts`: the engine, the `ShareChange` model, the ownership store
  (`<config>/agentry/copilot-shares.json`), and `sharePath`.
- `packages/core/src/copilot-mcp.ts`: Claude → Copilot MCP translation (`${VAR}` references, no literals).
- `packages/core/src/copilot-rules.ts`: rule → `*.instructions.md`, including `paths:` frontmatter.
- `packages/core/src/inventory/copilot.ts`: what Copilot loads.
- `packages/core/src/copilot-command.ts`: `agentry copilot status|share|unshare|trust|untrust`.
- `packages/core/src/data.ts`: `copilotState`, `previewCopilot`, `applyCopilot`.
- `packages/tui/src/copilot-flow.tsx` and `copilotOf` in `rows.ts`; `packages/web/src/components/agents-screen.tsx`.

Adding a second copy of that tree is the wrong move. Extract the differences instead:

```ts
export type TargetId = "copilot" | "opencode";

export interface Target {
  id: TargetId;
  label: string;
  /** The target's home (~/.copilot, <oc>). */
  home(paths: Paths): string;
  present(paths: Paths): boolean;
  /** Where a skill/agent/rule share lives, or undefined when the target reads Claude's copy natively. */
  sharePath(kind: Exclude<ShareKind, "mcp">, name: string): string | undefined;
  /** Rules are an instructions entry for OpenCode, a generated file for Copilot. */
  rules: "generated-file" | "instructions-entry";
  /** MCP is a config entry, not a file; each target owns its translation. */
  mcp: {
    read(paths: Paths): TargetMcpServer[];
    add(name: string, server: ClaudeMcpServer): ShareChange;
    remove(name: string): ShareChange;
  };
  supported: ReadonlySet<ShareKind>;
}
```

- `share-engine.ts` keeps the preview/confirm/backup/undo loop and the store, parameterized by a `Target`.
- `targets/copilot.ts` wraps today's mapping so `agentry copilot` behavior stays byte-identical.
- `targets/opencode.ts` is new.
- `copilot-share.ts` re-exports the old names until callers and tests move, so this is a refactor, not a rewrite.
- Do not build a plugin registry or dynamic loading. Two descriptors and a lookup table are enough.

### State model

Add one state to `ShareState`: `"native"`, meaning the target loads Claude's copy itself (OpenCode skills). Keep
`shared`, `notShared`, `other`, `setup`, `repoWins` unchanged.

Store per target, not one shared file:

```text
<config>/agentry/copilot-shares.json    existing, unchanged
<config>/agentry/opencode-shares.json   new, same version-1 shape
```

`opencode-shares.json` records the `instructions` entries added, the agent links/files written, and the MCP server
names with their entry hashes. Unshare and `agentry fix --undo` remove only what this store records.

## Phases

Each phase delivers something usable on its own. None of them change Copilot behavior.

### Phase 0, manual quick win (no code)

Add the two instruction entries to the user's OpenCode config so Claude's global memory and rules load even though
`~/.config/opencode/AGENTS.md` now exists:

```jsonc
{
  "instructions": ["~/.claude/CLAUDE.md", "~/.claude/rules/*.md"]
}
```

Acceptance: a session answers from `~/.claude/rules/trail.md` without a per-repo file. This is a user-config change,
not a CLI feature.

### Phase 1, read-only inventory and status

**Status:** implemented (`inventory/opencode.ts`, `opencode-command.ts`, `agentry opencode status [--json]`).

Deliverables:

- `packages/core/src/inventory/opencode.ts`: config parse (JSONC), `mcp.servers` (both shapes), `instructions`,
  `AGENTS.md`/`CLAUDE.md`, agents, skills discovered through compatibility and through `<oc>/skills`.
- `packages/core/src/paths.ts`: `opencodeDir` (`$XDG_CONFIG_HOME/opencode`, default `~/.config/opencode`), and the
  project config candidates.
- `agentry opencode status [--json]` in `src/bin/agentry.ts` and a small `opencode-command.ts`.
- `data.ts`: an `opencode` block next to `copilot`, with a load error that joins the top-level list.
- Types: `OpenCodeInventory`, `OpenCodeShareState` (or a generic `TargetStatus` if the seam lands first).

Behavior: reads only. Reports each Claude item as `native`, `shared`, `notShared`, or `other` with a why-not. Reports
MCP servers that exist in Claude but not OpenCode, and the reverse, without changing either.

Acceptance: `agentry opencode status --json` on this machine lists the compatibility skills, the two `instructions`
entries, the OpenCode MCP servers, and no writes. Tests use a temp `HOME` and `XDG_CONFIG_HOME`; the real home is never
read.

### Phase 2, MCP share and unshare

Deliverables:

- The MCP half of `targets/opencode.ts` (or `opencode-mcp.ts` if the seam is deferred).
- `agentry opencode share <server> --kind mcp` / `unshare <server>`.
- `opencode-shares.json`, reusing `ShareStore`.
- JSONC-preserving merge and atomic writes through the fix engine.

Acceptance:

- Sharing Claude's `context7` writes exactly
  `{type:"remote", url, oauth:false, headers:{CONTEXT7_API_KEY:"{env:CONTEXT7_API_KEY}"}}` and no literal secret.
- Sharing a stdio server writes `{type:"local", command:[...], environment:{...}}`.
- A V1 file stays V1; a V2 file stays V2.
- Unshare restores the previous bytes except for formatting the editor had to normalize, and leaves unrelated servers,
  comments and unknown keys alone.
- Preview writes nothing; confirm and `--yes` write through a backup set; `fix --undo` reverts.

### Phase 3, rules and agents

Deliverables:

- Rules: add/remove `~/.claude/rules/<name>.md` in `instructions`.
- Agents: link or write `<oc>/agents/<name>.md`; frontmatter mapping with a warning per unsupported field.
- `supported` set: `skill`, `rule`, `agent`, `mcp`; `skill` reports `native`.

Acceptance:

- Share/unshare a rule changes exactly one `instructions` entry.
- Share an agent produces a file OpenCode lists, or a why-not when the model or tools cannot be mapped.
- No skill is copied.

### Phase 4, setup, doctor and sync

Deliverables:

- `scripts/setup.sh --only opencode` (and `--all`): merge `global/mcp.json` into `<oc>/opencode.json(c)` with
  `{env:...}`, add the `instructions` entries, install nothing that compatibility already covers.
- `global/opencode/` for any fragment that must ship (likely empty if `instructions` covers it).
- `agentry doctor` checks: config parses, MCP shape valid, `{env:VAR}` variables exist in the service environment
  (`opencode service set env`), instruction files exist, agents parse, stale ownership entries.
- `agentry sync [--to copilot,opencode]` as a loop over targets; keep the per-target verbs.

Acceptance: a fresh machine with `--only opencode` gets context7 in `opencode mcp list` without a Claude MCP copy and
without a literal secret; uninstall removes only what the manifest recorded.

### Phase 5, TUI and web

Deliverables:

- Replace `copilotOf`/`copilotHeader` with `targetsOf(data)` and one cell per detected target.
- Add an OpenCode screen state mirroring the Copilot one; keep Copilot rendering unchanged when OpenCode is absent.
- Messages and glossary terms in `packages/core/src/messages/`; the messages guard test must pass.

Acceptance: with only Claude, the UI is unchanged; with OpenCode present, each row shows `native`, `shared` or the
why-not, and `S`/`C` applies to the focused target.

## Test plan

- Fixtures under `src/test/helpers/` set `AGENTRY_HOME`, `CLAUDE_CONFIG_DIR` and `XDG_CONFIG_HOME` to temp dirs. Never
  read the real `~/.claude`, `~/.config/opencode` or `~/.copilot`.
- JSONC fixture with comments, trailing commas and unknown keys; assert the merge preserves all three.
- A table test for MCP translation: stdio, http, sse, missing `args`, `${VAR}`, literal secret, V1, V2, `disabled`.
- Round-trip share → unshare → byte comparison; a second share is a no-op.
- Preview never writes; `--yes` writes; `fix --undo` restores.
- Spawn tests for `agentry opencode status --json`, `share`, `unshare`, usage errors and exit codes (0 done/previewed,
  1 refused, 2 usage), matching `src/test/copilot.test.ts`.
- No test asserts a version string; the probe steps in phase 1 record the version in the doc instead.

## Security rules

- A secret never reaches `opencode.json` as a literal. Env and headers become `{env:VAR}`; a secret in `command` or
  `url` is refused, because OpenCode does not expand those.
- Previews go through `mask.ts`.
- Writes are atomic and backed up; `fix --undo` is the documented reverse.
- The ownership store lists only what agentry wrote, so unshare never deletes a user's own server or agent.
- Never print a config value that looks like a secret, including in `--json` output.

## Risks and open questions

| Risk | Handling |
|---|---|
| OpenCode V2 is moving (config shape, paths, `codemode`) | Pin the doc to the tested version; detect shapes, never normalize. |
| `OPENCODE_CONFIG` / `OPENCODE_CONFIG_DIR` precedence | Phase 1 probes both; write the global file only, unless the user opts in. |
| SSE remote servers | Marked unconfirmed; refuse or warn until probed. |
| Windows global dir (`%APPDATA%` vs `~/.config`) | Out of scope until probed; document the gap rather than guessing. |
| Service caches config | Status says "restart the OpenCode service to apply"; doctor checks it. |
| Agent model IDs differ (`sonnet` vs `anthropic/...`) | Omit `model` (inherit) when unmapped, and say so in the preview. |
| Tool names differ (`Read`/`Bash` vs permissions) | Translate the known set; warn on the rest; never silently drop. |
| A user's `AGENTS.md` shadows `CLAUDE.md` | Prefer `instructions`; never write `AGENTS.md` for a rule share. |
| MDM/system config overrides user config | Report it in `status`; do not fight it. |

Probe list for phase 1:

```sh
# which file does this build actually read?
XDG_CONFIG_HOME=/tmp/oc-home opencode mcp list

# does an instructions glob load ~/.claude/rules/*.md?
# does OpenCode read .claude/agents? (docs say no)
# does a V1 mcp block and a V2 mcp.servers block both connect?
# is a remote SSE server accepted as type:"remote"?
```

## Non-goals

- Bidirectional sync or conflict resolution. Claude is the source of truth.
- Sharing hooks or plugins.
- Copying skills by default.
- Project-scope writes without an explicit request.
- Windows path parity before it is probed.

## Appendix, environment variables that matter

| Variable | Effect |
|---|---|
| `XDG_CONFIG_HOME` | Moves the global OpenCode directory (`<oc>`). |
| `OPENCODE_CONFIG` | Extra config file, between global and project. Not the global file. |
| `OPENCODE_CONFIG_DIR` | Extra directory searched like `.opencode`; overrides global and `.opencode`. |
| `OPENCODE_DISABLE_CLAUDE_CODE` | Skips every `.claude` skill. |
| `OPENCODE_DISABLE_CLAUDE_CODE_PROMPT` | Skips every `CLAUDE.md`. |
| `OPENCODE_DISABLE_PROJECT_CONFIG` | Skips project config and project `AGENTS.md`. |
