#!/bin/bash
# Tests global/helpers/agentry-sync.sh with a fake `agentry` that only records its arguments.
# Run: sh scripts/test/agentry-sync.test.sh   (also under /bin/bash 3.2)
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/../../global/helpers/agentry-sync.sh"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/home" "$T/empty"
printf '#!/bin/sh\necho "$*" >> "%s/calls.log"\nexit 1\n' "$T" > "$T/bin/agentry"
chmod +x "$T/bin/agentry"
export HOME="$T/home" CLAUDE_CONFIG_DIR="$T/home/.claude"
LOCK="$CLAUDE_CONFIG_DIR/agentry/sync.lock"
fail=0
ok() { echo "  ok   $1"; }
bad() { echo "  FAIL $1"; fail=$((fail + 1)); }
check() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (got '$2', want '$3')"; fi; }
calls() { [ -s "$T/calls.log" ] && wc -l < "$T/calls.log" | tr -d ' ' || echo 0; }
waitfor() { i=0; while [ $i -lt 30 ] && ! eval "$1"; do sleep 0.1; i=$((i + 1)); done; }

echo "agentry not on PATH"
PATH="$T/empty:/usr/bin:/bin" sh "$SCRIPT" < /dev/null; check "exits 0" "$?" 0
check "no lock left" "$([ -d "$LOCK" ] && echo yes || echo no)" no

echo "agentry on PATH"
PATH="$T/bin:/usr/bin:/bin" sh "$SCRIPT" < /dev/null; check "exits 0" "$?" 0
# shellcheck disable=SC2016
waitfor '[ -s "$T/calls.log" ] && [ ! -d "$LOCK" ]'
check "ran agentry sync --quiet once" "$(cat "$T/calls.log")" "sync --quiet"
check "lock released after the run, even when agentry fails" "$([ -d "$LOCK" ] && echo yes || echo no)" no

echo "lock held"
: > "$T/calls.log"; mkdir -p "$LOCK"
PATH="$T/bin:/usr/bin:/bin" sh "$SCRIPT" < /dev/null; check "exits 0" "$?" 0
sleep 0.3
check "agentry not run" "$(calls)" 0
check "lock kept" "$([ -d "$LOCK" ] && echo yes || echo no)" yes

echo "stale lock"
touch -t 200001010000 "$LOCK"
PATH="$T/bin:/usr/bin:/bin" sh "$SCRIPT" < /dev/null; check "exits 0" "$?" 0
# shellcheck disable=SC2016
waitfor '[ -s "$T/calls.log" ] && [ ! -d "$LOCK" ]'
check "stale lock replaced, agentry ran" "$(calls)" 1

echo "config folder not writable"
if [ "$(id -u)" = 0 ]; then
  echo "  skip root can write to any folder"
else
  rm -rf "$T/home/.claude"; mkdir -p "$T/home/.claude"; chmod 500 "$T/home/.claude"
  : > "$T/calls.log"
  PATH="$T/bin:/usr/bin:/bin" sh "$SCRIPT" < /dev/null; check "exits 0" "$?" 0
  sleep 0.3 # a wrongly started background run needs time to reach calls.log
  chmod 700 "$T/home/.claude"
  check "agentry not run" "$(calls)" 0
fi

if [ "$fail" -eq 0 ]; then echo "all passed"; else echo "$fail failed"; exit 1; fi
