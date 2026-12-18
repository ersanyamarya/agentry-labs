# Scripts

Repository maintenance and installation scripts.

| Script | Purpose | Usage |
|---|---|---|
| [`setup.sh`](setup.sh) | Install, check and remove the machine setup: the agentry, trail and context-mode CLIs plus the user-level config. | `curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh \| bash`, or `bash scripts/setup.sh --help` |
| [`apply-global.mjs`](apply-global.mjs) | Merge `global/` (settings fragment, MCP file, helpers) and `rules/` into the Claude config dir; `--remove <manifest>` takes back only what setup recorded. `--opencode` adds the `global/mcp.json` servers (as `{env:VAR}` references) and the installed rules as `instructions` entries to the OpenCode config (`scripts/lib/opencode-global.mjs`). | `node scripts/apply-global.mjs [--write] [--report <file>]`; `--copilot [--trust-file <file>]` targets `~/.copilot`; `--opencode [--write] [--home <dir>] [--report <file>]` targets `$XDG_CONFIG_HOME/opencode`; `--remove <manifest> [--part config\|copilot\|opencode]` |
| [`setup-manifest.mjs`](setup-manifest.mjs) | Read and write the install manifest that `setup.sh` uses for status and uninstall. `config-status [config\|copilot\|opencode]` reports which recorded entries are present, missing or changed. | Called by `setup.sh` |
| [`verify.mjs`](verify.mjs) | Read-only smoke checks of what setup wires: the trail hook and status line, the OpenCode plugins against this repo, Context7, Hindsight, context-mode, i-have-adhd and the launchd environment. A piece that is not installed is skipped. | `node scripts/verify.mjs [--offline] [--json]` |
| [`check-bundles.mjs`](check-bundles.mjs) | Check that every component has exactly one valid line in `bundles.tsv`. | `node scripts/check-bundles.mjs` |
| [`skill-drift.mjs`](skill-drift.mjs) | Compare every skill across repos after normalising project names. | `node scripts/skill-drift.mjs` |
| [`utils.sh`](utils.sh) | Shared colorized logging helpers sourced by executable scripts. | Source from another script; do not run directly. |

Tests: `node --test scripts/test/*.mjs` and `bash scripts/test/setup.test.sh` (also run it with `/bin/bash`, which is 3.2 on macOS, `sh scripts/test/trail-autobuild.test.sh` and `sh scripts/test/agentry-sync.test.sh`. `setup.test.sh` includes the upgrade cases (a 0.8 or 0.9 install upgraded, then uninstalled), checked with `scripts/test/lib/tree-check.mjs`. `bash scripts/test/clean-install.sh <empty dir>` is the clean-machine check that the `clean-install` CI job runs: real npm and network, with HOME, the npm prefix and the cache under that folder.
