# Agent discovery, shared setup and usage

agentry finds every coding agent (harness) on the machine and shows which part of the Claude setup each one gets. It
shares through the open standards first: one link in `~/.agents/skills` serves most agents, and `AGENTS.md` carries
instructions. Small per-agent adapters cover only what the standards leave out. The last two phases add usage data, so a
person can see "costs ~1,800 tokens a session, no use found in 30 days" and turn the item off everywhere.

## How to use this plan

- One phase per coordinator session, in order. Tick a task's box (`[ ]` → `[x]`) in the commit that finishes it.
- Branching: one branch per phase, `feat/harness-<n>`. When its "Done when" checks pass, ask the user, then squash-merge
  into `main`. Never commit, push, tag or bump without a yes for that action.
- Phases 1 and 2 can ship as a release. Phases 5 and 6 (usage) do not depend on 1 to 4 and can move earlier.
- **Model column:** `claude-agent/haiku` mechanical, `claude-agent/sonnet` normal implementation,
  `claude-agent/opus` only for: the MCP facts file (every adapter copies its formats, so an error spreads), and the
  Codex config writer (it edits a hand-written TOML file that can hold secrets).
- **The coordinator runs on `claude-agent/sonnet`.** Other rows run as subagents with a brief that stands alone; the
  coordinator reviews the diff and runs the tests before ticking the box.
- Ask before going beyond a phase's tasks. Log decisions and surprises in "Decisions log".

## Ground rules

- Node 22 or newer, TypeScript, code in `cli/packages/core/src`; both UIs call core only. Copy goes in
  `messages/en.ts`, words follow `cli/docs/glossary.md`.
- Tests: `cd cli && npm test`, `npm run check`, `npm run typecheck`. Fixtures use a temp `AGENTRY_HOME`, never real logs.
- **Usage is private.** Read tool names, skill names, call ids, timestamps and folders only. Never store, print or send
  prompts, arguments or results. Nothing leaves the machine.
- **Never claim more than the logs show.** Always print the period covered and which agents were read. An item with no
  recorded use is "no use found", not "unused".
- Writes to an agent's files use the existing fix engine: preview, backup, undo, secrets masked, and only items agentry
  recorded are changed or removed.
- `--json` changes only add fields (`cli/docs/stability.md`). Existing commands, flags and keys stay.
- Check every agent path and format against current docs (Context7) before coding it.

- Words: "harness" is a coding agent program (Codex, Cursor). "Agent" in the UI already means a subagent file.

## What we know (checked 2026-12-23)

**The standards cover part of the setup, not all of it:**

| Part | Shared standard | What it leaves out |
|---|---|---|
| Skills | `~/.agents/skills` | 51 of 77 harnesses in the `vercel-labs/skills` table (MIT) read it. Most others have their own folder that takes the same links. Claude Code does not read it. |
| Project instructions | `AGENTS.md` in the repo | Read by Codex, Cursor, Copilot, Antigravity, OpenCode and others. Claude Code reads it only when there is no `CLAUDE.md`; a `CLAUDE.md` with `@AGENTS.md` serves both. |
| Personal instructions | none in wide use | Same text, different place: `~/.codex/AGENTS.md`, `~/.gemini/AGENTS.md`, `~/.config/opencode/AGENTS.md`, `~/.config/zed/AGENTS.md`. Cursor keeps them in its settings. |
| MCP servers | none in wide use | `~/.agents/mcp.json` exists only as competing proposals. Codex uses TOML, Antigravity `serverUrl`, Cursor `${env:NAME}`. |

**A folder does not prove a harness is installed.** On the author's machine:

| Found | Harnesses |
|---|---|
| Command or app present | Claude Code, Copilot, OpenCode, Hermes |
| Config folder only, no command or app found | Codex, Antigravity, Gemini CLI, Cline, Warp, Windsurf |

- Google stopped serving Gemini CLI to free, Pro and Ultra accounts on 2026-06-18; Antigravity CLI replaces it.
- Claude Code's logs repeat calls, so usage counts must be by unique call id. A session run in OpenCode through Claude
  Code is in both Claude's logs and OpenCode's database, partly with the same ids.
- OpenCode calls most MCP tools inside its `execute` tool, so the server name is in that call's code.

## Phase 1: Find every harness

**Value:** `agentry harness` lists the coding agents on the machine and what each one gets from the Claude setup today.
**Done when:** on a fixture home, installed, leftover and missing harnesses are told apart; on the author's machine the
result matches the table above; the command writes nothing and starts no other program.

