#!/usr/bin/env bash
#
# fleex installer — bootstrap
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/oliviermadre/fleex/main/install.sh | bash
#   bash install.sh
#   curl -fsSL …/install.sh | FLEEX_BRANCH=<branch> bash   # install a branch (tests)
#
# This script only does what has to happen before bun can run the installer:
#   1. Checks git, installs or upgrades bun
#   2. Clones (or pulls) the repo into ~/.fleex/repo, runs bun install, builds @fleex/shared
#   3. Links the CLI and puts ~/.fleex/bin on the PATH
#   4. Hands over to the installer app (packages/installer), which asks the
#      questions and writes the configuration.
#
set -euo pipefail

# ── Config ─────────────────────────────────────────────────────────────────────
FLEEX_HOME="${FLEEX_HOME:-$HOME/.fleex}"
REPO_URL="git@github.com:oliviermadre/fleex.git"
REPO_DIR="$FLEEX_HOME/repo"
# Branch to install. The script fetched by curl can't know which branch it came
# from, so testing a branch before merge needs FLEEX_BRANCH explicitly.
FLEEX_BRANCH="${FLEEX_BRANCH:-main}"
BIN_DIR="$FLEEX_HOME/bin"
CLI_NAME="fleex"
STATE_FILE="$FLEEX_HOME/install-state.json"
LOG_FILE="$FLEEX_HOME/install.log"
INSTALL_COMMAND="curl -fsSL https://raw.githubusercontent.com/oliviermadre/fleex/main/install.sh | bash"
MIN_BUN_VERSION="1.3.5"
SPINNER_PID=""
USER_SHELL=""
RC_FILE=""
CLONED_NOW=false

# ── Colors ─────────────────────────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

# ── OS Detection ───────────────────────────────────────────────────────────────
OS="$(uname -s)"
case "$OS" in
  Darwin) OS_TYPE="macos" ;;
  Linux)  OS_TYPE="linux" ;;
  *)      OS_TYPE="unknown" ;;
esac

# ── TTY Detection (for curl | bash) ───────────────────────────────────────────
# Actually open /dev/tty: in CI it can exist without being openable.
CAN_PROMPT=false
if { : </dev/tty; } 2>/dev/null; then
  CAN_PROMPT=true
fi

# ── Logging ────────────────────────────────────────────────────────────────────
info()  { printf "${BLUE}[fleex]${NC} %s\n" "$*"; }
ok()    { printf "${GREEN}  ✓${NC} %s\n" "$*"; }
warn()  { printf "${YELLOW}  ▲${NC} %s\n" "$*"; }
err()   { printf "${RED}  ✗${NC} %s\n" "$*" >&2; }
die()   { err "$@"; exit 1; }

# A failure before the installer app can run: what failed, what to do, how to
# retry, where the details are. No stack trace.
bootstrap_error() {
  local what="$1"
  local advice="$2"
  ui_spinner_stop
  echo "" >&2
  err "$what"
  printf "    %s\n\n" "$advice" >&2
  printf "    ${BOLD}%s${NC}\n\n" "$INSTALL_COMMAND" >&2
  printf "    ${DIM}Details: %s${NC}\n\n" "${LOG_FILE/#$HOME/~}" >&2
  exit 1
}

# Append a command's output to the install log; return its exit code.
logged() {
  {
    printf '\n── %s (%s)\n' "$*" "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    "$@"
  } >>"$LOG_FILE" 2>&1
}

