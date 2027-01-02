# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Agentry Labs** is a collection of reusable, framework-agnostic AI agent components — Claude Code skills, rules and guidance files, plus the config that wires them (and MCP servers) into GitHub Copilot and OpenCode. Designed for reuse across projects. The repo installs selected components into the current project by default, with global installation available explicitly.

## Implementation principles

Remember, before writing any code:

1. Does this need to exist?   → no: skip it (YAGNI)
2. Already in this codebase?  → reuse it, don't rewrite
3. Standard library does it? → use it
4. Native platform feature?   → use it
5. Installed dependency?      → use it
6. One line?                  → one line
7. Only then: the minimum that works → If reusable, write it in a shared file/widget.


## Architecture

```
├── skills/              # Claude Code skills (self-contained, invoked as /<skill-name>)
│   ├── agentry/                # Answer setup questions from agentry status/doctor/scan JSON
│   ├── android-signing-backup/ # Create, test, back up and restore the release signing key of a native Android or Flutter app (installs assets/signing.sh in the project)
│   ├── app-capture-setup/          # Set up repeatable screenshots and user-journey videos from one capture.yaml, on made-up demo data, using stack-capture (Flutter, Rust GPUI, web apps, browser extensions, terminal apps and native iOS and Android apps ready made; captures the running app only)
│   ├── compliance-audit/       # Audit an app against the live SaveMySlop compliance checklist (checklist.mjs fetches and filters, detect.mjs suggests applicable checks, model judges; changes no code)
│   ├── gpui/                   # Build, port and test GPUI desktop UI (Zed's framework) with gpui-kit; samples compiled against gpui 0.3.0
│   ├── humanize-and-unslop/    # Edit/detect AI-slop patterns in writing (scan.mjs + judgment)
│   ├── image-artifact-setup/   # Scaffold OG/social card generators using Playwright (web bundle; also used by the README cover)
│   ├── lighthouse-audit/       # Run Lighthouse, diagnose against source, write fix plan
│   ├── phased-plan/            # Write a short phased plan with a model tier per task (large-tier subagent plans, one file)
│   ├── production-readiness-audit/ # Judge an app on 33 engineering checks (fast, looks good, secure, scalable, reliable) where they apply; changes no code
│   ├── project-spec/           # Interview the user about a new project (no code yet) and write docs/Product.md and docs/Brand.md; scripts compute every colour, contrast ratio and type size, and draw a preview page of the palette, fonts and logo variants
│   ├── release-prep/           # Prepare a release: last tag, version-vs-tag check, commits since the tag, root and per-package changelog entries written after the user confirms; never bumps; commits, tags and pushes only on a yes for each (prep.mjs + judgment)
│   ├── run-act/                # Run GitHub Actions jobs locally with act (act.mjs judges every job, refuses ones that publish, keeps secrets out, condenses the log; model explains failures)
│   ├── run-fallow/             # Run fallow CLI for dead code, dupes, complexity, security
│   ├── rust/                   # Rust project setup, lint table, final checks and the rules no tool enforces
│   ├── rust-rewrite/           # Port TypeScript, JavaScript, Python or Swift to Rust and prove old and new behave the same (MIT, partly based on Fldicoahkiin/rust-rewrite)
│   └── skill-architect/        # Create, improve, review, and validate skills
├── claude-md-files/     # Reusable Claude Code project guidance
│   └── BASIC_CLAUDE.md
├── rules/               # context7, trail (setup installs each as a user-level rule, and mirrors it to ~/.copilot/instructions)
├── global/              # settings.fragment.json (env, hooks, status line, attribution), mcp.json, macos/ (zshenv-to-launchd and its LaunchAgent plist, installed by the opt-in `env` part) and helpers/ (trail-autobuild.sh, agentry-sync.sh: a SessionStart hook that runs `agentry sync --quiet` in the background under a lock), applied by the `config` part of setup.sh through scripts/apply-global.mjs (trail and context-mode wire themselves); global/copilot/ holds the Copilot settings fragment, MCP entry and trail hook; OpenCode uses global/mcp.json and rules/, plus global/opencode/plugins/agentry-trail/ (an OpenCode V2 plugin that runs trail's own hook shim so OpenCode gets trail's session and prompt guidance, and the trail-autobuild helper on the first prompt of a session; nudges only, off with TRAIL_HOOKS=0), and global/opencode/plugins/agentry-adhd/ (sends the i-have-adhd always-on ruleset once per session as a synthetic message, because upstream's system block never reaches the model; active only while ~/.config/opencode/.i-have-adhd-always exists), copied to <oc>/plugins/ by apply-global.mjs --opencode and removed on uninstall
├── docs/decisions.md    # One decision log kept from implemented plans (the plans themselves are deleted; see git history)
├── bundles.tsv          # tags each component with one of ten topic bundles: general (most days), misc (now and then), web, flutter, flutter-assets, mongodb, video, linkedin, rust, swift
├── scripts/             # setup.sh (parts: agentry, trail, context-mode, config, i-have-adhd (third-party plugin for Claude, Copilot and OpenCode with its always-on flag), env (macOS only, opt-in, never in --all: a LaunchAgent that copies the exports of ~/.zshenv into launchd); config wires Claude plus each detected agent, Copilot and OpenCode, and context-mode for copilot-cli when both CLIs exist; context-mode needs Node 24.15+), setup-manifest.mjs, verify.mjs (read-only smoke checks of what setup wires), check-bundles.mjs, utils.sh, apply-global.mjs, lib/opencode-global.mjs (the OpenCode step, behind apply-global.mjs --opencode), skill-drift.mjs, harness-drift.mjs (compares the CLI's coding agent table with vercel-labs/skills), test/, image-gen-tools/ (README cover, screenshots and diagram renderers)
├── cli/                 # agentry CLI and Ink terminal UI, in TypeScript (src/bin; npm workspaces packages/core, packages/tui and packages/web; design docs in cli/docs; every enable and disable also updates Copilot and OpenCode). See cli/README.md and cli/CLAUDE.md
├── .github/             # CI (validates every skill) and assets/cover.jpg
├── docs/                # decisions.md, setup-guide.md (new machine, Hindsight, env vars), installer.md (every setup.sh option), upgrading.md, troubleshooting.md, components.md (every skill, rule and guidance file) and images/ (the README screenshots and diagrams; sources in images/src, regenerate with `cd scripts/image-gen-tools && npm run images`; it uses the `agentry` on PATH, so put this build there first. The demo catalog is the working files, committed or not)
```

