#!/usr/bin/env bash
# Tests for scripts/setup.sh. Every case runs in a temp HOME with fakes on PATH. Run: bash scripts/test/setup.test.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
FAKES="$HERE/fakes"
REAL_NODE="$(node -p process.execPath 2>/dev/null || command -v node)" # not the mise shim: it hangs under a fake HOME
PASS=0; FAILN=0

pass() { PASS=$((PASS + 1)); printf '  ok   %s\n' "$1"; }
fail() { FAILN=$((FAILN + 1)); printf '  FAIL %s\n' "$1"; [ -z "${2:-}" ] || printf '       %s\n' "$2"; }
assert_eq() { if [ "$2" = "$3" ]; then pass "$1"; else fail "$1" "expected [$3] got [$2]"; fi; }
assert_has() { case "$2" in *"$3"*) pass "$1" ;; *) fail "$1" "missing [$3] in: $(printf '%s' "$2" | head -c 400)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "unexpected [$3]" ;; *) pass "$1" ;; esac; }

# new_env <name> [fakes...]: makes $T (temp root), $T/bin with the chosen fakes, HOME, TMPDIR, FAKE_LOG.
new_env() {
  T="$(mktemp -d)"
  mkdir -p "$T/bin" "$T/home/.claude" "$T/tmp"
  shift
  local f
  for f in "$@"; do
    if [ "$f" = realnode ]; then ln -s "$REAL_NODE" "$T/bin/node"; else cp "$FAKES/$f" "$T/bin/$f"; fi
  done
  cp "$FAKES/_common.sh" "$FAKES/_tool.sh" "$T/bin/"
  : > "$T/log"
}
# run <args...>: runs setup.sh under this interpreter; sets OUT and RC. Extra env via ENVX (space separated KEY=VAL).
run() {
  # shellcheck disable=SC2086
  OUT="$(env -i HOME="$T/home" CLAUDE_CONFIG_DIR="$T/home/.claude" PATH="$T/bin:/usr/bin:/bin" TMPDIR="$T/tmp" \
    FAKE_LOG="$T/log" FAKE_BIN="$T/bin" FAKE_REPO="$REPO" OPENCODE_APP_CLI= LANG=C ${ENVX:-} "$BASH" "$REPO/scripts/setup.sh" "$@" </dev/null 2>&1)"
  RC=$?
}
logged() { cat "$T/log"; }
# installed_tools <version>: fake agentry, trail and context-mode binaries that are already on PATH and print <version>.
installed_tools() {
  local t
  for t in agentry trail context-mode; do
    # shellcheck disable=SC2016
    printf '#!/bin/sh\n[ "$1" = --version ] && echo "%s"\nexit 0\n' "$1" > "$T/bin/$t"
    chmod +x "$T/bin/$t"
  done
}
done_env() { rm -rf "$T"; }
run_with_deadline() { # seconds cmd...  (macOS has no timeout)
  perl -e 'alarm shift; exec @ARGV' "$@"
}

MISE_PKGS="npm:@ersanyamarya/agentry-cli@latest npm:@trailhq/trail-code@latest npm:context-mode@latest"
NPM_PKGS="@ersanyamarya/agentry-cli@latest @trailhq/trail-code@latest context-mode@latest"

echo "mise present"
new_env x mise npm realnode git claude
run --source "$REPO" install --all
assert_eq "exit 0" "$RC" 0
assert_has "mise use argv" "$(logged)" "mise use -g $MISE_PKGS"
assert_lacks "npm not used" "$(logged)" "npm install"
echo "second run: already installed"
: > "$T/log"
run --source "$REPO" install --all
assert_has "reports already installed" "$OUT" "already installed"
assert_lacks "no installer calls" "$(logged)" "mise use"
done_env

echo "mise absent, npm present"
new_env x npm realnode git claude
run --source "$REPO" install --all
assert_eq "exit 0" "$RC" 0
assert_has "npm install argv" "$(logged)" "npm install -g $NPM_PKGS"
done_env

echo "neither present"
new_env x
run --source "$REPO" install --all
assert_eq "exit 1" "$RC" 1
assert_has "names Node 24.15" "$OUT" "Node 24.15"
done_env

echo "old node"
new_env x npm node git
ENVX="FAKE_NODE_VERSION=v24.14.0" run --source "$REPO" install --all
assert_eq "exit 1" "$RC" 1
assert_eq "nothing installed" "$(logged)" ""
done_env

echo "node versions with context-mode"
new_env x npm node git claude
ENVX="FAKE_NODE_VERSION=v24.14.9" run --source "$REPO" install --only context-mode
assert_eq "old node: exit 1" "$RC" 1
assert_has "names found version" "$OUT" "Node 24.14.9 is too old"
assert_has "names the need" "$OUT" "24.15.0 or newer"
assert_has "names the fix" "$OUT" "mise use -g node@24"
assert_eq "old node: nothing installed" "$(logged)" ""
ENVX="FAKE_NODE_VERSION=v8.0.0" run --source "$REPO" install --only context-mode
assert_eq "node 8 refused" "$RC" 1
ENVX="FAKE_NODE_VERSION=v24.15.0" run --source "$REPO" install --only context-mode --dry-run
assert_eq "exactly 24.15.0 accepted" "$RC" 0
ENVX="FAKE_NODE_VERSION=v24.22.3" run --source "$REPO" install --only context-mode --dry-run
assert_eq "24.22.3 accepted (numeric compare)" "$RC" 0
ENVX="FAKE_NODE_VERSION=v25.0.0-nightly" run --source "$REPO" install --only context-mode --dry-run
assert_eq "newer major with suffix accepted" "$RC" 0
ENVX="FAKE_NODE_VERSION=v24.14.0" run --source "$REPO" install --only agentry --dry-run
assert_eq "old node fine without context-mode" "$RC" 0
done_env

echo "dry run"
new_env x mise npm realnode git claude
BEFORE="$(find "$T/home" | sort)"
run --source "$REPO" install --all --dry-run
assert_eq "exit 0" "$RC" 0
assert_eq "fake log empty" "$(logged)" ""
assert_eq "HOME unchanged" "$(find "$T/home" | sort)" "$BEFORE"
assert_has "prints the command" "$OUT" "mise use -g"
done_env

echo "no color"
new_env x npm realnode git claude
ENVX="NO_COLOR=1" run --source "$REPO" install --all
assert_lacks "NO_COLOR: no escape bytes" "$OUT" "$(printf '\033')"
run --source "$REPO" install --all --no-color
assert_lacks "--no-color: no escape bytes" "$OUT" "$(printf '\033')"
done_env

echo "failing npm"
new_env x npm node git
ENVX="FAKE_NPM_FAIL=1" run --source "$REPO" install --all
assert_eq "exit 1" "$RC" 1
assert_has "names the step" "$OUT" "Failed at step"
assert_has "re-run hint" "$OUT" "re-run"
assert_lacks "stopped before later steps" "$OUT" "[4/8]"
done_env

echo "usage errors"
new_env x npm node git
run --only bogus
assert_eq "bogus part: exit 2" "$RC" 2
assert_has "lists valid parts" "$OUT" "agentry trail context-mode config"
ENVX="SETUP_TTY=$T/none" run
assert_eq "no tty no args: exit 2" "$RC" 2
assert_has "bash -s hint" "$OUT" "bash -s -- install --all --yes"
done_env

echo "--ref moves an installed agentry to the pinned version"
new_env x npm realnode git claude
installed_tools "0.9.0"
run install --only agentry --ref v1.0.0
assert_has "installed 0.9.0 is moved to the pin" "$(logged)" "npm install -g @ersanyamarya/agentry-cli@1.0.0"
assert_has "says so" "$OUT" "moving it to 1.0.0"
done_env
new_env x npm realnode git claude
installed_tools "1.0.0"
run install --only agentry --ref v1.0.0
assert_lacks "already at the pin: nothing installed" "$(logged)" "npm install -g"
done_env
new_env x npm realnode git claude
installed_tools "0.9.0"
run install --only agentry
assert_lacks "no --ref: an installed agentry is left alone" "$(logged)" "npm install -g"
done_env

