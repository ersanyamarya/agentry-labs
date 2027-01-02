# Command reference

## Skill library, backups, scan, catalog and rules

```bash
agentry shelf list                        # bundles, the description tokens each costs when loaded, and where each is loaded
agentry shelf status [--json]             # what is loaded in this project and in all projects, plus broken links
agentry shelf on video audit/review       # several targets at once: a bundle, bundle/skill, or a skill name unique across bundles
agentry shelf on video --global           # ~/.claude/skills, all projects (default: this project only)
agentry shelf off video                   # remove those links
agentry shelf off --all                   # unload every library link in this project (add --global for all projects)
agentry shelf on audit --dry-run          # print the links and exclude lines it would change; write nothing
agentry shelf shelve pdf docs             # move ~/.claude/skills/pdf into your library as bundle docs
agentry shelf unshelve pdf                # move it back out of your library to ~/.claude/skills (all projects)
agentry shelf promote my-skill            # move this project's .claude/skills/my-skill to ~/.claude/skills (every project)
agentry shelf demote my-skill             # the reverse: ~/.claude/skills/my-skill into this project (add --dry-run to preview)
agentry shelf remove docs/pdf             # delete it; a copy is kept in ~/.claude/backups/agentry/removed/<time>/
agentry shelf remove docs/pdf --no-backup # delete it and keep no copy (add --dry-run to see which it would be)
agentry backups list [--json]             # fix backup sets, removed-skill and updated copies, with size and age
agentry backups restore <id> [--dry-run]  # move a removed skill or an updated copy back where it came from; never overwrites
agentry backups prune --older-than 30 --kind removed --dry-run   # or --all; --kind fix|removed|updated; previewed, then asked (--yes for scripts)
agentry backups delete <id>... [--yes]    # delete chosen backups; a fix set not yet undone can then not be undone
# After every fix run, automatic retention drops backups older than 30 days and keeps each kind's newest 10.
agentry scan ~/ws --find-skill pdf        # every repo/worktree with .claude/skills/pdf, git-tracked ones marked; --global adds ~/.claude/skills (--remove-skill keeps a copy unless --no-backup)
agentry scan ~/ws --remove-skill pdf --dry-run   # delete that folder from each (no copy; library links are skipped)
agentry catalog refresh                   # fetch the agentry-labs skill catalog (shallow git clone, cached)
agentry catalog list [--json]             # skills, agents, rules, CLAUDE.md files and MCP servers (kind/name), where each is added, "outdated" when it differs
agentry catalog add run-fallow --group dev # a skill goes into your library (not loaded); never overwrites
agentry catalog add agent/super-planner [--project]   # agent -> ~/.claude/agents (or .claude/agents)
agentry catalog add rule/context7          # rule -> ~/.claude/rules
agentry catalog add claude-md/BASIC_CLAUDE # -> ./CLAUDE.md, refused when the project has one
agentry catalog add mcp/trail --project --dry-run   # through `mcp add`: masked preview, backup, undo (--yes to apply)
agentry catalog update --all --dry-run     # or <item>...; lists every file it overwrites, saves the old copy under backups/updated/, asks (--yes for scripts)
agentry catalog remove agent/super-planner [--project]   # delete an added agent; a copy is kept under backups/removed/ (--no-backup, --dry-run, --yes)
agentry agents list [--json]               # agents added for you and this project, with model and listing cost
agentry harness [list] [--json]            # coding agents on this machine, and how much of your Claude setup each one gets
agentry harness on|off <name>...           # give a coding agent your Claude skills, instructions and MCP servers, or take them back (--all, --dry-run, --yes)
agentry rules list [--json]                # CLAUDE.md and rule files loaded here, with tokens
agentry rules remove CLAUDE.md [--dry-run] [--no-backup]   # delete one; a copy is kept in the backups
```

`list` estimates each bundle's cost as the frontmatter `description` of its skills and agents, at about four characters per token: what the bundle adds to every session once it is loaded. Project links are listed in `.git/info/exclude` (the shared one in a worktree), so they never show as untracked. `shelve` refuses to overwrite a folder, and both `shelve` and `unshelve` refuse while a link to the skill exists; run `off` first.