## Common Commands

```bash
# Install agentry, trail, context-mode and the user-level config on a machine
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --all --yes

# Pin a release: fetch the script from the tag and pass --ref (v<semver> or main; agentry installs at that version).
# --ref pins agentry to that version (v<semver> or main); see docs/upgrading.md
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/v1.2.0/scripts/setup.sh | bash -s -- install --all --yes --ref v1.2.0

# Reinstall the published CLI on this machine with mise, never a bare `npm install -g`. Unlink the dev link
# first: its bin sits in mise's node prefix and shadows the mise tool. Right after a release pass the exact
# version, because mise hides npm releases newer than its minimum_release_age and `@latest` can still resolve
# the previous one
cd cli && npm unlink -g @ersanyamarya/agentry-cli && mise use -g npm:@ersanyamarya/agentry-cli@latest

# Check or remove it
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- status
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- uninstall --all --yes

# Wire Claude plus every detected agent in one config part: GitHub Copilot (~/.copilot, also context-mode for copilot-cli when both CLIs exist) and OpenCode (~/.config/opencode, or $XDG_CONFIG_HOME/opencode). --trust <dir> (repeatable) trusts a repo folder in Copilot so its hooks run
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --only config --trust "$HOME/ws/my-repo"

# The old copilot and opencode parts still work as aliases for config (setup prints a notice)

# Script tests (run the bash test under /bin/bash too: macOS has bash 3.2)
node scripts/check-bundles.mjs && node --test scripts/test/*.mjs
bash scripts/test/setup.test.sh
sh scripts/test/trail-autobuild.test.sh
sh scripts/test/agentry-sync.test.sh
bash scripts/test/clean-install.sh "$(mktemp -d)"   # clean-machine install and uninstall with real npm (network; the CI clean-install job)

# Local git hooks (CI runs Linux only, so macOS and bash 3.2 are checked here). Enable once per clone:
git config core.hooksPath .githooks
#   pre-commit: bash 3.2 syntax and shellcheck on staged .sh files, bundle/skill validation, biome check in cli/ (a few seconds)
#   pre-push:   for the pushed range only: script tests incl. /bin/bash scripts/test/setup.test.sh (~2.5 min), cli check + typecheck + tests
#   skip once with --no-verify; PREPUSH_DRY=1 prints what pre-push would run

# Manual local install
mkdir -p .claude/skills
cp -r skills/* .claude/skills/

# Regenerate the README cover (.github/assets/cover.jpg) after adding components
cd scripts/image-gen-tools && bun install && bun run cover

# CLI: install dependencies, run tests, link `agentry` onto PATH
cd cli && npm install && npm test
cd cli && npm run build && npm link

# Library and setup checks (any folder once linked)
agentry shelf list
agentry plugin disable <name> --dry-run
agentry status --json
agentry doctor --json

# Run skills in Claude Code (/<skill-name>, interactively or with -p)
claude -p "/run-fallow"
claude -p "/lighthouse-audit https://example.com"
claude -p "/image-artifact-setup"
```