echo "--ref pins agentry and the clone"
new_env x mise npm realnode git claude
run install --all --ref v0.9.0
assert_eq "exit 0" "$RC" 0
assert_has "git clone at the tag" "$(logged)" "git clone --depth 1 --branch v0.9.0 "
assert_has "mise pins agentry only" "$(logged)" "mise use -g npm:@ersanyamarya/agentry-cli@0.9.0 npm:@trailhq/trail-code@latest npm:context-mode@latest"
done_env
new_env x npm realnode git claude
run install --all --ref v1.0.0-rc.1
assert_has "npm pins agentry only" "$(logged)" "npm install -g @ersanyamarya/agentry-cli@1.0.0-rc.1 @trailhq/trail-code@latest context-mode@latest"
done_env
new_env x npm realnode git claude
ENVX="AGENTRY_LABS_REF=v0.9.0" run install --all
assert_has "AGENTRY_LABS_REF works" "$(logged)" "npm install -g @ersanyamarya/agentry-cli@0.9.0 "
assert_has "clone at the tag" "$(logged)" "--branch v0.9.0"
done_env
new_env x npm realnode git claude
run install --all --ref main
assert_has "main stays @latest" "$(logged)" "npm install -g $NPM_PKGS"
assert_lacks "main has no --branch" "$(logged)" "--branch"
done_env
new_env x npm node git
run install --all --ref feature-x
assert_eq "bad ref: exit 2" "$RC" 2
assert_has "bad ref message" "$OUT" "invalid --ref"
run install --all --ref v1.2
assert_eq "partial semver: exit 2" "$RC" 2
run install --all --ref
assert_eq "missing ref value: exit 2" "$RC" 2
assert_eq "bad ref installs nothing" "$(logged)" ""
done_env

echo "menu"
new_env x mise npm realnode git claude
printf '1\n' > "$T/ans"
ENVX="SETUP_TTY=$T/ans" run --source "$REPO"
assert_eq "install everything: exit 0" "$RC" 0
assert_has "install everything: all packages" "$(logged)" "mise use -g $MISE_PKGS"
done_env
new_env x mise npm realnode git claude
printf '2\n1 3\n' > "$T/ans"
ENVX="SETUP_TTY=$T/ans" run --source "$REPO"
assert_eq "choose parts: exit 0" "$RC" 0
assert_has "choose parts: agentry and context-mode only" "$(logged)" "mise use -g npm:@ersanyamarya/agentry-cli@latest npm:context-mode@latest"
assert_lacks "choose parts: no trail" "$(logged)" "trail-code"
done_env
new_env x mise npm node git
printf '5\n' > "$T/ans"
ENVX="SETUP_TTY=$T/ans" run --source "$REPO"
assert_eq "quit: exit 0" "$RC" 0
assert_eq "quit: no installs" "$(logged)" ""
done_env

echo "temp clone cleanup"
new_env x npm realnode git claude
run install --all
assert_eq "success: exit 0" "$RC" 0
assert_has "cloned" "$(logged)" "git clone --depth 1"
assert_eq "success: tmp empty" "$(ls -A "$T/tmp")" ""
: > "$T/log"
rm -f "$T/bin/agentry" "$T/bin/trail" "$T/bin/context-mode"
ENVX="FAKE_NPM_FAIL=1" run install --all
assert_eq "failure: exit 1" "$RC" 1
assert_eq "failure: tmp empty" "$(ls -A "$T/tmp")" ""
rm -f "$T/bin/agentry" "$T/bin/trail" "$T/bin/context-mode"
# INT: the child must run with SIGINT at its default, or bash ignores the trap.
# shellcheck disable=SC2016
env -i HOME="$T/home" CLAUDE_CONFIG_DIR="$T/home/.claude" PATH="$T/bin:/usr/bin:/bin" TMPDIR="$T/tmp" FAKE_LOG="$T/log" \
  FAKE_BIN="$T/bin" FAKE_REPO="$REPO" FAKE_NPM_SLEEP=2 LANG=C \
  run_with_deadline 20 perl -e '$SIG{INT}="DEFAULT"; exec @ARGV' "$BASH" "$REPO/scripts/setup.sh" install --all >/dev/null 2>&1 </dev/null &
PID=$!
sleep 1
kill -INT "$PID" 2>/dev/null
wait "$PID" 2>/dev/null
assert_eq "INT: tmp empty" "$(ls -A "$T/tmp")" ""
done_env

echo "full install with wiring"
new_env x npm realnode git claude
run --source "$REPO" install --all
assert_eq "exit 0" "$RC" 0
L="$(logged)"
assert_has "context-mode setup argv" "$L" "context-mode setup --yes --no-input --agents claude-code"
assert_has "trail init argv" "$L" "trail init --agents claude --no-build"
CM_LINE="$(printf '%s\n' "$L" | grep -n 'context-mode setup' | head -1 | cut -d: -f1)"
TR_LINE="$(printf '%s\n' "$L" | grep -n 'trail init' | head -1 | cut -d: -f1)"
if [ "$CM_LINE" -lt "$TR_LINE" ]; then pass "context-mode wired before trail"; else fail "wiring order" "$CM_LINE vs $TR_LINE"; fi
assert_eq "scratch gone" "$(ls -A "$T/tmp")" ""
STRAY="$(cd "$T/home" && find . -maxdepth 1 -mindepth 1 | sort | tr "\n" " ")"
assert_eq "nothing stray in HOME" "$STRAY" "./.claude ./.trail "
assert_eq "statusline copied" "$(cat "$T/home/.claude/helpers/trail-statusline.cjs")" "// fake statusline"
assert_has "config applied" "$(cat "$T/home/.claude/settings.json")" "trail-autobuild.sh"
assert_has "sync hook applied" "$(cat "$T/home/.claude/settings.json")" "agentry-sync.sh"
assert_eq "sync helper copied" "$(cmp -s "$T/home/.claude/helpers/agentry-sync.sh" "$REPO/global/helpers/agentry-sync.sh" && echo same)" same
assert_has "verify ran agentry doctor" "$L" "agentry doctor"
assert_lacks "scan skipped without ~/ws" "$L" "agentry scan"
assert_has "scan skipped message" "$OUT" "no ~/ws"
assert_has "next step: tui" "$OUT" "agentry tui"
TRAIL_HOOKS="$(node -p 'JSON.stringify(require(process.argv[1]).parts.trail.hooks)' "$T/home/.claude/agentry/install-manifest.json")"
assert_has "trail part records trail's own hook" "$TRAIL_HOOKS" "trail-hooks.cjs Stop"
assert_lacks "trail part does not record config's hooks" "$TRAIL_HOOKS" "trail-autobuild.sh"
echo "second run: wired and applied"
run --source "$REPO" install --all
assert_eq "exit 0" "$RC" 0
assert_has "context-mode already wired" "$OUT" "already wired"
assert_has "config already applied" "$OUT" "already applied"
assert_eq "trail init ran once" "$(logged | grep -c 'trail init')" 1
done_env

echo "verify failures and scan"
new_env x npm realnode git claude
mkdir -p "$T/home/ws"
ENVX="FAKE_AGENTRY_DOCTOR_EXIT=1" run --source "$REPO" install --all
assert_eq "failing doctor: exit 1" "$RC" 1
assert_has "names the failed check" "$OUT" "agentry doctor"
assert_has "scan ran with ~/ws" "$(logged)" "agentry scan"
done_env

echo "claude missing"
new_env x npm realnode git
run --source "$REPO" install --all
assert_eq "exit 1" "$RC" 1
assert_has "names Claude Code" "$OUT" "Claude Code"
done_env

echo "next steps follow agentry --help"
new_env x npm realnode git claude
ENVX="FAKE_AGENTRY_HELP_MIN=1" run --source "$REPO" install --all
assert_has "lists tui" "$OUT" "agentry tui"
assert_lacks "omits catalog list" "$OUT" "agentry catalog list"
done_env

# snap: files under HOME (no backups, .bak copies or the manifest) plus the canonical settings.json
snap() {
  (cd "$T/home" && find . -type f ! -path './.claude/backups/*' ! -name '*.bak-*' ! -path './.claude/agentry/*' | sort)
  [ ! -f "$T/home/.claude/settings.json" ] || node -e 'const o = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const s = (v) => Array.isArray(v) ? v.map(s) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, s(v[k])])) : v; console.log(JSON.stringify(s(o)))' "$T/home/.claude/settings.json"
}
FULL="new_env x npm realnode git claude"

echo "uninstall: install, uninstall, install again"
$FULL
run --source "$REPO" install --all
FIRST="$(snap)"
run --source "$REPO" uninstall --all --yes
assert_eq "uninstall exit 0" "$RC" 0
assert_lacks "config removed" "$(snap)" "trail-autobuild.sh"
assert_lacks "sync hook and helper removed" "$(snap)" "agentry-sync.sh"
assert_lacks "trail wiring removed" "$(snap)" "trail-hooks"
assert_has "tools kept by default" "$OUT" "kept"
if [ -x "$T/bin/agentry" ]; then pass "tools still installed"; else fail "tools still installed"; fi
run --source "$REPO" install --all
assert_eq "same state as one install" "$(snap)" "$FIRST"
done_env

