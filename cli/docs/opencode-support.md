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
| **[docs: permissions]** | The Permissions page (`opencode.ai/docs/permissions`). |
| **[docs: migrate-v1]** | The Migrate from V1 page (`opencode.ai/docs/migrate-v1`), section "Agent files" and "Permissions and tools". |
| **[docs: claude-subagents]** | Claude Code's subagent page (`code.claude.com/docs/en/sub-agents`), "Frontmatter reference". |
| **[context7]** | Context7 `/anomalyco/opencode` (the OpenCode site sources); used to cross-check a docs page. |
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

**Binary check, 2026-12-07, OpenCode 2.4.4** (desktop app CLI, `opencode-cli`; no `opencode` on `PATH`). 2.4.4 has no
`skill` or `debug skill` subcommand (`debug` offers `agents`, `config`, `heap-dump`, `paths`), so the probes used
`opencode api skill.list` (the same list the app uses). [probe]

- **Loads, confirmed on the real service.** `opencode api skill.list` against the running background service returned 16
  skills. The user skills `humanize-and-unslop`, `i-have-adhd`, `phased-plan` and `skill-architect` and the `synced/*`
  skills carry `path` under `~/.claude/skills/...`, while `~/.config/opencode/skills` was empty. So with nothing in
  `<oc>/skills`, OpenCode loads skills from `~/.claude/skills`. The three others (`opencode`, `report`, `browser`) are
  built in (`skill://` paths). This was a read-only request to the machine's real service; nothing was written.
- **Discovery paths, confirmed on a temp home.** A private server (`api --standalone`, `HOME` and `XDG_*` set to a temp
  dir, `--print-logs`) subscribed file watchers to `~/.claude/skills`, `~/.agents/skills`, `<oc>/skills`,
  `<repo>/.claude/skills` and `<repo>/.opencode/skills`, with one skill in each.
- **Not confirmed on the temp home.** The standalone server's `skill.list` returned `[]`, built-ins included, so it does
  not prove or disprove loading. Its list looks unpopulated in that mode (its `agent.list` was empty too). No model call
  was made (it needs auth and network), so "the model sees the skill in its prompt" is not checked.
- Result: `native` stays. No share is needed for skills.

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

#### OpenCode's agent file format (verified 2026-12-03)

Verified against the docs pages and Context7 only; no `opencode` binary was on `PATH` in this check, so nothing here is
**[probe]**.

- An agent file is Markdown with YAML frontmatter. The frontmatter takes the same fields as an `agents.<id>` config
  entry, plus an optional string `name`. The body becomes the agent's `system` prompt; do not write a `system` key in a
  Markdown agent. [docs: agents] [context7]
- The agent ID is the path under `agents/` without `.md` (`agents/team/reviewer.md` → `team/reviewer`). A string
  `name` overrides it. [docs: agents]
- V2 keys: `description`, `mode`, `model`, `permissions`, `steps`, `hidden`, `color`, `disabled`, `request`, `name`.
  [docs: agents]
- `mode` is `primary`, `subagent` or `all`; a new custom agent without `mode` is `primary`. [docs: agents] [context7]
- `model` is a string `provider/model`, with an optional `#variant` (`anthropic/claude-sonnet-5-5#high`). A subagent
  without `model` inherits the parent session's model. [docs: agents] [context7]
- `steps` is a positive integer, the maximum model steps. [docs: agents]
- `color` is a six-digit hex string (`"#ff6b6b"`). [docs: agents]
- **Tools are allowed or denied with `permissions`, not `tools` and not `permission`.** `permissions` is an ordered list
  of `{action, resource, effect}`; `effect` is `allow`, `ask` or `deny`; `*` and `?` are whole-value wildcards in both
  `action` and `resource`; the last matching rule wins; agent rules are appended after global ones. In frontmatter it is
  a YAML list of maps (`- action: edit` / `resource: "*"` / `effect: deny`). [docs: agents] [docs: permissions]
  [context7]