| Done | Task | Model |
|---|---|---|
| [x] | `harnesses.ts`: one data table with an entry per harness: name, config folder, commands, app names, editor extension ids, skill folder, instructions file. Start from the `vercel-labs/skills` table, with its MIT notice. | claude-agent/sonnet |
| [x] | `harness-detect.ts`: "installed" needs a command on PATH, an app or an editor extension; a folder alone is "leftover settings". Honour `CODEX_HOME`, `COPILOT_HOME`, `XDG_CONFIG_HOME` and similar. | claude-agent/sonnet |
| [x] | `agentry harness [--json]`: per harness its state, and skills, instructions and MCP servers as "shared", "reads Claude's", "not shared" or "not supported". | claude-agent/sonnet |
| [x] | Show the same list in both UIs on the Doctor page, replacing the "Copilot: in sync" lines. | claude-agent/sonnet |
| [x] | A script that compares the table with upstream and prints new or changed harnesses. | claude-agent/haiku |

## Phase 2: Share skills with all of them

**Value:** a skill loaded for all projects in Claude works in every harness that is turned on, mostly through one link.
**Done when:** Copilot and OpenCode behave as before (their tests are unchanged); turning a harness off removes only
links agentry made that no other harness needs; no harness lists a skill twice.

| Done | Task | Model |
|---|---|---|
| [x] | Replace the `agent === "copilot" ? … : …` checks in `agents-reconcile.ts`, `share-drift.ts`, `status.ts` and the web contract with lookups in the harness table. No behaviour change. | claude-agent/sonnet |
| [x] | `agentry harness on\|off <name>`, and `on --all` for every installed one. Copilot and OpenCode stay on. Others start off; the UIs offer to turn on what was found. | claude-agent/sonnet |
| [x] | One link per skill in `~/.agents/skills`, recorded with the harnesses that need it. A link that already points at the same Claude skill counts as shared. | claude-agent/sonnet |
| [x] | Harnesses with their own skill folder get the same links there, from the table, with no code per harness. | claude-agent/sonnet |
| [x] | Fix "10 items differ" next to "Nothing to sync": count only what sync can change, list the rest as "left alone" with the reason, and add `sync --keep <item>` and `sync --replace <item>`. | claude-agent/sonnet |

## Phase 3: Share instructions through AGENTS.md

**Value:** personal rules reach every harness with an instructions file, and a repo needs only one instructions file.
**Done when:** text outside agentry's marked section stays byte-identical after sharing and undo.

| Done | Task | Model |
|---|---|---|
| [x] | Write Claude's user rules as one marked section in each turned-on harness's instructions file, by table path. Copilot and OpenCode keep their current rule sharing. | claude-agent/sonnet |
| [x] | Warn when Codex has an `AGENTS.override.md`, because it then ignores `AGENTS.md`. Say "set in its settings" for harnesses with no file. | claude-agent/sonnet |
| [x] | Doctor advice for a repo with `CLAUDE.md` and no `AGENTS.md`, with a fix: move the text to `AGENTS.md` and leave `@AGENTS.md` in `CLAUDE.md`. Previewed, backed up, never automatic. | claude-agent/sonnet |

## Phase 4: Share MCP servers

**Value:** Claude's user MCP servers work in the harnesses whose format is verified; the rest say "add it by hand".
**Done when:** sharing then removing a server leaves each fixture file byte-identical; a shared server is listed by the
real program for each harness the author can test; no secret is printed.

| Done | Task | Model |
|---|---|---|
| [x] | `cli/docs/harness-config-sources.md`: MCP file, format, variables and precedence for Codex, Antigravity, Cursor and Hermes, each fact with its source and marked docs or tested. | claude-agent/opus |
| [x] | One JSON writer driven by the table: file, key, URL field, variable style, refused transports. Antigravity and Cursor use it. Other keys in the file stay as they are. | claude-agent/sonnet |
| [x] | Codex: read `config.toml` with a small TOML parser, add or remove only agentry's own `[mcp_servers.<name>]` block, parse again before saving. `Bearer ${NAME}` becomes `bearer_token_env_var`; refuse a literal secret in a command or URL. | claude-agent/opus |
| [x] | Hermes, if the facts file shows a format that can be edited safely. | claude-agent/sonnet |
| [x] | Update the README, `components.md`, `glossary.md` and `CLAUDE.md`. | claude-agent/haiku |

## Phase 5: Usage from Claude Code

**Value:** `agentry usage` lists each skill and MCP server with its cost, number of uses, and last use.
**Done when:** on fixture logs with repeated calls the counts are exact; a second run on unchanged logs takes under one
second on a machine with a few hundred logs; all checks pass.

