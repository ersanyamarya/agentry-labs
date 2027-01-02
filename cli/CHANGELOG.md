# Changelog

Upgrading and rolling back: [docs/upgrading.md](https://github.com/ersanyamarya/agentry-labs/blob/main/docs/upgrading.md).

## Unreleased

## 1.6.0 (2027-01-02)

**New skills**

- `app-capture-setup` sets up repeatable screenshots and demo videos of a running app from one `capture.yaml`, on made-up data. Flutter, Rust GPUI, web apps, browser extensions, VS Code extensions, terminal apps and native iOS, Android and macOS apps are ready made.
- `run-act` runs a repo's GitHub Actions jobs on your machine with [act](https://nektosact.com/). It refuses jobs that publish or deploy, keeps secrets out and shows only what failed.
- `project-spec` interviews you about a new project and writes `docs/Product.md` and `docs/Brand.md`.
- `production-readiness-audit` checks whether an app is fast, looks good, is secure, scales and is reliable. It changes no code.
- `flutter-sync-engine` adds an offline-first sync layer to a Flutter app, downloaded from the gentlemans-stack `v2.0.0` release.
- `android-signing-backup` creates, backs up and restores the release signing key of an Android or Flutter app.
- `rust`, `rust-rewrite` and `gpui`, in a new `rust` bundle, cover Rust projects, ports to Rust and GPUI desktop apps.
- `swift`, in a new `swift` bundle, covers Swift and macOS project structure and testing.
- `dig` researches what people said about a topic in the last 30 days on Reddit, X, YouTube and the web.

**Changed skills**

- `phased-plan` can also send tasks to `agy` or a free model pool, and run tasks on separate files in parallel. It warns that a free pool sends your code to third parties.
- `agentry` can suggest which skills to load for a task.
- `flutter-quality-gate` can now audit an app for hardcoded theme values. It reports first and changes nothing until you approve.

**More coding agents**

- `agentry harness on <name>` now also shares your instructions with Goose, Droid, Grok Build, Kimi Code, Kiro, Mistral Vibe, Pi, Qoder, Qwen Code, Roo Code, Rovo Dev, Command Code, ForgeCode, CodeBuddy, Crush and Augment. The paths come from each agent's documentation or source code, listed in `docs/harness-config-sources.md`.
- Amp, Crush, Augment and Devin for Terminal are known to read `~/.claude/skills` themselves, so they get no links. Devin also reads `~/.claude/CLAUDE.md`, so there is nothing to turn on.

**Fixed**

- `agentry catalog refresh` now follows `AGENTRY_CATALOG_REPO` when a catalog is already cached. Before, it kept fetching the source of the first clone and said the catalog was up to date.

- `agentry mcp disable` and `agentry sync` now say when a server you turned off still loads in Copilot, OpenCode or another agent because its entry there was written or changed outside agentry. They give the command that removes it with a backup: `agentry sync --replace opencode:mcp/<name>`. Before, such an entry was skipped without a word. `agentry status` counts it as left alone.

**Removed skills**

- `flutter-store-assets` is gone. Use `app-capture-setup` for screenshots and videos, and `@gentlemans-stack/brand-assets` for store artwork.
- `theme-hardcoding-audit` is gone. Its audit is now part of `flutter-quality-gate`.

## 1.5.0 (2026-12-23)

**Other coding agents**

- `agentry harness` lists the coding agents on this machine, out of 73 it knows (Codex, Cursor, Antigravity and others), and how much of your Claude Code setup each one gets. It only reads and starts no program. The same list is on Doctor in both UIs.
- `agentry harness on <name>` shares your setup with an agent, and `off` takes it back. Both preview first. An agent gets the parts it supports:
  - **Skills:** links in the folder it reads, mostly `~/.agents/skills`.
  - **Instructions:** `~/.claude/CLAUDE.md` and your user rules, as one marked section in the file that Codex, Antigravity, Zed, Amp, Junie or Cline reads.
  - **MCP servers:** entries for Codex, Antigravity and Cursor. They name variables and never hold your keys. A server the agent cannot express is skipped with the reason.
- `agentry sync` keeps the agents you turned on in step. `sync --keep` and `sync --replace` decide about items that sync leaves alone.
- Doctor warns when `AGENTS.override.md` hides your instructions from Codex. With an agent turned on, it also points out a repo that has `CLAUDE.md` but no `AGENTS.md`; `agentry fix --rule repo-agents-md` moves the text.

**What you really use**

- `agentry usage [--days N] [--json]` shows how often each skill and MCP server was used and when last, next to its cost. It reads the logs of Claude Code and OpenCode on this machine, takes only names, ids, times and folders, and sends nothing.
- Skills and MCP in both UIs have a Used column that you can sort by. `agentry status --json` adds an optional `usage` once the logs have been read.
- New Doctor advice, `costly-no-use`: items over 100 tokens with no use found in 30 days, with the command to turn each one off.

**Also**

- `agentry status` is faster: about 120 ms instead of 330 on the author's Mac.
- `agentry status` counts items that sync leaves alone apart from those it would change, and no longer reports a copy with the same content as Claude's.

## 1.4.0 (2026-12-22)

- `agentry mcp cost [name]` measures the tokens each MCP server adds at session start, and what it would add if all its tools loaded upfront. It has to start or contact a server to read its tool list, so it shows what it will run with secrets masked and asks first. It never calls a tool. The results are saved and shown in `agentry status`, the terminal UI and the web UI.
- Both UIs have a new design. One bar at the top shows what a session loads before the first prompt, split by source, and lists show what each item costs. The web UI's sections moved from a sidebar to a top bar.
- Both UIs show the project by its folder name, such as `acme-api`, instead of "this project".
- Web UI: in a desktop window (1100 by 700 and up) only the list scrolls; the top bar, filters, column titles and details stay in place. Everything clickable has the hand cursor.
- Web UI: "Open in editor" (`e`) opens the file of a skill, MCP server, hook, rule or agent. It opens only files that agentry lists.
- Web UI: the switch of a partly loaded skill or bundle is amber.
- Terminal UI: skills and bundles are listed by cost, heaviest first (`o` picks another order). Column titles stay in view while a list scrolls, fast key presses are no longer lost, and a long description no longer pushes the load bar off the screen.
- Clearer wording in both UIs: "your library" for skills kept on this machine, and on/off for servers, hooks and plugins. Command names, flags and JSON fields are unchanged.
- New `compliance-audit` skill checks an app against the live SaveMySlop list of legal traps. It reports fixes by severity and changes no code without a yes.
- New `misc` bundle for skills you use now and then: `compliance-audit`, plus `sync-docs-from-diff` and `write-project-readme`, moved from `general`.
- `phased-plan` uses the `claude-agent` model names in its OpenCode roster.
- The READMEs are now short overviews with screenshots and diagrams. The details moved to `docs/installer.md`, `docs/components.md` and `cli/docs/`. The upgrade guide is in `docs/upgrading.md`, and the changelog now starts at 1.0.0.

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