A bundle's agents sit in `~/.claude/skill-shelf/<bundle>/agents/*.md` (the `audit` bundle carries `slop-auditor-analyst`) and are linked into `.claude/agents` with its skills. Claude Code watches skill folders, so a running session picks skills up; start a new session if a linked agent doesn't show. To add another bundle, move its skill folders (and agents) into a new `~/.claude/skill-shelf/<bundle>/`. Leave `~/.claude/skills/synced/` alone: claude.ai manages it.

## agentry CLI

```bash
agentry --help                 # commands and options
agentry shelf list             # library bundles, their token cost and whether each is loaded
agentry shelf on video         # also: off <bundle>, off --all, shelve, unshelve; --global for all projects, --dry-run to preview
agentry mcp disable context7   # turn off an all-projects MCP server and save its config (also: enable, list-parked; --dry-run, --yes); undo with agentry fix --undo
agentry mcp disable plugin:context-mode:context-mode   # plugin, project (.mcp.json) and local servers: off for this project only (disabledMcpServers)
agentry mcp cost               # tokens each MCP server loaded here adds: at start, and if loaded upfront ([name], --dry-run, --yes, --json with --yes)
agentry mcp add files --command npx --arg=-y --arg @scope/files --env FILES_TOKEN=abc   # add a server (--url U --header K:V for http; --scope user|project; --dry-run, --yes)
agentry mcp set files --env FILES_TOKEN=new   # change env/args of a user server (--unset-env K, --arg=A replaces args); backed up, undoable
agentry hook list              # every hook with an 8-hex id; then: hook disable|enable|remove <id> [--scope S] [--dry-run] [--yes]
agentry plugin install demo@market --scope project   # claude plugin install through the preview/backup path; also: uninstall demo
agentry plugin disable demo    # also: enable; --scope user|project|local, --dry-run, --yes; backed up, undo with agentry fix --undo; refuses a plugin set by macOS MDM (names the source)
agentry doctor                  # findings with file, line and fix; duplicates (dup-hook-scope: a project hook a user hook also runs), retired trail MCP permissions (stale-mcp-permission), trail-hooks-missing (advice only), trail-hooks-reverted (a user hook runs `graft-hooks.cjs` while `helpers/trail-hooks.cjs` exists, fixed by `agentry fix`); Copilot (when `~/.copilot` exists): copilot-broken-skill-link, copilot-coauthor, copilot-context7-local and copilot-dup-hook (a `.github/hooks` copy) are fixed by `agentry fix`; copilot-mcp-secret, copilot-untrusted-hooks, copilot-cannot-see and trail-old-index are advice only; OpenCode (when the OpenCode config directory exists; advice only, `agentry fix` does not touch them): opencode-config-invalid (warning: the user config is a link or not JSON with an object at the top), opencode-mcp-invalid (warning: an MCP entry without a command or url, or with an unknown type), opencode-missing-instruction (warning: an `instructions` path that does not exist), opencode-unset-env (warning: an `{env:VAR}` that is not set in the shell or, on macOS, in launchctl; the desktop service's environment is not read), opencode-mcp-secret (warning: a literal secret in an MCP entry, shown masked), opencode-agent-invalid (warning: a user agent file whose frontmatter does not parse, has no description, or uses V1-only fields), opencode-stale-share (info: a recorded share that is gone, outdated or changed outside agentry; `agentry sync` refreshes gone and outdated ones, changed ones are left for you); costly-no-use (info, advice only: over 100 tokens at the start of a session and no use found in 30 days, see [What you really use](#what-you-really-use))
agentry status                  # what loads in this folder, now including a Copilot block (skills, instructions, hooks, MCP, agents, trusted folder, includeCoAuthoredBy; secrets masked); `copilot` is null when `~/.copilot` is missing; one line per present agent ("Copilot: in sync", "OpenCode: 2 items differ (agentry sync)")
agentry fix --dry-run           # preview the automatic fixes as diffs; --yes applies them with a backup, agentry fix --undo restores; agentry scan ~/ws --fix does it across repos
agentry sync --dry-run          # make Copilot and OpenCode match Claude: share new user items, refresh changed ones, remove gone ones (--yes, --json); writes nothing with --dry-run
agentry tui                    # terminal UI (Ink); a bare `agentry` in a terminal opens it too
agentry ui                     # web UI on 127.0.0.1 (see agentry ui below)
```

