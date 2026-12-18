#!/usr/bin/env bash
# shellcheck disable=SC2034,SC2153,SC2329
# agentry-labs machine setup: installs agentry, trail and context-mode, then wires them.
# Runs on macOS /bin/bash 3.2 and Linux bash. Run with --help for usage.
set -euo pipefail

REPO_URL="${AGENTRY_LABS_REPO_URL:-https://github.com/ersanyamarya/agentry-labs.git}"
UTILS_URL="${AGENTRY_LABS_UTILS_URL:-https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/utils.sh}"
SETUP_URL="https://raw.githubusercontent.com/ersanyamarya/agentry-labs/main/scripts/setup.sh"
ALL_PARTS="agentry trail context-mode config i-have-adhd env"
MIN_NODE="24.15.0"

usage() {
  cat <<EOF
agentry-labs setup: install agentry, trail and context-mode, then wire them for Claude Code.

Usage:
  curl -sSL $SETUP_URL | bash
  curl -sSL $SETUP_URL | bash -s -- install --all --yes
  bash scripts/setup.sh [install|uninstall|status] [options]

Commands:
  install      Install the selected parts (default when options are given)
  uninstall    Remove what install added
  status       Show what is installed

Parts (--only, repeatable):
  agentry        the agentry CLI (npm: @ersanyamarya/agentry-cli)
  trail          the trail code-map CLI (npm: @trailhq/trail-code)
  context-mode   the context-mode plugin CLI (npm: context-mode)
  config         user-level rules, settings, hooks, status line and MCP entry for Claude Code, and for every
                 detected agent: GitHub Copilot (~/.copilot: settings, trail hook, context7 entry, rules, plus
                 context-mode for copilot-cli when both CLIs are on PATH) and OpenCode (~/.config/opencode:
                 context7 entry and the rules as instructions; skills need nothing, it reads ~/.claude/skills)
  i-have-adhd    the i-have-adhd plugin (github: ayghri/i-have-adhd) for Claude Code, Copilot CLI and OpenCode, whichever
                 are present, plus its always-on flag file in each agent's config folder
  env            macOS only, never part of --all: a login LaunchAgent that copies every export in ~/.zshenv into
                 launchd, so apps started from the Dock (OpenCode Desktop, Claude Desktop) see CONTEXT7_API_KEY and
                 the like. Those values become readable by every GUI app: choose it with --only env

Options:
  --all            all parts
  --only <part>    one part; repeat for several
  --yes            never ask questions
  --dry-run        show what would happen, change nothing
  --no-color       plain output (NO_COLOR is honored too)
  --remove-tools   uninstall also removes the CLIs
  --source <dir>   use this checkout instead of cloning (config part)
  --ref <tag>      install a fixed release: v<semver> (for example v1.3.0) or main. Clones that tag and installs
                   agentry at that version; trail and context-mode stay @latest. AGENTRY_LABS_REF works too.
  --trust <dir>    config part: add this folder to Copilot trusted folders so its repo hooks run; repeat for several
  -h, --help       this text

Third-party components (made by others, installed or wired by these parts, recorded in the install manifest):
  trail (npm @trailhq/trail-code), context-mode (npm context-mode), the context7 MCP server (https://mcp.context7.com/mcp,
  key from CONTEXT7_API_KEY) and the i-have-adhd plugin (github ayghri/i-have-adhd). All follow upstream (@latest or main).
With no arguments on a terminal, a menu opens. Tools install at @latest (agentry: the --ref version) through mise if it is on PATH, else npm.
The context-mode part needs Node 24.15.0 or newer (install fails early when it is older).
Test hook: SETUP_TTY=<file> answers the menu from a file instead of /dev/tty.
EOF
}

# ---------- argument parsing (before any colored output) ----------
ORIG_ARGS="$*"
CMD=""
SEL=""
ALL_FLAG=false      # --all or the menu's "install everything": the env part is not part of that
ENV_EXPLICIT=false  # --only env
YES=false
DRY_RUN=false
REMOVE_TOOLS=false
SOURCE_DIR=""
REF="${AGENTRY_LABS_REF:-main}"
TRUST_DIRS="" # newline separated

die_usage() {
  printf '%s\n' "setup.sh: $*" >&2
  printf '%s\n' "Run with --help for usage." >&2
  exit 2
}

valid_part() {
  case " $ALL_PARTS " in *" $1 "*) return 0 ;; esac
  return 1
}

add_part() {
  case "$1" in
    copilot | opencode)
      printf '%s\n' "setup.sh: note: '$1' is now part of config; using --only config" >&2
      set -- config ;;
  esac
  valid_part "$1" || die_usage "unknown part '$1'. Valid parts: $ALL_PARTS"
  case " $SEL " in *" $1 "*) ;; *) SEL="$SEL $1" ;; esac
}

