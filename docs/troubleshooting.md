# Troubleshooting

Start with `node scripts/verify.mjs` (read-only, prints a fix next to each failure) and `agentry doctor`. This page covers
what they cannot tell you on their own. Setup itself is in the [setup guide](setup-guide.md).

## OpenCode gets no trail guidance

Symptom: the agent greps and reads whole files instead of going straight to the code, and no `[trail] …` message shows up.

| Cause | How to tell | Fix |
|---|---|---|
| `TRAIL_HOOKS=0` in the app's environment | `verify` fails "trail guidance is on"; `launchctl getenv TRAIL_HOOKS` | `launchctl unsetenv TRAIL_HOOKS`, then quit and reopen OpenCode |
| The plugin is missing or differs from the repo | `verify` fails "agentry-trail matches the repo" | delete `~/.config/opencode/plugins/agentry-trail/`, run `bash scripts/setup.sh install --only config` |
| The repo has no `.trail/cache` | `ls .trail/cache` | `trail build` (the plugin also builds it on the first prompt) |
| The hook script cannot find trail | `node ~/.claude/helpers/trail-hooks.cjs session-start` with `{}` on stdin prints nothing | see "trail resolves the wrong copy" below |

An already running OpenCode keeps the environment it started with, so changing a variable always needs a restart (⌘Q, not
just closing the window).

**Testing OpenCode Desktop.** Quit and reopen the app, open a repo that has `.trail/cache`, send "how does X work?". With
trail on, the first tool call goes to the exact files trail names. To compare without it: `launchctl setenv TRAIL_HOOKS 0`,
restart the app, ask the same question, then `launchctl unsetenv TRAIL_HOOKS` and restart again. One question is a small
sample: trail adds about 1.7k tokens per session (the session-start text plus a prompt hint), and it pays off on larger
tasks or code the agent has not seen, not on a question it can already answer from memory.

## A variable works in the terminal but not in an app

Apps started from the Dock or Spotlight do not read `~/.zshenv`; they get launchd's environment. Check with
`launchctl getenv CONTEXT7_API_KEY`. `bash scripts/setup.sh install --only env` copies every `export` in `~/.zshenv` into
launchd at each login. After a change in `~/.zshenv` run `~/.local/bin/zshenv-to-launchd` (or log in again) and restart the
app. `agentry doctor` warns about this as `unset-placeholder`; the warning goes away once launchd has the value.

Note that `launchctl setenv` alone is lost at the next reboot. That is why the LaunchAgent exists.

## trail wrote `graft-hooks.cjs` back

`trail init`, and the session-start upkeep after a trail upgrade, write `~/.claude/helpers/graft-hooks.cjs` and add hooks
for it. In a repo whose wiring stamp says `global: true` the upkeep does this on the first session after an upgrade. The
stamp is `<repo>/.trail/cache/.cache/wiring-stamp.json` (field `opts.global`); it is a cache file and safe to edit or
delete.

`agentry doctor` reports it as `trail-hooks-reverted` while `~/.claude/helpers/trail-hooks.cjs` exists. `agentry fix`
points the hooks back at `trail-hooks.cjs` and removes the copy that would run twice. Run `trail init --no-global` if you
must re-initialise a repo.

## trail resolves the wrong copy

`which trail` should print a path under `~/.local/share/mise/installs/npm-trailhq-trail-code/`. If it prints a
`node/<version>/bin/trail` path, a bare `npm install -g` copy shadows the mise one and the hooks follow it. Fix:

```bash
npm uninstall -g @trailhq/trail-code
mise reshim
cat ~/.trail/install.json     # claudeDist must point into npm-trailhq-trail-code/latest/…
```

If `claudeDist` is stale, set it to
`~/.local/share/mise/installs/npm-trailhq-trail-code/latest/node_modules/@trailhq/trail-code/dist/claude` (absolute
path). That path survives upgrades; the hook script also finds trail on `PATH` when `install.json` is wrong.

## Setup says an OpenCode plugin "differs from the setup copy; left as is"

Setup only replaces a plugin file that still matches what an earlier setup wrote. A hand edit stays, with a warning.
To go back to the repo version, delete the installed copy and re-run `bash scripts/setup.sh install --only config`. If the
installed copy already equals the repo's (you edited it and the repo caught up), setup records it again so uninstall still
removes it.

## Hooks run twice

Two hooks with the same event, matcher and command, usually one `graft-hooks.cjs` and one `trail-hooks.cjs` entry. Run
`agentry doctor`; `trail-hooks-reverted` and `dup-hook-scope` each have an `agentry fix`.

## Hindsight

| Symptom | Check |
|---|---|
| No `hindsight_*` tools, or they vanish mid-session | Start a new session. The MCP connection can drop while the server is healthy |
| Pages or memory are never injected | `verify` "Hindsight API answers"; on Tailscale, is the machine connected? |
| `synced: false` in `hindsight_sync_status` | Background extraction is running; wait |
| The wrong agent is recorded | `HINDSIGHT_MCP_HARNESS` is unset or wrong for that agent; see the setup guide |

## Backups keep growing

After every `agentry fix` run (including each step of `agentry sync`), backups older than 30 days are deleted and only the
newest 10 of each kind are kept. `agentry backups list` shows them, `agentry backups prune --older-than <days>` deletes by
hand. `fix --undo` therefore reaches back 10 sets at most.

## Running CI locally

CI runs Linux only. macOS and the bash 3.2 that macOS ships are covered by the local git hooks:

```bash
git config core.hooksPath .githooks   # once per clone
```

`pre-commit` checks `/bin/bash -n`, shellcheck, bundles and biome in a few seconds. `pre-push` runs, for the pushed range
only, the script tests including `/bin/bash scripts/test/setup.test.sh` (about 2.5 minutes) and the CLI checks. Skip once
with `--no-verify`; `PREPUSH_DRY=1` prints the plan.

To run a workflow with [act](https://github.com/nektos/act) (`mise use -g act`, Docker or OrbStack running):

```bash
act push -W .github/workflows/cli.yml -j build-and-test
act push -W .github/workflows/scripts.yml -j clean-install
```

On macOS act reads `~/Library/Application Support/act/actrc` (not `~/.config/act`). Put
`-P ubuntu-latest=catthehacker/ubuntu:act-latest` and `--container-architecture linux/arm64` there to skip the first-run
question. act cannot run macOS jobs, and its image has no `shellcheck`, so run `shellcheck scripts/setup.sh scripts/utils.sh
scripts/test/*.sh` yourself. The `worktreeconfig` warnings in act's log come from git worktrees and are harmless.