echo "uninstall: hand-made entries survive, backups are made"
$FULL
mkdir -p "$T/home/.claude"
printf '{"myKey":"x","hooks":{"Stop":[{"hooks":[{"type":"command","command":"mine"}]}]}}\n' > "$T/home/.claude/settings.json"
run --source "$REPO" install --all
assert_has "mcp added" "$(cat "$T/home/.claude/.claude.json")" context7
node -e 'const fs = require("fs"); const p = process.argv[1]; const o = JSON.parse(fs.readFileSync(p, "utf8")); o.mcpServers.mine = { command: "mine" }; fs.writeFileSync(p, JSON.stringify(o));' "$T/home/.claude/.claude.json"
run --source "$REPO" uninstall --all --yes
assert_eq "exit 0" "$RC" 0
assert_has "hand-made setting kept" "$(cat "$T/home/.claude/settings.json")" '"myKey"'
assert_has "hand-made hook kept" "$(cat "$T/home/.claude/settings.json")" '"mine"'
assert_has "hand-made MCP server kept" "$(cat "$T/home/.claude/.claude.json")" '"mine"'
assert_lacks "context7 removed" "$(cat "$T/home/.claude/.claude.json")" 'context7'
assert_eq "backup set exists" "$(find "$T/home/.claude/backups/agentry-setup" -mindepth 1 -maxdepth 1 | wc -l | tr -d ' ' | sed 's/^0$/none/;s/^[1-9][0-9]*$/some/')" "some"
done_env

echo "uninstall: dry run changes nothing"
$FULL
run --source "$REPO" install --all
BEFORE="$(snap)"
BEFORE_LOG="$(logged)"
run --source "$REPO" uninstall --all --dry-run
assert_eq "exit 0" "$RC" 0
assert_eq "state unchanged" "$(snap)" "$BEFORE"
assert_lacks "no uninstall commands ran" "$(logged | tail -n +"$(( $(printf '%s\n' "$BEFORE_LOG" | wc -l) + 1 ))")" "uninstall --yes"
assert_has "preview printed" "$OUT" "would remove"

echo "uninstall: dry run without --source clones the repo for the preview (the curl one-liner has no --source)"
BEFORE="$(snap)"
run uninstall --all --dry-run --ref v0.9.0
assert_eq "exit 0" "$RC" 0
assert_lacks "no failed step" "$OUT" "failed at step"
assert_lacks "no failed step (summary)" "$OUT" "0 done, 0 skipped, 1 failed"
assert_has "cloned the tag for the preview" "$(logged)" "git clone --depth 1 --branch v0.9.0 "
assert_has "preview printed without --source" "$OUT" "would remove"
assert_eq "state unchanged" "$(snap)" "$BEFORE"
done_env

echo "uninstall: not installed"
$FULL
rm -f "$T/bin/trail"
run --source "$REPO" uninstall --only trail
assert_eq "exit 0" "$RC" 0
assert_has "reports not installed" "$OUT" "not installed"
done_env

echo "uninstall: other agents wired by trail are left alone"
$FULL
run --source "$REPO" install --all
ENVX="FAKE_TRAIL_CODEX=1" run --source "$REPO" uninstall --only trail --yes
assert_eq "exit 0" "$RC" 0
assert_has "names the other agent file" "$OUT" ".codex/config.toml"
assert_has "trail wiring kept" "$(snap)" "trail-hooks"
done_env

echo "uninstall: tools"
$FULL
run --source "$REPO" install --all
run --source "$REPO" uninstall --all --yes --remove-tools
assert_eq "exit 0" "$RC" 0
assert_has "npm uninstall argv" "$(logged)" "npm uninstall -g @ersanyamarya/agentry-cli"
# removing the wiring must not forget the tool record of the same part
assert_has "trail CLI removed too" "$(logged)" "npm uninstall -g @trailhq/trail-code"
assert_has "context-mode CLI removed too" "$(logged)" "npm uninstall -g context-mode"
if [ ! -e "$T/bin/agentry" ]; then pass "agentry removed"; else fail "agentry removed"; fi
# trail's preview ends with a legend line naming [machine-wide]; it is not a path, so the wiring still goes
assert_lacks "trail wiring removed" "$(snap)" "trail-hooks"
assert_lacks "no foreign path reported" "$OUT" "Entries marked"
assert_eq "manifest empty" "$(node "$REPO/scripts/setup-manifest.mjs" --config "$T/home/.claude" show | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(Object.keys(JSON.parse(s).parts).join(",")))')" ""
done_env
new_env x mise npm realnode git claude
run --source "$REPO" install --all
run --source "$REPO" uninstall --all --yes --remove-tools
assert_has "mise unuse argv" "$(logged)" "mise unuse -g -y npm:@ersanyamarya/agentry-cli"
assert_has "mise unuse trail" "$(logged)" "mise unuse -g -y npm:@trailhq/trail-code"
assert_has "mise unuse context-mode" "$(logged)" "mise unuse -g -y npm:context-mode"
done_env
$FULL
run --source "$REPO" install --all
printf 'y\n' > "$T/ans"
ENVX="SETUP_TTY=$T/ans" run --source "$REPO" uninstall --all
assert_has "prompt answered yes removes tools" "$(logged)" "npm uninstall -g"
done_env
$FULL
run --source "$REPO" install --all
printf '\n' > "$T/ans"
ENVX="SETUP_TTY=$T/ans" run --source "$REPO" uninstall --all
assert_lacks "prompt default keeps tools" "$(logged)" "npm uninstall -g"
done_env

echo "uninstall: leftovers"
$FULL
run --source "$REPO" install --all
node -e 'const fs = require("fs"); const p = process.argv[1]; const o = JSON.parse(fs.readFileSync(p, "utf8")); o.extraKnownMarketplaces = { "context-mode": { source: { source: "directory", path: "/nonexistent/context-mode" } } }; o.enabledPlugins = {}; fs.writeFileSync(p, JSON.stringify(o));' "$T/home/.claude/settings.json"
run --source "$REPO" uninstall --all --yes --remove-tools
assert_eq "exit 0" "$RC" 0
assert_lacks "marketplace entry cleaned" "$(cat "$T/home/.claude/settings.json" 2>/dev/null)" "context-mode"
assert_eq "manifest and helpers folder gone" "$(find "$T/home/.claude" -path '*/agentry*' -o -path '*/helpers*' | grep -vc backups)" "0"
done_env
$FULL
run --source "$REPO" install --all
ENVX="FAKE_TRAIL_CODEX=1" run --source "$REPO" uninstall --all --yes --remove-tools
assert_eq "exit 0" "$RC" 0
assert_has "says it kept trail" "$OUT" "kept the trail CLI"
if [ -x "$T/bin/trail" ]; then pass "trail CLI kept"; else fail "trail CLI kept"; fi
if [ ! -x "$T/bin/agentry" ]; then pass "other CLIs removed"; else fail "other CLIs removed"; fi
done_env

echo "status"
$FULL
run --source "$REPO" install --all
run --source "$REPO" status
assert_eq "exit 0" "$RC" 0
assert_has "agentry installed" "$OUT" "agentry: installed"
assert_has "trail installed" "$OUT" "trail: installed"
assert_has "context-mode installed" "$OUT" "context-mode: installed"
assert_has "config installed" "$OUT" "config: installed"
run --source "$REPO" uninstall --only config --yes
run --source "$REPO" status
assert_has "config no longer installed" "$OUT" "config: missing"
rm -f "$T/home/.claude/helpers/trail-hooks.cjs"
run --source "$REPO" status
assert_has "trail partial when its files are gone" "$OUT" "trail: partial"
done_env

echo "menu: Uninstall, then Choose parts"
$FULL
run --source "$REPO" install --all
printf '4\n2\n4\n' > "$T/ans"
ENVX="SETUP_TTY=$T/ans" run --source "$REPO" --yes
assert_eq "exit 0" "$RC" 0
assert_lacks "config removed" "$(snap)" "trail-autobuild.sh"
assert_lacks "sync hook and helper removed" "$(snap)" "agentry-sync.sh"
assert_has "trail wiring remains" "$(snap)" "trail-hooks"
done_env