## Skills Quick Reference

| Skill | Bundle |
|-------|--------|
| `agentry` | general |
| `android-signing-backup` | misc |
| `app-capture-setup` | misc |
| `compliance-audit` | misc |
| `flutter-brand-icons` | flutter-assets |
| `flutter-bundle-google-fonts` | flutter-assets |
| `flutter-device-scripts-setup` | flutter-assets |
| `flutter-lib-refactor` | flutter |
| `flutter-logging-strategy` | flutter |
| `flutter-quality-gate` | flutter |
| `flutter-store-assets` | flutter-assets |
| `flutter-sync-engine` | flutter |
| `generate-commit-message` | general |
| `gpui` | rust |
| `humanize-and-unslop` | general |
| `image-artifact-setup` | web |
| `lighthouse-audit` | web |
| `mongodb-data-modeling` | mongodb |
| `mongoose-schema-docs` | mongodb |
| `optimize-linkedin-profile` | linkedin |
| `phased-plan` | general |
| `production-readiness-audit` | misc |
| `project-spec` | misc |
| `release-prep` | general |
| `run-act` | misc |
| `run-fallow` | web |
| `rust` | rust |
| `rust-rewrite` | rust |
| `skill-architect` | general |
| `swift` | swift |
| `sync-docs-from-diff` | misc |
| `theme-hardcoding-audit` | flutter |
| `write-linkedin-post` | linkedin |
| `write-project-readme` | misc |
| `youtube-upload-kit` | video |

Each skill's bundle is set in `bundles.tsv`; the README lists them all. Every bundle is a library bundle in `~/.claude/skill-shelf/<bundle>/`, linked in with `agentry shelf on <bundle> [--global]`.

## Conventions

### Skill Development
- Each skill lives in `skills/<name>/` with a `SKILL.md` frontmatter + instructions
- Reference files go in `references/` or `assets/`
- Scripts go in `scripts/` as Node `.mjs` files, invoked as `node ${CLAUDE_SKILL_DIR}/scripts/<file>.mjs` so they work from any install location
- Test prompts go in `evals/evals.json`
- Run `node skills/skill-architect/scripts/validate.mjs skills/*/` before committing; CI runs the same check
- Skills are self-contained — they should run via `/<skill-name>` after installation


### Bundles
Skills that assume gentlemans-stack layers or generators belong in that repo, not here. Every new skill, rule, agent or claude-md file gets exactly one line in `bundles.tsv` with one of ten topics: `general`, `misc`, `web`, `flutter`, `flutter-assets`, `mongodb`, `video`, `linkedin`, `rust`, or `swift`. `node scripts/check-bundles.mjs` checks it, and CI runs it. A bundle is a topic, never a scope.

**Note on agent sharing:** `agentry sync` shares Claude user agents with both Copilot (`~/.copilot/agents/<name>.md`) and OpenCode as translated files (`copilot-agents.ts`, `opencode-agents.ts`); see `cli/CLAUDE.md`.