- `tools`, `permission`, `temperature`, `top_p`, `prompt`, `disable` and `maxSteps` are V1 agent fields, deprecated.
  A file that has any of `permissions`, `request`, `system` or `disabled` is read as V2, and V1 fields in it are ignored
  with only a log warning. **Never write a V1 field.** [docs: agents] [docs: migrate-v1] [context7]
- Every agent starts with the base policy `* allow`, then `read *.env` and `read *.env.*` ask, `read *.env.example`
  allow. `external_directory` is allowed by default and is checked before `read`/`edit` on a path outside the
  project. [docs: permissions]
- Built-in actions: `read`, `edit` (covers edit, write and patch), `glob`, `grep`, `shell`, `subagent`, `skill`,
  `question`, `webfetch`, `websearch`, `generate_image`, `external_directory`, `execute` (Code Mode), and
  `<server>_<tool>` for an MCP tool (server and tool keep letters, digits, `_` and `-`; any other character becomes
  `_`). There is no `list` action and no todo action in this table. [docs: permissions]

#### Instructions `~/` entries

An `instructions` entry starting with `~/` is resolved from the home directory. A relative entry is searched from the
workspace up to the project root, an absolute one is used as written (its file name may be a glob), and missing files
are skipped. [docs: instructions] So a rule share writes `~/.claude/rules/<name>.md` as is.

#### Frontmatter mapping

Claude keys from [docs: claude-subagents]; OpenCode keys from the facts above. "Warn" means the field is dropped and
the preview says so (one warning per field). "Why-not" means the share is refused and nothing is written.

| Claude key | OpenCode | Rule |
|---|---|---|
| `name` | file name `<oc>/agents/<name>.md`, no `name` key | Claude identity is `name`, not the file name. Write the file under the Claude `name` so the path-derived ID matches. Why-not if `name` is missing, or contains `/` or `\` (would nest the ID). |
| `description` | `description` | Copy as is. Why-not if missing (Claude skips such a file too). |
| (none) | `mode: subagent` | Always written. Without it the agent would be `primary`. |
| `model` | `model: provider/model` or omitted | See the model table. |
| `tools` | `permissions` (deny list) | See "Tools to permissions". |
| `disallowedTools` | `permissions` (deny rules) | See "Tools to permissions". |
| `maxTurns` | `steps` | Copy the positive integer. Why-not if not a positive integer. Close, not identical: on its last step OpenCode removes tools and asks for a summary. |
| `color` | none | Warn. Claude uses names (`red`, ...), OpenCode wants hex; no agreed mapping. |
| `permissionMode` | none | Warn. OpenCode has no per-agent permission mode. |
| `background` | none | No warning: OpenCode subagents always run in the background. |
| `mcpServers`, `hooks`, `skills`, `memory`, `effort`, `isolation`, `omitClaudeMd`, `initialPrompt`, `autoCompactWindow`, `experimental` | none | Warn, one per field. (`effort` could become a `#variant`, but variants are per provider and model.) |
| any other key | none | Warn. |
| (body) | (body) | Copied byte for byte; it becomes `system`. |

#### Model table

OpenCode model IDs are **provider-dependent**: `anthropic/claude-sonnet-5-5` names a model only when the user has the
`anthropic` provider; the same model is another ID through Bedrock, Vertex, OpenRouter or the `opencode` provider.
OpenCode has no `sonnet`/`opus`/`haiku` aliases, and a Claude alias resolves to a version that changes between Claude
Code releases and providers. [docs: agents] [docs: claude-subagents]

| Claude `model` | OpenCode | Kind |
|---|---|---|
| absent | omit `model` | Fine, no warning: both inherit the parent's model. |
| `inherit` | omit `model` | Fine, no warning: same meaning. [docs: agents] |
| `sonnet`, `opus`, `haiku`, `fable` | none | **Why-not**: an alias has no safe OpenCode ID. The message says: set a full model ID or `inherit` in the Claude file, then share again. |
| full Claude ID (`claude-opus-5-5`) | `anthropic/claude-opus-5-5` | **Warn**: assumes the `anthropic` provider; the preview names the written ID. |
| anything else (contains `/`, `#`, an ARN, unknown) | none | **Why-not**: never guess a provider. |

#### Tools to permissions