echo "copilot part"
new_env x npm realnode git claude
run --source "$REPO" install --only config
assert_has "skipped without copilot" "$OUT" "Copilot not found"
done_env
new_env x npm realnode git claude copilot
mkdir -p "$T/home/.copilot"
run --source "$REPO" install --only config
assert_eq "exit 0" "$RC" 0
assert_has "co-author setting added" "$(cat "$T/home/.copilot/settings.json")" '"includeCoAuthoredBy": false'
assert_has "context7 entry added" "$(cat "$T/home/.copilot/mcp-config.json")" "mcp.context7.com"
assert_eq "trail hook added" "$(cmp -s "$T/home/.copilot/hooks/trail-autobuild.json" "$REPO/global/copilot/hooks/trail-autobuild.json" && echo same)" same
assert_eq "context7 rule mirrored" "$(test -f "$T/home/.copilot/instructions/context7.instructions.md" && echo yes)" yes
run --source "$REPO" install --only config
assert_has "second run applied nothing" "$OUT" "already applied"
run --source "$REPO" status --only config
assert_has "status installed" "$OUT" "copilot: installed"
run --source "$REPO" uninstall --only config --yes
assert_eq "exit 0 on uninstall" "$RC" 0
assert_eq "rule removed" "$(test -f "$T/home/.copilot/instructions/context7.instructions.md" && echo yes || echo no)" no
assert_lacks "context7 entry removed" "$(cat "$T/home/.copilot/mcp-config.json" 2>/dev/null)" "mcp.context7.com"
assert_lacks "co-author setting removed" "$(cat "$T/home/.copilot/settings.json" 2>/dev/null)" "includeCoAuthoredBy"
assert_eq "settings.json and mcp-config.json setup created are removed" "$(ls -A "$T/home/.copilot")" ""
run --source "$REPO" status --only config
assert_has "status missing after uninstall" "$OUT" "copilot: missing"
done_env

echo "copilot: context-mode for Copilot"
new_env x npm realnode git claude copilot
mkdir -p "$T/home/.copilot"
run --source "$REPO" install --all
assert_eq "exit 0" "$RC" 0
assert_has "context-mode setup for copilot-cli ran" "$(logged)" "context-mode setup --yes --no-input --agents copilot-cli"
assert_has "recorded in manifest" "$(cat "$T/home/.claude/agentry/install-manifest.json")" '"copilot": true'
run --source "$REPO" status --only config
assert_has "status reports copilot-cli wired" "$OUT" "context-mode (copilot-cli): wired"
: > "$T/log"
run --source "$REPO" install --all
assert_has "second run: already wired" "$OUT" "already wired"
assert_lacks "second run: no second copilot-cli setup" "$(logged)" "context-mode setup"
run --source "$REPO" uninstall --only config --yes
assert_eq "copilot uninstall exit 0" "$RC" 0
assert_lacks "copilot uninstall leaves other agents alone" "$(logged)" "setup --remove"
assert_has "copilot uninstall explains" "$OUT" "Copilot wiring is kept"
run --source "$REPO" uninstall --only context-mode --yes
assert_eq "context-mode uninstall exit 0" "$RC" 0
assert_has "context-mode uninstall ran remove" "$(logged)" "setup --remove"
run --source "$REPO" status --only config
assert_has "status: not wired after remove" "$OUT" "context-mode (copilot-cli): not wired"
done_env
echo "copilot: context-mode for Copilot skipped"
new_env x npm realnode git claude copilot
mkdir -p "$T/home/.copilot"
run --source "$REPO" install --only config
assert_eq "no context-mode: exit 0" "$RC" 0
assert_has "skip reason names context-mode" "$OUT" "context-mode CLI not on PATH"
assert_lacks "nothing run" "$(logged)" "context-mode setup"
run --source "$REPO" status --only config
assert_has "status says skipped" "$OUT" "context-mode (copilot-cli): skipped"
done_env
new_env x npm realnode git claude
run --source "$REPO" install --all
assert_has "no copilot: skip reason" "$OUT" "Copilot not found (copilot CLI not on PATH)"
assert_lacks "no copilot-cli setup" "$(logged)" "setup --yes --no-input --agents copilot-cli"
done_env
echo "copilot: context-mode for Copilot dry run and failure"
new_env x npm realnode git claude copilot
mkdir -p "$T/home/.copilot"
run --source "$REPO" install --all
: > "$T/log"; rm -f "$T/bin/.cm-copilot-wired"
BEFORE="$(find "$T/home" | sort)"
run --source "$REPO" install --all --dry-run
assert_has "dry run prints the command" "$OUT" "context-mode setup --yes --no-input --agents copilot-cli"
assert_lacks "dry run runs no setup" "$(logged)" "setup"
assert_eq "dry run leaves HOME alone" "$(find "$T/home" | sort)" "$BEFORE"
ENVX="FAKE_CM_COPILOT_FAIL=1" run --source "$REPO" install --all
assert_eq "failing setup: exit 1" "$RC" 1
assert_has "names the step" "$OUT" "Wire context-mode for Copilot"
done_env

echo "copilot trusted folders"
new_env x npm realnode git claude copilot
mkdir -p "$T/home/.copilot"
printf '// managed automatically\n{\n  "host": "h"\n}\n' > "$T/home/.copilot/config.json"
run --source "$REPO" install --only config --yes --trust "$T/my repo"
assert_eq "exit 0" "$RC" 0
assert_has "folder with a space trusted" "$(cat "$T/home/.copilot/config.json")" "my repo"
assert_has "comment kept" "$(cat "$T/home/.copilot/config.json")" "// managed automatically"
run --source "$REPO" uninstall --only config --yes
assert_lacks "trust removed on uninstall" "$(cat "$T/home/.copilot/config.json")" "my repo"
assert_has "comment kept after uninstall" "$(cat "$T/home/.copilot/config.json")" "// managed automatically"
CFG_BEFORE="$(cat "$T/home/.copilot/config.json")"
run --source "$REPO" install --only config --yes
assert_eq "--yes without --trust adds nothing" "$(cat "$T/home/.copilot/config.json")" "$CFG_BEFORE"
run --source "$REPO" uninstall --only config --yes
printf '2\n4\n/tmp/typed one\n\n' > "$T/ans"
ENVX="SETUP_TTY=$T/ans" run --source "$REPO"
assert_has "menu answer adds typed folder" "$(cat "$T/home/.copilot/config.json")" "typed one"
run --source "$REPO" install --only config --yes --trust relative
assert_eq "relative --trust is a usage error" "$RC" 2
done_env

echo "opencode part"
new_env x npm realnode git claude
run --source "$REPO" install --only config
assert_has "skipped without OpenCode dir" "$OUT" "OpenCode not found"
done_env

new_env x npm realnode git claude
mkdir -p "$T/home/.config/opencode"
run --source "$REPO" install --only config
assert_eq "exit 0" "$RC" 0
OC="$T/home/.config/opencode/opencode.json"
assert_has "context7 entry added" "$(cat "$OC")" "mcp.context7.com"
assert_has "env reference" "$(cat "$OC")" "{env:CONTEXT7_API_KEY}"
assert_has "oauth key" "$(cat "$OC")" "oauth"
# shellcheck disable=SC2016 # a literal ${VAR} reference, not an expansion
assert_lacks "no Claude-style reference" "$(cat "$OC")" '${CONTEXT7_API_KEY}'
assert_has "restart hint" "$OUT" "opencode service restart"
run --source "$REPO" install --only config
assert_has "second install says already applied" "$OUT" "already applied"
run --source "$REPO" status --only config
assert_has "status installed" "$OUT" "opencode: installed"
run --source "$REPO" uninstall --only config --yes
assert_eq "uninstall exit 0" "$RC" 0
assert_eq "file setup created is removed" "$(test -f "$OC" && echo yes || echo no)" no
run --source "$REPO" status --only config
assert_has "status missing after uninstall" "$OUT" "opencode: missing"
done_env

echo "opencode: existing file restored byte for byte"
new_env x npm realnode git claude
mkdir -p "$T/home/.config/opencode"
OC="$T/home/.config/opencode/opencode.json"
printf '{\n  "theme": "x"\n}\n' > "$OC"
cp "$OC" "$T/oc.orig"
run --source "$REPO" install --only config
assert_has "entry added" "$(cat "$OC")" "mcp.context7.com"
run --source "$REPO" uninstall --only config --yes
assert_eq "restored byte for byte" "$(cmp -s "$OC" "$T/oc.orig" && echo same)" same
done_env