`agentry --help` loads no UI code. Run tests with `npm test`.

### What an MCP server costs

`mcp cost` has to start (or, over HTTP, contact) a server to read its tool list, so it shows what it will run with secrets masked and asks first. It calls no tool, and it never starts a server that is off, shadowed or not yet approved in this project.

- **At start:** tool names plus the server's instructions. Claude Code loads these in every session and fetches full definitions when it needs them. A server or tool marked `alwaysLoad`, or `ENABLE_TOOL_SEARCH=false`, counts in full here.
- **If loaded upfront:** every full definition plus the instructions. An agent that does not defer MCP tools pays this.
- **Estimates:** about four characters per token, with descriptions and instructions cut at 4,096 characters, as Claude Code does.
- **Saved:** the last result is kept in `~/.claude/cache/agentry/mcp-cost.json` (counts, dates and a hash; no config). `status` and both UIs show it with its date, and say when the config changed since. They never start a server.
- **Not measured:** SSE and WebSocket servers, a server behind a login or a `headersHelper`, one whose `${VAR}` is not set, and one that does not answer in 15 seconds. Each is listed with its reason.

## What you really use

`agentry usage` lists the skills and MCP servers a session in this folder loads, with their cost, how often they were used and when last. Items with no use found come first, the most expensive on top. `--days 90` looks further back than the default 30, and `--json` adds the number of sessions.

- **What is read:** the session logs of Claude Code (`~/.claude/projects`) and OpenCode's database (`opencode.db`, opened read-only) on this machine, from all projects. agentry takes tool names, skill names, ids, times and folders. It never keeps or prints a prompt, an argument or a result, and nothing is sent.
- **What counts as a use:** a skill the agent called, a skill you typed as `/name`, or a call to one of the server's tools. The logs repeat calls, so each call id counts once, also when OpenCode ran Claude Code and both logged it. A project's own skill or server counts only uses inside that project's folder.
- **OpenCode scripts:** OpenCode calls MCP servers inside a script (`execute`). One script is one use of each server it called, however often it called it. A server set to `codemode: false` cannot be told apart from a plugin's tools, so its calls are not counted.
- **"no use found" is not "unused":** Claude Code deletes logs after 30 days unless `cleanupPeriodDays` in its settings says otherwise, and the list says from which day the logs are complete. Loading a skill can also change what an agent does without a call.
- **"new":** the skill was added or loaded inside the period and not used before that. For an MCP server you added yourself, nothing records when.
- **Not measured:** other coding agents, and OpenCode when its database cannot be read (Node older than 22.13, or an older OpenCode). The list names them.
- **Where else it shows:** `agentry status --json` adds `usage` to each loaded skill and server from the last reading, without opening a log. Both UIs have a Used column and refresh it in the background. `agentry doctor` lists items over 100 tokens with no use in 30 days (`costly-no-use`): advice with the command that turns the item off, never applied for you, and only while the last reading is at most 7 days old.

The first run reads every log of the period (about 2 seconds for 1.5 GB). After that only changed logs are read; the names, ids, times and folders are kept in `~/.claude/cache/agentry/usage.json`, which you can delete at any time.

## Which coding agents are here

`agentry harness` looks for about 70 coding agents (Codex, Cursor, Antigravity, Hermes and others). It reads folders only: it changes nothing and starts no program.

- **Installed:** a command on PATH, a macOS app or an editor extension was found. A command whose name other tools also use (`goose`, `hermes`) counts only next to its settings folder.
- **Settings found, but no app or command:** a removed program leaves its folder behind, so a folder alone does not count as installed. For a few agents agentry knows no command or app yet, and `--json` says `"checkable": false`.
- **What each one gets:** "skills 12 of 14" compares names with your user skills in `~/.claude/skills`. "Not shared" means agentry does not share that part with this agent yet, and "added by hand" that it does not write MCP servers there.

### Turn one on

`agentry harness on codex` gives a coding agent every skill in `~/.claude/skills`, your instructions and your user MCP servers; `--all` does it for each installed one. `off` takes them back. Both preview first and need `--yes` without a terminal.