### README cover
`.github/assets/cover.jpg` is generated from the repo: the README title and tagline, the skill names in `skills/*/SKILL.md`, and the counts of skills, agents, rules, and guidance files. Regenerate it in the same change whenever you add, remove, or rename anything in `skills/`, `agents/`, `rules/`, or `claude-md-files/`, or edit the README title or tagline:

```bash
cd scripts/image-gen-tools && bun install && bun run cover
node ../../skills/image-artifact-setup/scripts/verify-images.mjs ../../.github/assets --expect 1 --width 1280 --height 640
```

`bun run cover` also runs `sync-logo.mjs`, which copies the master `.github/assets/logo.svg` into the web package (the cover inlines the logo). Edit the logo only in the master file.

The `bun run cover` log prints the counts it used; check they match the change, then view the image before committing it.

### MCP Configuration
This repo has no project MCP servers (`.mcp.json` stays gitignored for local experiments). It relies on the global ones:
- **context7**: library documentation lookup (`CONTEXT7_API_KEY` exported from your shell profile, since GUI-launched Claude does not read shell rc files)
- **trail**: code graph (its SessionStart autobuild hook also runs in Copilot, installed to `~/.copilot/hooks` by the `config` part); `trail init` writes its own hooks and skill into ~/.claude, and agents call the `trail` CLI (`ask`, `grep`, `skeleton`, `callers`, `map`). The fragment only sets `TRAIL_INVOKED_AS=trail`
- **context-mode**: installed from npm (`context-mode setup`), which registers it as a Claude Code plugin; sandboxed execution and indexing of large outputs

`global/mcp.json` holds only these always-useful servers. Repo-specific ones (fallow, shadcn, chrome-devtools) go in that
repo's tracked `.mcp.json`, started with `npx -y <pkg>@latest` so they work without a local install and secrets come from
`${VAR}` expansion or the server's own `.env`.

## Keeping the docs current

| File | Update it when… |
| --- | --- |
| `CLAUDE.md` (this file) | A layer, convention or the skill list changes |
| `README.md` | The pitch, quick start or bundles change; keep it short. The component list lives in `docs/components.md` and every `setup.sh` option in `docs/installer.md` |
| `global/` | The settings fragment or helpers change what the `config` part installs (update the README and this file) |
| `cli/README.md`, `cli/docs/*.md`, `cli/CLAUDE.md` | The `agentry` commands, flags, env vars, layout, build or test steps change: the README stays an overview, the details go in `cli/docs/commands.md`, `ui.md`, `stability.md` and `development.md` |
| `DESIGN.md`, `.impeccable/design.json` | The look of the web UI or terminal UI changes: colours, type, spacing or a shared component (tokens live in `cli/packages/web/src/styles/globals.css`) |
| `docs/images/` | The terminal UI or web UI looks different, or the flow a diagram shows changes: run `cd scripts/image-gen-tools && npm run images`, check the four images and commit them |
| `bundles.tsv` | A skill, rule or agent is added, removed or moved to another bundle |

## Adding New Components

1. Fork the repo
2. Add skill to `skills/<name>/` with `SKILL.md`
3. Regenerate the README cover (see "README cover" above)
4. Submit PR

## Testing Skills Locally

Before submitting a skill, commit your edit on a branch, then pull it into the skill library from this checkout. The catalog is a shallow git clone of `AGENTRY_CATALOG_REPO`, so only committed edits are seen, never uncommitted ones:

```bash
git commit -am "wip: my-skill"                        # commit the edit to skills/<name>
export AGENTRY_CATALOG_REPO=$PWD                      # use this checkout as the catalog
agentry catalog refresh                               # re-clone the committed state
agentry catalog add my-skill --yes                    # first time only: puts it in your library (not loaded)
agentry catalog update my-skill --dry-run             # shows "overwrite SKILL.md ..." when the library copy differs
agentry catalog update my-skill --yes                 # replaces the library copy (the old one is backed up)
agentry shelf on <bundle> --global                    # load it, then: claude -p "/my-skill"
```

To test against a throwaway home instead, also set `AGENTRY_HOME` and `CLAUDE_CONFIG_DIR` to a temp folder.

## License

MIT