# ── Spinner ────────────────────────────────────────────────────────────────────
ui_spinner_start() {
  local msg="$1"
  # No animation in CI logs: one line instead of a frame every 100 ms.
  if [ ! -t 2 ]; then
    printf "  … %s\n" "$msg" >&2
    return
  fi
  local spin_chars='⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'
  (
    i=0
    while true; do
      i=$(( (i + 1) % ${#spin_chars} ))
      # bash 3.x compatible substring
      c="$(printf '%s' "$spin_chars" | cut -c$((i+1))-$((i+1)))"
      printf "\r${CYAN}  %s${NC} %s" "$c" "$msg" >&2
      sleep 0.1
    done
  ) &
  SPINNER_PID=$!
}

ui_spinner_stop() {
  if [ -n "$SPINNER_PID" ] && kill -0 "$SPINNER_PID" 2>/dev/null; then
    kill "$SPINNER_PID" 2>/dev/null
    wait "$SPINNER_PID" 2>/dev/null || true
    SPINNER_PID=""
    printf "\r\033[K" >&2
  fi
}

ui_prompt_yn() {
  local question="$1"
  local default="${2:-y}"

  if [ "$CAN_PROMPT" = false ]; then
    echo "$default"
    return
  fi

  local hint
  if [ "$default" = "y" ]; then hint="Y/n"; else hint="y/N"; fi

  local answer
  printf "${BOLD}  ? ${NC}%s ${DIM}[%s]${NC} " "$question" "$hint" >&2
  read -r answer < /dev/tty || answer=""

  if [ -z "$answer" ]; then
    echo "$default"
    return
  fi
  # bash 3.x compatible lowercase
  answer="$(printf '%s' "$answer" | tr '[:upper:]' '[:lower:]')"
  case "$answer" in
    y|yes) echo "y" ;;
    n|no)  echo "n" ;;
    *)     echo "$default" ;;
  esac
}

cleanup() {
  ui_spinner_stop
}
trap cleanup EXIT

# ── Banner ─────────────────────────────────────────────────────────────────────
banner() {
  echo ""
  printf '%b' "${BOLD}${CYAN}"
  cat <<'BANNER'
    __ _
   / _| | ___  _____  __
  | |_| |/ _ \/ _ \ \/ /
  |  _| |  __/  __/>  <
  |_| |_|\___|\___/_/\_\

BANNER
  printf '%b' "${NC}"
  printf "  ${DIM}Setting things up on %s…${NC}\n" "$([ "$OS_TYPE" = macos ] && echo macOS || echo "$OS_TYPE")"
  echo ""
}

# ── git & bun ──────────────────────────────────────────────────────────────────

# Bash 3.x-compatible semver comparison: returns 0 if $1 >= $2
version_gte() {
  local i a b
  IFS=. read -r -a a <<<"$1"
  IFS=. read -r -a b <<<"$2"
  for ((i=0; i<${#b[@]}; i++)); do
    local va="${a[i]:-0}" vb="${b[i]:-0}"
    if (( va > vb )); then return 0; fi
    if (( va < vb )); then return 1; fi
  done
  return 0
}

check_git() {
  if ! command -v git >/dev/null 2>&1; then
    case "$OS_TYPE" in
      macos) err "git is missing. Install the Xcode Command Line Tools: xcode-select --install" ;;
      linux) err "git is missing. Install it: sudo apt install git (or your package manager)" ;;
      *)     err "git is missing. Please install it." ;;
    esac
    die "Then run the same command again."
  fi
  ok "git $(git --version 2>/dev/null | awk '{print $3}')"
}

# The bun installer unpacks a zip: minimal Linux images (Docker) lack unzip.
# Uses sudo only when not already root (containers usually have no sudo).
ensure_unzip() {
  command -v unzip >/dev/null 2>&1 && return 0
  local sudo="" cmd=""
  if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then sudo="sudo "; fi
  if command -v apt-get >/dev/null 2>&1; then cmd="${sudo}apt-get update -qq && ${sudo}apt-get install -y -qq unzip"
  elif command -v dnf >/dev/null 2>&1; then cmd="${sudo}dnf install -y unzip"
  elif command -v yum >/dev/null 2>&1; then cmd="${sudo}yum install -y unzip"
  elif command -v apk >/dev/null 2>&1; then cmd="${sudo}apk add unzip"
  elif command -v brew >/dev/null 2>&1; then cmd="brew install unzip"
  fi
  [ -n "$cmd" ] || die "unzip is required to install bun. Install it with your package manager, then run the same command again."
  info "Installing unzip (needed to install bun)..."
  if ! sh -c "$cmd" >>"$LOG_FILE" 2>&1 || ! command -v unzip >/dev/null 2>&1; then
    die "Couldn't install unzip (needed to install bun). Run: $cmd — then run the same command again."
  fi
  ok "unzip installed"
}