| Done | Task | Model |
|---|---|---|
| [x] | `usage-claude.ts`: read `<config>/projects/**/*.jsonl` line by line, collect skill calls, `mcp__<server>__*` calls and typed `/skill` commands, unique by call id, with time and folder. Skip broken lines. | claude-agent/sonnet |
| [x] | `usage-store.ts`: cache per log file in `<cacheDir>/usage.json`, keyed by path, size and modified time, with a schema number. Keep only names, ids, times and folders. | claude-agent/sonnet |
| [x] | `usage.ts`: match uses to the skills and servers `status` lists, including `plugin:skill` and plugin server names. Return uses, last use, sessions, period covered, and names that match nothing loaded. | claude-agent/sonnet |
| [x] | `agentry usage [--days 30] [--json]`: a table sorted by cost with no use found first, then the period and agents read. Items added inside the period show "new". | claude-agent/sonnet |
| [x] | Help text, `commands.md`, `glossary.md` and `stability.md` entries for the command. | claude-agent/haiku |

## Phase 6: Usage in every view

**Value:** both UIs show use next to cost, OpenCode sessions count too, and Doctor points at costly items with no use.
**Done when:** a call present in both logs counts once; the UIs open as fast as before when there is no cache; both UIs
are checked in screenshots.

| Done | Task | Model |
|---|---|---|
| [x] | `usage-opencode.ts`: read `opencode.db` read-only with `node:sqlite`, loaded only when needed. Take tool and skill calls, and server names from the code of `execute` calls. If SQLite or the table is missing, report OpenCode as "not measured". | claude-agent/sonnet |
| [x] | Merge both sources by call id. For OpenCode sessions run through Claude Code, first check why some ids appear in only one source, log the finding, then choose which source wins. | claude-agent/sonnet |
| [x] | `status --json`: optional `usage` on skills and servers, from the cache only, so `status` stays fast. | claude-agent/sonnet |
| [x] | Terminal and web UI: a Used column ("12x, 3 days ago" or "no use found"), sortable, plus the period in the details. Refresh the cache in the background. | claude-agent/sonnet |
| [x] | Doctor advice `costly-no-use`: over 100 tokens at start and no use in at least 30 covered days. It names the command to turn the item off, is never an error and never an automatic fix. | claude-agent/sonnet |
| [x] | Update `ui.md` and regenerate the README screenshots. | claude-agent/haiku |

## Out of scope

- Gemini CLI beyond skills: Antigravity replaces it for individual accounts.
- An MCP writer for a harness whose format is not verified. It still gets skills and instructions.
- Subagent files, hooks and plugins for the new harnesses, and project-level MCP sync.
- Usage from harnesses other than Claude Code and OpenCode. They show "not measured".
- Usage of rules and hooks: nothing in the logs says whether one helped.
- Installing a harness, or turning anything off automatically.

## Decisions log