while [ $# -gt 0 ]; do
  case "$1" in
    install | uninstall | status)
      [ -z "$CMD" ] || die_usage "only one command allowed"
      CMD="$1" ;;
    --all) ALL_FLAG=true; for p in $ALL_PARTS; do add_part "$p"; done ;;
    --only)
      [ $# -ge 2 ] || die_usage "--only needs a part"
      add_part "$2"; [ "$2" != env ] || ENV_EXPLICIT=true; shift ;;
    --yes) YES=true ;;
    --dry-run) DRY_RUN=true ;;
    --no-color) export SETUP_NO_COLOR=1 ;;
    --remove-tools) REMOVE_TOOLS=true ;;
    --source)
      [ $# -ge 2 ] || die_usage "--source needs a directory"
      SOURCE_DIR="$2"; shift ;;
    --ref)
      [ $# -ge 2 ] || die_usage "--ref needs a tag"
      REF="$2"; shift ;;
    --trust)
      [ $# -ge 2 ] || die_usage "--trust needs a directory"
      case "$2" in /*) ;; *) die_usage "--trust needs an absolute path" ;; esac
      TRUST_DIRS="${TRUST_DIRS:+$TRUST_DIRS
}$2"; shift ;;
    -h | --help) usage; exit 0 ;;
    *) die_usage "unknown argument '$1'" ;;
  esac
  shift
done

# --ref: main, or a release tag v<semver> (optional -prerelease). AGENTRY_VERSION is the npm version for agentry.
AGENTRY_VERSION="latest"
case "$REF" in
  main) ;;
  v[0-9]*.[0-9]*.[0-9]* | v[0-9]*.[0-9]*.[0-9]*-*)
    case "${REF#v}" in
      *[!0-9A-Za-z.+-]* | *..* | *-) die_usage "invalid --ref '$REF'. Use v<semver> (for example v1.2.3) or main" ;;
    esac
    AGENTRY_VERSION="${REF#v}" ;;
  *) die_usage "invalid --ref '$REF'. Use v<semver> (for example v1.2.3) or main" ;;
esac
if [ "$REF" != "main" ]; then
  UTILS_URL="${AGENTRY_LABS_UTILS_URL:-https://raw.githubusercontent.com/ersanyamarya/agentry-labs/$REF/scripts/utils.sh}"
  SETUP_URL="https://raw.githubusercontent.com/ersanyamarya/agentry-labs/$REF/scripts/setup.sh"
fi
CLONE_REF_ARGS=""
[ "$REF" = "main" ] || CLONE_REF_ARGS="--branch $REF"

# version spec for a tool: agentry follows --ref, the others stay @latest
spec_of() {
  if [ "$1" = "agentry" ]; then echo "$(pkg_of "$1")@$AGENTRY_VERSION"; else echo "$(pkg_of "$1")@latest"; fi
}

# ---------- scratch space and cleanup ----------
TMP_ROOT=""
cleanup() {
  if [ -n "$TMP_ROOT" ] && [ -d "$TMP_ROOT" ]; then rm -rf "$TMP_ROOT"; fi
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

make_tmp() {
  [ -n "$TMP_ROOT" ] || TMP_ROOT="$(mktemp -d)"
}

# ---------- logging helpers (utils.sh) ----------
if [ -n "$SOURCE_DIR" ] && [ -f "$SOURCE_DIR/scripts/utils.sh" ]; then
  # shellcheck disable=SC1091
  . "$SOURCE_DIR/scripts/utils.sh"
elif [ -f "$(dirname "${BASH_SOURCE[0]:-$0}")/utils.sh" ]; then
  # shellcheck disable=SC1091
  . "$(dirname "${BASH_SOURCE[0]:-$0}")/utils.sh"
else
  command -v curl >/dev/null 2>&1 || { printf '%s\n' "curl is required to download utils.sh." >&2; exit 1; }
  make_tmp
  curl -fsSL "$UTILS_URL" -o "$TMP_ROOT/utils.sh" </dev/null || { printf '%s\n' "Could not download utils.sh from $UTILS_URL" >&2; exit 1; }
  # shellcheck disable=SC1091
  . "$TMP_ROOT/utils.sh"
fi

say() { printf '%b\n' "$*"; }
dim() { printf '%b\n' "${DIM}$*${NC}"; }

# ---------- tool facts ----------
pkg_of() {
  case "$1" in
    agentry) echo "@ersanyamarya/agentry-cli" ;;
    trail) echo "@trailhq/trail-code" ;;
    context-mode) echo "context-mode" ;;
  esac
}
bin_of() { echo "$1"; }
is_tool() { case "$1" in agentry | trail | context-mode) return 0 ;; esac; return 1; }
has_part() { case " $SEL " in *" $1 "*) return 0 ;; esac; return 1; }
selected_tools() {
  local out="" p
  for p in agentry trail context-mode; do has_part "$p" && out="$out $p"; done
  echo "$out"
}

ver_ge() { # ver_ge 24.15.1 24.15.0 -> 0 when $1 >= $2
  local IFS=. a b i
  # shellcheck disable=SC2206
  a=($1) b=($2)
  for i in 0 1 2; do
    local x="${a[$i]:-0}" y="${b[$i]:-0}"
    [ "$x" -gt "$y" ] && return 0
    [ "$x" -lt "$y" ] && return 1
  done
  return 0
}

# ---------- step engine ----------
STEP_TITLE=(); STEP_CHG=(); STEP_FN=()
STEP_REASON=""
N_DONE=0; N_SKIP=0; N_FAIL=0
MANAGER=""
TOOLS_INSTALLED=""
CM_RAN=false
TRAIL_KEPT=false
TRAIL_RAN=false
CONFIG_RAN=false
COPILOT_RAN=false
OPENCODE_RAN=false
CM_COPILOT_RAN=false

add_step() { # title, changes text, function
  STEP_TITLE[${#STEP_TITLE[@]}]="$1"
  STEP_CHG[${#STEP_CHG[@]}]="$2"
  STEP_FN[${#STEP_FN[@]}]="$3"
}

show_cmd() { dim "    \$ $*"; }

# Prints the command; runs it unless --dry-run. Returns the command's status.
exec_cmd() {
  show_cmd "$@"
  [ "$DRY_RUN" = true ] && return 0
  "$@" </dev/null
}

print_plan() {
  local total=${#STEP_TITLE[@]} i
  say "${BOLD}Plan${NC} ($total steps)"
  [ "$DRY_RUN" = true ] && say "${YELLOW}dry run: nothing will be changed${NC}"
  for ((i = 0; i < total; i++)); do
    say "  $((i + 1)). ${STEP_TITLE[$i]}  ${DIM}(changes: ${STEP_CHG[$i]})${NC}"
  done
  say ""
}

run_steps() {
  local total=${#STEP_TITLE[@]} i rc
  for ((i = 0; i < total; i++)); do
    say "${BLUE}${BOLD}[$((i + 1))/$total]${NC} ${BOLD}${STEP_TITLE[$i]}${NC}"
    dim "    changes: ${STEP_CHG[$i]}"
    STEP_REASON=""
    if "${STEP_FN[$i]}"; then rc=0; else rc=$?; fi
    case "$rc" in
      0) N_DONE=$((N_DONE + 1)); say "    ${GREEN}${G_OK} done${NC}" ;;
      3) N_SKIP=$((N_SKIP + 1)); say "    ${YELLOW}${G_SKIP} skipped: ${STEP_REASON:-nothing to do}${NC}" ;;
      *)
        N_FAIL=$((N_FAIL + 1))
        say "    ${RED}${G_FAIL} failed${NC}"
        say ""
        say "${RED}Failed at step $((i + 1)): ${STEP_TITLE[$i]}.${NC} Fix the error above, then re-run: bash setup.sh $ORIG_ARGS"
        summary
        return 1 ;;
    esac
  done
  summary
}

summary() {
  say ""
  say "${BOLD}Summary${NC}: $N_DONE done, $N_SKIP skipped, $N_FAIL failed"
}

# ---------- install steps ----------
step_prereqs() {
  local missing="" v
  command -v node >/dev/null 2>&1 || missing="$missing node"
  command -v npm >/dev/null 2>&1 || missing="$missing npm"
  if [ -n "$missing" ]; then
    say "    ${RED}Missing:${NC}$missing"
    say "    Install Node $MIN_NODE or newer (or mise), then run this again."
    return 1
  fi
  v="$(node --version </dev/null)"; v="${v#v}"; v="${v%%-*}"
  if has_part context-mode && ! ver_ge "$v" "$MIN_NODE"; then
    say "    ${RED}Node $v is too old.${NC} context-mode needs Node $MIN_NODE or newer."
    say "    Fix: mise use -g node@24 (or nvm install 24), open a new shell, then run this again."
    return 1
  fi
  say "    node $v, npm $(command -v mise >/dev/null 2>&1 && echo "(mise found: will use it)" || echo "(no mise: will use npm)")"
  if [ -z "$SOURCE_DIR" ] && ! command -v git >/dev/null 2>&1; then
    say "    ${RED}git is required to clone the repo.${NC} Install git or pass --source <dir>."
    return 1
  fi
  return 0
}

step_tools() {
  local tools t have specs="" all_present=true
  tools="$(selected_tools)"
  if [ -z "$tools" ]; then STEP_REASON="no tools selected"; return 3; fi
  for t in $tools; do
    specs="$specs $(spec_of "$t")"
    command -v "$(bin_of "$t")" >/dev/null 2>&1 || all_present=false
  done
  # A pinned --ref also pins agentry: an installed agentry at another version is moved to the pinned one.
  if [ "$AGENTRY_VERSION" != "latest" ] && has_part agentry && command -v agentry >/dev/null 2>&1; then
    have="$(agentry --version </dev/null 2>&1 | head -1)"; have="${have##* }"
    if [ "$have" != "$AGENTRY_VERSION" ]; then
      say "    agentry $have is installed; moving it to $AGENTRY_VERSION (--ref $REF)"
      all_present=false
    fi
  fi
  if command -v mise >/dev/null 2>&1; then MANAGER="mise"; else MANAGER="npm"; fi
  if [ "$all_present" = true ]; then STEP_REASON="already installed"; return 3; fi
  local pkgs=""
  for t in $tools; do pkgs="$pkgs npm:$(spec_of "$t")"; done
  if [ "$MANAGER" = "mise" ]; then
    # shellcheck disable=SC2086
    exec_cmd mise use -g $pkgs || return 1
  else
    # shellcheck disable=SC2086
    exec_cmd npm install -g $specs || return 1
  fi
  if [ "$DRY_RUN" = true ]; then STEP_REASON="dry run"; return 3; fi
  TOOLS_INSTALLED="$tools"
  for t in $tools; do
    if "$(bin_of "$t")" --version </dev/null >/dev/null 2>&1; then
      say "    $t $("$(bin_of "$t")" --version </dev/null 2>&1 | head -1)"
    else
      say "    ${RED}$t is not on PATH after install.${NC} Open a new shell or check $MANAGER's bin directory."
      return 1
    fi
  done
  return 0
}

# Clones the repo into the scratch dir unless --source was given. Sets SOURCE_DIR.
ensure_source() {
  [ -z "$SOURCE_DIR" ] || return 0
  make_tmp
  # shellcheck disable=SC2086
  show_cmd git clone --depth 1 $CLONE_REF_ARGS "$REPO_URL" "$TMP_ROOT/repo"
  # A dry run clones too: the clone only fills the scratch dir, and the uninstall previews run scripts from it.
  # shellcheck disable=SC2086
  git clone --depth 1 $CLONE_REF_ARGS "$REPO_URL" "$TMP_ROOT/repo" </dev/null || return 1
  SOURCE_DIR="$TMP_ROOT/repo"
}

step_fetch_source() {
  if [ -n "$SOURCE_DIR" ]; then STEP_REASON="using --source $SOURCE_DIR"; return 3; fi
  if [ "$DRY_RUN" = true ]; then
    # shellcheck disable=SC2086
    show_cmd git clone --depth 1 $CLONE_REF_ARGS "$REPO_URL" "<temp dir>"
    STEP_REASON="dry run"; return 3
  fi
  ensure_source
}

stub() { STEP_REASON="not implemented yet"; return 3; }

config_dir() { echo "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"; }

# True when context-mode's own doctor reports PASS for the agent (its exit code is 0 even when the agent is missing).
cm_agent_wired() { # <agent id>
  context-mode doctor --json --no-input --agents "$1" </dev/null 2>/dev/null | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      try { process.exit(JSON.parse(s).agents.some((a) => a.id === process.argv[1] && a.status === "PASS") ? 0 : 1); }
      catch { process.exit(1); }
    });' "$1"
}
cm_wired() { cm_agent_wired claude-code; }
cm_copilot_wired() { cm_agent_wired copilot-cli; }

# True when trail's user-level files (shim, statusline) exist and its recorded dist folder is still there (the statusline needs it).
trail_wired() {
  [ -f "$HOME/.claude/helpers/trail-hooks.cjs" ] && [ -f "$(config_dir)/helpers/trail-statusline.cjs" ] || return 1
  node -e 'const fs = require("fs"); process.exit(fs.existsSync(JSON.parse(fs.readFileSync(process.argv[1], "utf8")).claudeDist) ? 0 : 1)' \
    "$HOME/.trail/install.json" 2>/dev/null
}

step_wire_context_mode() {
  has_part context-mode || { STEP_REASON="not selected"; return 3; }
  if ! command -v claude >/dev/null 2>&1; then
    say "    ${RED}Claude Code (claude) is not on PATH.${NC} Install Claude Code first, then run this again."
    return 1
  fi
  if cm_wired; then STEP_REASON="already wired"; return 3; fi
  exec_cmd context-mode setup --yes --no-input --agents claude-code || return 1
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  CM_RAN=true
  return 0
}

step_wire_trail() {
  has_part trail || { STEP_REASON="not selected"; return 3; }
  if trail_wired; then STEP_REASON="already wired"; return 3; fi
  make_tmp
  local scratch="$TMP_ROOT/scratch" settings="$HOME/.claude/settings.json"
  show_cmd "cd <scratch dir> && DO_NOT_TRACK=1 trail init --agents claude --no-build"
  if [ "$DRY_RUN" = true ]; then STEP_REASON="dry run"; return 3; fi
  mkdir -p "$scratch"
  if [ -f "$settings" ]; then cp "$settings" "$TMP_ROOT/settings.before.json"; else echo '{}' > "$TMP_ROOT/settings.before.json"; fi
  (cd "$scratch" && DO_NOT_TRACK=1 trail init --agents claude --no-build </dev/null) || return 1
  # trail init writes its hooks shim under its old name (graft-hooks.cjs); keep trail's own name on disk and in settings.
  if [ -f "$HOME/.claude/helpers/graft-hooks.cjs" ]; then
    mv -f "$HOME/.claude/helpers/graft-hooks.cjs" "$HOME/.claude/helpers/trail-hooks.cjs"
    [ -f "$HOME/.claude/settings.json" ] && sed -i.agentry-bak 's/graft-hooks\.cjs/trail-hooks.cjs/g' "$HOME/.claude/settings.json" && rm -f "$HOME/.claude/settings.json.agentry-bak"
  fi
  if [ -f "$HOME/.claude/settings.json" ]; then cp "$HOME/.claude/settings.json" "$TMP_ROOT/settings.after.json"; fi
  if [ -f "$scratch/.trail/statusline.cjs" ]; then
    mkdir -p "$(config_dir)/helpers"
    cp "$scratch/.trail/statusline.cjs" "$(config_dir)/helpers/trail-statusline.cjs"
    say "    status line script copied to $(config_dir)/helpers/trail-statusline.cjs"
  fi
  TRAIL_RAN=true
  return 0
}

# recorded_only <apply output>: true when a run that wrote nothing still has values to record: entries an earlier
# setup wrote (0.x recorded only their names) that still equal the repo, printed as "- record: ...".
recorded_only() {
  [ "$DRY_RUN" != true ] || return 1
  case "$1" in *"- record: "*) return 0 ;; esac
  return 1
}

step_apply_config() {
  has_part config || { STEP_REASON="not selected"; return 3; }
  if [ -z "$SOURCE_DIR" ]; then STEP_REASON="dry run: repo not cloned"; return 3; fi
  command -v node >/dev/null 2>&1 || { say "    ${RED}node is required.${NC}"; return 1; }
  make_tmp
  local out rc=0 flag="--write"
  [ "$DRY_RUN" = true ] && flag=""
  show_cmd node "$SOURCE_DIR/scripts/apply-global.mjs" "${flag:-(preview)}" --report "$TMP_ROOT/apply-report.json"
  # shellcheck disable=SC2086
  out="$(node "$SOURCE_DIR/scripts/apply-global.mjs" $flag --report "$TMP_ROOT/apply-report.json" </dev/null 2>&1)" || rc=$?
  printf '%s\n' "$out" | sed 's/^/    /'
  [ "$rc" -eq 0 ] || return 1
  case "$out" in *"Nothing to add."*) recorded_only "$out" && CONFIG_RAN=true; STEP_REASON="already applied"; return 3 ;; esac
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  CONFIG_RAN=true
  return 0
}

# Copilot home: $COPILOT_HOME, else ~/.copilot
copilot_dir() { echo "${COPILOT_HOME:-$HOME/.copilot}"; }

step_apply_copilot() {
  has_part config || { STEP_REASON="not selected"; return 3; }
  if [ -z "$SOURCE_DIR" ]; then STEP_REASON="dry run: repo not cloned"; return 3; fi
  if ! command -v copilot >/dev/null 2>&1 || [ ! -d "$(copilot_dir)" ]; then STEP_REASON="Copilot not found"; return 3; fi
  command -v node >/dev/null 2>&1 || { say "    ${RED}node is required.${NC}"; return 1; }
  make_tmp
  local out rc=0 flag="--write"
  [ "$DRY_RUN" = true ] && flag=""
  local trust=""
  if [ -n "$TRUST_DIRS" ]; then
    printf '%s\n' "$TRUST_DIRS" > "$TMP_ROOT/trust.txt"
    trust="$TMP_ROOT/trust.txt"
  fi
  show_cmd node "$SOURCE_DIR/scripts/apply-global.mjs" --copilot "${flag:-(preview)}" ${trust:+--trust-file "$trust"} --report "$TMP_ROOT/copilot-report.json"
  # shellcheck disable=SC2086
  out="$(node "$SOURCE_DIR/scripts/apply-global.mjs" --copilot $flag ${trust:+--trust-file "$trust"} --report "$TMP_ROOT/copilot-report.json" </dev/null 2>&1)" || rc=$?
  printf '%s\n' "$out" | sed 's/^/    /'
  [ "$rc" -eq 0 ] || return 1
  case "$out" in *"Nothing to add."*) recorded_only "$out" && COPILOT_RAN=true; STEP_REASON="already applied"; return 3 ;; esac
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  COPILOT_RAN=true
  return 0
}

# OpenCode home: $XDG_CONFIG_HOME/opencode, else ~/.config/opencode
opencode_dir() { echo "${XDG_CONFIG_HOME:-$HOME/.config}/opencode"; }

# No CLI check: OpenCode may be the desktop app, so the directory is the signal.
step_apply_opencode() {
  has_part config || { STEP_REASON="not selected"; return 3; }
  if [ -z "$SOURCE_DIR" ]; then STEP_REASON="dry run: repo not cloned"; return 3; fi
  if [ ! -d "$(opencode_dir)" ]; then STEP_REASON="OpenCode not found"; return 3; fi
  command -v node >/dev/null 2>&1 || { say "    ${RED}node is required.${NC}"; return 1; }
  make_tmp
  local out rc=0 flag="--write"
  [ "$DRY_RUN" = true ] && flag=""
  show_cmd node "$SOURCE_DIR/scripts/apply-global.mjs" --opencode "${flag:-(preview)}" --report "$TMP_ROOT/opencode-report.json"
  # shellcheck disable=SC2086
  out="$(node "$SOURCE_DIR/scripts/apply-global.mjs" --opencode $flag --report "$TMP_ROOT/opencode-report.json" </dev/null 2>&1)" || rc=$?
  printf '%s\n' "$out" | sed 's/^/    /'
  [ "$rc" -eq 0 ] || return 1
  case "$out" in *"Nothing to add."*) recorded_only "$out" && OPENCODE_RAN=true; STEP_REASON="already applied"; return 3 ;; esac
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  OPENCODE_RAN=true
  return 0
}

# Why the context-mode wiring for Copilot cannot run, or nothing when it can. Needs both CLIs on PATH.
cm_copilot_blocker() {
  command -v context-mode >/dev/null 2>&1 || { echo "context-mode CLI not on PATH"; return 0; }
  command -v copilot >/dev/null 2>&1 || { echo "Copilot not found (copilot CLI not on PATH)"; return 0; }
  return 0
}

# context-mode writes an MCP entry with the absolute node path of the node running now, so a repo .nvmrc cannot change it.
step_wire_context_mode_copilot() {
  has_part config || { STEP_REASON="not selected"; return 3; }
  local why
  why="$(cm_copilot_blocker)"
  if [ -n "$why" ]; then STEP_REASON="$why"; return 3; fi
  if [ "$DRY_RUN" != true ] && cm_copilot_wired; then STEP_REASON="already wired"; return 3; fi
  exec_cmd context-mode setup --yes --no-input --agents copilot-cli || return 1
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  CM_COPILOT_RAN=true
  return 0
}

# ---------- i-have-adhd (third-party plugin, installed by each agent's own plugin command) ----------
ADHD_REPO="ayghri/i-have-adhd"
ADHD_AGENTS_RAN="" # installed by this run: recorded in the manifest, so uninstall removes only these
ADHD_AGENTS_SEEN="" # present after this run, installed by us or not: checked by verify
opencode_bin() { # the opencode CLI, or the one inside the desktop app
  if command -v opencode >/dev/null 2>&1; then command -v opencode; return 0; fi
  local app="${OPENCODE_APP_CLI-/Applications/OpenCode.app/Contents/Resources/opencode-cli}" # empty turns the fallback off (tests)
  [ -n "$app" ] && [ -x "$app" ] && echo "$app"
  return 0
}
# OpenCode may be the desktop app, so its config folder is the signal, as in step_apply_opencode
adhd_cli() { case "$1" in claude | copilot) command -v "$1" 2>/dev/null ;; opencode) [ -d "$(opencode_dir)" ] && opencode_bin ;; esac; }
adhd_dir() { case "$1" in claude) config_dir ;; copilot) copilot_dir ;; opencode) opencode_dir ;; esac; }
adhd_has() { # <agent> <cli>: the plugin is installed for that agent
  case "$("$2" plugin list </dev/null 2>/dev/null)" in *i-have-adhd*) return 0 ;; esac
  return 1
}
step_install_adhd() {
  has_part i-have-adhd || { STEP_REASON="not selected"; return 3; }
  local a cli dir found=false
  for a in claude copilot opencode; do
    cli="$(adhd_cli "$a")"
    [ -n "$cli" ] || { say "    $a: not found, skipped"; continue; }
    found=true
    dir="$(adhd_dir "$a")"
    if [ "$DRY_RUN" != true ] && adhd_has "$a" "$cli"; then
      say "    $a: plugin already installed"
      ADHD_AGENTS_SEEN="$ADHD_AGENTS_SEEN $a"
    else
      case "$a" in
        claude | copilot)
          exec_cmd "$cli" plugin marketplace add "$ADHD_REPO" || true
          exec_cmd "$cli" plugin install i-have-adhd@i-have-adhd || return 1 ;;
        opencode) exec_cmd "$cli" plugin add "github:$ADHD_REPO" || return 1 ;;
      esac
      ADHD_AGENTS_RAN="$ADHD_AGENTS_RAN $a"
      ADHD_AGENTS_SEEN="$ADHD_AGENTS_SEEN $a"
    fi
    if [ ! -f "$dir/.i-have-adhd-always" ]; then
      exec_cmd mkdir -p "$dir" || return 1
      exec_cmd touch "$dir/.i-have-adhd-always" || return 1
    fi
  done
  [ "$found" = true ] || { STEP_REASON="none of claude, copilot or opencode found"; return 3; }
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  return 0
}
step_remove_adhd() {
  has_part i-have-adhd || { STEP_REASON="not selected"; return 3; }
  local a cli recorded
  recorded="$(manifest_get i-have-adhd agents)"
  [ -n "$recorded" ] || { STEP_REASON="nothing recorded as installed by setup"; return 3; }
  for a in $(node -e 'for (const a of JSON.parse(process.argv[1])) console.log(a)' "$recorded"); do
    cli="$(adhd_cli "$a")"
    [ -f "$(adhd_dir "$a")/.i-have-adhd-always" ] && exec_cmd rm -f "$(adhd_dir "$a")/.i-have-adhd-always"
    [ -n "$cli" ] || { say "    $a: CLI not found, plugin left in place"; continue; }
    case "$a" in
      claude | copilot)
        exec_cmd "$cli" plugin uninstall i-have-adhd || return 1
        exec_cmd "$cli" plugin marketplace remove i-have-adhd || true ;;
      opencode) exec_cmd "$cli" plugin remove "github:$ADHD_REPO" || return 1 ;;
    esac
  done
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  ensure_source && mf forget i-have-adhd
  return 0
}
# ---------- env (macOS: copy the exports of ~/.zshenv into launchd, so apps started from the Dock see them) ----------
ENV_LABEL="com.agentry-labs.zshenv-env"
ENV_RAN=false
env_os() { printf '%s' "${SETUP_OS:-$(uname -s)}"; }
env_script() { echo "$HOME/.local/bin/zshenv-to-launchd"; }
env_plist() { echo "$HOME/Library/LaunchAgents/$ENV_LABEL.plist"; }
env_names() { sed -nE 's/^[[:space:]]*export[[:space:]]+([A-Za-z_][A-Za-z0-9_]*)=.*/\1/p' "$HOME/.zshenv" 2>/dev/null | grep -v '^PATH$' || true; }
env_loaded() { launchctl print "gui/$(id -u)/$ENV_LABEL" </dev/null >/dev/null 2>&1; }
env_plist_text() { sed "s#@HOME@#$HOME#g" "$SOURCE_DIR/global/macos/zshenv-env.plist"; }
step_install_env() {
  has_part env || { STEP_REASON="not selected"; return 3; }
  [ "$(env_os)" = Darwin ] || { STEP_REASON="macOS only"; return 3; }
  [ -n "$SOURCE_DIR" ] || { STEP_REASON="dry run: repo not cloned"; return 3; }
  [ -n "$(env_names)" ] || { STEP_REASON="no export lines in ~/.zshenv"; return 3; }
  local script plist uid recorded same=true
  script="$(env_script)"; plist="$(env_plist)"; uid="$(id -u)"
  recorded="$(manifest_get env label)"
  # a script or plist that exists, differs from the repo's and was not written by setup is the user's: leave it
  if [ -f "$script" ] && ! cmp -s "$SOURCE_DIR/global/macos/zshenv-to-launchd" "$script"; then
    [ -n "$recorded" ] || { say "    $script exists and differs: left alone (delete it to let setup install its own)"; STEP_REASON="left alone"; return 3; }
    same=false
  fi
  [ -f "$script" ] || same=false
  if [ -f "$plist" ] && [ "$(env_plist_text)" != "$(cat "$plist")" ]; then
    [ -n "$recorded" ] || { say "    $plist exists and differs: left alone (delete it to let setup install its own)"; STEP_REASON="left alone"; return 3; }
    same=false
  fi
  [ -f "$plist" ] || same=false
  if [ "$same" = true ] && env_loaded; then STEP_REASON="already installed"; return 3; fi
  exec_cmd mkdir -p "$(dirname "$script")" "$(dirname "$plist")" || return 1
  exec_cmd cp "$SOURCE_DIR/global/macos/zshenv-to-launchd" "$script" || return 1
  exec_cmd chmod 755 "$script" || return 1
  show_cmd "write $plist"
  [ "$DRY_RUN" = true ] || env_plist_text > "$plist" || return 1
  ! env_loaded || exec_cmd launchctl bootout "gui/$uid/$ENV_LABEL" || true
  exec_cmd launchctl bootstrap "gui/$uid" "$plist" || return 1
  exec_cmd "$script" || return 1
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  ENV_RAN=true
  return 0
}
step_remove_env() {
  has_part env || { STEP_REASON="not selected"; return 3; }
  [ "$(env_os)" = Darwin ] || { STEP_REASON="macOS only"; return 3; }
  local recorded
  recorded="$(manifest_get env label)"
  [ -n "$recorded" ] || { STEP_REASON="nothing recorded as installed by setup"; return 3; }
  exec_cmd launchctl bootout "gui/$(id -u)/$recorded" || true
  # remove each recorded file only while it is still the file setup wrote
  local f
  for f in $(node -e 'const fs = require("fs"), crypto = require("crypto"); const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).parts.env;
    for (const f of m.files || []) { try { if ((m.files || []).some((x) => x.path === f.path && x.sha256 === crypto.createHash("sha256").update(fs.readFileSync(f.path)).digest("hex"))) console.log(f.path); } catch {} }' "$(manifest_file)" 2>/dev/null); do
    case "$f" in */zshenv-to-launchd) [ -x "$f" ] && exec_cmd "$f" --unset || true ;; esac
    exec_cmd rm -f "$f"
  done
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  ensure_source && mf forget env
  return 0
}
# ---------- manifest ----------
mf() { node "$SOURCE_DIR/scripts/setup-manifest.mjs" --config "$(config_dir)" "$@"; }
manifest_file() { echo "$(config_dir)/agentry/install-manifest.json"; }
# manifest_get <part> <dotted.key>: prints the value, or nothing
manifest_get() {
  [ -f "$(manifest_file)" ] || return 0
  node -e 'const fs = require("fs"); const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); let v = m.parts[process.argv[2]];
    for (const k of process.argv[3] ? process.argv[3].split(".") : []) v = v == null ? v : v[k];
    if (v != null) console.log(typeof v === "object" ? JSON.stringify(v) : v);' "$(manifest_file)" "$1" "${2:-}" 2>/dev/null || true
}
manifest_has() { [ -n "$(manifest_get "$1" "${2:-}")" ]; } # <part> [dotted.key]

step_manifest() {
  if [ "$DRY_RUN" = true ]; then STEP_REASON="dry run"; return 3; fi
  [ -n "$SOURCE_DIR" ] || { STEP_REASON="no repo source"; return 3; }
  command -v node >/dev/null 2>&1 || { STEP_REASON="node missing"; return 3; }
  make_tmp
  local changed=false t pkg f="$TMP_ROOT/record.json"
  for t in $TOOLS_INSTALLED; do
    pkg="$(pkg_of "$t")"
    printf '{"tools":{"manager":"%s","packages":{"%s":"latest"}}}\n' "$MANAGER" "$pkg" > "$f"
    mf record "$t" "$f" || return 1
    say "    recorded $t ($MANAGER)"; changed=true
  done
  if [ "$CONFIG_RAN" = true ] && [ -f "$TMP_ROOT/apply-report.json" ]; then
    mf record config "$TMP_ROOT/apply-report.json" || return 1
    say "    recorded config"; changed=true
  fi
  if [ "$COPILOT_RAN" = true ] && [ -f "$TMP_ROOT/copilot-report.json" ]; then
    mf record copilot "$TMP_ROOT/copilot-report.json" || return 1
    say "    recorded copilot"; changed=true
  fi
  if [ "$OPENCODE_RAN" = true ] && [ -f "$TMP_ROOT/opencode-report.json" ]; then
    mf record opencode "$TMP_ROOT/opencode-report.json" || return 1
    say "    recorded opencode"; changed=true
  fi
  if [ "$TRAIL_RAN" = true ] && [ -f "$TMP_ROOT/settings.before.json" ]; then
    # diff against the copy taken right after trail init: by now the config part may have added its own hooks
    mf diff-settings "$TMP_ROOT/settings.before.json" "$TMP_ROOT/settings.after.json" > "$TMP_ROOT/trail-diff.json" || return 1
    node -e 'const fs = require("fs"), crypto = require("crypto"); const [diff, sl, out, settings] = process.argv.slice(1);
      const d = JSON.parse(fs.readFileSync(diff, "utf8")); const entry = { settingsFile: settings, hooks: d.hooks, files: [] };
      if (fs.existsSync(sl)) entry.files.push({ path: sl, sha256: crypto.createHash("sha256").update(fs.readFileSync(sl)).digest("hex") });
      fs.writeFileSync(out, JSON.stringify(entry));' "$TMP_ROOT/trail-diff.json" "$(config_dir)/helpers/trail-statusline.cjs" "$f" "$HOME/.claude/settings.json" || return 1
    mf record trail "$f" || return 1
    say "    recorded trail wiring"; changed=true
  fi
  if [ "$CM_RAN" = true ]; then
    echo '{"wired":true}' > "$f"
    mf record context-mode "$f" || return 1
    say "    recorded context-mode wiring"; changed=true
  fi
  if [ "$CM_COPILOT_RAN" = true ]; then
    echo '{"copilot":true}' > "$f"
    mf record context-mode "$f" || return 1
    say "    recorded context-mode Copilot wiring"; changed=true
  fi
  if [ -n "$ADHD_AGENTS_RAN" ]; then
    # shellcheck disable=SC2086 # ADHD_AGENTS_RAN is a space-separated list of agent ids: split on purpose
    node -e 'console.log(JSON.stringify({ agents: process.argv.slice(1) }))' $ADHD_AGENTS_RAN > "$f"
    mf record i-have-adhd "$f" || return 1
    say "    recorded i-have-adhd"; changed=true
  fi
  if [ "$ENV_RAN" = true ]; then
    node -e 'const fs = require("fs"), crypto = require("crypto"); const [out, label, ...files] = process.argv.slice(1);
      fs.writeFileSync(out, JSON.stringify({ label, files: files.map((path) => ({ path, sha256: crypto.createHash("sha256").update(fs.readFileSync(path)).digest("hex") })) }));' "$f" "$ENV_LABEL" "$(env_script)" "$(env_plist)" || return 1
    mf record env "$f" || return 1
    say "    recorded env"; changed=true
  fi
  if [ "$changed" = false ]; then STEP_REASON="nothing new"; return 3; fi
  return 0
}

VERIFY_FAILED=""
check_line() { # label, status(0=ok)
  if [ "$2" -eq 0 ]; then say "    ${GREEN}${G_OK}${NC} $1"; else say "    ${RED}${G_FAIL}${NC} $1"; VERIFY_FAILED="$VERIFY_FAILED
      - $1"; fi
}

step_verify() {
  if [ "$DRY_RUN" = true ]; then STEP_REASON="dry run"; return 3; fi
  local rc
  VERIFY_FAILED=""
  if has_part agentry; then
    rc=0; (cd "$HOME" && env -u AGENTRY_HOME agentry doctor) </dev/null >/dev/null 2>&1 || rc=$?
    check_line "agentry doctor" "$rc"
    if [ -d "$HOME/ws" ]; then
      rc=0; env -u AGENTRY_HOME agentry scan "$HOME/ws" </dev/null >/dev/null 2>&1 || rc=$?
      check_line "agentry scan ~/ws" "$rc"
    else
      say "    ${YELLOW}${G_SKIP}${NC} agentry scan skipped: no ~/ws"
    fi
  fi
  if has_part context-mode; then rc=0; cm_wired || rc=$?; check_line "context-mode doctor (claude-code PASS)" "$rc"; fi
  if has_part config && [ -d "$(copilot_dir)" ] && [ -z "$(cm_copilot_blocker)" ]; then rc=0; cm_copilot_wired || rc=$?; check_line "context-mode doctor (copilot-cli PASS)" "$rc"; fi
  if has_part trail; then rc=0; command -v trail >/dev/null 2>&1 || rc=$?; check_line "trail on PATH" "$rc"; fi
  if has_part i-have-adhd; then
    local a
    for a in $ADHD_AGENTS_SEEN; do rc=0; adhd_has "$a" "$(adhd_cli "$a")" || rc=$?; check_line "i-have-adhd plugin ($a)" "$rc"; done
  fi
  if has_part env && [ "$(env_os)" = Darwin ] && [ -n "$(env_names)" ] && { [ "$ENV_RAN" = true ] || env_loaded; }; then
    local n
    for n in $(env_names); do rc=0; [ -n "$(launchctl getenv "$n" </dev/null 2>/dev/null)" ] || rc=$?; check_line "launchd has $n (for apps started from the Dock)" "$rc"; done
  fi
  if [ -n "$VERIFY_FAILED" ]; then
    say "    ${RED}Failed checks:${NC}$VERIFY_FAILED"
    return 1
  fi
  return 0
}

build_install_steps() {
  add_step "Check prerequisites" "nothing" step_prereqs
  add_step "Fetch repo" "a temporary clone, removed when setup ends" step_fetch_source
  add_step "Install tools ($(selected_tools | sed 's/^ //;s/ /, /g'))" "global npm or mise packages" step_tools
  add_step "Wire context-mode" "Claude Code plugin registration" step_wire_context_mode
  add_step "Wire trail" "<config>/ hooks and skill" step_wire_trail
  add_step "Apply config" "<config>/ rules, settings, helpers, MCP entry" step_apply_config
  add_step "Apply Copilot config" "<copilot>/ settings, hook, MCP entry, instructions" step_apply_copilot
  add_step "Wire context-mode for Copilot" "<copilot>/ MCP entry, hook and ctx-* skills (context-mode setup)" step_wire_context_mode_copilot
  add_step "Apply OpenCode config" "<opencode>/opencode.json(c) context7 entry and instructions" step_apply_opencode
  add_step "Install i-have-adhd" "plugin and always-on flag for each present agent (claude, copilot, opencode)" step_install_adhd
  add_step "Install env (macOS)" "zshenv-to-launchd script and a login LaunchAgent (only with --only env)" step_install_env
  add_step "Write manifest" "<config>/agentry/install-manifest.json" step_manifest
  add_step "Verify" "nothing" step_verify
}

next_steps() {
  local help="" c
  if command -v agentry >/dev/null 2>&1; then help="$(env -u AGENTRY_HOME agentry --help </dev/null 2>&1 || true)"; fi
  say ""
  say "${BOLD}Next steps${NC}"
  say "  ${G_ARROW} Open a new Claude Code session."
  [ "$OPENCODE_RAN" != true ] || say "  ${G_ARROW} Restart the OpenCode service: ${BOLD}opencode service restart${NC}"
  for c in "tui|agentry tui|pick skill bundles in the terminal UI" "ui|agentry ui|pick skill bundles in the web UI" \
    "catalog list|agentry catalog list|see the skill catalog" "shelf list|agentry shelf list|see the skill shelf" \
    "shelf on|agentry shelf on <group> [--global]|turn a bundle on"; do
    case "$help" in *"${c%%|*}"*) say "  ${G_ARROW} ${BOLD}$(echo "$c" | cut -d'|' -f2)${NC}: $(echo "$c" | cut -d'|' -f3)" ;; esac
  done
}

