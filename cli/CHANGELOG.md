# Changelog

## Upgrading from 0.x

Two steps, then open a new Claude Code session.

1. Update the CLI itself. The installer leaves a CLI that is already on your `PATH` alone, so an unpinned re-run does not upgrade it (a pinned run does: `--ref v1.0.0` moves an installed agentry to 1.0.0, see "Pin a release" in the README):

   ```bash
   npm install -g @ersanyamarya/agentry-cli@latest      # or: mise use -g npm:@ersanyamarya/agentry-cli@latest
   ```

2. Re-run the installer, so the config in `~/.claude`, `~/.copilot` and `~/.config/opencode` is brought up to date:

   ```bash
   curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --all --yes
   ```

### Removed in 0.9

These exit 2 ("Unknown command" or "Unknown option"):

- `agentry copilot` (`status`, `share`, `unshare`, `trust`, `untrust`) and `agentry opencode` (`status`, `share`, `unshare`). Use `agentry sync`, or the enable and disable commands, which update Copilot and OpenCode too. To trust a repo in Copilot, run `setup.sh install --trust <dir>`.
- `agentry sync --to <agents>`. `agentry sync` always covers every agent on the machine.

### Setup parts

`copilot` and `opencode` are no longer parts of their own. `--only copilot` and `--only opencode` still work: they print a one-line notice and run `config`, which wires Claude and every agent it detects. So `--only config`, which wrote only Claude files in 0.8, now also writes Copilot's and OpenCode's files when those are present. A 0.8 or 0.9 install still uninstalls, because its manifest keeps the `copilot` and `opencode` entries under their own names.

### What a re-run of `setup.sh install` changes

Setup adds what is missing, backs up each file before it changes it, and records what it added in `~/.claude/agentry/install-manifest.json`. A value setup wrote and you did not edit (it still equals the recorded one) moves to the repo version when a release changes it; a value you edited stays. A second run reports "already applied" and changes nothing.

- CLIs: without `--ref`, when agentry, trail and context-mode are all on PATH already, setup installs none of them. To update agentry, run `npm install -g @ersanyamarya/agentry-cli@latest` (or `mise use -g npm:@ersanyamarya/agentry-cli@latest`). With `--ref v<semver>`, setup moves an installed agentry to that version ("moving it to X"). When one of the three is missing, setup installs all three at `@latest`, or agentry at the `--ref` version. trail and context-mode are wired again only when they are not wired now.
- `~/.claude`: an install from 0.9 or older gets the SessionStart hook `sh "$HOME/.claude/helpers/agentry-sync.sh"` in `settings.json`, plus `helpers/agentry-sync.sh`. At each session start that hook runs `agentry sync --quiet` in the background, so Copilot and OpenCode follow Claude. Setup adds back any entry it once added that you deleted since. If a setup copy (`helpers/*`, `hooks/*.mjs`, `rules/*.md`) differs from the repo, setup replaces it and keeps the old copy as `<file>.bak-<time>`, so keep your own text in a rule file with a different name. Hooks, settings keys and MCP servers you changed stay as they are.
- `~/.copilot` (only when the `copilot` CLI is on PATH and the folder exists): setup adds whatever is missing: `includeCoAuthoredBy`, the context7 MCP entry, `hooks/trail-autobuild.json` and the rules as `instructions/<name>.instructions.md`. An instructions or hook file that setup wrote and you did not edit is updated to the repo version, with a `.bak-<time>` copy. A file you edited is left alone, with a warning. context-mode is wired for copilot-cli when both CLIs are on PATH and it is not wired yet.
- `~/.config/opencode` (only when the folder exists): setup adds the context7 MCP entry and one `instructions` entry per rule, if missing, and keeps comments in `opencode.jsonc`. Then run `opencode service restart`.

### Rolling back