echo "opencode: second partial install keeps fileCreated"
new_env x npm realnode git claude
mkdir -p "$T/home/.config/opencode"
OC="$T/home/.config/opencode/opencode.json"
run --source "$REPO" install --only config
node -e 'const fs = require("fs"); const f = process.argv[1]; const j = JSON.parse(fs.readFileSync(f, "utf8")); delete j.mcp; fs.writeFileSync(f, JSON.stringify(j));' "$OC"
run --source "$REPO" install --only config
assert_has "second install re-adds" "$OUT" "recorded opencode"
assert_has "fileCreated still true" "$(cat "$T/home/.claude/agentry/install-manifest.json")" '"fileCreated": true'
run --source "$REPO" uninstall --only config --yes
assert_eq "file removed after install, install, uninstall" "$(test -f "$OC" && echo yes || echo no)" no
done_env

echo "opencode: JSONC comment kept"
new_env x npm realnode git claude
mkdir -p "$T/home/.config/opencode"
printf '// my config\n{\n  "theme": "x"\n}\n' > "$T/home/.config/opencode/opencode.jsonc"
run --source "$REPO" install --only config
assert_has "comment kept" "$(cat "$T/home/.config/opencode/opencode.jsonc")" "// my config"
assert_has "entry in jsonc" "$(cat "$T/home/.config/opencode/opencode.jsonc")" "mcp.context7.com"
run --source "$REPO" uninstall --only config --yes
assert_has "comment kept after uninstall" "$(cat "$T/home/.config/opencode/opencode.jsonc")" "// my config"
done_env

echo "opencode: --all lists the part"
new_env x npm realnode git claude
run --source "$REPO" install --all --dry-run
assert_has "plan lists OpenCode" "$OUT" "Apply OpenCode config"
done_env

echo "config: only Copilot present"
new_env x npm realnode git claude copilot
mkdir -p "$T/home/.copilot"
run --source "$REPO" install --only config --yes
assert_eq "exit 0" "$RC" 0
assert_has "Copilot entry added" "$(cat "$T/home/.copilot/mcp-config.json")" "mcp.context7.com"
assert_eq "no OpenCode dir created" "$(test -e "$T/home/.config/opencode" && echo yes || echo no)" no
assert_has "OpenCode step skipped" "$OUT" "OpenCode not found"
run --source "$REPO" status --only config
assert_has "status: config" "$OUT" "config: installed"
assert_has "status: copilot under config" "$OUT" "copilot: installed"
assert_has "status: copilot context-mode line" "$OUT" "context-mode (copilot-cli)"
assert_has "status: opencode under config" "$OUT" "opencode: missing"
done_env

echo "config: only OpenCode present"
new_env x npm realnode git claude
mkdir -p "$T/home/.config/opencode"
run --source "$REPO" install --only config --yes
assert_eq "exit 0" "$RC" 0
assert_has "OpenCode entry added" "$(cat "$T/home/.config/opencode/opencode.json")" "mcp.context7.com"
assert_has "Copilot step skipped" "$OUT" "Copilot not found"
assert_eq "no Copilot dir created" "$(test -e "$T/home/.copilot" && echo yes || echo no)" no
run --source "$REPO" status --only config
assert_has "status: opencode installed" "$OUT" "opencode: installed"
done_env

echo "config: Copilot and OpenCode both present"
new_env x npm realnode git claude copilot
mkdir -p "$T/home/.copilot" "$T/home/.config/opencode"
run --source "$REPO" install --only config --yes
assert_eq "exit 0" "$RC" 0
assert_has "Copilot entry added" "$(cat "$T/home/.copilot/mcp-config.json")" "mcp.context7.com"
assert_has "OpenCode entry added" "$(cat "$T/home/.config/opencode/opencode.json")" "mcp.context7.com"
run --source "$REPO" status
assert_has "status lists copilot" "$OUT" "copilot: installed"
assert_has "status lists opencode" "$OUT" "opencode: installed"
done_env

echo "alias: --only copilot and --only opencode"
new_env x npm realnode git claude copilot
mkdir -p "$T/home/.copilot"
run --source "$REPO" install --only copilot --dry-run
assert_eq "alias exit 0" "$RC" 0
assert_has "alias notice" "$OUT" "'copilot' is now part of config"
assert_has "alias runs config" "$OUT" "Apply config"
run --source "$REPO" install --only opencode --dry-run
assert_has "opencode alias notice" "$OUT" "'opencode' is now part of config"
run --source "$REPO" install --only config --dry-run
assert_lacks "no notice for config" "$OUT" "is now part of config"
run --help
assert_lacks "help drops copilot part" "$OUT" "  copilot        "
assert_lacks "help drops opencode part" "$OUT" "  opencode       "
assert_has "help: trust goes with config" "$OUT" "config part: add this folder"
done_env

echo "config: --trust"
new_env x npm realnode git claude copilot
mkdir -p "$T/home/.copilot"
printf '{\n  "host": "h"\n}\n' > "$T/home/.copilot/config.json"
run --source "$REPO" install --only config --yes --trust "$T/repo-a"
assert_has "trusted with config" "$(cat "$T/home/.copilot/config.json")" "repo-a"
done_env

# old_install: what a 0.8 setup left behind, config, copilot and opencode applied (from the 0.8 sources, old_root) and
# recorded as three manifest parts
old_install() {
  local p flag
  old_root
  mkdir -p "$T/home/.copilot" "$T/home/.config/opencode"
  for p in config copilot opencode; do
    flag="--$p"; [ "$p" != config ] || flag=""
    # shellcheck disable=SC2086
    env -i HOME="$T/home" CLAUDE_CONFIG_DIR="$T/home/.claude" PATH="$T/bin:/usr/bin:/bin" node "$OLD/scripts/apply-global.mjs" $flag --write --report "$T/report.json" >/dev/null || fail "0.8 apply $p"
    env -i HOME="$T/home" PATH="$T/bin:/usr/bin:/bin" node "$REPO/scripts/setup-manifest.mjs" --config "$T/home/.claude" record "$p" "$T/report.json" || fail "0.8 record $p"
  done
  old_manifest
  assert_eq "0.8 manifest has three parts" "$(node -p 'Object.keys(require(process.argv[1]).parts).sort().join(" ")' "$MF")" "config copilot opencode"
}
# json_edit <file> <js on o>: edits a JSON file in place
json_edit() { node -e 'const fs = require("fs"); const f = process.argv[1]; const o = JSON.parse(fs.readFileSync(f, "utf8")); '"$2"'; fs.writeFileSync(f, JSON.stringify(o, null, 2));' "$1"; }
exists() { test -e "$1" && echo yes || echo no; }
mf_path() { MF="$T/home/.claude/agentry/install-manifest.json"; }
# old_root: $OLD, the sources as 0.8 and 0.9 shipped them. global/ had no agentry-sync hook or helper (added after
# 0.9.0); rules/ and the other global files are unchanged since. The scripts are today's, so old_manifest drops what
# only today's scripts record (the Copilot files setup created, and the MCP values, both added in 1.0).
old_root() {
  OLD="$T/old"
  [ -d "$OLD" ] && return 0
  mkdir -p "$OLD" && cp -R "$REPO/scripts" "$REPO/global" "$REPO/rules" "$OLD/"
  rm -f "$OLD/global/helpers/agentry-sync.sh"
  json_edit "$OLD/global/settings.fragment.json" 'o.hooks.SessionStart = o.hooks.SessionStart.filter((e) => !e.hooks.some((h) => h.command.includes("agentry-sync")))'
}
old_manifest() { json_edit "$MF" 'if (o.parts.copilot) delete o.parts.copilot.created; for (const p of Object.values(o.parts)) delete p.mcpValues'; }
# old_values: $OLD ships other values than today for what setup writes: the autobuild hook command, statusLine and
# the context7 entry of global/mcp.json and global/copilot/mcp-config.json
old_values() {
  json_edit "$OLD/global/settings.fragment.json" 'o.hooks.SessionStart[0].hooks[0].command += " --old"; o.statusLine.command = "node old-status.cjs"'
  json_edit "$OLD/global/mcp.json" 'o.mcpServers.context7.url = "https://old.invalid/mcp"'
  json_edit "$OLD/global/copilot/mcp-config.json" 'o.mcpServers.context7.url = "https://old.invalid/mcp"'
}
tree() { node "$HERE/lib/tree-check.mjs" "$@"; }
# names <dir>: the file names in it, .bak-* copies left out, each followed by a space
names() { local f out=""; for f in "$1"/*; do case "$f" in *.bak-*) ;; *) [ ! -e "$f" ] || out="$out${f##*/} " ;; esac; done; printf '%s' "$out"; }
# tree_sums <dir>: every file with its checksum, to prove a run changed nothing at all
tree_sums() { (cd "$1" && find . -type f | LC_ALL=C sort | while IFS= read -r f; do printf '%s %s\n' "$(cksum < "$f" | tr -d ' ')" "$f"; done); }