Claude `tools` is an allowlist (absent = every tool); `disallowedTools` removes tools. [docs: claude-subagents]
OpenCode has no allowlist field, so translate to **deny rules only**:

- `tools` present: for each action in the "managed set" `read`, `edit`, `glob`, `grep`, `shell`, `webfetch`,
  `websearch`, `subagent`, `skill` that no listed tool maps to, write `{action, resource: "*", effect: deny}`.
- `disallowedTools`: for each entry, write `{action, resource: "*", effect: deny}`.
- Never write `{action: "*", effect: deny}` followed by allows: a later `read * allow` would override the base
  `read *.env ask` rule, and `* deny` would also deny `external_directory`, so reads outside the project would fail.
  [docs: permissions]
- An action that maps from a tool in both `tools` and `disallowedTools` is denied (Claude: a tool listed in both is
  removed). [docs: claude-subagents]
- Neither key present: write no `permissions` key.

| Claude tool | OpenCode action | Note |
|---|---|---|
| `Read` | `read` | |
| `Write`, `Edit`, `MultiEdit`, `NotebookEdit` | `edit` | One action covers edit, write and patch, so `tools: Read, Write` without `Edit` still allows edits: warn. |
| `Bash`, `PowerShell` | `shell` | |
| `Grep` | `grep` | |
| `Glob` | `glob` | |
| `WebFetch` | `webfetch` | |
| `WebSearch` | `websearch` | |
| `Agent`, `Task` (old name) | `subagent` | `Agent(a, b)`: Claude ignores the list in a subagent; map to `subagent` and warn. |
| `Skill` | `skill` | |
| `mcp__<server>__<tool>`, `mcp__<server>__*` | `<server>_<tool>`, `<server>_*` | Warn: works only when the server is in OpenCode under the same name. |
| `LS` | none | **unconfirmed**: no `list` action in V2; warn. |
| `TodoWrite`, `LSP`, `Monitor`, `ToolSearch`, `NotebookRead`, other Claude-only tools | none | Warn in `tools` (no equivalent to grant). |
| `AskUserQuestion` | (`question`) | Claude never gives it to a subagent; warn and ignore. |

Why-not versus warning for tools:

- **Why-not** when an entry in `disallowedTools` cannot be mapped (dropping a deny would grant access), or when any
  `tools`/`disallowedTools` entry has a specifier other than `Agent(...)`, such as `Bash(git *)` (Claude removes the
  whole tool; a partial OpenCode rule would not match it).
- **Warn** when a `tools` entry cannot be mapped (dropping it from an allowlist grants nothing).
- **Warn** whenever `tools` is present: OpenCode still gives the agent MCP tools, `question`, `generate_image` and
  `execute`, which Claude's allowlist would have withheld unless listed. Denying them needs per-server rules
  (`<server>_*`) agentry cannot keep current.

Do not silently drop an unsupported field: put the why-not or warning in the preview, as `copilot-share.ts` does today.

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

