---
name: agentry
author: Sanyam Arya
description: Answer "what loads in this project", slow-session, duplicate MCP or skill questions from the agentry CLI (status, doctor, scan --json) instead of reading config files; fixes go through agentry fix.
---

# Agentry setup check

The `agentry` CLI reports what a Claude session loads (skills, MCP servers, hooks, plugins), with token estimates and findings. Run it instead of opening `~/.claude.json`, `settings.json`, `.mcp.json` or plugin folders by hand.

1. **Check it is installed**
   - Run `command -v agentry`. If missing, tell the user to run `curl -sSL https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh | bash -s -- install --only agentry --yes`, and stop.

2. **Pick the command**
   - What loads here, which skills or MCP servers are on, token cost: `agentry status --json`.
   - Slow or bloated session, duplicates, broken references, stale names: `agentry doctor --json` (exit 1 means at least one error finding).
   - Questions about several repos or a workspace: `agentry scan <root> --json`; add `--only-problems` for a short list.
   - Questions about GitHub Copilot or OpenCode (are they present, do they match Claude): `agentry status --json` (`agents`), or `agentry sync --dry-run --json` for what would change.
   - Pass a path as the last argument to inspect another folder.

3. **Read the JSON, do not paste it**
   - The fields below are the 1.0 JSON contract ("Stability contract (1.0)" in the agentry CLI README, `cli/README.md`). Check `version` first: these notes are for `version: 1`. If it is missing or another number, say the output format is newer than this skill knows, and read the document with care instead of trusting the field names here. Ignore fields not listed here, and treat an unknown `state`, `severity` or `action` value as "other".
   - `status`: `skills.items[]` (`name`, `scope`, `state`, `tokens`), `mcp.servers[]` (`name`, `scope`, `source`), `hooks.items[]`, `plugins.items[]`, `tokens.measured` (skill descriptions only; `tokens.notMeasured` lists what is not counted, such as MCP tool lists).
   - `doctor`: `findings[]` with `id`, `severity`, `message`, `file`, `line`, `fix` (advice text).
   - `scan`: `global` (user-level findings, shown once), `repos[]` (`path`, `counts`, `tokens`, `findings`), `totals`.
   - `status`: `agents[]` (`name`, `differ`) lists each present agent (Copilot, OpenCode); `differ` counts the Claude items that agent does not match. `copilot` is `null` when Copilot is not installed; otherwise `copilot.signedIn`, `copilot.shared` (names agentry shared with Copilot, per kind) and what Copilot loads.
   - Answer with counts, the biggest costs and the findings that matter, each with its source file. Never print values from `env` or `headers`; the CLI masks them, keep them masked.

4. **Fixing**
   - Offer `agentry fix` (preview, backup, confirm, write, re-check) or `agentry scan --fix`. Run it only after the user agrees, and let it ask its own confirmation; add `--yes` only if the user asks.
   - `agentry fix --undo` restores the last backup.
   - Enabling or disabling a skill, agent, rule or MCP server through agentry (`shelf on|off`, `mcp disable|enable`, and the others) also updates Copilot and OpenCode when they are present; the preview lists those steps. Preview first with `--dry-run`, show the user the output, and add `--yes` only if the user asks.
   - `agentry sync` makes Copilot and OpenCode match Claude again after edits made outside agentry. Its `leave` steps are copies the user edited or wrote by hand; do not overwrite those.
   - Repo trust for Copilot is set only by `setup.sh install --trust <dir>`; no agentry command does it.
   - For findings the CLI reports as having no fix, explain the finding and the `fix` text; do not edit settings JSON by hand to work around it.
   - Loading library skills: `agentry shelf on|off <bundle-or-skill>`.
