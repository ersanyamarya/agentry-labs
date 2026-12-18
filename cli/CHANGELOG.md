# Changelog

Upgrading and rolling back: [docs/upgrading.md](https://github.com/ersanyamarya/agentry-labs/blob/main/docs/upgrading.md).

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
