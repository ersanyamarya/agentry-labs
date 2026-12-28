#!/bin/sh
# Opens `agentry tui` on the throwaway home of the README screenshots, for stack-capture (capture.yaml). Run from the repository root.
set -eu
# A short fixed path, because the TUI shows it. It is rebuilt every time.
demo=/tmp/agentry-capture-demo
rm -rf "$demo"
mkdir -p "$demo"
# git may tidy the new catalog repository in the background while agentry clones it, which breaks the clone.
export GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0=gc.auto GIT_CONFIG_VALUE_0=0 GIT_CONFIG_KEY_1=maintenance.auto GIT_CONFIG_VALUE_1=false
# No pipe here: it would hide a failure, and an empty path would open the TUI on this repository.
sh scripts/image-gen-tools/demo-home.sh "$demo" > "$demo.log" 2>&1 || { tail -5 "$demo.log"; exit 1; }
proj="$demo/acme-api"
export AGENTRY_HOME="$demo/home" CLAUDE_CONFIG_DIR="$demo/home/.claude" AGENTRY_CATALOG_REPO="$demo/catalog" GITHUB_TOKEN=
cd "$proj"
clear
exec agentry tui