| Date | Decision |
|---|---|
| 2026-12-23 | The user wants discovery and support for every harness, not a fixed list. This replaces the first draft with one phase each for Codex, Antigravity and Cursor. |
| 2026-12-23 | Standards first: `~/.agents/skills` and `AGENTS.md`, then a data table, then code only for MCP formats. A new harness should normally be one table entry. |
| 2026-12-23 | "Installed" needs a command, app or extension. Folders alone gave six false hits on the author's machine. |
| 2026-12-23 | New harnesses are off until turned on, because sharing writes to another program's files. |
| 2026-12-23 | Claude's setup stays the source. Claude Code does not read `~/.agents`, so that folder is a target. |
| 2026-12-23 | Discovery comes before usage because the user called it the better feature. |
| 2026-12-23 | Phase 1: a command whose name other tools share (`hermes`, `goose`, `forge`, `pi`, `vibe`) counts only next to its settings folder. |
| 2026-12-23 | Phase 1: the upstream table has no commands or apps, so agentry adds its own. An entry with none is marked `checkable: false` and never shown as installed. |
| 2026-12-23 | Phase 1: Antigravity's app and CLI are one entry, and project-only entries are left out, which leaves 73 harnesses. |
| 2026-12-23 | Phase 1: the sidebar and wide top bar keep the "Copilot: in sync" lines; on Doctor the difference moved into the harness's row. |
| 2026-12-23 | Phase 2: `~/.agents/skills` can itself be a link to `~/.claude/skills` (it is on the author's Mac). Then every skill is there already and agentry never writes to it. |
| 2026-12-23 | Phase 2: a small launcher script whose program was removed does not count as installed. Phase 1 wrongly listed Hermes as installed because of one. |
| 2026-12-23 | Phase 2: Hermes changes skills in place, linked ones too (its docs), so turning it on warns about it. It stays allowed. |
| 2026-12-23 | Phase 2: which agents need a link is worked out from the choices and the table, not stored with each link, so the two cannot disagree. |
| 2026-12-23 | Phase 2: `status` gains `label` and `left` per agent, and `differ` no longer counts what sync leaves alone. Items added by setup count as neither. |
| 2026-12-23 | Phase 2: a skill folder or MCP entry with the same content as Claude's is in sync, whoever put it there. |
| 2026-12-23 | Phase 3: the section holds `~/.claude/CLAUDE.md` as well as the user rules, because both are personal instructions. |
| 2026-12-23 | Phase 3: instruction files were checked against each agent's docs. Cline gets a file in `~/.cline/rules`, not `~/.agents/AGENTS.md`. Gemini CLI gets none: Antigravity reads `~/.gemini/GEMINI.md` too and would load everything twice. |
| 2026-12-23 | Phase 3: moving a repo's `CLAUDE.md` to `AGENTS.md` runs only when asked for by name (`fix --rule`, or Fix it in a UI), and doctor suggests it only while an agent is turned on. |
| 2026-12-23 | Phase 3: `status` and the UIs show all turned-on agents as one line ("Codex +2: in sync"). |
| 2026-12-23 | Phase 4: no value of a variable or header is copied, also not one that looks harmless. Antigravity documents no way to read a variable, so servers that need one are skipped there with the reason. |
| 2026-12-23 | Phase 4: Hermes is left out. agentry cannot edit YAML text and check the result, its docs do not list `env` among the fields it expands, and it could not be tested. |
| 2026-12-23 | Phase 4: Cursor can now be turned on, for MCP servers only: it still reads Claude's skills by itself. |
| 2026-12-23 | Phase 4: the TOML parser is `smol-toml` (BSD-3-Clause, no dependencies), bundled so that the CLI still starts without `node_modules`. |
| 2026-12-23 | Phase 4: previews now mask `.toml` files too. Tested with the real Codex (`codex mcp list`); Antigravity and Cursor only against their docs, because they are not installed on the author's machine. |
| 2026-12-23 | Phase 5: Claude Code deletes logs after 30 days by default, but keeps those of its desktop app. So `usage` says from which day the logs are complete, never earlier than `cleanupPeriodDays` ago, and still counts older uses it finds. |
| 2026-12-23 | Phase 5: only logs changed inside the period are opened. On the author's Mac (1.5 GB of logs) the first run takes 1.8 seconds and the next 0.16. An independent count of the raw logs gave the same numbers. |
| 2026-12-23 | Phase 5: "new" is the date of the skill's folder or link, or of the plugin's install, and only when there is no earlier use. Nothing records when an MCP server was added by hand, so it never shows "new". |
| 2026-12-23 | Phase 5: most calls on the author's Mac go through OpenCode running Claude Code (15,000 in 30 days). Its skill calls are counted; the MCP server behind a call is not visible in the tool name, so `usage` prints how many there were. Phase 6 should read them. |
| 2026-12-23 | Phase 6: why ids are in one source only: OpenCode drops the calls of deleted sessions (its database here starts on 2026-12-05), and calls by models other than Claude Code never reach Claude's logs. All 7,113 shared ids had the same tool name in both. So both sources are needed, merged by call id. |
| 2026-12-23 | Phase 6: OpenCode wins for a shared call. It lists the tools a script really called; Claude's log only has the script, from which agentry takes the server names when OpenCode no longer has the session. |
| 2026-12-23 | Phase 6: one script is one use of each server it calls. Counting every call in a loop would make browser servers look about 10 times as busy, and Claude's log cannot tell how often a loop ran. |
| 2026-12-23 | Phase 6: tools OpenCode's plugins add directly (`ctx_search`, `hindsight_search_pages`) are not uses of the MCP server with a similar name. Servers with `codemode: false` look the same, so they are not counted either; the docs say so. |
| 2026-12-23 | Phase 6: SQL returns only names, ids, times and folders, so no text from a session reaches agentry. Opening the database while OpenCode is not running can leave SQLite's empty `-wal` and `-shm` files next to it, which is normal for SQLite. |
| 2026-12-23 | Phase 6: `status`, `doctor` and the first screen of the UIs only use the last reading. The UIs read new logs after the first screen, and quitting stops that. `status` still takes about 0.13 seconds. |
| 2026-12-23 | Phase 6: `costly-no-use` skips new items, plugins with hooks (they work without being called), skills that are part of the repo, and readings older than 7 days. |
| 2026-12-23 | Phase 6: the terminal lists are 10 columns wider beside the details, and a narrow terminal drops the Used column rather than cut the names. |