- **One link per skill:** most agents read `~/.agents/skills`, so one link serves them all. The others (Hermes, Continue) get links in their own skill folder.
- **Skills with scripts work in Antigravity:** tested with `agy` 1.6.5 on 2027-01-02. It loaded `release-prep` from `~/.agents/skills` and ran its script by full path, although only Claude Code fills in `${CLAUDE_SKILL_DIR}`.
- **It stays in step:** `agentry sync` and every skill change follow the choice, saved in `~/.claude/agentry/harnesses.json`.
- **Off removes only what agentry wrote,** and keeps the links while another agent that is on reads the same folder. To undo `on`, use `off`.
- **If `~/.agents/skills` is a link to `~/.claude/skills`,** those agents have every skill already and agentry never writes there.
- **Instructions:** `on` also writes `~/.claude/CLAUDE.md` and your user rules as one marked section into the file that agent reads for all projects. Your own text around the section stays byte for byte the same. A rule that is only for some files says so in words.
- **Edit them in `~/.claude`, not in the section.** Sync updates the section, and leaves it alone once you have edited it there.

| Agent | File |
|---|---|
| Codex | `~/.codex/AGENTS.md` (ignored while `AGENTS.override.md` has text; `on` and doctor warn) |
| Antigravity | `~/.gemini/AGENTS.md` |
| Zed, Amp | `~/.config/zed/AGENTS.md`, `~/.config/amp/AGENTS.md` |
| Junie | `~/.junie/AGENTS.md` |
| Cline, Roo Code, Augment | `agentry.md` in `~/.cline/rules`, `~/.roo/rules`, `~/.augment/rules` |
| Crush | `~/.config/crush/CRUSH.md` |
| Goose | `~/.config/goose/.goosehints` |
| Droid, Grok Build, Qoder | `~/.factory/AGENTS.md`, `~/.grok/AGENTS.md`, `~/.qoder/AGENTS.md` |
| Kimi Code, Kiro | `~/.kimi-code/AGENTS.md`, `~/.kiro/steering/AGENTS.md` |
| Mistral Vibe, ForgeCode | `~/.vibe/AGENTS.md`, `~/.forge/AGENTS.md` |
| Pi | `~/.pi/agent/AGENTS.md` (ignored while `AGENTS.override.md` has text) |
| Command Code, Rovo Dev | `~/.commandcode/AGENTS.md`, `~/.rovodev/AGENTS.md` |
| Qwen Code, CodeBuddy | `~/.qwen/QWEN.md`, `~/.codebuddy/CODEBUDDY.md` |

- **No file to write:** Cursor keeps instructions in its settings. Gemini CLI gets skills only, because Antigravity reads its `GEMINI.md` too. For other agents no file is known yet.
- **One file per repo:** with an agent on, doctor points out a repo that has `CLAUDE.md` but no `AGENTS.md`. `agentry fix --rule repo-agents-md` moves the text to `AGENTS.md` and leaves `@AGENTS.md` in `CLAUDE.md`. A plain `agentry fix` never does this.
- **MCP servers:** Codex, Antigravity and Cursor get one entry per server in their own file (`~/.codex/config.toml`, `~/.gemini/config/mcp_config.json`, `~/.cursor/mcp.json`). The rest of the file stays byte for byte the same. For other agents, add them by hand.
- **Your keys are never copied.** An entry only names variables, and `on` lists the ones to set before that agent starts. An app opened from the Dock does not see variables from your shell profile.
- **Some servers are skipped, with the reason:** Antigravity has no documented way to read a variable, so a server that needs one is left out. Codex and Antigravity do not connect to SSE servers. Details: [harness-config-sources.md](harness-config-sources.md).
- **Always on:** Copilot and OpenCode.
- **Some read Claude's files by themselves:** Cursor, Amp, Crush and Augment load `~/.claude/skills`, so `on` gives Cursor your MCP servers and the others your instructions. Devin for Terminal loads your skills and `~/.claude/CLAUDE.md`, so there is nothing to turn on.
- **Careful with Hermes:** it can rewrite skills while it works, and through a link that changes your Claude skill. The preview says so.