> **Replaced in 0.9.0.** The `copilot-command.ts`, `agentry copilot` and facade `copilotState` items below are gone, and the `Target` seam was not built. Every enable and disable now reconciles each present agent through `agents-reconcile.ts`. See [docs/decisions.md](../../docs/decisions.md#agentry-one-action-every-agent).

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

> **Replaced in 0.9.0.** `agentry opencode status` and `opencode-command.ts` were removed. The reader (`inventory/opencode.ts`) stays. See [docs/decisions.md](../../docs/decisions.md#agentry-one-action-every-agent).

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

> **Replaced in 0.9.0.** `agentry opencode share|unshare` is gone. The MCP engine (`opencode-share.ts`, `opencode-mcp.ts`) is now called by `mcp add|set|remove|enable|disable` and by sync. See [docs/decisions.md](../../docs/decisions.md#agentry-one-action-every-agent).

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

> **Replaced in 0.9.0.** `agentry opencode share|unshare --kind rule|agent` is gone. Rules and agents are reconciled for every enable and disable and by `agentry sync`; the translation (`opencode-agents.ts`) is unchanged. See [docs/decisions.md](../../docs/decisions.md#agentry-one-action-every-agent).

**Status:** implemented (`opencode-agents.ts`, `opencode-share.ts`, `opencode-command.ts`, `agentry opencode share|unshare --kind rule|agent`).

Deliverables:

- Rules: add/remove `~/.claude/rules/<name>.md` in `instructions`.
- Agents: link or write `<oc>/agents/<name>.md`; frontmatter mapping with a warning per unsupported field.
- `supported` set: `skill`, `rule`, `agent`, `mcp`; `skill` reports `native`.

Acceptance:

- Share/unshare a rule changes exactly one `instructions` entry.
- Share an agent produces a file OpenCode lists, or a why-not when the model or tools cannot be mapped.
- No skill is copied.

### Phase 4, setup, doctor and sync

> **Partly replaced in 0.9.0.** The `--only opencode` part is now the `config` part (the old name is an alias), and `agentry sync --to` is removed: sync covers every present agent and also shares new items. Doctor's OpenCode rules are unchanged. See [docs/decisions.md](../../docs/decisions.md#agentry-one-action-every-agent).

**Status:** setup implemented (`scripts/setup.sh` `opencode` part, `scripts/lib/opencode-global.mjs`, `apply-global.mjs --opencode` and `--remove --part opencode`; no `global/opencode/` folder shipped). Sync implemented (`share-drift.ts`, `sync-command.ts`, `agentry sync [--to copilot,opencode] [--dry-run] [--yes] [--json]`: it refreshes or removes existing shares and never shares new items). The `Target` seam above was not built: sync is two branches over the existing engines (`createCopilotShare`, `createOpenCodeShare`). Doctor implemented (`doctor-rules.ts`: `opencode-config-invalid`, `opencode-mcp-invalid`, `opencode-missing-instruction`, `opencode-unset-env`, `opencode-mcp-secret`, `opencode-agent-invalid` (warnings) and `opencode-stale-share` (info); all advice only, none is in `fix-rules.ts`). The service environment is not read: agentry never spawns `opencode`, so `opencode-unset-env` checks the shell environment and, on macOS, `launchctl getenv`, not `opencode service set env`.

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

> **Replaced in 0.9.0.** The `O` key, the OpenCode cells and columns, `opencode-flow.tsx`, the web `opencode` contract group and its share checkboxes are gone. The sidebar and every preview show one line per present agent instead. See [docs/decisions.md](../../docs/decisions.md#agentry-one-action-every-agent).

**Status:** implemented. Terminal UI (`packages/tui/src/opencode-flow.tsx`, `opencodeOf` and `opencodeKeys` in `rows.ts`; `O` on MCP, Agents and Rules shares or unshares through a preview and `y`; Skills shows a notice only). Web UI (`packages/web/src/contract/opencode.ts`, `components/opencode.tsx` with `useOpenCode()`, `lib/opencode.ts`; an OpenCode column after Copilot on MCP, Agents and Rules, `O` for the same, a native details line on Skills). Both show nothing without the OpenCode folder.

Deliverables:

- Replace `copilotOf`/`copilotHeader` with `targetsOf(data)` and one cell per detected target.
- Add an OpenCode screen state mirroring the Copilot one; keep Copilot rendering unchanged when OpenCode is absent.
- Messages and glossary terms in `packages/core/src/messages/`; the messages guard test must pass.

Acceptance: with only Claude, the UI is unchanged; with OpenCode present, each row shows `native`, `shared` or the
why-not, and `S`/`C` applies to the focused target.

## Test plan

> **Partly replaced in 0.9.0.** The spawn-test bullet (`agentry opencode status|share|unshare`) no longer applies: those commands were removed. The other bullets still apply to the engines. See [docs/decisions.md](../../docs/decisions.md#agentry-one-action-every-agent).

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
| Agent model IDs differ (`sonnet` vs `anthropic/...`) | See "Model table": `inherit`/absent omit `model`, a full ID gets `anthropic/` with a warning, an alias is a why-not. |
| Tool names differ (`Read`/`Bash` vs `permissions` actions) | See "Tools to permissions": deny rules only; why-not or warn per entry, never silently drop. |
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