- Undo setup: `setup.sh uninstall --all --yes` (or `--only config`) removes only what the manifest lists and is unchanged since install. `--remove-tools` also removes the CLIs setup installed. When install changes a Claude or Copilot file, it keeps `<file>.bak-<time>` next to it. When install changes OpenCode's file, or uninstall changes any file, a copy goes to `~/.claude/backups/agentry-setup/<time>/` (`files/<absolute path>` plus a `manifest.json`). To restore a file, copy it back. `agentry fix --undo` does not read these backups.
- Undo agentry's own changes: `agentry fix --undo` restores the newest backup set agentry made under `~/.claude/backups/agentry/`, skipping the sets that agent sync made. `agentry fix --undo --list` shows every set (sync sets are marked "agents"), and `agentry fix --undo <timestamp>` restores one of them. A file edited since that set was made is skipped unless you pass `--force`.
- Stop the automatic sync: delete the `agentry-sync.sh` SessionStart entry from `~/.claude/settings.json`. The hook does nothing when `agentry` is not on PATH.
- Back to 0.9.0: `npm install -g @ersanyamarya/agentry-cli@0.9.0`. The 0.9.0 `setup.sh` has no `--ref`, so to set up from the 0.9.0 sources, use the current script: `curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --all --yes --ref v0.9.0`. It clones `v0.9.0`, but it installs agentry 0.9.0 only when the CLIs are not all on PATH already.

## 1.3.0 (2026-12-18)

- `agentry doctor` has a new finding, `trail-hooks-reverted`. It flags hooks that run trail's own `graft-hooks.cjs` again after a trail upgrade, while setup's `trail-hooks.cjs` exists, and `agentry fix` points them back and removes the copy that would run twice.
- `setup.sh install --only env` (macOS) installs a login LaunchAgent that copies every `export` in `~/.zshenv` into launchd, so apps started from the Dock, such as OpenCode Desktop, see `CONTEXT7_API_KEY` and the Hindsight variables. It is never part of `--all`, because it makes those values readable by every GUI app. Uninstall removes it.
- `node scripts/verify.mjs` runs read-only smoke checks of what setup wired (the trail hook, the OpenCode plugins, Context7, Hindsight, context-mode, i-have-adhd and the launchd variables). A piece that is not installed is skipped.
- Setup records an installed OpenCode plugin that equals the repo copy but not the manifest, so uninstall removes it instead of leaving it behind as "changed". The "differs from the setup copy" warning now says how to resolve it.
- The `release` skill is replaced by `release-prep`, which prepares the changelog from the last tag and the commits since, and writes it only after you confirm. The `shadcn` and `acquire-codebase-knowledge` skills are removed from the catalog, and the skills that remain carry `author: Sanyam Arya`.
- CI runs on Linux only. macOS and its bash 3.2 are covered by local git hooks: run `git config core.hooksPath .githooks` once per clone.
- New docs: `docs/setup-guide.md` (a new machine, Hindsight, environment variables) and `docs/troubleshooting.md`.

## 1.2.0 (2026-12-17)

- The terminal UI and the web UI show a skill's frontmatter (name, description and any other keys) in its details pane. In `agentry status --json` and the UI data, each `skills.items[]` entry can now carry an optional `frontmatter` object.
- Backups no longer pile up. After every `agentry fix` run that writes a backup, including each step of `agentry sync`, agentry deletes backups older than 30 days and keeps only the newest 10 of each kind (fix sets, removed copies, updated copies). `fix --undo` therefore reaches back at most 10 sets, and `agentry backups prune` still deletes by hand.
- OpenCode gets trail's session and prompt guidance through a new `agentry-trail` plugin, because OpenCode does not run Claude hooks. The first prompt of a session also builds trail's index for a new repo, as the Claude and Copilot session hook already did. `TRAIL_HOOKS=0` turns both off.
- Setup installs the i-have-adhd plugin for Claude, Copilot and OpenCode. On OpenCode its always-on ruleset reaches the model as a message once per session, and it stays active only while `~/.config/opencode/.i-have-adhd-always` exists.
- Setup names trail's hook script `~/.claude/helpers/trail-hooks.cjs` (trail itself writes `graft-hooks.cjs`) and points `settings.json` at it, and a machine counts as wired once that script and the status line exist, with or without trail's own skill. The OpenCode plugin runs the same script.
- The vendored `shadcn` skill is refreshed to upstream shadcn-ui/ui `e6e247e`. The release workflow now creates the GitHub release after the npm publish.