The table is `packages/core/src/harnesses.ts`. `node scripts/harness-drift.mjs` (repo root) compares it with the list in `vercel-labs/skills` that it started from.

## Every agent: one action, all agents

Claude's user-level config stays the source of truth. Copilot and OpenCode are derived from it: every enable and disable made through agentry applies to each agent that is present on the machine.

- **Present:** Copilot when `$COPILOT_HOME` or `~/.copilot` exists (no sign-in needed); OpenCode when its config folder exists (`$XDG_CONFIG_HOME/opencode` or `~/.config/opencode`). An absent agent is skipped without a message.
- **What changes:** a user skill is linked into Copilot's `skills`; a user agent is linked (Copilot) or written with its frontmatter translated (OpenCode, a warning per dropped field, a model alias refused); a user rule is written as an instructions entry; a user MCP server is written as a translated entry (a secret in env, headers or args becomes a `${...}` or `{env:...}` reference, a secret in `command` or `url` is refused). OpenCode reads `~/.claude/skills` itself, so a skill is never copied there.
- **Which commands:** `shelf on|off|shelve|unshelve|promote|demote|remove` (with `--global` for the user-level skill links), `mcp add|set|remove|enable|disable` (user scope), `catalog add|update|remove`, `rules remove` (a user rule), `backups restore`, `scan --remove-skill --global`, `fix`, `scan --fix` and `fix --undo`. Project items and plugin or hook commands do not reach the agents.
- **Preview and confirm:** the mutation's own preview comes first, then the agent lines, such as "Copilot: link skill x" or "OpenCode: add MCP server y". `--yes`, `--dry-run` and the confirm question cover both. A dry run prints the agent lines from the planned change; a real run plans from disk after the Claude change.
- **Refusals are notes:** a step an agent refuses is printed as "Copilot: skipped mcp/foo: <why>" and the Claude change still exits `0`. Exit `1` means a write failed.
- **Ownership:** agentry only changes or removes copies it recorded in `copilot-shares.json` or `opencode-shares.json` that still match. Items written by hand (state `other`), items setup manages, and copies edited outside agentry (drift `changed`) are never touched; `agentry sync` lists them.
- **Undo:** each agent write keeps its own backup set, marked `origin: "reconcile"`. A bare `agentry fix --undo` skips those sets, undoes the newest other set and then syncs the agents, so they stay derived from Claude. `agentry fix --undo --list` marks them "agents"; pass a timestamp to undo one of them directly.
- **Status and UIs:** `agentry status` and the terminal UI (sidebar) and the web UI (Doctor, and the top bar of a wide window) show one line per present agent ("Copilot: in sync", "OpenCode: 2 items differ"). `agentry status --json` adds `agents` (`name` and `differ` per present agent, `[]` without any) and `copilot.signedIn` and `copilot.shared` as before.

To check what an agent holds, read its status line or run `agentry sync --dry-run`. The OpenCode design and the decision log are in `docs/opencode-support.md` and `docs/decisions.md` (the "one action, every agent" section).

## agentry sync

`agentry sync` makes every present agent (Copilot, OpenCode) match Claude's user skills, agents, rules and MCP servers. It is the same reconcile that every enable and disable runs, for all items at once. It refreshes or removes what agentry shared when the Claude original changed or was deleted, and it also shares a Claude user item that no agent has yet. Items agentry did not write, and copies edited outside agentry, are left alone.

```bash
agentry sync --dry-run                 # preview every step for every present agent; writes nothing
agentry sync --yes                     # apply them
agentry sync --dry-run --json          # the same plan as JSON (--json needs --yes or --dry-run)
agentry sync --keep mcp/browse         # an item sync leaves alone: keep it, and stop mentioning it
agentry sync --replace skill/x         # or back it up and use Claude's version (asks first; --dry-run, --yes)
agentry sync --quiet                   # for hooks: applies without asking; prints nothing when idle, one line when it synced; errors go to stderr (with --dry-run: prints nothing; not with --json)
```

Each step is one of:

- `share`: a Claude user item no agent has yet, so agentry shares it.
- `refresh`: the Claude original changed, so agentry unshares the copy and shares it again.
- `unshare`: the Claude original was deleted, so agentry unshares the copy.
- `leave`: the copy was edited outside agentry (drift `changed`) or an agent wrote it by hand (`other` or `setup`). Sync leaves it alone and prints why; this is not a failure.
- `skipped`: an agent refused the step, with the reason (a secret in a command or URL, a model alias, a name clash). Printed as a note.
- `failed`: a write failed. This is the only case that exits `1`.

Every step is previewed first. Without `--yes`, sync asks once in a terminal; with no terminal it prints
`Re-run with --yes to apply.` and exits 0. Each write is its own backup set, so `agentry fix --undo` reverts one step;
those sets are marked "agents", so a bare undo skips them. `--json` prints `{ version: 1, dryRun, ok, exitCode, targets }`.
An outdated item has two steps (its unshare, then its share), so undo it twice.

Exit codes: `0` done, previewed, declined, nothing to do, or refusals only; `1` a failed write; `2` usage, including `--yes`
with `--dry-run`, `--json` without `--yes` or `--dry-run`, `--quiet` with `--json`, and `--to`, which no longer exists.

#### Automatic sync

**Left alone:** `status` counts what sync would change ("2 items differ") apart from what it does not touch ("3 left alone"), such as an item you wrote or edited yourself. What setup added is not counted. Neither is a skill folder or MCP server whose content is the same as Claude's, whoever put it there. `--keep` and `--replace` take an item as sync prints it (`mcp/browse`), for every agent, or for one with `copilot:mcp/browse`. `--replace` saves the old one in `agentry backups list`, and refuses before touching anything when Claude's version cannot be shared. An MCP server that is off in Claude (`agentry mcp disable`) but still has an entry agentry did not write, or that was changed since, is listed too, because it still loads in that agent; `--replace` removes it.

`--quiet` is meant for hooks, so it applies without asking (every step is still backed up and undoable, and only items agentry owns are touched). It prints nothing when there is nothing to do, and one line (`agentry sync: 2 items synced, 1 left alone.`) when it wrote something. Refusals and notes appear only as that count; errors still go to stderr. Setup's `config` part installs a Claude Code SessionStart hook, `~/.claude/helpers/agentry-sync.sh`, that runs `agentry sync --quiet` in the background, so edits made outside agentry (a hand-edited `~/.claude.json`, a skill dropped into `~/.claude/skills`, plugin or MCP changes through the `claude` CLI, an agent installed later) reach Copilot and OpenCode at the next session start. The helper does nothing when `agentry` is not on PATH, takes the lock folder `<config>/agentry/sync.lock` (a lock older than 10 minutes is dropped) so sessions never race, never blocks the session and always exits 0.

## Catalog

`agentry catalog refresh` makes a shallow git clone of the agentry-labs repo (`https://github.com/ersanyamarya/agentry-labs.git`) under `~/.claude/cache/agentry/catalog`. `catalog list`, `catalog add` and the TUI Catalog tab read from that clone.

To use another source, set `AGENTRY_CATALOG_REPO` to a git URL or a local path:

```bash
AGENTRY_CATALOG_REPO=/path/to/agentry-labs agentry catalog refresh
```

## Environment variables

| Variable | Effect |
|---|---|
| `AGENTRY_CATALOG_REPO` | Git URL or path to clone the catalog from (default: the agentry-labs repo) |
| `NO_COLOR` | Set and non-empty: no colour, and plain ASCII icons |
| `AGENTRY_ASCII=1` | Plain ASCII icons |
| `TERM=dumb` | Plain ASCII icons |
| `AGENTRY_ICONS=nerd` | Nerd Font glyphs for item kinds; needs a Nerd Font in the terminal |
| `AGENTRY_HOME` | Replaces the home directory the CLI uses (tests set it to a temp dir) |
| `CLAUDE_CONFIG_DIR` | Replaces `<home>/.claude` |
| `AGENTRY_MANAGED_DIR` | Where managed (enterprise) Claude Code settings are read from (tests redirect it) |
| `AGENTRY_RENAMES` | JSON object of old-name to new-name renames for the doctor; overrides `renames.json` (tests set it) |

Icons are Unicode by default.