for how in "--only config" "--all"; do
  echo "uninstall: 0.8 manifest with config, copilot and opencode parts ($how)"
  new_env x npm realnode git claude
  mf_path
  old_install
  # shellcheck disable=SC2086
  run --source "$REPO" uninstall $how --yes
  assert_eq "exit 0" "$RC" 0
  assert_has "Copilot removal ran" "$OUT" "mcp-config.json: remove MCP server context7"
  assert_has "OpenCode removal ran" "$OUT" "opencode.json: remove MCP server context7"
  assert_lacks "Claude config removed" "$(snap)" "trail-autobuild.sh"
  assert_lacks "Copilot entry removed" "$(cat "$T/home/.copilot/mcp-config.json" 2>/dev/null)" "mcp.context7.com"
  assert_eq "Copilot rule removed" "$(exists "$T/home/.copilot/instructions/context7.instructions.md")" no
  assert_eq "OpenCode file setup created is removed" "$(exists "$T/home/.config/opencode/opencode.json")" no
  assert_eq "manifest forgotten" "$(exists "$MF")" no
  # shellcheck disable=SC2086 # $how is a word list on purpose
  run --source "$REPO" uninstall $how --yes
  assert_eq "second uninstall exit 0" "$RC" 0
  assert_has "second uninstall: nothing recorded" "$OUT" "nothing recorded by setup"
  done_env
done

echo "uninstall: 0.8 manifest, user-edited Copilot and OpenCode entries survive"
new_env x npm realnode git claude
mf_path
old_install
json_edit "$T/home/.copilot/mcp-config.json" 'o.mcpServers.context7.url = "https://mine.invalid"'
json_edit "$T/home/.config/opencode/opencode.json" 'o.mcp.servers.context7.url = "https://mine.invalid"; o.instructions.push("~/notes/mine.md")'
run --source "$REPO" uninstall --only config --yes
assert_eq "exit 0" "$RC" 0
assert_has "reports the kept entry" "$OUT" "kept: MCP server context7 changed since install"
assert_has "edited Copilot entry kept" "$(cat "$T/home/.copilot/mcp-config.json")" "mine.invalid"
assert_has "edited OpenCode entry kept" "$(cat "$T/home/.config/opencode/opencode.json")" "mine.invalid"
# shellcheck disable=SC2088 # the config stores a literal ~ path
assert_has "user instructions entry kept" "$(cat "$T/home/.config/opencode/opencode.json")" "~/notes/mine.md"
# shellcheck disable=SC2088 # the config stores a literal ~ path
assert_lacks "setup's instructions entries removed" "$(cat "$T/home/.config/opencode/opencode.json")" "~/.claude/rules/"
assert_eq "Copilot rule removed" "$(exists "$T/home/.copilot/instructions/context7.instructions.md")" no
assert_eq "manifest forgotten" "$(exists "$MF")" no
done_env

echo "uninstall: --only copilot alias over a 0.8 manifest"
new_env x npm realnode git claude
mf_path
old_install
echo '{"copilot":true}' > "$T/cm.json"
env -i HOME="$T/home" PATH="$T/bin:/usr/bin:/bin" node "$REPO/scripts/setup-manifest.mjs" --config "$T/home/.claude" record context-mode "$T/cm.json" || fail "record context-mode"
run --source "$REPO" uninstall --only copilot --yes
assert_eq "exit 0" "$RC" 0
assert_has "alias notice" "$OUT" "'copilot' is now part of config"
assert_lacks "Copilot entry removed" "$(cat "$T/home/.copilot/mcp-config.json" 2>/dev/null)" "mcp.context7.com"
assert_eq "OpenCode removed too" "$(exists "$T/home/.config/opencode/opencode.json")" no
assert_has "context-mode Copilot wiring kept, with a note" "$OUT" "Copilot wiring is kept"
assert_eq "only context-mode left in the manifest" "$(node -p 'Object.keys(require(process.argv[1]).parts).join(" ")' "$MF")" "context-mode"
done_env

echo "uninstall: 0.8 manifest, agent folders already deleted"
new_env x npm realnode git claude
mf_path
old_install
rm -rf "$T/home/.copilot" "$T/home/.config/opencode"
run --source "$REPO" uninstall --only config --yes
assert_eq "exit 0" "$RC" 0
assert_has "Copilot not found" "$OUT" "Copilot not found"
assert_has "OpenCode not found" "$OUT" "OpenCode not found"
assert_eq "Copilot folder not recreated" "$(exists "$T/home/.copilot")" no
assert_eq "OpenCode folder not recreated" "$(exists "$T/home/.config/opencode")" no
assert_eq "manifest forgotten" "$(exists "$MF")" no
done_env

echo "uninstall --all: context-mode removes its Copilot wiring, so no note"
new_env x npm realnode git claude copilot
mf_path
mkdir -p "$T/home/.copilot"
run --source "$REPO" install --all
run --source "$REPO" uninstall --all --yes
assert_eq "exit 0" "$RC" 0
assert_lacks "no keep note" "$OUT" "Copilot wiring is kept"
assert_has "context-mode remove ran" "$(logged)" "setup --remove"
assert_eq "manifest left only tool records" "$(node -p 'Object.keys(require(process.argv[1]).parts).sort().join(" ")' "$MF")" "agentry context-mode trail"
done_env