install_bun() {
  ensure_unzip
  info "Installing bun..."
  # bun's own installer prints shell-setup advice that doesn't apply here
  # (we put bun on the PATH ourselves): keep it in the log.
  if ! curl -fsSL https://bun.sh/install 2>>"$LOG_FILE" | bash >>"$LOG_FILE" 2>&1; then
    die "Failed to install bun. Details: ${LOG_FILE/#$HOME/~}. Install manually: https://bun.sh"
  fi
  export BUN_INSTALL="$HOME/.bun"
  export PATH="$BUN_INSTALL/bin:$PATH"
  command -v bun >/dev/null 2>&1 || die "Failed to install bun. Please install manually: https://bun.sh"
  ok "bun $(bun --version) installed"
}

upgrade_bun() {
  info "Upgrading bun..."
  bun upgrade
  command -v bun >/dev/null 2>&1 || die "Failed to upgrade bun. Please upgrade manually: bun upgrade"
  ok "bun upgraded to $(bun --version)"
}

check_bun() {
  if ! command -v bun >/dev/null 2>&1; then
    if [ "$(ui_prompt_yn "Install bun automatically?" "y")" = "y" ]; then
      install_bun
      return
    else
      die "bun is required to continue. Install: https://bun.sh"
    fi
  fi

  local bun_ver
  bun_ver="$(bun --version 2>/dev/null)"
  if ! version_gte "$bun_ver" "$MIN_BUN_VERSION"; then
    warn "bun $bun_ver is too old — fleex requires bun >= $MIN_BUN_VERSION"
    if [ "$(ui_prompt_yn "Upgrade bun automatically?" "y")" = "y" ]; then
      upgrade_bun
    else
      die "bun >= $MIN_BUN_VERSION is required (for Bun.spawn terminal support). Upgrade: bun upgrade"
    fi
    return
  fi
  ok "bun $bun_ver already installed"
}

# ── Repo, dependencies, CLI ────────────────────────────────────────────────────

# Puts an existing checkout on FLEEX_BRANCH (no-op when already on it).
checkout_branch() {
  [ "$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" = "$FLEEX_BRANCH" ] && return 0
  logged git fetch origin "$FLEEX_BRANCH" &&
    { logged git checkout "$FLEEX_BRANCH" || logged git checkout -b "$FLEEX_BRANCH" FETCH_HEAD; }
}

fetch_repo() {
  if git -C "$REPO_DIR" rev-parse --git-dir >/dev/null 2>&1; then
    ui_spinner_start "Pulling the latest fleex…"
    if ! (cd "$REPO_DIR" && checkout_branch && { logged git pull --rebase origin "$FLEEX_BRANCH" || logged git pull origin "$FLEEX_BRANCH"; }); then
      bootstrap_error "Couldn't update fleex (git pull failed)" \
        "Check your connection and local changes in ${REPO_DIR/#$HOME/~}, then run the same command again:"
    fi
    ui_spinner_stop
    ok "Pulled the latest oliviermadre/fleex ($FLEEX_BRANCH)"
  else
    ui_spinner_start "Downloading fleex…"
    if ! logged git clone --branch "$FLEEX_BRANCH" "$REPO_URL" "$REPO_DIR"; then
      bootstrap_error "Couldn't download fleex (git clone failed)" \
        "Check that your SSH key is added to GitHub (ssh -T git@github.com), then run the same command again:"
    fi
    ui_spinner_stop
    CLONED_NOW=true
    # Marks an install in progress: until the installer app finishes, a re-run
    # is a fresh install (with the answers given so far), not an update.
    ( umask 077 && printf '{"status":"in-progress","answers":{}}\n' >"$STATE_FILE" )
    ok "Cloned oliviermadre/fleex ($FLEEX_BRANCH) into ${REPO_DIR/#$HOME/~}"
  fi
}

