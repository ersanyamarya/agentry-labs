# agentry

`agentry` shows and manages what a Claude Code session loads: skills, MCP servers, hooks, plugins, and CLAUDE.md and rule files. It keeps a skill library, backs up every file it changes, installs items from the agentry-labs catalog, and opens a terminal UI with `agentry tui` or a local web UI with `agentry ui`.

It is written in strict TypeScript (ESM) and needs Node.js 22 or newer. It lives in this repo's `cli/` folder; the repo overview is in the [root README](../README.md).

## Install

```bash
npm install -g @ersanyamarya/agentry-cli
agentry --version
```

To update, run `npm install -g @ersanyamarya/agentry-cli@latest`. Every release is listed with its notes on the [GitHub releases page](https://github.com/ersanyamarya/agentry-labs/releases); a release candidate is published to the `next` tag only.

## Build from source and link

```bash
cd cli
npm install
npm run build    # builds dist/web and bundles dist/bin
npm link         # puts `agentry` on your PATH
agentry --version
```

Without linking, `npm install -g /path/to/agentry-labs/cli` also works.

## Scripts

| Command | What it does |
|---|---|
| `npm run build` | builds the web app (vite) into `dist/web`, then esbuild bundles `src/bin/agentry.ts` and the workspace packages into `dist/bin`; the entry is `dist/bin/agentry.js` |
| `npm test` | builds `dist/` once (globalSetup), then runs vitest for the cli, core, tui and web projects |
| `npm run test:watch` | vitest in watch mode |
| `npm run typecheck` | `tsc` over core, tui, web and the root project, no emit |
| `npm run lint` | `biome lint .` |
| `npm run format` | `biome format --write .` |
| `npm run check` | `biome check .` |
| `npm run pack:check` | builds, packs, checks the unpacked size against the budget in `scripts/pack-check.mjs`, installs the tarball into a temp prefix, runs `--help`, `--version` and `status --json`, and starts `agentry ui` from the install |

## Releasing

A release is a version bump, a changelog entry and a tag. `.github/workflows/release.yml` publishes the package and
then creates the GitHub release from the changelog entry, so the two never drift.

1. Set the new version in `cli/package.json` (and refresh `package-lock.json`: `npm install --package-lock-only`).
2. Add the entry to `cli/CHANGELOG.md`.
3. Run the checks: `npm run check && npm run typecheck && npm test && npm run pack:check`.
4. Commit, then tag the commit `v<version>` (annotated, for example `git tag -a v1.0.0 -m "release 1.0.0"`).
5. Push the tag (`git push origin v1.0.0`). The workflow first calls `cli.yml` and `scripts.yml` (Linux only; test macOS, including
   its bash 3.2, on your machine before tagging); the publish job `needs` both, so a tag never publishes before they
   pass. It then checks that the tag equals `v` + the package version and that `cli/CHANGELOG.md` has a `## <version>`
   entry, runs lint, typecheck, tests and `pack:check`, and runs `npm publish --provenance --access public`.
6. After `publish` succeeds, the `github-release` job takes that changelog section, adds a
   `compare/<previous tag>...<tag>` link, and runs `gh release create`. A prerelease part makes the page a
   prerelease; an existing page is refreshed rather than duplicated. The job keeps `contents: write` out of the
   publish job, which keeps the npm OIDC token on `contents: read`.
7. A version with a prerelease part (`1.0.0-rc.1`) publishes to the npm `next` dist-tag, so `latest` stays on the last
   stable release. Anything else publishes to `latest`.

The workflow publishes with npm trusted publishing (OIDC), so there is no token to create, rotate or lose, and provenance is added automatically. One-time setup on npmjs.com: package `@ersanyamarya/agentry-cli` → Settings → Trusted publishing → GitHub Actions, user `ersanyamarya`, repository `agentry-labs`, workflow file `release.yml`, and allow `npm publish`. The workflow needs `id-token: write` (set in the workflow). npm does not check the setup when you save it, so a wrong value only shows up at the first publish, and that first publish must happen within 2 days of saving.
Users can then pin an install with `setup.sh ... --ref v<version>` (see the root README).

## Stability contract (1.0)

From 1.0.0, a minor or patch release of agentry does not break the items below. A break ships only in a new major
version and is listed in `CHANGELOG.md`. Anything not listed here can change in any release.

### Commands and flags

The commands, subcommands and flags shown by `agentry --help` keep their names and meaning: `status`, `doctor`,
`scan` (with `--depth`, `--only-problems`, `--no-cache`, `--fix`, `--find-skill`, `--remove-skill`, `--global`,
`--no-backup`), `fix` and `fix --undo [--list] [--force]`, `plugin enable|disable|install|uninstall`,
`mcp disable|enable|remove|add|set|list-parked`, `hook list|disable|enable|remove`, `sync [--quiet]`,
`shelf list|status|on|off|shelve|unshelve|promote|demote|remove`, `backups list|restore|delete|prune`,
`catalog refresh|list|add|update|remove`, `agents list`, `rules list|remove`, `tui`, `ui [--port] [--no-open]`,
`help`, `--help` and `--version`. The shared flags `--json`, `--dry-run`, `--yes` (`-y`), `--scope`, `--project`,
`--group`, `--kind`, `--older-than` and `--all` keep the meaning the help gives them. New commands and flags can be
added. A write command never writes on `--dry-run`. A command that asks before it writes (for example `fix`,
`plugin`, `mcp`, `hook`, `catalog update` and `sync`) only previews without a terminal unless `--yes` is given.

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Done, previewed, declined at the prompt, or nothing to do. `doctor` and `scan` found no error-severity finding. |
| `1` | Something failed: a write or its check failed, or `doctor` or `scan` found at least one error-severity finding. |
| `2` | agentry did not run the command: unknown command or flag, a bad flag combination, or a path or root that is not a folder (`status`, `doctor`, `scan`). |

A path that is not a folder exits `2` for `status`, `doctor` and `scan` alike. Scripts can treat any non-zero code as "did not succeed" and use `2` to tell bad input apart.

### JSON output

These commands print one JSON document on stdout with `--json`, and nothing else on stdout:

| Command | Top-level fields |
|---|---|
| `status [path] --json` | `version`, `project` (`cwd`, `root`, `repoKey`, `trusted`), `skills` (`items`, `skipped`), `mcp` (`servers`), `hooks` (`items`, `disableAllHooks`), `plugins` (`items`, `marketplaces`), `tokens` (`measured`, `unit`, `notMeasured`), `agents` (`[{ name, differ }]`), `copilot` (object or `null`), `errors` (`[{ source, message }]`) |
| `doctor [path] --json` | `version`, `project` (`cwd`, `root`), `findings` (`[{ id, severity, message, file, line?, fix? }]`), `summary` (`error`, `warning`, `info` counts), `errors` |
| `scan [roots...] --json` | `version`, `roots`, `depth`, `cache` (`enabled`, `hits`, `misses`), `global` (`counts`, `tokens`, `findings`, `summary`, `errors`), `repos` (`[{ path, root, kind, counts, tokens, findings, summary, errors }]`), `totals` (`repos` plus the `summary` counts) |
| `sync --dry-run --json` or `sync --yes --json` | `version`, `dryRun`, `ok`, `exitCode`, `targets` (`[{ target, items: [{ kind, name, drift?, action }], output, errors }]`) |
| `shelf status --json` | `version`, `shelf` (the library folder), `groups` (`[{ name, state }]`), `project` and `global` (each `{ base, links, broken }`) |

Inside `status`, the item fields that stay are: skills `name`, `scope`, `state`, `source`, `tokens`; MCP servers
`name`, `scope`, `state`, `source`, `transport`; hooks `id`, `event`, `matcher`, `scope`, `state`, `source`; plugins
`id`, `name`, `state`. When `copilot` is an object it keeps `present`, `signedIn`, `trusted` and `shared` (`skills`,
`agents`, `rules`, `mcp` name lists).

The rules for these five documents:

- Every one carries `version: 1`. Check it before reading the rest.
- New fields can be added in any release. Readers must ignore fields they do not know.
- Removing or renaming a field listed above, or changing its type, bumps `version` to `2` and ships in a new major
  release.
- Enum-like values can gain new members in a minor release: severities, `state` values, `scope` values, sync
  `action`s (`share`, `unshare`, `refresh`, `leave`, `skipped`, `failed` today) and `kind`s. Treat an unknown value as
  "other". Doctor finding `id`s can be added or retired in a minor release.
- Not covered: message and `fix` text, the `state` text in `shelf status` groups (for example `on (this project)`),
  token numbers, ordering of list items, and fields not listed above. `null` means "not measured" for `tokens`.
- Secrets in `env` and `headers` stay masked in every JSON output.

The JSON of `hook list`, `backups list`, `catalog list`, `agents list`, `rules list` and `scan --find-skill` has no
`version` field and is not covered in 1.0. `cli/src/test/json-contract.test.ts` snapshots the shape (keys and value
types) of the five covered documents, so an accidental change fails CI.

### The skill library and bundles

- Library layout: `<config>/skill-shelf/<bundle>/<skill>/SKILL.md`, and a bundle's agents in
  `<config>/skill-shelf/<bundle>/agents/<name>.md`. `<config>` is `CLAUDE_CONFIG_DIR`, else `~/.claude`.
- `shelf on` makes symlinks: `.claude/skills/<skill>` and `.claude/agents/<name>.md` in the git root of this project,
  or in `<config>` with `--global`. Project links are listed in `.git/info/exclude`, never in `.gitignore`. `shelf
  off` removes only links that point into the library.
- `bundles.tsv` at the repo root: one `<bundle><TAB><path>` line per component; lines starting with `#` and blank
  lines are ignored. `<path>` is `skills/<name>`, `agents/<name>.agent.md`, `rules/<name>.md` or
  `claude-md-files/<name>.md`. The bundles are `general`, `web`, `flutter`, `flutter-assets`, `mongodb`, `video` and `linkedin`.
  New bundles can be added; a bundle is not renamed or removed in a minor release. `scripts/check-bundles.mjs` checks
  the file and `agentry catalog` reads it to pick a skill's bundle.

### What setup's `config` part does to `settings.json`

`scripts/apply-global.mjs` (run by `setup.sh install`, part `config`) merges `global/settings.fragment.json` into
`<config>/settings.json`, and `global/mcp.json` into `~/.claude.json` (`<config>/.claude.json` with
`CLAUDE_CONFIG_DIR`):

- `hooks`: a fragment entry is appended to its event only when one of its commands is not already in that event. User
  hooks are never changed or reordered. A hook command an earlier setup added (recorded in the install manifest) that
  the fragment no longer has is taken out, so a hook the repo changed replaces the old one instead of running beside
  it.
- `env`, `enabledPlugins`, `extraKnownMarketplaces`: each key is added when the user has no key of that name.
- `statusLine`, `subagentStatusLine`, `attribution`: set when the user has none.
- MCP servers: added when the name is missing.
- Upgrades: a settings key or MCP server whose value differs from the repo is replaced with the repo value only while
  it still equals a value the install manifest recorded for it, which means setup wrote it and nobody edited it since.
  Any other value is the user's: it is left as it is and reported (`changed since install; kept`, or `differs …; left
  as is` when setup never recorded one). Manifests from 0.9 and older record no MCP values, so those servers stay
  add-only; a server setup added that still equals the repo gets its value recorded on the next run.
- It never deletes or overwrites a user key or a value the user edited. Before it writes `settings.json` or
  `.claude.json`, it copies the old file to `<file>.bak-<time>`. A second run with nothing missing or outdated prints
  `Nothing to add.` and changes no byte.
- Copied files (`<config>/helpers/*`, `<config>/hooks/*.mjs`, `<config>/rules/*.md`) are setup's own. A changed copy is
  replaced with the repo version after a `.bak-<time>` copy is kept next to it.
- Setup records what it added in `<config>/agentry/install-manifest.json`. `setup.sh uninstall` removes only those
  entries, and only while they still equal what was installed: a recorded hook still present, a settings key whose
  value is unchanged, an MCP server still equal to `global/mcp.json` or to a value it recorded, a copied file whose
  sha256 is unchanged. Anything
  edited since is kept and reported. The changed files are backed up to `<config>/backups/agentry-setup/<time>/` first.

### Not covered

The terminal UI (`agentry tui`: keys, layout, words), the web UI (`agentry ui`: layout, the rpc between page and
server), human-readable output of every command (wording, columns, colours), the scan cache under
`<config>/cache/agentry`, the files agentry keeps under `<config>/agentry/` (parked servers and hooks, share stores),
the backup folder layout, and the internal packages `@agentry/core`, `@agentry/tui` and `@agentry/web`.

## Layout

- `src/bin/agentry.ts`: the command router
- `packages/core/`: the command modules (shelf, catalog, scan, fix and undo, doctor, status, MCP, hook and plugin toggles, rules, backups, tokens, paths, sync and the Copilot and OpenCode share engines), `data.ts` (the facade both UIs call) and `inventory/` (readers for skills, MCP servers, hooks, plugins, Copilot and OpenCode)
- `packages/tui/`: the Ink terminal UI (TSX) behind `agentry tui`
- `packages/web/`: the web UI behind `agentry ui` (TanStack Start, Tailwind, shadcn components) and its local server; `src/contract/` is the typed rpc between them, `src/server/router.ts` implements it over core
- These are npm workspaces; `npm run build` bundles them into the one published package with esbuild
- `src/test/`: tests that spawn the built CLI; each package keeps its own tests in `packages/*/src/test/`; `src/test/helpers/` builds a temp HOME and project
- `docs/`: design docs: `claude-config-sources.md`, `copilot-config-sources.md` and `opencode-support.md` (what each agent reads and where) and `web-ui-design.md`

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

## Command reference

### Skill library, backups, scan, catalog and rules

```bash
agentry shelf list                        # bundles, the description tokens each costs when loaded, and where each is loaded
agentry shelf status [--json]             # what is loaded in this project and in all projects, plus broken links
agentry shelf on video audit/review       # several targets at once: a bundle, bundle/skill, or a skill name unique across bundles
agentry shelf on video --global           # ~/.claude/skills, all projects (default: this project only)
agentry shelf off video                   # remove those links
agentry shelf off --all                   # unload every library link in this project (add --global for all projects)
agentry shelf on audit --dry-run          # print the links and exclude lines it would change; write nothing
agentry shelf shelve pdf docs             # move ~/.claude/skills/pdf into the library as bundle docs
agentry shelf unshelve pdf                # move it back out of the library to ~/.claude/skills (all projects)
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
agentry catalog add run-fallow --group dev # a skill goes into the library (not loaded); never overwrites
agentry catalog add agent/super-planner [--project]   # agent -> ~/.claude/agents (or .claude/agents)
agentry catalog add rule/context7          # rule -> ~/.claude/rules
agentry catalog add claude-md/BASIC_CLAUDE # -> ./CLAUDE.md, refused when the project has one
agentry catalog add mcp/trail --project --dry-run   # through `mcp add`: masked preview, backup, undo (--yes to apply)
agentry catalog update --all --dry-run     # or <item>...; lists every file it overwrites, saves the old copy under backups/updated/, asks (--yes for scripts)
agentry catalog remove agent/super-planner [--project]   # delete an added agent; a copy is kept under backups/removed/ (--no-backup, --dry-run, --yes)
agentry agents list [--json]               # agents added for you and this project, with model and listing cost
agentry rules list [--json]                # CLAUDE.md and rule files loaded here, with tokens
agentry rules remove CLAUDE.md [--dry-run] [--no-backup]   # delete one; a copy is kept in the backups
```

`list` estimates each bundle's cost as the frontmatter `description` of its skills and agents, at about four characters per token: what the bundle adds to every session once it is loaded. Project links are listed in `.git/info/exclude` (the shared one in a worktree), so they never show as untracked. `shelve` refuses to overwrite a folder, and both `shelve` and `unshelve` refuse while a link to the skill exists; run `off` first.

A bundle's agents sit in `~/.claude/skill-shelf/<bundle>/agents/*.md` (the `audit` bundle carries `slop-auditor-analyst`) and are linked into `.claude/agents` with its skills. Claude Code watches skill folders, so a running session picks skills up; start a new session if a linked agent doesn't show. To add another bundle, move its skill folders (and agents) into a new `~/.claude/skill-shelf/<bundle>/`. Leave `~/.claude/skills/synced/` alone: claude.ai manages it.

### agentry CLI

```bash
agentry --help                 # commands and options
agentry shelf list             # library bundles, their token cost and whether each is loaded
agentry shelf on video         # also: off <bundle>, off --all, shelve, unshelve; --global for all projects, --dry-run to preview
agentry mcp disable context7   # park a user-scope MCP server (also: enable, list-parked; --dry-run, --yes); undo with agentry fix --undo
agentry mcp disable plugin:context-mode:context-mode   # plugin, project (.mcp.json) and local servers: off for this project only (disabledMcpServers)
agentry mcp add files --command npx --arg=-y --arg @scope/files --env FILES_TOKEN=abc   # add a server (--url U --header K:V for http; --scope user|project; --dry-run, --yes)
agentry mcp set files --env FILES_TOKEN=new   # change env/args of a user server (--unset-env K, --arg=A replaces args); backed up, undoable
agentry hook list              # every hook with an 8-hex id; then: hook disable|enable|remove <id> [--scope S] [--dry-run] [--yes]
agentry plugin install demo@market --scope project   # claude plugin install through the preview/backup path; also: uninstall demo
agentry plugin disable demo    # also: enable; --scope user|project|local, --dry-run, --yes; backed up, undo with agentry fix --undo; refuses a plugin set by macOS MDM (names the source)
agentry doctor                  # findings with file, line and fix; duplicates (dup-hook-scope: a project hook a user hook also runs), retired trail MCP permissions (stale-mcp-permission), trail-hooks-missing (advice only), trail-hooks-reverted (a user hook runs `graft-hooks.cjs` while `helpers/trail-hooks.cjs` exists, fixed by `agentry fix`); Copilot (when `~/.copilot` exists): copilot-broken-skill-link, copilot-coauthor, copilot-context7-local and copilot-dup-hook (a `.github/hooks` copy) are fixed by `agentry fix`; copilot-mcp-secret, copilot-untrusted-hooks, copilot-cannot-see and trail-old-index are advice only; OpenCode (when the OpenCode config directory exists; advice only, `agentry fix` does not touch them): opencode-config-invalid (warning: the user config is a link or not JSON with an object at the top), opencode-mcp-invalid (warning: an MCP entry without a command or url, or with an unknown type), opencode-missing-instruction (warning: an `instructions` path that does not exist), opencode-unset-env (warning: an `{env:VAR}` that is not set in the shell or, on macOS, in launchctl; the desktop service's environment is not read), opencode-mcp-secret (warning: a literal secret in an MCP entry, shown masked), opencode-agent-invalid (warning: a user agent file whose frontmatter does not parse, has no description, or uses V1-only fields), opencode-stale-share (info: a recorded share that is gone, outdated or changed outside agentry; `agentry sync` refreshes gone and outdated ones, changed ones are left for you)
agentry status                  # what loads in this folder, now including a Copilot block (skills, instructions, hooks, MCP, agents, trusted folder, includeCoAuthoredBy; secrets masked); `copilot` is null when `~/.copilot` is missing; one line per present agent ("Copilot: in sync", "OpenCode: 2 items differ (agentry sync)")
agentry fix --dry-run           # preview the automatic fixes as diffs; --yes applies them with a backup, agentry fix --undo restores; agentry scan ~/ws --fix does it across repos
agentry sync --dry-run          # make Copilot and OpenCode match Claude: share new user items, refresh changed ones, remove gone ones (--yes, --json); writes nothing with --dry-run
agentry tui                    # terminal UI (Ink); a bare `agentry` in a terminal opens it too
agentry ui                     # web UI on 127.0.0.1 (see agentry ui below)
```

`agentry --help` loads no UI code. Run tests with `npm test`.

### Every agent: one action, all agents

Claude's user-level config stays the source of truth. Copilot and OpenCode are derived from it: every enable and disable made through agentry applies to each agent that is present on the machine.

- **Present:** Copilot when `$COPILOT_HOME` or `~/.copilot` exists (no sign-in needed); OpenCode when its config folder exists (`$XDG_CONFIG_HOME/opencode` or `~/.config/opencode`). An absent agent is skipped without a message.
- **What changes:** a user skill is linked into Copilot's `skills`; a user agent is linked (Copilot) or written with its frontmatter translated (OpenCode, a warning per dropped field, a model alias refused); a user rule is written as an instructions entry; a user MCP server is written as a translated entry (a secret in env, headers or args becomes a `${...}` or `{env:...}` reference, a secret in `command` or `url` is refused). OpenCode reads `~/.claude/skills` itself, so a skill is never copied there.
- **Which commands:** `shelf on|off|shelve|unshelve|promote|demote|remove` (with `--global` for the user-level skill links), `mcp add|set|remove|enable|disable` (user scope), `catalog add|update|remove`, `rules remove` (a user rule), `backups restore`, `scan --remove-skill --global`, `fix`, `scan --fix` and `fix --undo`. Project items and plugin or hook commands do not reach the agents.
- **Preview and confirm:** the mutation's own preview comes first, then the agent lines, such as "Copilot: link skill x" or "OpenCode: add MCP server y". `--yes`, `--dry-run` and the confirm question cover both. A dry run prints the agent lines from the planned change; a real run plans from disk after the Claude change.
- **Refusals are notes:** a step an agent refuses is printed as "Copilot: skipped mcp/foo: <why>" and the Claude change still exits `0`. Exit `1` means a write failed.
- **Ownership:** agentry only changes or removes copies it recorded in `copilot-shares.json` or `opencode-shares.json` that still match. Items written by hand (state `other`), items setup manages, and copies edited outside agentry (drift `changed`) are never touched; `agentry sync` lists them.
- **Undo:** each agent write keeps its own backup set, marked `origin: "reconcile"`. A bare `agentry fix --undo` skips those sets, undoes the newest other set and then syncs the agents, so they stay derived from Claude. `agentry fix --undo --list` marks them "agents"; pass a timestamp to undo one of them directly.
- **Status and UIs:** `agentry status` and the terminal and web UI sidebars show one line per present agent ("Copilot: in sync", "OpenCode: 2 items differ"). `agentry status --json` adds `agents` (`name` and `differ` per present agent, `[]` without any) and `copilot.signedIn` and `copilot.shared` as before.

To check what an agent holds, read its status line or run `agentry sync --dry-run`. The OpenCode design and the decision log are in `docs/opencode-support.md` and `docs/decisions.md` (the "one action, every agent" section).

### agentry sync

`agentry sync` makes every present agent (Copilot, OpenCode) match Claude's user skills, agents, rules and MCP servers. It is the same reconcile that every enable and disable runs, for all items at once. It refreshes or removes what agentry shared when the Claude original changed or was deleted, and it also shares a Claude user item that no agent has yet. Items agentry did not write, and copies edited outside agentry, are left alone.

```bash
agentry sync --dry-run                 # preview every step for every present agent; writes nothing
agentry sync --yes                     # apply them
agentry sync --dry-run --json          # the same plan as JSON (--json needs --yes or --dry-run)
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

`--quiet` is meant for hooks, so it applies without asking (every step is still backed up and undoable, and only items agentry owns are touched). It prints nothing when there is nothing to do, and one line (`agentry sync: 2 items synced, 1 left alone.`) when it wrote something. Refusals and notes appear only as that count; errors still go to stderr. Setup's `config` part installs a Claude Code SessionStart hook, `~/.claude/helpers/agentry-sync.sh`, that runs `agentry sync --quiet` in the background, so edits made outside agentry (a hand-edited `~/.claude.json`, a skill dropped into `~/.claude/skills`, plugin or MCP changes through the `claude` CLI, an agent installed later) reach Copilot and OpenCode at the next session start. The helper does nothing when `agentry` is not on PATH, takes the lock folder `<config>/agentry/sync.lock` (a lock older than 10 minutes is dropped) so sessions never race, never blocks the session and always exits 0.

### agentry ui

`agentry ui` serves a local web UI for the same things the terminal UI does: Skills, MCP, Hooks, Rules, Agents, Catalog, Doctor and Backups, in a sidebar with the same three sections. Run it from the project folder:

```bash
agentry ui                       # picks a free port, prints a URL with a one-time token, opens your browser
agentry ui --no-open --port 4200 # print the URL only, on a port you choose
```

It is a local tool and stays one. The server listens on `127.0.0.1` only. The printed URL carries a random token that is swapped for an `HttpOnly`, `SameSite=Strict` cookie on the first visit (and removed from the address bar); every other request needs that cookie, a wrong `Host` is refused, and a write from another origin is refused. Stop it with Ctrl-C.

Every change goes through the same backup-first functions as the terminal UI. A change that has a preview shows it first and writes nothing until you press Apply (`y`; `n` cancels). Removals keep a copy that Backups can restore. Secrets in MCP servers and hook commands are masked before they reach the browser. The keys match the terminal UI: `↑ ↓` move, `space` loads or unloads the selected skill for this project, `g` for all projects, `m` move, `*` mark, `esc` clears the marks, `x` remove, `X` delete, `/` search, `?` help. The sidebar shows one line per agent that is present ("Copilot: in sync", "OpenCode: 2 differ"; `agentry sync` fixes the differing ones), and every preview includes the Copilot and OpenCode lines for the same change.

### agentry tui

`agentry tui` is a keyboard-driven view of the project you run it in: what loads, what it costs, what is wrong.

Start it from the project folder with `agentry tui`, or type a bare `agentry` in a terminal. It needs a terminal: without one it prints a message and exits `2`. The `p` picker switches to another repo (current repo, recent repos, then repos under the scan roots).

- **Sidebar:** a left rail with three sections: Setup (Skills, MCP, Hooks, Rules, Agents), Discover (Catalog) and Health (Doctor, Backups), each with its count. The rail also holds the project path, the skill-description tokens every session pays, and the problems found. It is 22 columns wide from 90 columns, 16 from 70, and below that a one-line section header replaces it. `tab` moves the keys between the rail and the list: on the rail, `↑`/`↓` pick a section and `enter` goes back to the list. A details pane beside the list shows the selected row; the footer lists only the keys that work on the selected row, then `tab sidebar` and `? help` on the right; every other key is in help.
- **Copying:** on any preview or result, `c` copies its text (refusals and errors included) to the system clipboard (`pbcopy`, `clip`, `wl-copy` or `xclip`; otherwise the terminal's OSC 52 escape).
- **Changes it can make** (all except loading and unloading a skill are previewed first and wait for `y`):
  - **Skills, loading:** each Skills row has two state columns, **This project** and **All projects**, each `● loaded`, `○ not loaded` or `◐ partial`. `space` loads or unloads the selected skill for this project, `g` for all projects. Same as `agentry shelf on|off [--global]`.
  - **Skills, moving:** `m` opens a short menu for the row: All projects (`~/.claude/skills`), This project only, or the Library. Moving into the Library asks for a bundle (`↑/↓` and `enter`, or `n` to type a new name); the skill then sits there, not loaded, until `space`. `y` runs the move; both refuse to overwrite and refuse a skill that is still linked. Same as `agentry shelf shelve|unshelve|promote|demote`. The retired `s`, `a` and `u` keys show a notice that names `m`.
  - **Plugins:** `space` on a `plugin:*` row (Skills tab) previews the `enabledPlugins` edit as a diff; `y` writes it with a backup. Same as `agentry plugin enable|disable`, and `agentry fix --undo` restores it. It applies to new sessions only. Installing and uninstalling plugins is a CLI command (`agentry plugin install|uninstall`), not a TUI key.
  - **Doctor:** `enter` previews a fix as a diff. `y` applies it through the same engine as the CLI, with a backup first. `u` previews undoing the last fix set, and `y` restores it.
  - **MCP:** `space` on a server for all projects previews turning it off (its config is saved, then `claude mcp remove --scope user` runs, with a backup of `~/.claude.json`); turned-off servers stay in the list as `○ off`, and `space` adds them back with `claude mcp add-json`. Same as `agentry mcp disable|enable <name>`, `agentry mcp list-parked`. The saved configs live in `~/.claude/agentry/parked-mcp.json` (mode 0600), with their secrets, exactly as exposed as `~/.claude.json`. Plugin, project `.mcp.json` and desktop servers say who manages them instead.
  - **MCP, add and edit:** `a` opens an add form (name, command or url, env or headers, all projects or this project) ending in a masked preview; `y` runs `claude mcp add-json` (all projects) or edits `.mcp.json` (this project). Typed env and header values show as `****`. `s` on a server for all projects edits its env (`KEY=VALUE` sets, `-KEY` removes) and args (replaces them), as a text edit of `~/.claude.json`. Same as `agentry mcp add|set`; the form splits on spaces, so arguments with spaces need the CLI.
  - **Hooks:** `space` on a hook from user, project or local settings previews turning it off: the entry moves out of the settings file into `~/.claude/agentry/parked-hooks.json` (mode 0600, raw command, so as sensitive as the settings file) and shows as `○ off`; `space` again puts it back in the same event and matcher group. `x` deletes it. Plugin hooks say the plugin manages them. Backed up, undo with `agentry fix --undo`; same as `agentry hook disable|enable|remove <id>` (ids come from `agentry hook list`: a hash of event, matcher and command).
  - **Skills, removing:** `x` on a library skill, an all-projects skill folder or a this-project-only skill folder (`agentry shelf remove <skill> --project` on the CLI) previews the delete, saying whether a copy is kept; `y` copies the folder to `~/.claude/backups/agentry/removed/<time>/` and removes it (same as `agentry shelf remove`). `X` does the same but keeps no copy (`--no-backup`). It refuses while the skill is linked into a project.
  - **Backups:** the tab lists the fix sets, removed-skill copies and updated copies with size and age. `u` previews moving a removed skill or an updated copy back (it never overwrites), `X` previews deleting the selected backup, `d` previews deleting every backup 30 or more days old; `y` applies, `c` copies the preview. Pressing `x` shows a notice to use `X`. Same as `agentry backups restore|delete|prune`. Deleting a fix set that is not undone yet ends `agentry fix --undo` for it, and the preview says so.
  - **Catalog:** `f` fetches the agentry-labs repo (a shallow git clone under `~/.claude/cache/agentry/catalog`; the only network use), then the tab lists its skills by bundle, then agents, rules, CLAUDE.md files and MCP servers, with where each is added. `a` previews and `y` adds the selected item: a skill into the Library under its bundle (not loaded; load it from the Skills tab), a rule into `~/.claude/rules`, a CLAUDE.md file as the project's `CLAUDE.md` (refused when it has one), or an agent or MCP server after a scope pick (all projects or this project); an MCP server goes through the MCP add path (masked preview, backup, undo). `outdated` marks an added skill, agent, rule or CLAUDE.md file whose files differ from the cached clone, and an MCP server whose catalog entry differs from yours; `u` previews each file it would overwrite or add (files only in your copy are kept) and `y` replaces them after saving the current copy under `~/.claude/backups/agentry/updated/`. Without a local edit you cannot tell an upstream change from your own edit, so the preview says every overwritten file loses local changes. `x` removes an added skill, agent or rule (a copy goes to the backups). `i` and `o` show a notice to use `a`. Same as `agentry catalog`.
  - **Agents:** the subagents Claude Code can start, from `~/.claude/agents` and the project's `.claude/agents`, with model, tools and the cost of their name and description. Read-only: `e` opens the file; add or remove agents from the Catalog tab. Agents that plugins ship are not listed yet.
  - **Rules:** the CLAUDE.md and rule files Claude Code loads every session: `~/.claude/CLAUDE.md`, `~/.claude/rules/**/*.md`, the project's `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` and `.claude/rules/**/*.md`, with the token cost of the whole file. `e` opens one; `x` previews removing it (a copy goes to the backups, so the Backups tab restores it) and `y` confirms; `X` keeps no copy. Same as `agentry rules`.
- **Rows that cannot be toggled** say why in the status line and the details: all-projects skills ("press m to move it"), project skills ("files live in the repo") and symlinked or broken skills.
- **Hooks** list what loads and its source file, with secrets masked. `e` opens a source file in `$EDITOR`.

State is one mark per row: `●` loaded or on (active green), `○` not loaded or off (disabled gray, the whole row dim), `◐` partial yellow. The word is in the details pane. Colour is off when `NO_COLOR` is set; then the mark stays, a `STATE` column adds the word, the active section keeps its `>` marker and Doctor reads `2 err`, so nothing depends on colour. Token cost is dim under 100, yellow under 500, red from 500; the active section is cyan and bold, and Doctor's count is red when it holds errors; kind glyphs (`✦ ⇄ ⚑ ⬡`, or Nerd Font ones with `AGENTRY_ICONS=nerd`) appear only on Doctor and Catalog rows, where kinds mix, never in the sidebar; scope tags `all projects` cyan, `this project` magenta, `plugin` blue, `library` yellow; Doctor `✖` error red, `▲` warning yellow, `ℹ` info blue; the selected row is inverse with a `>`.

Shared by every tab:

| Key | Action |
|---|---|
| tab | move focus between the sidebar and the list |
| ← / →, 1-9 | switch section (1-9 follow the sidebar order) |
| ↑ / ↓ | move between rows |
| / | search the rows (enter keeps it, esc clears it) |
| o | sort the rows (name, then cost where the tab has one; again reverses, then restores the tab's order) |
| * | mark or unmark the row; the next key applies to all marked rows (one preview, one y) |
| esc | clear the search, or the marks |
| e | open the selected row's file in $EDITOR |
| y / n | apply or cancel a previewed change; c copies the preview |
| r | refresh |
| p | switch project |
| ? | this tab's keys, then the shared keys |
| q | quit |

Per tab (the footer shows the keys that apply to the selected row):

| Tab | Keys |
|---|---|
| Skills | `space` load or unload here · `g` load or unload for all projects · `m` move (all projects, this project only, or the Library) · `x` remove (copy kept) · `X` delete (no copy) · `enter` expand a bundle, show details |
| MCP | `a` add a server (all projects or this project) · `space` turn off (saved) or add back · `s` edit env and args of a server for all projects · `x` remove (undo: `agentry fix --undo`) |
| Hooks | `space` turn off (saved) or on again · `x` remove (undo: `agentry fix --undo`) |
| Rules | `e` open · `x` remove the file (copy kept) · `X` delete (no copy) |
| Agents | `e` open the file (read only) |
| Catalog | `f` fetch the catalog · `a` add (agents and MCP servers ask all projects or this project) · `u` update an outdated item · `x` remove an added item (copy kept) · `X` delete (no copy) |
| Doctor | `enter` preview a fix · `u` undo the last fix set |
| Backups | `u` restore a removed skill or updated copy · `X` delete a backup (no copy kept) · `d` delete backups 30+ days old |

Retired keys (`s`, `a`, `u` on Skills; `i` on Catalog; `x` on Backups) show a one-line notice that names the new key.

There are no Copilot or OpenCode keys or columns. Every change a key makes (load or unload a skill, add or remove an MCP server, agent or rule) also updates Copilot and OpenCode when their folders exist; the preview lists those lines ("Copilot: link skill x"). The sidebar has one line per present agent: "Copilot: in sync", or "OpenCode: 2 differ" when `agentry sync` has work to do.

Press `?` to see the current tab's keys, then the shared keys. The web UI uses the same letters on Skills (`space`, `g`, `m`, `*`, `esc`, `x`, `X`) and `u` on Doctor. Layout: from 110 columns of list (132 with the sidebar) the details sit in a box beside the list; below that they go under the list so the list keeps the whole width and its Project/Global badges are never cut (a long name is shortened with `…` in the middle instead). The path in the sidebar is cut in the middle to fit, a list taller than its box ends in `↓ N more`, and the footer is one line that drops `tab sidebar`, then trailing row keys, before it drops `? help`. `/` filters the rows of any tab; `*` marks rows (counted under the list) so one key (`space`, `g`, `x`, `X` or `u`) previews and applies to all of them at once. The last Skills row, Token total, breaks the description tokens down into all projects, this project and plugins. Sketch below shows the Skills section at about 122 columns, hand-updated to the current labels (not a capture), with two bundles marked (colours are lost in text; not an image), with the home folder shown as `~`:

```text
agentry              │ Library                                                     Skills      Cost   This project  All projects
~/ws/aryan…ntry-labs │*▸ audit                                                     7 skills   ~1078          ○             ○
~1k tokens           │>▸ design                                                    2 skills    ~296          ○             ○
                     │ ▸ dev-tools                                                 1 skills    ~103          ○             ○
SETUP                │ ▸ flutter-assets                                            4 skills    ~606          ○             ○
› Skills          24 │ ▸ general                                                   0 skills      ~0          ○             ○
  MCP              4 │ ▸ video                                                     28 skills  ~3001          ○             ○
  Hooks            0 │ ▸ web-audit                                                 1 skills    ~135          ○             ○
  Rules            6 │All projects skills
  Agents           2 │
                     │   humanize-and-unslop                                                    ~44                       ●
DISCOVER             │   run-fallow                                                            ~158                       ●
  Catalog         28 │  ↓ 17 more
                     │ 2 marked (space, g, x, X or u apply to all; esc clears)
HEALTH               │
  Doctor           0 │────────────────────────────────────────────────────────────────────────────────────────────────────
  Backups          0 │Details
                     │bundle: design (not loaded)
● no problems        │this project: ○ not loaded     all projects: ○ not loaded
? help  tab focus    │contains: 2 skills
                     │cost when loaded: ~296 tokens
                     │toggle: space = this project, g = all projects; enter expands
                     │space loaded/not loaded   g all projects   enter expand                    tab sidebar   ? help
```