# ---------- upgrade: today's install over a 0.8 or 0.9 one, then uninstall ----------
# seed_user: hand-made content in every agent folder before any install. $T/expect is what uninstall must leave.
seed_user() {
  local h="$T/home"
  mkdir -p "$h/.claude/rules" "$h/.copilot/instructions" "$h/.config/opencode"
  printf '{"myKey":"x","hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"mine-start"}]}],"Stop":[{"hooks":[{"type":"command","command":"mine"}]}]}}\n' > "$h/.claude/settings.json"
  printf '{"mcpServers":{"mine":{"command":"mine"}}}\n' > "$h/.claude/.claude.json"
  printf '# my rule\n' > "$h/.claude/rules/mine.md"
  printf '{"theme":"dark"}\n' > "$h/.copilot/settings.json"
  printf 'mine\n' > "$h/.copilot/instructions/mine.instructions.md"
  printf '// my config\n{\n  "theme": "x",\n  "instructions": ["~/notes/mine.md"]\n}\n' > "$h/.config/opencode/opencode.jsonc"
  rm -rf "$T/expect"; cp -R "$h" "$T/expect"
}
# user_edits: after the old install the user changes entries setup wrote. $T/expect gets the edits uninstall must keep.
user_edits() {
  local h="$T/home" e="$T/expect" oc=".config/opencode/opencode.jsonc"
  json_edit "$h/.claude/settings.json" 'o.statusLine = { type: "command", command: "my-status" }'
  json_edit "$e/.claude/settings.json" 'o.statusLine = { type: "command", command: "my-status" }'
  printf 'my claude notes\n' >> "$h/.claude/rules/trail.md" # setup's own copy: replaced on upgrade, the edit goes to a .bak
  json_edit "$h/.copilot/mcp-config.json" 'o.mcpServers.context7.url = "https://mine.invalid"'
  printf 'my copilot notes\n' >> "$h/.copilot/instructions/trail.instructions.md"
  cp "$h/.copilot/mcp-config.json" "$e/.copilot/"
  cp "$h/.copilot/instructions/trail.instructions.md" "$e/.copilot/instructions/"
  sed 's|"~/notes/mine.md"|"~/notes/mine.md", "~/notes/two.md"|' "$h/$oc" > "$T/oc.tmp" && mv "$T/oc.tmp" "$h/$oc"
  sed 's|"~/notes/mine.md"|"~/notes/mine.md", "~/notes/two.md"|' "$e/$oc" > "$T/oc.tmp" && mv "$T/oc.tmp" "$e/$oc"
}
# upgrade_checks <label>: install --all --yes over the old install in $T/home, twice, then uninstall --all --yes, twice
upgrade_checks() {
  local l="$1" before S
  rm -rf "$T/pre"; cp -R "$T/home" "$T/pre"
  run --source "$REPO" install --all --yes
  assert_eq "$l: upgrade exit 0" "$RC" 0
  assert_eq "$l: one config part plus the per-agent parts, nothing stale" "$(node -p 'Object.keys(require(process.argv[1]).parts).sort().join(" ")' "$MF")" "agentry config context-mode copilot i-have-adhd opencode trail"
  assert_eq "$l: no duplicate manifest, hook, instructions or MCP entries" "$(tree dups "$T/home")" ""
  assert_eq "$l: MCP values recorded for the entries nobody edited (Copilot's was edited)" "$(node -p 'const p = require(process.argv[1]).parts; ["config", "copilot", "opencode"].map((k) => k + ":" + (p[k].mcpValues ?? []).length).join(" ")' "$MF")" "config:1 copilot:0 opencode:1"
  assert_eq "$l: a backup of every changed file" "$(tree backed-up "$T/pre" "$T/home")" ""
  S="$(cat "$T/home/.claude/settings.json")"
  assert_has "$l: new sync hook added" "$S" "agentry-sync.sh"
  assert_has "$l: user hook kept" "$S" "mine-start"
  assert_has "$l: user-edited statusLine kept" "$S" "my-status"
  assert_eq "$l: Claude rules: setup's two plus the user's" "$(names "$T/home/.claude/rules")" "context7.md mine.md trail.md "
  assert_has "$l: edited Claude rule saved in its .bak" "$(cat "$T/home/.claude/rules/"trail.md.bak-*)" "my claude notes"
  assert_has "$l: user-edited Copilot MCP entry kept" "$(cat "$T/home/.copilot/mcp-config.json")" "mine.invalid"
  assert_has "$l: user-edited Copilot instructions kept" "$(cat "$T/home/.copilot/instructions/trail.instructions.md")" "my copilot notes"
  assert_eq "$l: Copilot instructions: setup's two plus the user's" "$(names "$T/home/.copilot/instructions")" "context7.instructions.md mine.instructions.md trail.instructions.md "
  S="$(cat "$T/home/.config/opencode/opencode.jsonc")"
  assert_has "$l: OpenCode comment kept" "$S" "// my config"
  assert_has "$l: OpenCode user entries kept" "$S" '"~/notes/two.md"'
  assert_eq "$l: no OpenCode file next to the jsonc" "$(exists "$T/home/.config/opencode/opencode.json")" no
  before="$(tree_sums "$T/home")"
  run --source "$REPO" install --all --yes
  assert_eq "$l: second upgrade exit 0" "$RC" 0
  assert_eq "$l: second upgrade applies nothing for Claude, Copilot or OpenCode" "$(printf '%s\n' "$OUT" | grep -c 'already applied')" 3
  assert_eq "$l: second upgrade changes no file" "$(tree_sums "$T/home")" "$before"
  run --source "$REPO" uninstall --all --yes
  assert_eq "$l: uninstall exit 0" "$RC" 0
  assert_eq "$l: uninstall leaves only user content (backups aside)" "$(tree same "$T/expect" "$T/home")" ""
  assert_eq "$l: manifest keeps only the kept tools" "$(node -p 'Object.entries(require(process.argv[1]).parts).map(([p, e]) => p + ":" + Object.keys(e)).sort().join(" ")' "$MF")" "agentry:tools context-mode:tools trail:tools"
  before="$(tree_sums "$T/home")"
  run --source "$REPO" uninstall --all --yes
  assert_eq "$l: second uninstall exit 0" "$RC" 0
  assert_eq "$l: second uninstall changes no file" "$(tree_sums "$T/home")" "$before"
}

echo "i-have-adhd part"
new_env x npm realnode git claude copilot opencode
mkdir -p "$T/home/.copilot" "$T/home/.config/opencode"
run --source "$REPO" install --only i-have-adhd
assert_eq "exit 0" "$RC" 0
assert_has "claude marketplace added" "$(logged)" "claude plugin marketplace add ayghri/i-have-adhd"
assert_has "claude plugin installed" "$(logged)" "claude plugin install i-have-adhd@i-have-adhd"
assert_has "copilot plugin installed" "$(logged)" "copilot plugin install i-have-adhd@i-have-adhd"
assert_has "opencode plugin added" "$(logged)" "opencode plugin add github:ayghri/i-have-adhd"
assert_eq "claude always-on flag" "$(test -f "$T/home/.claude/.i-have-adhd-always" && echo yes)" yes
assert_eq "copilot always-on flag" "$(test -f "$T/home/.copilot/.i-have-adhd-always" && echo yes)" yes
assert_eq "opencode always-on flag" "$(test -f "$T/home/.config/opencode/.i-have-adhd-always" && echo yes)" yes
assert_eq "manifest records the three agents" "$(node -p 'require(process.argv[1]).parts["i-have-adhd"].agents.join(" ")' "$T/home/.claude/agentry/install-manifest.json")" "claude copilot opencode"
run --source "$REPO" status --only i-have-adhd
assert_has "status installed" "$OUT" "i-have-adhd: installed"
: > "$T/log"
run --source "$REPO" install --only i-have-adhd
assert_eq "second run exit 0" "$RC" 0
assert_has "second run says already installed" "$OUT" "plugin already installed"
assert_lacks "second run installs nothing" "$(logged)" "plugin install"
run --source "$REPO" uninstall --only i-have-adhd --yes
assert_eq "uninstall exit 0" "$RC" 0
assert_has "claude plugin removed" "$(logged)" "claude plugin uninstall i-have-adhd"
assert_has "opencode plugin removed" "$(logged)" "opencode plugin remove github:ayghri/i-have-adhd"
assert_eq "claude flag removed" "$(test -f "$T/home/.claude/.i-have-adhd-always" && echo yes)" ""
assert_eq "manifest forgets the part" "$(node -p 'Object.keys(require(process.argv[1]).parts).join(" ")' "$T/home/.claude/agentry/install-manifest.json")" ""
done_env
echo "i-have-adhd part: no agent found"
new_env x npm realnode git
run --source "$REPO" install --only i-have-adhd
assert_eq "exit 0" "$RC" 0
assert_has "skip reason" "$OUT" "none of claude, copilot or opencode found"
done_env
echo "i-have-adhd part: an install setup did not make is left alone"
new_env x npm realnode git claude
: > "$T/bin/.plugin-claude"
run --source "$REPO" install --only i-have-adhd
assert_has "reports already installed" "$OUT" "claude: plugin already installed"
run --source "$REPO" uninstall --only i-have-adhd --yes
assert_lacks "does not uninstall it" "$(logged)" "plugin uninstall"
done_env

echo "upgrade: 0.8 install (three parts, no tools recorded) to today's"
new_env x npm realnode git claude copilot
mf_path
seed_user
old_install
user_edits
upgrade_checks "0.8"
done_env

echo "upgrade: 0.9 install --all to today's"
new_env x npm realnode git claude copilot
mf_path
seed_user
old_root
run --source "$OLD" install --all --yes
assert_eq "0.9 install exit 0" "$RC" 0
assert_lacks "0.9 had no sync hook" "$(cat "$T/home/.claude/settings.json")" "agentry-sync"
old_manifest
user_edits
upgrade_checks "0.9"
done_env

echo "upgrade: a rule that changed between versions"
new_env x npm realnode git claude copilot
mf_path
mkdir -p "$T/home/.copilot"
old_root
printf '\nold wording\n' >> "$OLD/rules/context7.md"
run --source "$OLD" install --only config --yes
run --source "$REPO" install --only config --yes
assert_eq "exit 0" "$RC" 0
assert_lacks "Claude rule updated" "$(cat "$T/home/.claude/rules/context7.md")" "old wording"
assert_lacks "unedited Copilot copy updated too" "$(cat "$T/home/.copilot/instructions/context7.instructions.md")" "old wording"
run --source "$REPO" status --only config
assert_has "status: config installed, not changed" "$OUT" "config: installed"
assert_has "status: copilot installed, not changed" "$OUT" "copilot: installed"
run --source "$REPO" uninstall --only config --yes
assert_eq "updated rules removed" "$(names "$T/home/.claude/rules")$(names "$T/home/.copilot/instructions")" ""
assert_eq "Copilot files setup created are gone" "$(exists "$T/home/.copilot/settings.json") $(exists "$T/home/.copilot/mcp-config.json")" "no no"
done_env

