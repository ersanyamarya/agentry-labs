#!/bin/sh
# SessionStart (Claude Code): make Copilot and OpenCode match Claude's user skills, agents, rules and MCP servers, so
# edits made outside agentry (a hand-edited ~/.claude.json, a skill dropped into ~/.claude/skills, a plugin or MCP
# change through the claude CLI, an agent installed later) reach every agent without a manual `agentry sync`.
# Runs `agentry sync --quiet` (applies without asking, reconciles only what agentry owns, always backs up) in the
# background; never blocks or fails the session.
# - skipped: `agentry` is not on PATH, or another run holds the lock (a lock older than 10 minutes is stale)
# - lock: <config dir>/agentry/sync.lock (a folder; mkdir is atomic), released when the background run ends
lock="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/agentry/sync.lock"
command -v agentry >/dev/null 2>&1 || exit 0
mkdir -p "${lock%/*}" 2>/dev/null || exit 0
if [ -d "$lock" ] && [ -n "$(find "$lock" -maxdepth 0 -mmin +10 2>/dev/null)" ]; then
  rmdir "$lock" 2>/dev/null
fi
mkdir "$lock" 2>/dev/null || exit 0
trap 'rmdir "$lock" 2>/dev/null' EXIT INT TERM
# shellcheck disable=SC2016
nohup sh -c 'agentry sync --quiet >/dev/null 2>&1; rmdir "$1" 2>/dev/null' sh "$lock" >/dev/null 2>&1 </dev/null &
# started: the background shell owns the lock now
trap - EXIT INT TERM
exit 0
