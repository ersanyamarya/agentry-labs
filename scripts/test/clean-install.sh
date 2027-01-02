#!/usr/bin/env bash
# Clean-machine install check: the clean-install job in .github/workflows/scripts.yml runs this, and so can you.
# Everything happens under <work>: a fresh HOME, a global npm prefix and an npm cache. Real npm installs the CLI
# packed from this checkout's cli/ (so it tests this commit), plus @latest trail, context-mode and Claude Code. Then:
# setup.sh install --all --yes --source <this checkout>, `agentry status --json` and `agentry doctor --json` checked
# against the keys of the phase 1 snapshots, uninstall --all --yes, nothing the manifest recorded is left, and the
# HOME file list before and after.
# Needs node 24.15+, npm, git and the network. Never touches the real home: HOME, the npm prefix and the cache all move.
#
# Usage: bash scripts/test/clean-install.sh <work dir>   (an empty or new folder)
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="${1:?usage: clean-install.sh <work dir>}"
mkdir -p "$WORK"
WORK="$(cd "$WORK" && pwd)"
[ -z "$(ls -A "$WORK")" ] || { echo "clean-install: $WORK is not empty" >&2; exit 2; }
NODE_DIR="$(dirname "$(node -p process.execPath)")"
fail() { printf 'FAIL %s\n' "$*"; FAILED=1; }
FAILED=0

# A fresh machine: only node's own folder and the system bins on PATH (no mise, no user tools), nothing in HOME
# except an empty OpenCode folder, so the OpenCode step of the config part runs too.
export HOME="$WORK/home" npm_config_prefix="$WORK/npm-global" npm_config_cache="$WORK/npm-cache" TMPDIR="$WORK/tmp" DO_NOT_TRACK=1
export PATH="$npm_config_prefix/bin:$NODE_DIR:/usr/bin:/bin"
unset CLAUDE_CONFIG_DIR COPILOT_HOME XDG_CONFIG_HOME AGENTRY_HOME
export OPENCODE_APP_CLI="" # setup.sh would otherwise use the CLI inside macOS's OpenCode.app, which clashes with a running one
mkdir -p "$HOME/.config/opencode" "$npm_config_prefix" "$TMPDIR"
echo "node $(node --version), npm $(npm --version), HOME=$HOME"

echo "--- pack the CLI from this checkout (built in a copy, so the checkout's node_modules and dist stay as they are)"
mkdir -p "$WORK/src"
# the web build's prebuild copies the master logo with scripts/image-gen-tools/sync-logo.mjs
(cd "$REPO" && tar -cf - --exclude=node_modules --exclude=dist cli scripts/image-gen-tools/sync-logo.mjs .github/assets/logo.svg) | (cd "$WORK/src" && tar -xf -)
(cd "$WORK/src/cli" && npm ci --no-audit --no-fund && npm run build && npm pack --pack-destination "$WORK" >/dev/null)
TGZ="$(ls "$WORK"/*.tgz)"
echo "packed $TGZ"

echo "--- install the CLIs with real npm"
npm install -g --no-audit --no-fund "$TGZ" @trailhq/trail-code@latest context-mode@latest @anthropic-ai/claude-code@latest
for t in agentry trail context-mode claude; do printf '%s: %s\n' "$t" "$("$t" --version 2>&1 | head -1)"; done

find "$HOME" | sed "s|^$HOME|~|" | LC_ALL=C sort > "$WORK/home-before.txt"

echo "--- setup install --all --yes"
bash "$REPO/scripts/setup.sh" install --all --yes --no-color --source "$REPO" </dev/null
MF="$HOME/.claude/agentry/install-manifest.json"
cp "$MF" "$WORK/manifest.json"
echo "manifest parts: $(node -p 'Object.keys(require(process.argv[1]).parts).join(" ")' "$MF")"

echo "--- agentry status --json and doctor --json against the phase 1 snapshot keys"
SNAP="$REPO/cli/src/test/__snapshots__/json-contract.test.ts.snap"
(cd "$HOME" && agentry status --json) > "$WORK/status.json"
rc=0; (cd "$HOME" && agentry doctor --json) > "$WORK/doctor.json" || rc=$?
[ "$rc" -eq 0 ] || fail "agentry doctor --json exited $rc on a fresh install: $(cat "$WORK/doctor.json")"
for pair in "status --json:status.json" "doctor --json:doctor.json"; do
  out="$(node "$REPO/scripts/test/lib/json-keys.mjs" "$SNAP" "${pair%%:*}" "$WORK/${pair#*:}")"
  if [ -n "$out" ]; then fail "$out"; else echo "ok ${pair%%:*} keys"; fi
done

echo "--- setup uninstall --all --yes"
bash "$REPO/scripts/setup.sh" uninstall --all --yes --no-color --source "$REPO" </dev/null

echo "--- leftovers"
out="$(node "$REPO/scripts/test/lib/leftovers.mjs" "$WORK/manifest.json" "$HOME")"
if [ -n "$out" ]; then fail "setup left recorded entries behind:"; printf '  %s\n' "$out"; else echo "ok nothing setup recorded is left"; fi
find "$HOME" | sed "s|^$HOME|~|" | LC_ALL=C sort > "$WORK/home-after.txt"
echo "HOME file list, before install vs after uninstall (backups and other tools' own state may stay):"
diff "$WORK/home-before.txt" "$WORK/home-after.txt" | grep '^[<>]' | grep -v '/backups/' || true
for d in .claude/rules .claude/helpers .claude/hooks .claude/agentry; do
  [ ! -e "$HOME/$d" ] || [ -z "$(find "$HOME/$d" -type f ! -name '*.bak-*')" ] || fail "HOME/$d still holds files: $(find "$HOME/$d" -type f)"
done
[ -z "$(ls -A "$HOME/.config/opencode")" ] || fail "HOME/.config/opencode is not empty again: $(ls -A "$HOME/.config/opencode")"

[ "$FAILED" -eq 0 ] && echo "clean install: all checks passed"
exit "$FAILED"
