# Setup guide

How to get a machine to the state this repo describes, and how to check it. Written for a new Mac or Linux machine and for
someone who wants to know what each piece does and where it writes. When something misbehaves, see
[troubleshooting](troubleshooting.md).

## The pieces

| Piece | What it gives you | Installed by | Wired into |
|---|---|---|---|
| **agentry** | The CLI: status, doctor, fix, sync, skill shelf, backups, UI | `setup.sh` part `agentry` | Claude (reads `~/.claude`), Copilot and OpenCode through `agentry sync` |
| **trail** | A code map plus shared learnings: agents search the graph before reading files | part `trail` and `config` | Claude: hooks and status line. Copilot: an autobuild hook. OpenCode: the `agentry-trail` plugin |
| **context-mode** | Sandboxed command output, so big results stay out of the context | part `context-mode` | Claude plugin; Copilot CLI when both are present |
| **context7** | Current library docs over MCP | part `config` | Claude, Copilot and OpenCode MCP entries plus a rule |
| **i-have-adhd** | An output style for readers with ADHD | part `i-have-adhd` | Each agent's own plugin, plus an always-on flag file. OpenCode: the `agentry-adhd` plugin |
| **Hindsight** | Shared memory across sessions and agents | Not by `setup.sh`: see [Hindsight](#hindsight) | Claude, Copilot and OpenCode MCP servers and hooks |

Only the first five are in `setup.sh`. Hindsight has its own installer and a server this repo does not provide.

## Before you start

- **Node 24.15 or newer** (needed by context-mode), Claude Code, and `git`.
- **mise** for every global CLI. Install tools with `mise use -g npm:<package>`, never a bare `npm install -g`: a bare global
  copy shadows the mise one and the trail hooks keep following it.
- GitHub Copilot CLI and OpenCode are optional. Setup wires whichever it finds.

## Install

```bash
curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --all --yes
```

`--all` installs `agentry`, `trail`, `context-mode`, `config` and `i-have-adhd`. It never includes `env` (below). Preview with
`--dry-run`, pick parts with `--only <part>`, pin a release with `--ref v<semver>`. Every file setup changes is backed up
first, and what it adds is recorded in `~/.claude/agentry/install-manifest.json`, which `uninstall` reads.

### Environment variables

Context7 and Hindsight read secrets from the environment. Put them in `~/.zshenv`, one `export` per line, so every shell
and every tool launched from a shell sees them:

```bash
export CONTEXT7_API_KEY=...
export HINDSIGHT_API_URL=https://<your hindsight server>
export HINDSIGHT_API_TOKEN=...
export HINDSIGHT_MCP_HARNESS=opencode   # which agent a shared MCP entry speaks for; see Hindsight
```

Never commit these. **Apps started from the Dock or Spotlight do not read `~/.zshenv`.** macOS gives them launchd's
environment, which is empty, so the Context7 header would expand to nothing. OpenCode Desktop happens to inherit your shell
environment through its background service, but Claude Desktop does not. To copy every `export` in `~/.zshenv` into launchd
at each login:

```bash
bash scripts/setup.sh install --only env
```

This installs `~/.local/bin/zshenv-to-launchd` and a LaunchAgent (`com.agentry-labs.zshenv-env`). It is macOS only and opt-in
because those values then become readable by every GUI app you start. `--only env` uninstall removes the agent, the script
and the variables it set. Restart an app after changing the environment; running apps keep the old one.

## Per piece

### trail

- Installed with `mise use -g npm:@trailhq/trail-code` (setup does this when mise is on `PATH`).
- Setup runs `trail init --agents claude --no-build` in a scratch folder, then renames trail's hook script from
  `graft-hooks.cjs` to `trail-hooks.cjs` and points `~/.claude/settings.json` at it, and copies the status line to
  `~/.claude/helpers/trail-statusline.cjs`.
- A `SessionStart` hook (`~/.claude/helpers/trail-autobuild.sh`) builds or refreshes `.trail/cache` in any git repo you open,
  so a new project needs no `trail init`. Copilot gets the same through `~/.copilot/hooks/trail-autobuild.json`.
- OpenCode does not run Claude hooks, so the `agentry-trail` plugin (`~/.config/opencode/plugins/agentry-trail/`) runs the
  same hook script on the first prompt of each session and the prompt hook on every prompt. `TRAIL_HOOKS=0` turns the
  plugin off.
- Do not run `trail init` by hand afterwards: it writes `graft-hooks.cjs` and its hooks back. `agentry doctor` reports that
  (`trail-hooks-reverted`) and `agentry fix` undoes it.

### context-mode

`mise use -g npm:context-mode`, then `context-mode setup --agents claude-code` registers it as a Claude plugin. Setup also
wires Copilot CLI when both are installed. Needs Node 24.15 or newer.

### context7

The `config` part writes the MCP entry for Claude, Copilot and OpenCode (`https://mcp.context7.com/mcp`, key from
`CONTEXT7_API_KEY`) and a rule telling agents to use it. For OpenCode the key is referenced as `{env:CONTEXT7_API_KEY}`.

### i-have-adhd

Installed with each agent's own plugin command (`claude plugin`, `copilot plugin`, `opencode plugin`). Setup also creates
`.i-have-adhd-always` in each agent's config folder; with it present the ruleset applies to every reply. Delete the file to
turn always-on off. On OpenCode the `agentry-adhd` plugin sends the ruleset once per session as a message while the file
exists.

### Hindsight

Hindsight is a memory server plus a client that wires every agent to it. This repo does not install the server. You need an
API URL and token for one (Hindsight Cloud or your own).

1. Install the client and wire every agent it finds:

   ```bash
   mise use -g npm:@vectorize-io/hindsight-coding-agents
   npx @vectorize-io/hindsight-coding-agents install all     # or one agent: install claude-code
   ```

2. Configure it in `~/.hindsight/coding-agent.json` (mode 0600; the token never goes in the repo):

   ```json
   {
     "serverMode": "self-hosted",
     "apiUrl": "https://<your hindsight server>",
     "apiToken": "<token>",
     "bankId": "coding-assistant",
     "retainTags": ["project:{gitProject}"],
     "recallTags": ["project:{gitProject}"]
   }
   ```

   `HINDSIGHT_API_URL` and `HINDSIGHT_API_TOKEN` in your environment work instead of the file. One bank is shared by all
   agents; the `project:` tag keeps projects apart.
3. Each agent launches the same MCP server, and `HINDSIGHT_MCP_HARNESS` tells it which agent it serves. The installer sets it
   per entry (`claude-code` in `~/.claude.json`, `copilot-cli` in `~/.copilot/mcp-config.json`). `agentry sync` shares the
   Claude entry with OpenCode as `{env:HINDSIGHT_MCP_HARNESS}`, so export `HINDSIGHT_MCP_HARNESS=opencode` in `~/.zshenv`.
   Entries that set their own value are not affected by it.
4. Restart the agent. The first prompt of a session injects the matching pages; `hindsight_sync_status` reports
   `synced: false` while background work runs, which is normal.

If the server sits behind Tailscale, the agent must be on the tailnet or every call times out and memory stays off.

## Check it

```bash
node scripts/verify.mjs            # read-only; --offline skips Context7 and Hindsight, --json for scripts
agentry doctor                     # configuration findings, with fixes (agentry fix)
bash scripts/setup.sh status       # what setup recorded
```

`verify` smoke-tests what the others do not: the trail hook answers, the OpenCode plugins match this repo and send guidance,
`TRAIL_HOOKS` is not `0`, Context7 and Hindsight respond, launchd has your variables, context-mode and i-have-adhd are in
place. A piece that is not installed is skipped. It exits 1 when anything fails and prints the fix next to each failure.

## A new machine, in order

1. Install mise and Node 24 (`mise use -g node@24`), Claude Code, and optionally Copilot CLI and OpenCode.
2. Write `~/.zshenv` with the variables above.
3. Run the install one-liner.
4. Install and configure Hindsight (above).
5. macOS and you use a GUI agent: `bash scripts/setup.sh install --only env`.
6. Open a new Claude Code session, restart OpenCode, then run `node scripts/verify.mjs`.

## Remove it

```bash
bash scripts/setup.sh uninstall --all --yes          # only what the manifest lists and that still matches; includes env when setup installed it
bash scripts/setup.sh uninstall --only env --yes     # just the LaunchAgent
npx @vectorize-io/hindsight-coding-agents uninstall all
```
