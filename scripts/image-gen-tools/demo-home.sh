#!/bin/sh
# Builds a throwaway home for the README screenshots: sample skills, MCP servers and hooks, one doctor finding.
# Nothing from the real machine is read. Usage: sh demo-home.sh <empty-dir>   (prints the project folder)
set -eu
root="$1"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
home="$root/home"
proj="$root/acme-api"
mkdir -p "$home/.claude" "$proj/.claude"
export AGENTRY_HOME="$home" CLAUDE_CONFIG_DIR="$home/.claude" AGENTRY_CATALOG_REPO="$root/catalog"
export GITHUB_TOKEN=
# The catalog is a throwaway repo of the working files, so the shots match them before anything is committed.
mkdir -p "$root/catalog"
(cd "$repo" && cp -R bundles.tsv skills rules claude-md-files global "$root/catalog/")
(cd "$root/catalog" && git init -q && git add -A && git -c user.name=demo -c user.email=demo@example.com -c commit.gpgsign=false commit -qm demo)
git -C "$proj" init -q 2>/dev/null || (cd "$proj" && git init -q)
agentry catalog refresh >/dev/null
for item in agentry generate-commit-message humanize-and-unslop phased-plan release-prep skill-architect sync-docs-from-diff write-project-readme run-fallow lighthouse-audit image-artifact-setup flutter-quality-gate mongodb-data-modeling; do
  agentry catalog add "$item" --yes >/dev/null 2>&1 || true
done
agentry shelf on general --global >/dev/null 2>&1 || true
# In the demo project, never the caller's folder: this links skills into the current project.
(cd "$proj" && agentry shelf on web >/dev/null 2>&1) || true
mkdir -p "$root/acme" && cp "$repo/scripts/image-gen-tools/demo-mcp-server.mjs" "$root/acme/mcp.mjs"
cat > "$home/.claude/.claude.json" <<JSON
{
  "mcpServers": {
    "context7": { "type": "http", "url": "https://mcp.context7.com/mcp", "headers": { "CONTEXT7_API_KEY": "\${CONTEXT7_API_KEY:-demo}" } },
    "acme-tickets": { "type": "stdio", "command": "node", "args": ["$root/acme/mcp.mjs", "tickets"], "env": { "ACME_TOKEN": "demo" } },
    "acme-deploy": { "type": "stdio", "command": "node", "args": ["$root/acme/mcp.mjs", "deploy"] }
  }
}
JSON
# Measures the two invented servers; context7 stays unmeasured, so nothing goes to the network.
for server in acme-tickets acme-deploy; do
  (cd "$proj" && agentry mcp cost "$server" --yes >/dev/null 2>&1) || true
done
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