## 1.1.0 (2026-12-15)

- Plugins no longer have a tab of their own: `agentry status`, the terminal UI and the web UI drop the Plugins screen, because the Skills tab already lists each plugin as a `plugin:*` row. Turning a plugin on or off stays on those rows and in `agentry plugin enable` and `disable`; install and uninstall stay `agentry plugin install` and `uninstall`, and the web UI is read-only for plugins.
- Sorting in the terminal UI: `o` cycles every list through name, reversed name, largest cost, smallest cost, then the tab's own order. It sorts inside each section, so a header and its token total stay put and an expanded bundle keeps its skills; rows without a cost sort last, tabs without one skip those steps, and a dim line under the list names the order that is on.
- Sorting in the web UI: click a column header to sort ascending, again for descending, again for the screen's own order. The header sets `aria-sort` and shows an arrow, and all six list screens sort every column.
- New `linkedin` bundle, with `optimize-linkedin-profile` for a profile audit and `write-linkedin-post` moved into it from `general`.
- `flutter-brand-icons`: `desktopTile` draws the web, Windows and macOS icons as a rounded tile in the background colour instead of the bare mark. When the project has the stack's `tools/image-gen-tools/brand.ts`, the skill writes only the config and leaves generation to `pnpm brand`.
- The release skill now says tag CI builds and publishes, and that the skill itself never publishes a package or creates a forge release.

## 1.0.0 (2026-12-12)

First stable release. 1.x keeps the commands, flags, exit codes and `--json` shapes written down in "Stability contract (1.0)" in the README. Coming from 0.x: see "Upgrading from 0.x" above (update the CLI first, then re-run the installer).

- Stability contract: stable commands and flags, exit codes 0/1/2, the `version: 1` `--json` documents (`status`, `doctor`, `scan`, `sync`, `shelf status`), `bundles.tsv`, the shelf layout and the settings merge. Snapshot tests fail when a covered `--json` shape changes. `shelf status --json` now carries `version: 1`.
- `agentry status` with a path that is not a folder exits 2, like `doctor` and `scan` (it exited 1).
- Pinned installs: `setup.sh install --ref v<semver>` clones that tag and installs that agentry version. An installed agentry at another version is moved to the pin; without `--ref` an installed CLI is left alone.
- Upgrades: on a re-run, a value setup wrote and you did not edit moves to the repo version (hooks are replaced, not duplicated); a value you edited stays and is reported. Uninstall removes Copilot files setup created once they are empty again, and `setup.sh status` no longer reports a false change after an upgrade.
- `setup.sh uninstall --dry-run` works through the `curl | bash` one-liner (it failed on the preview step before).
- Copilot agent sharing is documented as shipped: agents are written to `~/.copilot/agents/<name>.md` as translated files.
- Releases: tags `v<semver>` publish through GitHub Actions with npm trusted publishing and provenance, after the Linux and macOS test matrices pass. Prereleases go to the `next` tag.
- CI and tests: the CLI and script tests run on Linux and macOS (bash 3.2 included), a `clean-install` job installs, checks and uninstalls with real npm on a fresh home, and the web tests no longer print jsdom warnings.

## 1.0.0-rc.1 (2026-12-08)

First 1.0 release candidate, published to the npm `next` tag. Upgrading from 0.x: see "Upgrading from 0.x" above.

- Stability contract: the commands, flags, exit codes, `--json` shapes, `bundles.tsv`, the shelf layout and the settings merge that 1.x keeps are written down in "Stability contract (1.0)" in the README, and snapshot tests fail when a covered `--json` shape changes.
- `shelf status --json` now carries `version: 1`, like `status`, `doctor`, `scan` and `sync`.
- `agentry status` with a path that is not a folder now exits 2, like `doctor` and `scan` (it exited 1).
- Install: `setup.sh --ref v<semver>` installs a pinned release.
- Release: tags `v<semver>` publish through GitHub Actions with npm trusted publishing and provenance, after the Linux and macOS test matrices pass. Prereleases go to the `next` tag.
- CI: the CLI and script tests also run on macOS (bash 3.2 included).

