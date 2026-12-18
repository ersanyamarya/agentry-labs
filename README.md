# Agentry Labs

![Agentry Labs: reusable skills, rules, Claude guidance, and tooling for AI agents](.github/assets/cover.jpg)

Reusable skills, rules, Claude guidance, and tooling for AI agents

[![npm](https://img.shields.io/npm/v/@ersanyamarya/agentry-cli?label=agentry-cli)](https://www.npmjs.com/package/@ersanyamarya/agentry-cli)
[![GitHub release](https://img.shields.io/github/v/release/ersanyamarya/agentry-labs)](https://github.com/ersanyamarya/agentry-labs/releases/latest)
[![License: MIT](https://img.shields.io/github/license/ersanyamarya/agentry-labs)](LICENSE)

Every skill, rule and MCP server you load costs tokens in every session. Agentry Labs is a set of reusable components for AI coding agents (Claude Code skills, rules and guidance files, plus the config that wires them and MCP servers into GitHub Copilot and OpenCode) and **agentry**, a CLI that shows what a session loads, what it costs and what is broken, and changes it safely, with a preview and a backup first.

## See it

The terminal UI (`agentry tui`):

![agentry tui: the skill library with bundles, token costs and what is loaded](docs/images/tui.png)

The web UI (`agentry ui`), local to your machine:

![agentry ui: the Skills page with a skill's frontmatter in the details pane](docs/images/web-ui.png)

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

![Skills move from the catalog into a library of bundles, are loaded for all projects or one project, and are mirrored to Copilot and OpenCode by agentry sync](docs/images/how-it-fits.png)

The catalog is this repo. `agentry catalog add` copies a skill into a local library of topic bundles, where it costs nothing. `agentry shelf on <bundle>` loads a bundle for all projects or one, and that is when it starts to cost tokens. `agentry sync` mirrors what Claude loads to Copilot and OpenCode.

## What is in the repo

| | |
|---|---|
| `skills/` | Claude Code skills in seven topic bundles: `general`, `web`, `flutter`, `flutter-assets`, `mongodb`, `video`, `linkedin` |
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
- [agentry CLI](cli/README.md): commands, the two UIs, the [stability contract](cli/docs/stability.md) (from 1.0, commands, flags, exit codes and `--json` shapes change only in a major release) and the [changelog](cli/CHANGELOG.md)

## Contributing

Add a skill in `skills/<name>/SKILL.md`, give it one line in `bundles.tsv`, and run `node skills/skill-architect/scripts/validate.mjs skills/*/` and `node scripts/check-bundles.mjs`. Regenerate the cover with `cd scripts/image-gen-tools && bun run cover`, and the screenshots and diagrams in `docs/images` with `cd scripts/image-gen-tools && npm run images`. [CLAUDE.md](CLAUDE.md) has the conventions.

## License

MIT