# ask_trust: in the menu, when config is selected, Copilot is detected and no --trust was given, ask for folders (one per line, empty line ends)
ask_trust() {
  has_part config || return 0
  command -v copilot >/dev/null 2>&1 && [ -d "$(copilot_dir)" ] || return 0
  [ -n "${MENU_FD:-}" ] && [ -z "$TRUST_DIRS" ] && [ "$YES" != true ] || return 0
  say "Folders Copilot should trust so repo hooks run (absolute paths, one per line, empty line to finish; none by default):"
  while :; do
    ask "  folder: "
    [ -n "$ANSWER" ] || break
    case "$ANSWER" in
      /*) TRUST_DIRS="${TRUST_DIRS:+$TRUST_DIRS
}$ANSWER" ;;
      *) say "  ${RED}not an absolute path, stopping${NC}"; break ;;
    esac
  done
}

do_install() {
  [ -n "$SEL" ] || die_usage "choose parts with --all or --only <part>"
  if [ "$ALL_FLAG" = true ] && [ "$ENV_EXPLICIT" != true ]; then # env exposes ~/.zshenv to every GUI app: opt in with --only env
    local p keep=""
    for p in $SEL; do [ "$p" = env ] || keep="$keep $p"; done
    SEL="$keep"
  fi
  ask_trust
  build_install_steps
  print_plan
  run_steps || return 1
  [ "$DRY_RUN" = true ] || next_steps
}

# ---------- status ----------
status_line() { # symbol-color label state detail
  say "  $1 $2: $3${4:+ ${DIM}($4)${NC}}"
}

part_status() {
  local p="$1" ver mgr detail
  case "$p" in
    agentry | trail | context-mode)
      if ! command -v "$(bin_of "$p")" >/dev/null 2>&1; then
        status_line "${YELLOW}${G_SKIP}${NC}" "$p" "missing" "not on PATH"; return 0
      fi
      ver="$("$(bin_of "$p")" --version </dev/null 2>&1 | head -1)"
      mgr="$(manifest_get "$p" tools.manager)"
      detail="$ver${mgr:+, installed by setup via $mgr}"
      if [ "$p" = trail ] && ! trail_wired; then
        status_line "${YELLOW}~${NC}" "$p" "partial" "$detail; not wired: run setup install --only trail"; return 0
      fi
      if [ "$p" = context-mode ]; then
        if ! command -v claude >/dev/null 2>&1; then status_line "${YELLOW}~${NC}" "$p" "partial" "$detail; claude is not on PATH"; return 0; fi
        if ! cm_wired; then status_line "${YELLOW}~${NC}" "$p" "partial" "$detail; not wired: run setup install --only context-mode"; return 0; fi
      fi
      status_line "${GREEN}${G_OK}${NC}" "$p" "installed" "$detail" ;;
    copilot)
      local cjs
      if [ -n "$SOURCE_DIR" ] && cjs="$(mf config-status copilot 2>/dev/null)" && [ -n "$cjs" ]; then
        node -e 'const s = JSON.parse(process.argv[1]);
          if (!s.recorded) process.exit(3);
          const bad = s.missing.length + s.changed.length;
          console.log((bad === 0 ? "installed" : s.present === 0 ? "missing" : "partial") + "|" + s.present + "/" + s.total + " entries present" +
            (s.missing.length ? "; missing: " + s.missing.join(", ") : "") + (s.changed.length ? "; changed since install: " + s.changed.join(", ") : ""));' "$cjs" > "$TMP_ROOT/cop.status" 2>/dev/null && {
          local cst det2
          cst="$(cut -d'|' -f1 "$TMP_ROOT/cop.status")"; det2="$(cut -d'|' -f2- "$TMP_ROOT/cop.status")"
          case "$cst" in
            installed) status_line "${GREEN}${G_OK}${NC}" copilot installed "$det2" ;;
            missing) status_line "${YELLOW}${G_SKIP}${NC}" copilot missing "$det2" ;;
            *) status_line "${YELLOW}~${NC}" copilot partial "$det2" ;;
          esac
          return 0; }
      fi
      if [ -d "$(copilot_dir)" ]; then
        status_line "${YELLOW}${G_SKIP}${NC}" copilot missing "nothing recorded; run setup install --only config"
      else
        status_line "${YELLOW}${G_SKIP}${NC}" copilot missing "Copilot not found"
      fi ;;
    opencode)
      local ojs
      if [ -n "$SOURCE_DIR" ] && ojs="$(mf config-status opencode 2>/dev/null)" && [ -n "$ojs" ]; then
        node -e 'const s = JSON.parse(process.argv[1]);
          if (!s.recorded) process.exit(3);
          const bad = s.missing.length + s.changed.length;
          console.log((bad === 0 ? "installed" : s.present === 0 ? "missing" : "partial") + "|" + s.present + "/" + s.total + " entries present" +
            (s.missing.length ? "; missing: " + s.missing.join(", ") : "") + (s.changed.length ? "; changed since install: " + s.changed.join(", ") : ""));' "$ojs" > "$TMP_ROOT/oc.status" 2>/dev/null && {
          local ost det3
          ost="$(cut -d'|' -f1 "$TMP_ROOT/oc.status")"; det3="$(cut -d'|' -f2- "$TMP_ROOT/oc.status")"
          case "$ost" in
            installed) status_line "${GREEN}${G_OK}${NC}" opencode installed "$det3" ;;
            missing) status_line "${YELLOW}${G_SKIP}${NC}" opencode missing "$det3" ;;
            *) status_line "${YELLOW}~${NC}" opencode partial "$det3" ;;
          esac
          return 0; }
      fi
      if [ -d "$(opencode_dir)" ]; then
        status_line "${YELLOW}${G_SKIP}${NC}" opencode missing "nothing recorded; run setup install --only config"
      else
        status_line "${YELLOW}${G_SKIP}${NC}" opencode missing "OpenCode not found"
      fi ;;
    env)
      local n loaded=no
      if [ "$(env_os)" != Darwin ]; then status_line "${YELLOW}${G_SKIP}${NC}" env "n/a" "macOS only"; return 0; fi
      n="$(env_names | grep -c . || true)"
      env_loaded && loaded=yes
      if [ "$loaded" = yes ] && [ -f "$(env_script)" ]; then status_line "${GREEN}${G_OK}${NC}" env installed "LaunchAgent loaded, $n variable(s) from ~/.zshenv"
      elif [ -f "$(env_plist)" ] || [ -f "$(env_script)" ]; then status_line "${YELLOW}~${NC}" env partial "LaunchAgent not loaded or script missing"
      else status_line "${YELLOW}${G_SKIP}${NC}" env missing "opt-in: setup install --only env"; fi ;;
    i-have-adhd)
      local a cli have="" miss=""
      for a in claude copilot opencode; do
        cli="$(adhd_cli "$a")"
        [ -n "$cli" ] || continue
        if adhd_has "$a" "$cli"; then have="$have $a"; else miss="$miss $a"; fi
      done
      if [ -n "$have" ] && [ -z "$miss" ]; then status_line "${GREEN}${G_OK}${NC}" i-have-adhd installed "plugin in:$have"
      elif [ -n "$have" ]; then status_line "${YELLOW}~${NC}" i-have-adhd partial "plugin in:$have; missing in:$miss"
      elif [ -n "$miss" ]; then status_line "${YELLOW}${G_SKIP}${NC}" i-have-adhd missing "not installed in:$miss"
      else status_line "${YELLOW}${G_SKIP}${NC}" i-have-adhd missing "no agent CLI found"; fi ;;
    config)
      local js
      if [ -n "$SOURCE_DIR" ] && js="$(mf config-status 2>/dev/null)" && [ -n "$js" ]; then
        node -e 'const s = JSON.parse(process.argv[1]);
          if (!s.recorded) process.exit(3);
          const bad = s.missing.length + s.changed.length;
          console.log((bad === 0 ? "installed" : s.present === 0 ? "missing" : "partial") + "|" + s.present + "/" + s.total + " entries present" +
            (s.missing.length ? "; missing: " + s.missing.join(", ") : "") + (s.changed.length ? "; changed since install: " + s.changed.join(", ") : ""));' "$js" > "$TMP_ROOT/cfg.status" 2>/dev/null && {
          local st="${TMP_ROOT:+$(cut -d'|' -f1 "$TMP_ROOT/cfg.status")}" det
          det="$(cut -d'|' -f2- "$TMP_ROOT/cfg.status")"
          case "$st" in
            installed) status_line "${GREEN}${G_OK}${NC}" config installed "$det" ;;
            missing) status_line "${YELLOW}${G_SKIP}${NC}" config missing "$det" ;;
            *) status_line "${YELLOW}~${NC}" config partial "$det" ;;
          esac
          return 0; }
      fi
      if [ -f "$(config_dir)/helpers/trail-autobuild.sh" ]; then
        status_line "${YELLOW}~${NC}" config "present" "not recorded by setup, so uninstall will not touch it"
      else
        status_line "${YELLOW}${G_SKIP}${NC}" config missing "nothing recorded"
      fi ;;
  esac
}

# one more line under copilot: context-mode's doctor for copilot-cli
copilot_cm_status() {
  local why
  why="$(cm_copilot_blocker)"
  if [ -n "$why" ]; then status_line "${YELLOW}${G_SKIP}${NC}" "  context-mode (copilot-cli)" "skipped" "$why"; return 0; fi
  if cm_copilot_wired; then status_line "${GREEN}${G_OK}${NC}" "  context-mode (copilot-cli)" "wired"
  else status_line "${YELLOW}~${NC}" "  context-mode (copilot-cli)" "not wired" "run setup install --only config"; fi
}

do_status() {
  make_tmp
  ensure_source 2>/dev/null || true
  say "${BOLD}Status${NC}"
  local p parts="$SEL"
  [ -n "$parts" ] || parts="$ALL_PARTS"
  for p in $parts; do
    part_status "$p"
    [ "$p" != config ] || { part_status copilot; copilot_cm_status; part_status opencode; }
  done
}

# ---------- uninstall ----------
SETUP_BACKUP=""
# backup_files <label> <file>...: copies the existing files into <config>/backups/agentry-setup/<stamp>-<label>/
backup_files() {
  local label="$1" f dest
  shift
  SETUP_BACKUP="$(config_dir)/backups/agentry-setup/$(date -u '+%Y-%m-%dT%H-%M-%S')-$label"
  for f in "$@"; do
    [ -f "$f" ] || continue
    dest="$SETUP_BACKUP/files$(dirname "$f")"
    mkdir -p "$dest" && cp -p "$f" "$dest/"
  done
  say "    backup: $SETUP_BACKUP"
}

step_remove_config() {
  has_part config || { STEP_REASON="not selected"; return 3; }
  if ! manifest_has config; then STEP_REASON="not installed (nothing recorded by setup)"; return 3; fi
  ensure_source || return 1
  local flag="--write" out rc=0
  [ "$DRY_RUN" = true ] && flag=""
  show_cmd node "$SOURCE_DIR/scripts/apply-global.mjs" --remove "$(manifest_file)" "${flag:-(preview)}"
  # shellcheck disable=SC2086
  out="$(node "$SOURCE_DIR/scripts/apply-global.mjs" --remove "$(manifest_file)" $flag </dev/null 2>&1)" || rc=$?
  printf '%s\n' "$out" | sed 's/^/    /'
  [ "$rc" -eq 0 ] || return 1
  if [ "$DRY_RUN" = true ]; then STEP_REASON="dry run"; return 3; fi
  mf forget config || return 1
}

step_remove_copilot() {
  has_part config || { STEP_REASON="not selected"; return 3; }
  if ! manifest_has copilot; then STEP_REASON="not installed (nothing recorded by setup)"; return 3; fi
  ensure_source || return 1
  local flag="--write" out rc=0
  [ "$DRY_RUN" = true ] && flag=""
  show_cmd node "$SOURCE_DIR/scripts/apply-global.mjs" --remove "$(manifest_file)" --part copilot "${flag:-(preview)}"
  # shellcheck disable=SC2086
  out="$(node "$SOURCE_DIR/scripts/apply-global.mjs" --remove "$(manifest_file)" --part copilot $flag </dev/null 2>&1)" || rc=$?
  printf '%s\n' "$out" | sed 's/^/    /'
  [ "$rc" -eq 0 ] || return 1
  if [ "$DRY_RUN" = true ]; then STEP_REASON="dry run"; return 3; fi
  mf forget copilot || return 1
  # with context-mode selected too, its own step removes that wiring next
  if ! has_part context-mode && manifest_has context-mode copilot; then
    say "    ${YELLOW}note:${NC} context-mode's Copilot wiring is kept: its undo (context-mode setup --remove) also unwires Claude Code. Remove it with: setup uninstall --only context-mode"
  fi
}

step_remove_opencode() {
  has_part config || { STEP_REASON="not selected"; return 3; }
  if ! manifest_has opencode; then STEP_REASON="not installed (nothing recorded by setup)"; return 3; fi
  ensure_source || return 1
  local flag="--write" out rc=0
  [ "$DRY_RUN" = true ] && flag=""
  show_cmd node "$SOURCE_DIR/scripts/apply-global.mjs" --remove "$(manifest_file)" --part opencode "${flag:-(preview)}"
  # shellcheck disable=SC2086
  out="$(node "$SOURCE_DIR/scripts/apply-global.mjs" --remove "$(manifest_file)" --part opencode $flag </dev/null 2>&1)" || rc=$?
  printf '%s\n' "$out" | sed 's/^/    /'
  [ "$rc" -eq 0 ] || return 1
  if [ "$DRY_RUN" = true ]; then STEP_REASON="dry run"; return 3; fi
  mf forget opencode || return 1
}

step_remove_trail() {
  has_part trail || { STEP_REASON="not selected"; return 3; }
  if ! command -v trail >/dev/null 2>&1; then
    if manifest_has trail && [ "$DRY_RUN" != true ]; then ensure_source && mf forget trail; fi
    STEP_REASON="not installed"; return 3
  fi
  if ! trail_wired && ! manifest_has trail settingsFile; then STEP_REASON="not installed (not wired)"; return 3; fi
  make_tmp
  local scratch="$TMP_ROOT/scratch-un" preview paths bad
  mkdir -p "$scratch"
  show_cmd "cd <scratch dir> && trail uninstall"
  preview="$(cd "$scratch" && DO_NOT_TRACK=1 trail uninstall </dev/null 2>&1)" || { printf '%s\n' "$preview" | sed 's/^/    /'; return 1; }
  # only "would remove: /path [machine-wide]" lines; trail also prints a legend line that names [machine-wide]
  paths="$(printf '%s\n' "$preview" | sed -n 's/^.*would remove: \(\/.*\) \[machine-wide\].*$/\1/p')"
  bad="$(printf '%s\n' "$paths" | grep -v '^$' | grep -v "^$HOME/.claude/" || true)"
  printf '%s\n' "$paths" | grep -v '^$' | sed 's/^/    would remove: /' || true
  if [ -n "$bad" ]; then
    say "    ${YELLOW}trail also wired other agents${NC}; setup will not remove those:"
    printf '%s\n' "$bad" | sed 's/^/      /'
    say "    Remove them yourself with: trail uninstall --yes"
    TRAIL_KEPT=true
    STEP_REASON="left alone (other agents wired)"; return 3
  fi
  if [ "$DRY_RUN" = true ]; then STEP_REASON="dry run"; return 3; fi
  backup_files trail-uninstall "$HOME/.claude/settings.json"
  show_cmd "cd <scratch dir> && trail uninstall --yes"
  (cd "$scratch" && DO_NOT_TRACK=1 trail uninstall --yes </dev/null) || return 1
  # trail init wrote this shim as graft-hooks.cjs (trail uninstall removes that name); setup renamed it, so remove it here
  rm -f "$HOME/.claude/helpers/trail-hooks.cjs"
  rmdir "$HOME/.claude/helpers" 2>/dev/null || true
  # the statusline copy setup made, only if still the file it recorded
  local sl rec
  sl="$(config_dir)/helpers/trail-statusline.cjs"
  rec="$(manifest_get trail files)"
  if [ -n "$rec" ] && [ -f "$sl" ]; then
    case "$rec" in *"$(node -e 'process.stdout.write(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex"))' "$sl")"*) rm -f "$sl"; say "    removed $sl" ;; *) say "    kept $sl (changed since install)" ;; esac
    rmdir "$(config_dir)/helpers" 2>/dev/null || true
  fi
  ensure_source && mf forget trail settingsFile hooks files
  return 0
}

# context-mode's own remove leaves its marketplace entry in settings.json, pointing at the npm folder; drop it only when that folder is gone.
clean_cm_marketplace() {
  local f
  f="$(config_dir)/settings.json"
  [ -f "$f" ] || return 0
  node -e 'const fs = require("fs"); const f = process.argv[1]; const s = JSON.parse(fs.readFileSync(f, "utf8"));
    const m = s.extraKnownMarketplaces && s.extraKnownMarketplaces["context-mode"]; if (!m) process.exit(0);
    const dir = (m.source && (m.source.path || m.source.url)) || ""; if (dir && fs.existsSync(dir)) process.exit(0);
    delete s.extraKnownMarketplaces["context-mode"];
    if (!Object.keys(s.extraKnownMarketplaces).length) delete s.extraKnownMarketplaces;
    if (s.enabledPlugins && !Object.keys(s.enabledPlugins).length) delete s.enabledPlugins;
    if (Object.keys(s).length) fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n"); else fs.unlinkSync(f);
    console.log("    removed the leftover context-mode marketplace entry from " + f);' "$f" || true
}

step_remove_context_mode() {
  has_part context-mode || { STEP_REASON="not selected"; return 3; }
  if ! command -v context-mode >/dev/null 2>&1; then STEP_REASON="not installed"; return 3; fi
  if ! cm_wired && ! manifest_has context-mode wired && ! manifest_has context-mode copilot; then STEP_REASON="not installed (not wired)"; return 3; fi
  say "    ${YELLOW}note:${NC} context-mode setup --remove undoes every agent it was set up for, not only Claude Code."
  if [ "$DRY_RUN" = true ]; then
    show_cmd context-mode setup --remove --dry-run --yes --no-input --agents claude-code
    context-mode setup --remove --dry-run --yes --no-input --agents claude-code </dev/null 2>&1 | sed 's/^/    /' || true
    STEP_REASON="dry run"; return 3
  fi
  backup_files context-mode-remove "$(config_dir)/settings.json" "$(config_dir)/.claude.json"
  exec_cmd context-mode setup --remove --yes --no-input --agents claude-code || return 1
  clean_cm_marketplace
  ensure_source && mf forget context-mode wired copilot
  return 0
}

tools_remove_confirmed() {
  [ "$REMOVE_TOOLS" = true ] && return 0
  [ "$YES" = true ] && return 1
  tty_ok || return 1
  [ -n "${MENU_FD:-}" ] || exec 3<"${SETUP_TTY:-/dev/tty}"
  ask "Also remove the CLIs (agentry, trail, context-mode) that setup installed? [y/N]: "
  case "$ANSWER" in y | Y | yes) return 0 ;; esac
  return 1
}

step_remove_tools() {
  local t mgr pkg any=false
  for t in $(selected_tools); do manifest_has "$t" tools && any=true; done
  if [ "$any" = false ]; then STEP_REASON="no tools recorded as installed by setup"; return 3; fi
  if ! tools_remove_confirmed; then STEP_REASON="kept (use --remove-tools to remove them)"; return 3; fi
  for t in $(selected_tools); do
    mgr="$(manifest_get "$t" tools.manager)"
    [ -n "$mgr" ] || continue
    if [ "$t" = trail ] && [ "$TRAIL_KEPT" = true ]; then
      say "    ${YELLOW}kept the trail CLI${NC}: its hooks for other agents still point at it"
      continue
    fi
    pkg="$(pkg_of "$t")"
    if [ "$mgr" = mise ]; then exec_cmd mise unuse -g -y "npm:$pkg" || return 1
    else exec_cmd npm uninstall -g "$pkg" || return 1; fi
    [ "$DRY_RUN" = true ] || mf forget "$t" tools
  done
  [ "$DRY_RUN" = true ] && { STEP_REASON="dry run"; return 3; }
  return 0
}

do_uninstall() {
  [ -n "$SEL" ] || die_usage "choose parts with --all or --only <part>"
  make_tmp
  if [ "$DRY_RUN" != true ]; then ensure_source || return 1; fi
  add_step "Remove config entries" "only what the manifest lists and that still matches" step_remove_config
  add_step "Remove Copilot config" "only what the manifest lists and that still matches" step_remove_copilot
  add_step "Remove OpenCode config" "only what the manifest lists and that still matches" step_remove_opencode
  add_step "Remove trail wiring" "<config>/ hooks and skill of trail" step_remove_trail
  add_step "Remove context-mode wiring" "plugin registration" step_remove_context_mode
  add_step "Remove i-have-adhd" "plugin and always-on flag for each agent recorded" step_remove_adhd
  add_step "Remove env (macOS)" "the LaunchAgent and script setup wrote, and the variables it set" step_remove_env
  add_step "Remove tools" "global CLIs, only with --remove-tools or a yes" step_remove_tools
  print_plan
  run_steps
}

# ---------- menu ----------
tty_ok() {
  local t="${SETUP_TTY:-/dev/tty}"
  [ -r "$t" ] && (: <"$t") 2>/dev/null
}

ask() { # prompt -> sets ANSWER from the menu stream (fd 3)
  printf '%s' "$1" >&2
  ANSWER=""
  IFS= read -r ANSWER <&3 || ANSWER="5"
}

pick_parts() { # prompt; sets SEL from numbers like "1 3"
  local i=1 p n
  for p in $ALL_PARTS; do say "  $i) $p"; i=$((i + 1)); done
  ask "Parts (numbers, e.g. 1 3): "
  SEL=""
  for n in $ANSWER; do
    i=1
    for p in $ALL_PARTS; do
      [ "$i" = "$n" ] && add_part "$p"
      i=$((i + 1))
    done
  done
  [ -n "$SEL" ] || { say "${RED}No parts chosen.${NC}"; return 1; }
}

run_menu() {
  exec 3<"${SETUP_TTY:-/dev/tty}"
  MENU_FD=3
  say "${BOLD}agentry-labs setup${NC}"
  say "  1) Install everything"
  say "  2) Choose parts"
  say "  3) Status"
  say "  4) Uninstall"
  say "  5) Quit"
  ask "Choice [1-5]: "
  case "$ANSWER" in
    1) CMD=install; ALL_FLAG=true; for p in $ALL_PARTS; do add_part "$p"; done; do_install ;;
    2) CMD=install; pick_parts || return 2; do_install ;;
    3) do_status ;;
    4)
      CMD=uninstall
      say "  1) Everything"; say "  2) Choose parts"
      ask "Uninstall [1-2]: "
      if [ "$ANSWER" = 1 ]; then for p in $ALL_PARTS; do add_part "$p"; done; else pick_parts || return 2; fi
      do_uninstall ;;
    5 | "") say "Bye." ;;
    *) say "${RED}Not a choice: $ANSWER${NC}"; return 2 ;;
  esac
}

# ---------- main ----------
main() {
  if [ -z "$CMD" ] && [ -z "$SEL" ]; then
    if tty_ok; then run_menu; return $?; fi
    say "No terminal for the menu. Pass arguments, for example:"
    say "  curl -sSL $SETUP_URL | bash -s -- install --all --yes"
    return 2
  fi
  [ -n "$CMD" ] || CMD=install
  case "$CMD" in
    install) do_install ;;
    uninstall) do_uninstall ;;
    status) do_status ;;
  esac
}

rc=0
main || rc=$?
exit "$rc"