# hook_count <settings.json> <text>: how many hook commands contain the text
hook_count() { node -e 'const s = require(process.argv[1]); console.log(Object.values(s.hooks ?? {}).flat().flatMap((e) => e.hooks).filter((h) => h.command.includes(process.argv[2])).length)' "$1" "$2"; }

echo "upgrade: values setup wrote that changed between versions are replaced, once"
new_env x npm realnode git claude copilot
mf_path
mkdir -p "$T/home/.copilot" "$T/home/.config/opencode"
old_root
old_values
run --source "$OLD" install --only config --yes
assert_eq "old install exit 0" "$RC" 0
rm -rf "$T/pre"; cp -R "$T/home" "$T/pre"
run --source "$REPO" install --only config --yes
assert_eq "upgrade exit 0" "$RC" 0
S="$T/home/.claude/settings.json"
assert_eq "one autobuild hook, today's" "$(hook_count "$S" trail-autobuild) $(hook_count "$S" " --old")" "1 0"
assert_lacks "statusLine moved to today's" "$(cat "$S")" "old-status"
assert_lacks "Claude MCP moved to today's" "$(cat "$T/home/.claude/.claude.json")" "old.invalid"
assert_lacks "Copilot MCP moved to today's" "$(cat "$T/home/.copilot/mcp-config.json")" "old.invalid"
assert_lacks "OpenCode MCP moved to today's" "$(cat "$T/home/.config/opencode/opencode.json")" "old.invalid"
assert_eq "no duplicate entries" "$(tree dups "$T/home")" ""
assert_eq "a backup of every changed file" "$(tree backed-up "$T/pre" "$T/home")" ""
assert_lacks "the replaced hook is not recorded any more" "$(cat "$MF")" "--old"
before="$(tree_sums "$T/home")"
run --source "$REPO" install --only config --yes
assert_eq "second run applies nothing" "$(printf '%s\n' "$OUT" | grep -c 'already applied')" 3
assert_eq "second run changes no file" "$(tree_sums "$T/home")" "$before"
run --source "$REPO" status --only config
assert_has "status: config installed" "$OUT" "config: installed"
assert_lacks "status: nothing changed since install" "$OUT" "changed since install"
run --source "$REPO" uninstall --only config --yes
assert_eq "uninstall exit 0" "$RC" 0
assert_lacks "uninstall keeps nothing" "$OUT" "kept:"
assert_eq "Claude files gone" "$(exists "$S") $(exists "$T/home/.claude/.claude.json")" "no no"
assert_eq "OpenCode file gone" "$(exists "$T/home/.config/opencode/opencode.json")" no
done_env

echo "upgrade: changed values over a 0.9 manifest (no MCP values recorded)"
new_env x npm realnode git claude copilot
mf_path
mkdir -p "$T/home/.copilot" "$T/home/.config/opencode"
old_root
old_values
run --source "$OLD" install --only config --yes
old_manifest
run --source "$REPO" install --only config --yes
assert_eq "upgrade exit 0" "$RC" 0
S="$T/home/.claude/settings.json"
assert_eq "hooks were recorded: one autobuild hook, today's" "$(hook_count "$S" trail-autobuild) $(hook_count "$S" " --old")" "1 0"
assert_lacks "settings values were recorded: statusLine moved" "$(cat "$S")" "old-status"
assert_has "no MCP value recorded: Claude entry left as is" "$(cat "$T/home/.claude/.claude.json")" "old.invalid"
assert_has "no MCP value recorded: Copilot entry left as is" "$(cat "$T/home/.copilot/mcp-config.json")" "old.invalid"
assert_has "no MCP value recorded: OpenCode entry left as is" "$(cat "$T/home/.config/opencode/opencode.json")" "old.invalid"
assert_has "reported as before" "$OUT" "MCP server context7 differs from global/mcp.json; left as is"
done_env

echo "env part (macOS only, opt-in)"
if command -v zsh >/dev/null 2>&1; then
  new_env x npm realnode git launchctl
  # shellcheck disable=SC2016 # $PATH is written to the file literally
  printf 'export CONTEXT7_API_KEY=abc123\nexport PATH=/x:$PATH\nexport HINDSIGHT_MCP_HARNESS=opencode\n' > "$T/home/.zshenv"
  MF="$T/home/.claude/agentry/install-manifest.json"
  ENVX="SETUP_OS=Linux" run --source "$REPO" install --only env
  assert_eq "not macOS: exit 0" "$RC" 0
  assert_has "not macOS: skipped" "$OUT" "macOS only"
  assert_lacks "not macOS: no LaunchAgent" "$(logged)" "launchctl bootstrap"
  ENVX="SETUP_OS=Darwin" run --source "$REPO" install --all --dry-run
  assert_lacks "--all never installs env" "$(logged)" "launchctl"
  ENVX="SETUP_OS=Darwin" run --source "$REPO" install --only env
  assert_eq "exit 0" "$RC" 0
  assert_eq "script installed and executable" "$(test -x "$T/home/.local/bin/zshenv-to-launchd" && echo yes)" yes
  assert_has "plist points at this HOME" "$(cat "$T/home/Library/LaunchAgents/com.agentry-labs.zshenv-env.plist")" "$T/home/.local/bin/zshenv-to-launchd"
  assert_has "agent bootstrapped" "$(logged)" "launchctl bootstrap gui/"
  assert_eq "CONTEXT7_API_KEY reached launchd" "$(cat "$T/bin/.launchd-env/CONTEXT7_API_KEY")" abc123
  assert_eq "HINDSIGHT_MCP_HARNESS reached launchd" "$(cat "$T/bin/.launchd-env/HINDSIGHT_MCP_HARNESS")" opencode
  assert_eq "PATH is not copied" "$(test -e "$T/bin/.launchd-env/PATH" && echo yes)" ""
  assert_eq "manifest records the label and two files" "$(node -p 'const e = require(process.argv[1]).parts.env; e.label + " " + e.files.length' "$MF")" "com.agentry-labs.zshenv-env 2"
  assert_has "verify checks launchd" "$OUT" "launchd has CONTEXT7_API_KEY"
  ENVX="SETUP_OS=Darwin" run --source "$REPO" status --only env
  assert_has "status installed" "$OUT" "env: installed"
  : > "$T/log"
  ENVX="SETUP_OS=Darwin" run --source "$REPO" install --only env
  assert_has "second run says already installed" "$OUT" "already installed"
  assert_lacks "second run loads nothing" "$(logged)" "launchctl bootstrap"
  ENVX="SETUP_OS=Darwin" run --source "$REPO" uninstall --only env --yes
  assert_eq "uninstall exit 0" "$RC" 0
  assert_has "agent unloaded" "$(logged)" "launchctl bootout gui/"
  assert_eq "script removed" "$(test -e "$T/home/.local/bin/zshenv-to-launchd" && echo yes)" ""
  assert_eq "plist removed" "$(test -e "$T/home/Library/LaunchAgents/com.agentry-labs.zshenv-env.plist" && echo yes)" ""
  assert_eq "variables unset again" "$(test -e "$T/bin/.launchd-env/CONTEXT7_API_KEY" && echo yes)" ""
  assert_eq "manifest forgets the part" "$(node -p 'Object.keys(require(process.argv[1]).parts).join(" ")' "$MF" 2>/dev/null || true)" ""
  done_env

  echo "env part: a script setup did not write is left alone"
  new_env x npm realnode git launchctl
  printf 'export CONTEXT7_API_KEY=abc123\n' > "$T/home/.zshenv"
  mkdir -p "$T/home/.local/bin"
  printf '#!/bin/sh\necho mine\n' > "$T/home/.local/bin/zshenv-to-launchd"; chmod +x "$T/home/.local/bin/zshenv-to-launchd"
  ENVX="SETUP_OS=Darwin" run --source "$REPO" install --only env
  assert_eq "exit 0" "$RC" 0
  assert_has "says it was left alone" "$OUT" "differs: left alone"
  assert_eq "the user's script is untouched" "$(cat "$T/home/.local/bin/zshenv-to-launchd")" "$(printf '#!/bin/sh\necho mine')"
  assert_lacks "nothing loaded" "$(logged)" "launchctl bootstrap"
  done_env

  echo "env part: no exports in ~/.zshenv"
  new_env x npm realnode git launchctl
  ENVX="SETUP_OS=Darwin" run --source "$REPO" install --only env
  assert_has "skipped with a reason" "$OUT" "no export lines in ~/.zshenv"
  done_env
else
  echo "  skip env part: zsh is not installed"
fi

echo "---"
echo "$PASS passed, $FAILN failed"
[ "$FAILN" -eq 0 ]