install_dependencies() {
  local started=$SECONDS
  ui_spinner_start "Installing dependencies (bun install)…"
  if ! (cd "$REPO_DIR" && logged bun install && cd packages/shared && logged bun run build); then
    bootstrap_error "Couldn't install dependencies (bun install failed)" \
      "Check your connection, then run the same command again:"
  fi
  ui_spinner_stop
  ok "Dependencies installed (bun install, $((SECONDS - started)) s)"
}

link_cli() {
  mkdir -p "$BIN_DIR"
  chmod +x "$REPO_DIR/cli/$CLI_NAME"
  ln -sf "$REPO_DIR/cli/$CLI_NAME" "$BIN_DIR/$CLI_NAME"
}

# The user's shell, as a path (/bin/zsh, /usr/bin/fish…). $SHELL is often unset
# in containers (docker exec, su), so fall back to the login shell, then to the
# shell that launched this script.
detect_shell() {
  local sh="${SHELL:-}"
  if [ -z "$sh" ] && command -v getent >/dev/null 2>&1; then
    sh="$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)"
  fi
  if [ -z "$sh" ]; then
    sh="$(ps -o comm= -p "$PPID" 2>/dev/null || true)"
    sh="${sh#-}"
    [ -n "$sh" ] && sh="$(command -v "$sh" 2>/dev/null || echo "$sh")"
  fi
  echo "${sh:-/bin/sh}"
}

# Puts ~/.fleex/bin on the PATH through the shell's rc file. Sets USER_SHELL (path),
# and RC_FILE to the file to reload (empty when the PATH already has it).
setup_path() {
  USER_SHELL="$(detect_shell)"
  RC_FILE=""
  local shell_name
  shell_name="$(basename "$USER_SHELL")"
  if echo "$PATH" | tr ':' '\n' | grep -qx "$BIN_DIR"; then
    return
  fi

  local path_line
  case "$shell_name" in
    zsh)  RC_FILE="$HOME/.zshrc" ;;
    bash)
      if [ -f "$HOME/.bash_profile" ]; then RC_FILE="$HOME/.bash_profile"; else RC_FILE="$HOME/.bashrc"; fi
      ;;
    fish) RC_FILE="$HOME/.config/fish/config.fish" ;;
    *)    RC_FILE="$HOME/.profile" ;;
  esac

  if [ "$shell_name" = "fish" ]; then
    path_line="set -gx PATH \$HOME/.fleex/bin \$PATH"
  else
    # shellcheck disable=SC2016 # written literally to the rc file
    path_line='export PATH="$HOME/.fleex/bin:$PATH"'
  fi

  if [ -f "$RC_FILE" ] && grep -qF '.fleex/bin' "$RC_FILE" 2>/dev/null; then
    return
  fi

  mkdir -p "$(dirname "$RC_FILE")"
  {
    echo ""
    echo "# fleex CLI"
    echo "$path_line"
  } >>"$RC_FILE"
}

# ── Main ───────────────────────────────────────────────────────────────────────

main() {
  banner
  mkdir -p "$FLEEX_HOME"

  check_git
  check_bun
  fetch_repo
  install_dependencies
  link_cli
  setup_path

  # Fresh when the clone happened now, or when a previous install stopped
  # before finishing (install-state.json still there).
  local mode="update"
  if [ "$CLONED_NOW" = true ] || [ -f "$STATE_FILE" ]; then
    mode="fresh"
  fi

  printf '%b  →%b Starting the installer…\n' "$CYAN" "$NC"
  local app="$REPO_DIR/packages/installer/src/main.ts"
  if [ ! -f "$app" ]; then
    bootstrap_error "This fleex version ($FLEEX_BRANCH) has no installer app" \
      "This branch predates the new installer. Pick a branch that has it with FLEEX_BRANCH=<branch>, or run the default command:"
  fi
  # The app tells the user which file to reload: hand it what setup_path did.
  export FLEEX_SHELL="$USER_SHELL" FLEEX_RC_FILE="$RC_FILE"
  if [ "$CAN_PROMPT" = true ]; then
    exec bun "$app" --mode "$mode" </dev/tty
  else
    exec bun "$app" --mode "$mode" --non-interactive
  fi
}

main "$@"
