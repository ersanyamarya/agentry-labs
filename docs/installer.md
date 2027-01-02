# The installer (`setup.sh`)

Everything `scripts/setup.sh` can do, in one place. The short version is in the [README](../README.md); for a new machine start with the [setup guide](setup-guide.md).


Just the CLI (Node.js 22 or newer), then check it and keep it current:

```bash
npm install -g @ersanyamarya/agentry-cli      # install
agentry --version                             # should print the latest release, the latest release
npm install -g @ersanyamarya/agentry-cli@latest   # update later (a prerelease is under @next)
```

Or one command installs the tools and wires them for Claude Code:

```bash
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash
```

On a terminal it opens a menu. To skip the menu, pass arguments after `bash -s --`:

```bash
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --all --yes
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- status
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- uninstall --all --yes
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --only trail --dry-run
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --only config --dry-run
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --only config --trust "$HOME/ws/my-repo" --dry-run
```

To install a fixed release instead of whatever `main` holds, fetch the script from the tag and pass the same tag as `--ref` (agentry installs at that version; trail and context-mode stay `@latest`). `--ref` pins agentry to that version:

```bash
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/v<version>/scripts/setup.sh | bash -s -- install --all --yes --ref v<version>
```

Upgrading: update the CLI (`npm install -g @ersanyamarya/agentry-cli@latest`, or `mise use -g npm:@ersanyamarya/agentry-cli@latest`), then re-run the install. [docs/upgrading.md](upgrading.md) lists what a re-run changes in `~/.claude`, `~/.copilot` and `~/.config/opencode`, and how to roll back.

It installs five parts, each one optional (`--only <part>`), plus a sixth, `env`, that you ask for by name:

