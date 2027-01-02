# agentry

`agentry` shows and manages what a Claude Code session loads: skills, MCP servers, hooks, plugins, and CLAUDE.md and rule files. It keeps your skill library, backs up every file it changes, adds items from the agentry-labs catalog, and opens a terminal UI with `agentry tui` or a local web UI with `agentry ui`. It needs Node.js 22 or newer. The repo overview is in the [root README](https://github.com/ersanyamarya/agentry-labs/blob/main/README.md).

![agentry tui: the load bar, then your library with its bundles, their token cost and where each is loaded](https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/docs/images/tui.png)

## Install

```bash
npm install -g @ersanyamarya/agentry-cli
agentry --version
```

To update, run `npm install -g @ersanyamarya/agentry-cli@latest`. Every release is listed with its notes on the [GitHub releases page](https://github.com/ersanyamarya/agentry-labs/releases).

## A quick tour

```bash
agentry                  # terminal UI for the current project (the same as agentry tui)
agentry ui               # the web UI, on 127.0.0.1
agentry status           # what loads here, with a token estimate for each skill, server and hook
agentry doctor           # findings with the file, the line and a fix
agentry fix --dry-run    # preview the automatic fixes; --yes applies them, agentry fix --undo restores
agentry shelf on video   # load a skill bundle from your library (--global for all projects)
agentry sync             # make Copilot and OpenCode match what Claude loads
```

The web UI shows the same things as the terminal UI, and opens any listed file in your editor:

![agentry ui: what a session loads as one bar split by source, above the skills with their cost](https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/docs/images/web-ui.png)

## Every change stays safe

![A change is previewed, confirmed, backed up and then written; undo takes the backup and puts the files back](https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/docs/images/change-safety.png)

A command that writes shows a preview first and asks before it writes. Without a terminal it only previews, unless you pass `--yes`. `--dry-run` never writes. Every file it changes is copied to `~/.claude/backups/agentry/` first, and `agentry fix --undo` puts the newest set back. Secrets in MCP servers and hooks are masked in every preview.

## Commands

| Command | What it does |
|---|---|
| `status`, `doctor`, `scan` | What loads, what is wrong, and the same across every repo under a folder |
| `fix`, `backups` | Apply the automatic fixes, list, restore and prune backups |
| `shelf`, `catalog` | Your library: bundles you can load, and the catalog you add skills from |
| `mcp`, `hook`, `plugin` | Turn servers, hooks and plugins on or off, add or edit servers |
| `agents`, `rules` | List subagents and rule files |
| `sync` | Share Claude's skills, agents and MCP servers with Copilot and OpenCode |
| `harness` | List the other coding agents on this machine, and share your setup with one (Antigravity, Codex, Cursor and more) |
| `tui`, `ui` | The two interactive views |

Every flag and example is in the [command reference](https://github.com/ersanyamarya/agentry-labs/blob/main/cli/docs/commands.md). The [UI guide](https://github.com/ersanyamarya/agentry-labs/blob/main/cli/docs/ui.md) lists the keys of the terminal UI and what the web UI can do.

## More

- [Words agentry uses](https://github.com/ersanyamarya/agentry-labs/blob/main/cli/docs/glossary.md): catalog, library, bundle, loaded
- [Stability contract](https://github.com/ersanyamarya/agentry-labs/blob/main/cli/docs/stability.md): what a minor or patch release will not break, the exit codes and the `--json` shapes
- [Developing agentry](https://github.com/ersanyamarya/agentry-labs/blob/main/cli/docs/development.md): build from source, the npm scripts, releasing
- [Changelog](https://github.com/ersanyamarya/agentry-labs/blob/main/cli/CHANGELOG.md)