- Docs: Copilot agent sharing is documented as shipped. `agentry sync` and the enable and disable commands write Claude user agents to `~/.copilot/agents/<name>.md` as translated files (a model alias is refused, fields Copilot lacks are dropped with a warning). The old "not implemented" page `docs/copilot-agent-sharing.md` is removed.
- Setup: uninstall now deletes a `~/.copilot/settings.json` or `mcp-config.json` that setup created, once it is `{}` again. (One that 0.9 or older created was never recorded, so it stays as `{}`.) On a re-run, an unedited Copilot instructions or hook file that setup wrote is updated to the repo version, with a `.bak-<time>` copy. `setup.sh status` no longer reports `partial … changed since install` after an upgrade has replaced a copied file. The trail part of the manifest no longer lists the config part's hooks.
- Docs: the pinned one-liner works from 1.0.0 on (the 0.9.0 `setup.sh` has no `--ref`). See "Upgrading from 0.x" for pinning 0.9.0.
- Setup: on a re-run, a value an earlier setup wrote and nobody edited since moves to the repo version when the repo changed it: a hook command (the old hook is replaced, not kept beside the new one), a settings key such as `statusLine`, and the MCP entries in `~/.claude.json`, `~/.copilot/mcp-config.json` and the OpenCode config. "Unedited" means the live value still equals one the install manifest recorded; the manifest now also records each MCP entry's value (`mcpValues`). A value you edited is kept and reported as `changed since install; kept`. An install from 0.9 or older recorded no MCP values, so those entries stay add-only until a run records them (it does when the entry still equals the repo).
- CI: a `clean-install` job installs this commit's CLI with real npm on a fresh Ubuntu HOME, runs `setup.sh install --all`, checks the `status` and `doctor` JSON keys, uninstalls, and checks that nothing setup recorded is left.

## 0.9.0

- One action, every agent: every enable and disable through agentry (a skill, agent or rule loaded or unloaded, an MCP server added, set, enabled, disabled or removed, a catalog add, update or remove, a backup restore, a fix or an undo) also applies to every agent present on the machine: Copilot when `~/.copilot` (or `$COPILOT_HOME`) exists, OpenCode when its config folder exists. Claude stays the source of truth. Each preview lists the agent steps ("Copilot: link skill x", "OpenCode: add MCP server y"), and `--yes`, `--dry-run` and the confirm question cover them too. A step an agent refuses (a secret in a command or URL, a model alias, a name clash) is printed as a note and the change still exits 0. Project scope and plugins or hooks do not reach the agents.
- `agentry sync` makes every present agent match Claude: it refreshes or removes what agentry shared and now also shares Claude user items that no agent has yet. `--json` keeps `version: 1` and `targets`.
- `agentry status` prints one line per present agent ("Copilot: in sync", "OpenCode: 2 items differ (agentry sync)"). `status --json` adds an `agents` array; the `copilot` block is unchanged.
- A bare `agentry fix --undo` skips the backup sets that agent sync made and undoes the newest other set, then syncs the agents again. `fix --undo --list` and `backups list` mark those sets as "agents"; a timestamp still selects one.
- Setup: one `config` part wires Claude and every detected agent (Copilot, and OpenCode). The old `copilot` and `opencode` parts still work as aliases for `config` and print a one-line notice. `--trust <dir>` goes with `config`. Existing installs uninstall as before.
- Breaking: `agentry copilot` (`status`, `share`, `unshare`, `trust`, `untrust`) and `agentry opencode` (`status`, `share`, `unshare`) are removed. Use `agentry sync`, or the enable and disable commands, which now update the agents too. Trust is set only by `setup.sh install --trust <dir>`.
- Breaking: `agentry sync --to` is removed; sync always covers every present agent. `--to` exits 2.
- Breaking: the terminal UI's `C`, `T` and `O` keys, its Copilot and OpenCode cells and flows, and the web UI's share checkboxes, Copilot and OpenCode columns, Copilot switch and `copilot` and `opencode` contract groups are removed. The sidebar shows one line per present agent.
- `agentry sync --quiet` is for hooks: it applies without asking, prints nothing when there is nothing to do and one line when it synced something (a count, and how many items were left alone); errors still go to stderr and exit codes are unchanged. With `--dry-run` it prints nothing; with `--json` it exits 2. Setup's `config` part installs a Claude Code SessionStart hook (`helpers/agentry-sync.sh`) that runs it in the background under a lock, so edits made outside agentry reach Copilot and OpenCode at the next session start. It does nothing when `agentry` is not on PATH.
- Doctor: the Copilot untrusted-hooks hint names `setup.sh install --trust <project root>`, and the Copilot and OpenCode hints name `agentry sync`. Finding messages are unchanged.