| Part | What it does |
|---|---|
| `agentry` | The agentry CLI (npm `@ersanyamarya/agentry-cli`) |
| `trail` | The trail code-map CLI (npm `@trailhq/trail-code`), wired into Claude Code by its own `trail init` |
| `context-mode` | The context-mode CLI (npm `context-mode`), wired as a Claude Code plugin by its own `setup`. Needs Node 24.15.0 or newer: setup stops early when it is older (fix: `mise use -g node@24` or `nvm install 24`) |
| `config` | Claude Code and every agent setup detects. Claude: user-level rules, the settings fragment (trail env and hooks, and `attribution` so Claude adds no AI lines to commits or PRs), the trail autobuild hook and status line, and the context7 MCP entry. GitHub Copilot, when the `copilot` CLI is on PATH and `~/.copilot` (or `$COPILOT_HOME`) exists: `includeCoAuthoredBy: false`, the trail autobuild hook, the context7 MCP entry and the rules, and, when the `context-mode` CLI is on PATH, `context-mode setup --yes --no-input --agents copilot-cli` (MCP entry with the absolute path of the node running at that moment, a hook and three `ctx-*` skills); otherwise that sub-step is skipped with a reason. OpenCode, when its config folder exists: the context7 MCP entry, the rules as `instructions` entries, the `agentry-trail` plugin (`~/.config/opencode/plugins/agentry-trail/`) and the `agentry-adhd` plugin (`~/.config/opencode/plugins/agentry-adhd/`, which delivers the i-have-adhd always-on ruleset once per session because upstream's system block never reaches the model). trail wires hooks for Claude Code, Codex and Pi only, so this plugin runs trail's own hook shim for OpenCode: trail's session guidance and a starting-points hint for each prompt, added as a synthetic message after the prompt (a pushed system block did not reach the model on every provider). Its first prompt in a session also runs the trail autobuild helper, which creates `.trail/cache` before `trail build` so a new repo starts with `.trail/` and not the legacy `graft/`. It only nudges, never blocks a tool, adds guidance only once the folder has `.trail/cache`, and `TRAIL_HOOKS=0` turns it off. OpenCode V2 only; restart OpenCode after install |
| `i-have-adhd` | The third-party [i-have-adhd](https://github.com/ayghri/i-have-adhd) plugin, installed with each agent's own plugin command (`claude plugin`, `copilot plugin`, `opencode plugin`) for whichever of the three are present, plus its always-on flag (`.i-have-adhd-always`) in each agent's config folder. Uninstall removes the plugin and the flags for the agents setup recorded |
| `env` | macOS only, never part of `--all`: a login LaunchAgent that copies every `export` in `~/.zshenv` into launchd, so apps started from the Dock (OpenCode Desktop, Claude Desktop) see `CONTEXT7_API_KEY` and the like. Those values become readable by every GUI app: ask for it with `--only env` |

The old `copilot` and `opencode` parts are gone as separate parts. Passing either one still works: setup prints a one-line notice and runs `config`.

Requirements: Node.js (24.15 or newer when the `context-mode` part is selected), plus Claude Code. Tools install at `@latest` with mise if it is on your PATH, else with `npm install -g`. Setup never installs mise or Node. It clones this repo into a temp folder and deletes it afterwards, records what it added in `<config>/agentry/install-manifest.json`, and backs up every file it changes. `uninstall` removes only what it recorded and keeps anything you edited. `uninstall --only config` also removes what it recorded for Copilot and OpenCode, and keeps the context-mode wiring for Copilot, since `context-mode setup --remove` also unwires Claude Code; `uninstall --only context-mode` removes it. `status` shows the Copilot (with its context-mode copilot-cli state) and OpenCode lines under `config`. Use `--dry-run` to preview any command.

`--trust <dir>` (repeatable, with the `config` part) adds a folder to Copilot's trusted folders, so the hooks in that repo's `.github/hooks` and `.claude/settings.json` run in Copilot. Setup never sets `COPILOT_ALLOW_ALL`, and adds no folder unless you name it.

The OpenCode step edits the OpenCode config as text, so comments, trailing commas and unknown keys stay. It adds the servers and `instructions` entries that are missing. A server entry setup wrote and you did not change moves to the repo version when the repo changes it; a server you changed is left as it is with a warning. It refuses to run (nothing written) when a value would be a literal secret, or when the config is a symlink or does not parse. Uninstall removes only the entries it recorded that are still unchanged, and deletes the config file only if setup created it and it is now empty. After install, run `opencode service restart` to apply it.

## Third-party components setup installs or wires

Everything else in this repo is agentry-labs' own: the skills, rules, guidance files, the `agentry` CLI and the config fragments in `global/`. These four are made by others. Setup installs or wires them, records each in `<config>/agentry/install-manifest.json`, and removes only what it recorded on `uninstall`:

| Component | Made by | What setup does | Version |
|---|---|---|---|
| `trail` | [trailhq](https://www.npmjs.com/package/@trailhq/trail-code) (npm `@trailhq/trail-code`) | Installs the CLI, runs its own `trail init` (hooks, skill and status line in the Claude config), adds the autobuild hook for Claude and Copilot | `@latest` |
| `context-mode` | [mksglu](https://github.com/mksglu/context-mode) (npm `context-mode`) | Installs the CLI, runs its own `context-mode setup` for Claude Code and, when both CLIs exist, Copilot CLI (MCP entry, hook, `ctx-*` skills) | `@latest` |
| context7 MCP | [Upstash](https://context7.com) (`https://mcp.context7.com/mcp`) | The `config` part writes its MCP entry for Claude, Copilot and OpenCode; the key comes from `CONTEXT7_API_KEY` in your environment | hosted service |
| `i-have-adhd` | [ayghri](https://github.com/ayghri/i-have-adhd) | Installs the plugin with `claude plugin`, `copilot plugin` and `opencode plugin` for the agents present, and creates the always-on flag in each agent's config folder | `main` of the upstream repo |

All four follow the upstream's own releases, so a change there reaches you the next time you run setup. `--ref` pins only agentry. To keep one out, leave its part out of `--only`.

## GitHub Copilot

Copilot reads, per repo, the project `CLAUDE.md`, `.claude/rules`, `.claude/skills`, `.claude/agents`, `.mcp.json` and the hooks in `.claude/settings.json`. It does not read anything under `~/.claude`. The `config` part therefore mirrors the user-level pieces into `~/.copilot`: each rule in `rules/` becomes `instructions/<name>.instructions.md`, the trail hook goes to `hooks/`, and the context7 entry goes into `mcp-config.json`. The Claude files stay the source. Everything setup adds is recorded and backed up, and `uninstall` removes only what is still unchanged. The facts behind this are in [`cli/docs/copilot-config-sources.md`](../cli/docs/copilot-config-sources.md). `agentry status` shows what Copilot loads for a folder, and `agentry doctor` flags Copilot problems (a hook that runs twice, a literal key in an MCP entry, the Co-authored-by trailer still on).

Every skill, rule and MCP server change made through agentry also applies to Copilot and OpenCode when their folders exist. Turning a skill on with `agentry shelf on <bundle> --global`, or an MCP server off with `agentry mcp disable <name>`, shows the Copilot and OpenCode steps in its preview ("Copilot: link skill x") and writes them with the same `--yes`. An MCP entry you wrote or changed yourself in another agent's config is not removed: the preview says it still loads there and gives the `agentry sync --replace <agent>:mcp/<name>` command that removes it, with a backup.

**Note on agents:** `agentry sync` shares Claude user agents with both Copilot and OpenCode. Each is written as a translated file (`~/.copilot/agents/<name>.md`, `<opencode>/agents/<name>.md`): the frontmatter fields the agent supports are kept, the rest are dropped with a warning, and a model alias such as `sonnet` is refused. An agent changed outside agentry is left alone and reported. Skills are linked, not copied. Claude stays the source of truth; nothing flows back from Copilot or OpenCode.

Skills are not added by setup. When it finishes, pick bundles with `agentry tui` (terminal UI) or `agentry ui` (web UI), or use `agentry catalog list`, `agentry catalog add <item>` and `agentry shelf on <bundle> [--global]`.

## Bundles

`bundles.tsv` tags each component with one topic bundle: `general`, `misc`, `web`, `flutter`, `flutter-assets`, `mongodb`, `video`, `linkedin` or `rust`. A bundle is a topic, never a scope: pick all projects or this project when you load it (`agentry shelf on <bundle> [--global]`, or the scope in the UI). `node scripts/check-bundles.mjs` checks the file, and CI runs it.

## Manual copy

Skip setup and copy a skill into the current project:

```bash
mkdir -p .claude/skills
cp -r skills/run-fallow .claude/skills/
```

The context7 MCP entry reads `CONTEXT7_API_KEY` from your shell environment (export it from your shell profile; the desktop app does not read shell rc files). Compare skill copies across projects with `node scripts/skill-drift.mjs`.

Full walkthrough for a new machine, including Hindsight and the environment variables, in [docs/setup-guide.md](setup-guide.md). Check the result with `node scripts/verify.mjs` (read-only smoke checks of trail, the OpenCode plugins, Context7, Hindsight, context-mode and i-have-adhd). When something misbehaves: [docs/troubleshooting.md](troubleshooting.md).

## Skill library

Every loaded skill puts its name and description in every session, and past the listing budget Claude Code drops
descriptions, so rarely used skills crowd out the useful ones. Rarely used bundles live in `~/.claude/skill-shelf/<bundle>/` instead (the nine topic bundles, plus local bundles such as `audit`, `design`, `dev-tools`) and are linked in when needed. Every bundle is in your library, so installs never copy them back. Load one with `agentry shelf on <bundle>`; every shelf command is in the [command reference](../cli/docs/commands.md).
