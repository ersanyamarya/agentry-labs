# Agentry Labs

![Agentry Labs: see what your AI agent loads, what it costs, and change it safely](.github/assets/cover.jpg)

See what your AI agent loads, what it costs, and change it safely

[![npm](https://img.shields.io/npm/v/@ersanyamarya/agentry-cli?label=agentry-cli)](https://www.npmjs.com/package/@ersanyamarya/agentry-cli)
[![GitHub release](https://img.shields.io/github/v/release/ersanyamarya/agentry-labs)](https://github.com/ersanyamarya/agentry-labs/releases/latest)
[![License: MIT](https://img.shields.io/github/license/ersanyamarya/agentry-labs)](LICENSE)

Every skill, rule and MCP server you load costs tokens in every session. Agentry Labs is a set of reusable components for AI coding agents (Claude Code skills, rules and guidance files, plus the config that wires them and MCP servers into GitHub Copilot and OpenCode) and **agentry**, a CLI that shows what a session loads, what it costs and what is broken, and changes it safely, with a preview and a backup first.

## See it

The terminal UI (`agentry tui`):

![agentry tui: the load bar, then your library with its bundles, their token cost and where each is loaded](docs/images/tui.png)

The web UI (`agentry ui`) shows the same things in the browser. It runs only on your machine:

![agentry ui: what a session loads as one bar split by source, above the skills with their cost](docs/images/web-ui.png)

## Quick start

```bash
npm install -g @ersanyamarya/agentry-cli   # needs Node.js 22 or newer
agentry                                    # terminal UI for the current project (agentry ui for the web UI)
agentry doctor                             # what is wrong, with a fix for each finding
```

To set up a whole machine (the agentry, trail and context-mode CLIs, plus the Claude, Copilot and OpenCode config) run the installer. On a terminal it opens a menu:

```bash
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash
```

Pick the skills you want afterwards: setup adds none. Open `agentry tui`, or run `agentry catalog list`, `agentry catalog add <skill>` and `agentry shelf on <bundle> --global`.

## How it fits together

![A skill is copied from the catalog into your library on this machine, where it costs nothing, then loaded, where it costs tokens; Claude Code reads it, Copilot and OpenCode are kept in sync, and so are other agents once turned on](docs/images/how-it-fits.png)

The catalog is this repo. `agentry catalog add` copies a skill into your library: a folder of topic bundles on your machine, where it costs nothing and is never published. `agentry shelf on <bundle>` loads a bundle for this project (`--global` for all projects), and that is when it starts to cost tokens. Copilot and OpenCode follow every change, and `agentry sync` catches up on anything changed outside agentry. `agentry usage` shows which skills and MCP servers Claude Code and OpenCode really used in the last 30 days, next to what they cost.

## Supported coding agents

Keep one setup in Claude Code and use it in your other agents. agentry knows 73 coding agents, and `agentry harness` lists the ones on your machine.

| What the agent does | Agents | What agentry adds |
|---|---|---|
| **Always in step** | GitHub Copilot, OpenCode | Skills, agents, rules and MCP servers, on every change |
| **Reads Claude's skills by itself** | Cursor, Amp, Augment, Crush, Devin for Terminal | MCP servers for Cursor; your instructions for Amp, Augment and Crush; Devin needs nothing |
| **Reads `AGENTS.md` or a file like it** | Codex, Antigravity (app and `agy` CLI), Cline, CodeBuddy, Command Code, Droid, ForgeCode, Goose, Grok Build, Junie, Kimi Code, Kiro, Mistral Vibe, Pi, Qoder, Qwen Code, Roo Code, Rovo Dev, Zed | Skills and your instructions; MCP servers too for Codex and Antigravity |
| **Reads skills only** | Gemini CLI, Hermes, Kilo Code, OpenHands, Trae, Warp, Windsurf and about 40 more | Skills |

```bash
agentry harness                    # which agents are here, and how much of your setup each one gets
agentry harness on codex           # share your setup with one; --all for every installed one
agentry harness off codex          # take it back
```

Every change shows a preview first, your own text in those files stays as it is, and your keys are never copied. Most entries come from each agent's documentation or source code, not from a run of the agent: the [sources](cli/docs/harness-config-sources.md) say which. If one is wrong for you, please [open an issue](https://github.com/ersanyamarya/agentry-labs/issues).

## What is in the repo

| | |
|---|---|
| `skills/` | Claude Code skills in ten topic bundles: `general`, `misc`, `web`, `flutter`, `flutter-assets`, `mongodb`, `video`, `linkedin`, `rust`, `swift` |
| `rules/` | `context7` and `trail`, installed as user-level rules |
| `claude-md-files/` | A starting template for project guidance |
| `global/` | The settings, MCP and plugin config that setup merges into Claude, Copilot and OpenCode |
| `cli/` | The `agentry` CLI, its terminal UI and web UI, in TypeScript |
| `scripts/` | The installer (`setup.sh`), `verify.mjs` and the repo's own checks |

The full list with one line per skill is in [docs/components.md](docs/components.md).

## Docs

- [Setup guide](docs/setup-guide.md): a new machine, Hindsight and the environment variables
- [The installer](docs/installer.md): every `setup.sh` option and what each part changes
- [Upgrading and rolling back](docs/upgrading.md) and [troubleshooting](docs/troubleshooting.md)
- [agentry CLI](cli/README.md): commands, the two UIs, the [stability contract](cli/docs/stability.md) (from 1.0, commands, flags, exit codes and `--json` shapes change only in a major release) the [words it uses](cli/docs/glossary.md) and the [changelog](cli/CHANGELOG.md)

## Contributing

Add a skill in `skills/<name>/SKILL.md`, give it one line in `bundles.tsv`, and run `node skills/skill-architect/scripts/validate.mjs skills/*/` and `node scripts/check-bundles.mjs`. Regenerate the cover with `cd scripts/image-gen-tools && bun run cover`, and the screenshots and diagrams in `docs/images` with `cd scripts/image-gen-tools && npm run images`. [CLAUDE.md](CLAUDE.md) has the conventions.

## License

MIT