## 0.8.0

- OpenCode sharing: `agentry opencode status` reads what OpenCode loads (`--json` too) and what each Claude user item gets there. `share` and `unshare` copy a Claude user MCP server (as `{env:VAR}` references, never a literal secret), a rule (one `instructions` entry) or an agent (frontmatter translated, a warning per dropped field; a model alias is refused) into OpenCode. A skill is `native`, because OpenCode already reads `~/.claude/skills`, and is never copied. Every write shows a preview first, keeps a backup and needs `--yes` or `--dry-run`; `agentry fix --undo` reverts it. Exit codes: 0 done, previewed or already so; 1 refused or failed; 2 usage.
- Setup: the `opencode` part (also in `--all`) adds context7 and the rules to OpenCode's config, and `uninstall` removes only what it recorded.
- Sync: `agentry sync [--to copilot,opencode] [--dry-run] [--yes] [--json]` refreshes or removes the Copilot and OpenCode shares agentry made when the Claude original changed or is gone. It never shares a new item.
- Doctor: seven OpenCode rules, silent without the OpenCode folder and advice only (`agentry fix` does not change them): `opencode-config-invalid`, `opencode-mcp-invalid`, `opencode-missing-instruction`, `opencode-unset-env` (it checks the shell and, on macOS, `launchctl`, not the OpenCode service environment), `opencode-mcp-secret` and `opencode-agent-invalid` are warnings; `opencode-stale-share` is info.
- Terminal UI and web UI: when the OpenCode folder exists, an OpenCode column on MCP, Agents and Rules shares or unshares a row for all projects, and `O` does the same. Skills shows a notice that the skill is native to OpenCode and writes nothing. Without the folder, nothing shows.
- No breaking change. The new commands and JSON (`opencode status --json`, `sync --json`) are additive; existing commands, flags and fields are unchanged.

## 0.7.1

- Web UI: the "All projects / This project" switch shows only on Skills, the one screen it changes. The Hooks scope column says "All projects" and "This project" like the other screens. MCP and other list tables stay inside their box, so Scope, State and Copilot are no longer hidden. A row Copilot cannot share names its state ("By setup", "Repo wins") instead of "-".
- Terminal UI: the footer hint for Copilot in this repo reads "T stop Copilot" or "T use Copilot", an action instead of a state.
- No command, flag or JSON change.

## 0.7.0

- Copilot sharing: `agentry copilot` shares Claude user skills, agents, rules and MCP servers with GitHub Copilot CLI, one item at a time, for all projects. `status`, `share`, `unshare`, `trust` and `untrust` take `--dry-run`, `--yes`, `--json` and `--kind`. Every write shows a preview first and a backup is kept; `agentry fix --undo` reverts it. Exit codes: 0 done, 1 refused or failed, 2 usage.
- Trust per repo: `agentry copilot trust` (and `untrust`) marks a repo as trusted in Copilot, so Copilot runs that repo's hooks and MCP servers. It changes only Copilot's `trustedFolders`.
- Terminal UI and web UI: when Copilot is signed in, a Copilot column on Skills, MCP, Agents and Rules shares or unshares a row (`C` in the terminal UI, the checkbox on the web), and `T` ("Copilot in this repo") turns trust on or off. The web sidebar has the same switch. Without a signed-in Copilot, none of this shows.
- Status: `agentry status --json` adds `copilot.signedIn` and `copilot.shared`. `agentry copilot status --json` reports `signedIn`, `trusted` and each item's state.
- Doctor: the Copilot fix hints name `agentry copilot share <name>` and `agentry copilot trust`. The finding messages are unchanged.
- Setup: the `copilot` part also wires context-mode for copilot-cli when both CLIs exist. Node 24.15 or newer is required only for context-mode.
- Nothing changes unless you pick it: setup, status and doctor never share or trust anything. No breaking change: existing commands, flags and JSON fields are unchanged, and the new fields are additive.

