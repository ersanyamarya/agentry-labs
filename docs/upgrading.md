# Upgrading and rolling back

Two steps, then open a new Claude Code session.

1. Update the CLI itself. The installer leaves a CLI that is already on your `PATH` alone, so an unpinned re-run does not upgrade it (a pinned run does: `--ref v1.0.0` moves an installed agentry to 1.0.0, see "Pin a release" in the README):

   ```bash
   npm install -g @ersanyamarya/agentry-cli@latest      # or: mise use -g npm:@ersanyamarya/agentry-cli@latest
   ```

2. Re-run the installer, so the config in `~/.claude`, `~/.copilot` and `~/.config/opencode` is brought up to date:

   ```bash
   curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --all --yes
   ```

## Setup parts

`copilot` and `opencode` are no longer parts of their own. `--only copilot` and `--only opencode` still work: they print a one-line notice and run `config`, which wires Claude and every agent it detects. So `--only config`, writes Claude's files and also writes Copilot's and OpenCode's files when those are present.

## What a re-run of `setup.sh install` changes

Setup adds what is missing, backs up each file before it changes it, and records what it added in `~/.claude/agentry/install-manifest.json`. A value setup wrote and you did not edit (it still equals the recorded one) moves to the repo version when a release changes it; a value you edited stays. A second run reports "already applied" and changes nothing.

- CLIs: without `--ref`, when agentry, trail and context-mode are all on PATH already, setup installs none of them. To update agentry, run `npm install -g @ersanyamarya/agentry-cli@latest` (or `mise use -g npm:@ersanyamarya/agentry-cli@latest`). With `--ref v<semver>`, setup moves an installed agentry to that version ("moving it to X"). When one of the three is missing, setup installs all three at `@latest`, or agentry at the `--ref` version. trail and context-mode are wired again only when they are not wired now.
- `~/.claude`: an install without it gets the SessionStart hook `sh "$HOME/.claude/helpers/agentry-sync.sh"` in `settings.json`, plus `helpers/agentry-sync.sh`. At each session start that hook runs `agentry sync --quiet` in the background, so Copilot and OpenCode follow Claude. Setup adds back any entry it once added that you deleted since. If a setup copy (`helpers/*`, `hooks/*.mjs`, `rules/*.md`) differs from the repo, setup replaces it and keeps the old copy as `<file>.bak-<time>`, so keep your own text in a rule file with a different name. Hooks, settings keys and MCP servers you changed stay as they are.
- `~/.copilot` (only when the `copilot` CLI is on PATH and the folder exists): setup adds whatever is missing: `includeCoAuthoredBy`, the context7 MCP entry, `hooks/trail-autobuild.json` and the rules as `instructions/<name>.instructions.md`. An instructions or hook file that setup wrote and you did not edit is updated to the repo version, with a `.bak-<time>` copy. A file you edited is left alone, with a warning. context-mode is wired for copilot-cli when both CLIs are on PATH and it is not wired yet.
- `~/.config/opencode` (only when the folder exists): setup adds the context7 MCP entry and one `instructions` entry per rule, if missing, and keeps comments in `opencode.jsonc`. Then run `opencode service restart`.

## Rolling back

- Undo setup: `setup.sh uninstall --all --yes` (or `--only config`) removes only what the manifest lists and is unchanged since install. `--remove-tools` also removes the CLIs setup installed. When install changes a Claude or Copilot file, it keeps `<file>.bak-<time>` next to it. When install changes OpenCode's file, or uninstall changes any file, a copy goes to `~/.claude/backups/agentry-setup/<time>/` (`files/<absolute path>` plus a `manifest.json`). To restore a file, copy it back. `agentry fix --undo` does not read these backups.
- Undo agentry's own changes: `agentry fix --undo` restores the newest backup set agentry made under `~/.claude/backups/agentry/`, skipping the sets that agent sync made. `agentry fix --undo --list` shows every set (sync sets are marked "agents"), and `agentry fix --undo <timestamp>` restores one of them. A file edited since that set was made is skipped unless you pass `--force`.
- Stop the automatic sync: delete the `agentry-sync.sh` SessionStart entry from `~/.claude/settings.json`. The hook does nothing when `agentry` is not on PATH.
- Back to an earlier release: `mise use -g npm:@ersanyamarya/agentry-cli@<version>` (or `npm install -g @ersanyamarya/agentry-cli@<version>`). To set up from that release's sources, fetch the script from its tag and pass `--ref v<version>` (see "Pin a release" in the README); it installs agentry at that version.
