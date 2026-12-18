#!/bin/sh
# Builds a throwaway home for the README screenshots: sample skills, MCP servers and hooks, one doctor finding.
# Nothing from the real machine is read. Usage: sh demo-home.sh <empty-dir>   (prints the project folder)
set -eu
root="$1"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
home="$root/home"
proj="$root/acme-api"
mkdir -p "$home/.claude" "$proj/.claude"
export AGENTRY_HOME="$home" CLAUDE_CONFIG_DIR="$home/.claude" AGENTRY_CATALOG_REPO="$repo"
export GITHUB_TOKEN=
git -C "$proj" init -q 2>/dev/null || (cd "$proj" && git init -q)
agentry catalog refresh >/dev/null
for item in agentry generate-commit-message humanize-and-unslop phased-plan release-prep skill-architect sync-docs-from-diff write-project-readme run-fallow lighthouse-audit image-artifact-setup flutter-quality-gate mongodb-data-modeling; do
  agentry catalog add "$item" --yes >/dev/null 2>&1 || true
done
agentry shelf on general --global >/dev/null 2>&1 || true
agentry shelf on web >/dev/null 2>&1 || (cd "$proj" && agentry shelf on web >/dev/null 2>&1) || true
cat > "$home/.claude/.claude.json" <<'JSON'
{
  "mcpServers": {
    "context7": { "type": "http", "url": "https://mcp.context7.com/mcp", "headers": { "CONTEXT7_API_KEY": "${CONTEXT7_API_KEY:-demo}" } },
    "github": { "type": "stdio", "command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"], "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "${GITHUB_TOKEN}" } },
    "postgres": { "type": "stdio", "command": "npx", "args": ["-y", "@modelcontextprotocol/server-postgres", "postgresql://localhost/acme"] }
  }
}
JSON
cat > "$home/.claude/settings.json" <<'JSON'
{
  "hooks": {
    "SessionStart": [{ "hooks": [{ "type": "command", "command": "sh \"$HOME/.claude/helpers/agentry-sync.sh\"" }] }],
    "PostToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": "npx prettier --write \"$CLAUDE_FILE_PATHS\"" }] }]
  }
}
JSON
printf '# acme-api\n\nUse pnpm. Run `pnpm test` before committing.\n' > "$proj/CLAUDE.md"
echo "$proj"