## 0.6.0

- Words: the terminal UI, the web UI and the command help say the same thing the same way. **Library** (was shelf), **Bundle** (was group, and the catalog's bundle is the same thing), **this project** and **all projects** (was project, global and user scope), **loaded** and **not loaded** for skills (MCP servers, hooks and plugins keep on and off), **added** in the Catalog (plugins stay installed), and "move to the library" and "move out of the library" (was shelve and unshelve). The sidebar section that held Skills, MCP, Hooks, Plugins, Rules and Agents is now **Setup**.
- Keys: each key means one thing on every tab. `*` marks a row and `esc` clears the marks (was `m` and `M`). `m` opens the Skills move menu with only the moves that apply (it replaces `s`, `a`, `o` and the unshelve `u` on Skills). `a` adds on Catalog, Plugins and MCP (Catalog agents and MCP servers ask all projects or this project; it replaces `i` and `o`). `x` removes with a copy kept, `X` deletes with no copy, also on Backups. `u` is named per tab: undo last fix, restore, update. A retired key shows one notice naming the new key. The web UI follows the same keys, and `g` now toggles a library skill for all projects there too.
- Help: `?` shows only the current tab's keys, in the terminal UI and the web UI. A row that cannot be toggled says why in the status line and the details before any key is pressed.
- Messages: all user-facing text of both UIs and the core previews lives in `@agentry/core/messages` (a `terms` glossary and typed messages, English only), and a guard test fails when new hard-coded text appears in the UI packages. This also makes a second language a new file, not a rewrite.
- Compatibility: no command, flag, folder (`~/.claude/skill-shelf`) or JSON change except one added field: `agentry shelf status --json` links carry `bundle` next to `group`. `agentry --help` describes the shelf as a library of bundles.
- Status: `agentry status` (and `--json`) gains a Copilot block with what GitHub Copilot loads for the folder: skills, instructions, hooks, MCP servers (secrets masked), agents, whether the folder is trusted, and `includeCoAuthoredBy`. `copilot` is `null` when `~/.copilot` is missing; the rest of the output is unchanged.
- Doctor: Copilot rules, silent without `~/.copilot`: `copilot-broken-skill-link`, `copilot-coauthor` (the Co-authored-by trailer is still on), `copilot-context7-local` (the old `bunx` context7 entry) and `copilot-dup-hook` (a hook the user and a `.github/hooks` file both run) are fixed by `agentry fix`, with a backup. `copilot-mcp-secret`, `copilot-untrusted-hooks` and `copilot-cannot-see` are advice only. No fix ever removes a hook from a `.claude` settings file.
- Doctor: `trail-old-index` (info, advice only) notes an untracked `graft/INDEX.md` that the trail autobuild hook migrates.
- Internal: the test suite caches git answers in the doctor and fix tests, skips the build when `dist` is current, and waits up to 30 seconds for a TUI frame (`AGENTRY_TEST_FRAME_WAIT_MS`); `npm test` uses 5 workers.

## 0.4.0

- Agents: a new Agents section in the terminal UI (key `6`) and the web UI lists the agents installed for you (`~/.claude/agents`) and this project (`.claude/agents`) with model, tools and listing cost, and `agentry agents list [--json]` prints the same. Read-only; add or remove agents from the Catalog. The Catalog, Doctor and Backups sections move to keys `7`, `8` and `9`. Agents that plugins ship are not listed yet.

## 0.3.1

- Catalog: MCP servers now show the `general` bundle instead of `global`. A bundle is a topic, never a scope, and the agentry-labs catalog now has five bundles: `general`, `web`, `flutter`, `flutter-assets` and `mongodb`.

## 0.3.0

- Doctor: `dup-hook-scope` finds a hook that a project or local settings file repeats from your user settings (for example a project copy of trail's graft-hooks.cjs), so it runs twice; `agentry fix` removes the project copy, with a backup.
- Doctor: `stale-mcp-permission` finds `mcp__trail` and `mcp__graft` permissions in project or local settings when no such MCP server is configured (trail is a command now); `agentry fix` removes those entries, with a backup.
- Doctor: `trail-hooks-missing` (info, advice only) says so when `trail` is on PATH but your user settings have none of its hooks; `trail init --agents claude` writes them.

## 0.2.0

- Web UI: `agentry ui` serves a local web app (TanStack Start, shadcn components) on 127.0.0.1 behind a one-time token, with all eight sections (Skills, MCP, Hooks, Plugins, Rules, Catalog, Doctor, Backups). Writes use the same backup-first functions as the terminal UI; previewed changes wait for Apply. `--port` and `--no-open` are options. The package ships the built app (about 3 MB more).
- Web UI Skills: shelf groups show as chips (click to filter, switch to turn a whole group on or off) and in a Group column; rows have checkboxes (`m` marks, `a` marks all, `esc` clears) and a bulk bar for Turn on, Turn off, Shelve and Remove. Bulk removals still keep a backup of each skill.
- Doctor: `graft` is no longer reported as a stale name for `trail`. Current trail still ships files and hook matchers under the old name, so the fix would have broken working hooks. The rename list is empty; `AGENTRY_RENAMES` (JSON) overrides it for tests.
- **Breaking:** `agentry ui` now serves the web UI (127.0.0.1, behind a one-time token; `--port`, `--no-open`). The terminal UI moved to `agentry tui`; a bare `agentry` in a terminal still opens it.
- Internal: the CLI is split into npm workspaces (`packages/core` for the command modules, `packages/tui` for the terminal UI) and bundled with esbuild; `npm run pack:check` installs the packed tarball and runs it. No behaviour change.
- Terminal UI sidebar: the top tabs are replaced by a left rail with three groups (Library, Discover, Health) holding the section counts, the project path, tokens and problems; `tab` moves the keys between the rail and the list (`↑`/`↓` pick a section on the rail), and the `1`-`8` keys follow the new order: Skills, MCP, Hooks, Plugins, Rules, Catalog, Doctor, Backups. The rail is 22 columns from 90, 16 from 70, and a one-line header below that.
- Terminal UI redesign: one header line (path, tokens, problems), tabs as a word and a count with no icons, one state mark per row (the word moves to the details pane and to a `STATE` column under `NO_COLOR`), a footer with only the selected row's keys plus `1-8 tab   ? help`, no colour legend or rules between sections.
- Skills: Project and Global columns hold a single mark; Doctor and Catalog rows carry a kind glyph; Backups has a header row.
- Previews end in `Apply?  y yes   n no` with a "nothing is written" note; a failed apply starts with `✖ <action> failed` under a red notification.
- 80 columns and `NO_COLOR`: bracketed active tab, `Doctor N err`, `↓ N more` instead of a cursor counter, stacked details that pair short lines.
- Tests run on vitest (`npm test`, `npm run test:watch`); the build no longer emits `dist/test`.

## 0.1.0

Initial release.

- Shows what a Claude Code session loads: skills, MCP servers, hooks, plugins, and CLAUDE.md and rule files, with description-token costs (`status`, `doctor`, `rules list`).
- Skill shelf: keep skills off by default and switch groups on or off per project or globally (`shelf on/off/shelve/promote/demote/remove`).
- Toggles and edits MCP servers, hooks and plugins; every file it changes is backed up first, with `undo` and `backups list/restore/prune/delete`.
- `scan` finds a skill across repos and worktrees and can remove it.
- `catalog` installs skills, agents, rules, CLAUDE.md files and MCP servers from the agentry-labs repo, with `update` and `remove`.
- `fix` repairs known config problems from a rename table, with dry-run previews.
- Terminal UI with `agentry ui`, built with Ink.
- Written in strict TypeScript (ESM); needs Node.js 22 or newer.
