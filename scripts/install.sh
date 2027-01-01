#!/bin/sh
set -eu

NODE_VERSION=26.13.0
PNPM_VERSION=10.24.0
UV_VERSION=0.12.3
SOURCE=${BLUEBOX_SOURCE:-https://codeload.github.com/NubsCarson/bluebox/tar.gz/refs/heads/main}
HOME_DIR=${BLUEBOX_HOME:-$HOME/.local/share/bluebox}
BIN_DIR=$HOME/.local/bin
bridge=${BLUEBOX_BRIDGE:-${BLUEBOX_VOICES:-yes}}

say() { printf '%s\n' "$*"; }
stop() {
  printf 'Bluebox was not installed: %s\n' "$*" >&2
  exit 1
}

node_checksum() {
  case $1 in
    darwin-arm64) echo d38bd5e5a2ddce6bbb5ce45e46e208337da4d51fffe611e567fd32073d6439f6 ;;
    darwin-x64) echo 525c9b29bb0263d687de60a4cec0e2a6db876a8eb032369e5795eca71e7c358e ;;
    linux-arm64) echo 439e9c438acdf6a6ffe47418da709153d66c4bed812e30a473faacb107dd2791 ;;
    linux-x64) echo 5848553868b402d3fabb5b09270649977780a390f832155721025a08b5104455 ;;
    *) stop "there is no ready-made Node for $1" ;;
  esac
}

computer() {
  case $(uname -s) in
    Darwin) system=darwin ;;
    Linux) system=linux ;;
    *) stop "this script works on macOS and Linux" ;;
  esac
  case $(uname -m) in
    arm64 | aarch64) chip=arm64 ;;
    x86_64 | amd64) chip=x64 ;;
    *) stop "this script works on 64-bit Arm and Intel chips" ;;
  esac
  echo "$system-$chip"
}

checksum() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

get_node() {
  if command -v node >/dev/null 2>&1 && [ "$(node -p 'Number(process.versions.node.split(".")[0]) >= 26')" = true ]; then
    NODE_DIR=$(dirname "$(command -v node)")
    return
  fi
  kind=$(computer)
  NODE_DIR=$HOME_DIR/node-v$NODE_VERSION/bin
  [ -x "$NODE_DIR/node" ] && return
  wanted=$(node_checksum "$kind")
  say "Getting Node $NODE_VERSION from nodejs.org"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-$kind.tar.gz" -o "$work/node.tar.gz"
  [ "$(checksum "$work/node.tar.gz")" = "$wanted" ] || stop "the Node download does not match its checksum"
  mkdir -p "$work/node"
  tar -xzf "$work/node.tar.gz" -C "$work/node" --strip-components 1
  "$work/node/bin/node" --version >/dev/null 2>&1 ||
    stop "Node does not start here. On Debian or Ubuntu run: sudo apt install libatomic1, then try again"
  rm -rf "$HOME_DIR/node-v$NODE_VERSION"
  mv "$work/node" "$HOME_DIR/node-v$NODE_VERSION"
}

check_bridge() {
  if [ "$(uname -s)" != Darwin ]; then
    say "This computer is not a Mac, so nobody can be called from it. Calls need an iPhone and a Mac with an Apple chip and macOS 14.4 or newer."
  fi
  if [ "$bridge" = no ]; then return; fi
  if [ "$(uname -s)" = Darwin ] && [ "$(uname -m)" != arm64 ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" != 1 ]; then
    stop "calls need a Mac with an Apple chip, such as M1 or newer, and this one has another chip"
  fi
  if [ "$(uname -s)" = Darwin ] && ! sw_vers -productVersion | awk -F. '{ exit !($1 > 14 || ($1 == 14 && $2 >= 4)) }'; then
    stop "calls need macOS 14.4 or newer. This Mac has $(sw_vers -productVersion). Update it under System Settings, General, Software Update, then run this same line again"
  fi
  if [ "$(uname -s)" = Darwin ] && ! xcode-select -p >/dev/null 2>&1; then
    xcode-select --install >/dev/null 2>&1 || true
    stop "this Mac needs Apple's command line tools first. A window has opened for them: press Install there. It takes about ten minutes. Then run this same line again"
  fi
  command -v bash >/dev/null 2>&1 || stop "the sound bridge needs bash. Install it, or set BLUEBOX_BRIDGE=no"
}

build_bridge() {
  if ! BLUEBOX_COMMAND=$BIN_DIR/bluebox bash "$app/packages/voice/native/setup-voice-env.sh" "$@" >"$work/bridge.txt" 2>&1; then
    tail -n 12 "$work/bridge.txt" >&2
    cat "$work/bridge.txt" >>"$HOME_DIR/install.log"
    stop "the part for the phone line could not be built. Apple's command line tools may be too old: update them under System Settings, General, Software Update, then run this same line again"
  fi
}

get_bridge() {
  if [ "$bridge" = no ]; then
    say "Leaving out the sound bridge, so no calls from this computer. Run this script again without BLUEBOX_BRIDGE=no to add it."
    return
  fi
  if ! command -v uv >/dev/null 2>&1; then
    say "Getting uv $UV_VERSION from astral.sh"
    curl -fsSL "https://astral.sh/uv/$UV_VERSION/install.sh" -o "$work/uv.sh"
    UV_UNMANAGED_INSTALL=$HOME_DIR/tools/bin sh "$work/uv.sh" >/dev/null
  fi
  say "Setting up the sound bridge to your phone line in ${BLUEBOX_DATA_DIR:-$HOME/.bluebox}"
  build_bridge
  if grep -q "from an older Bluebox" "$work/bridge.txt"; then
    say "The part that presses Call and End is from an older Bluebox, so it is built again. macOS will ask once more for its switch."
    build_bridge --rebuild-helper
  fi
}

only_once() {
  lock=$HOME_DIR/installing
  other=$(cat "$lock" 2>/dev/null || true)
  if [ -n "$other" ] && kill -0 "$other" 2>/dev/null; then
    lock=
    stop "it is being installed already, by process $other. Wait a few minutes until $BIN_DIR/bluebox is there. Nothing has to be started again"
  fi
  echo $$ >"$lock"
}

connect_the_agent() {
  "$BIN_DIR/bluebox" apps connect 2>/dev/null ||
    say "To give it to your AI agent, run $BIN_DIR/bluebox apps, and then $BIN_DIR/bluebox apps connect with its name."
}

main() {
  command -v curl >/dev/null 2>&1 || stop "it needs curl"
  check_bridge
  mkdir -p "$HOME_DIR/cache" "$BIN_DIR" 2>/dev/null && [ -w "$HOME_DIR" ] && [ -w "$BIN_DIR" ] ||
    stop "it cannot write into $HOME_DIR and $BIN_DIR. An AI agent in a sandbox asks for leave to run this line outside of it"
  export XDG_CACHE_HOME="$HOME_DIR/cache" XDG_STATE_HOME="$HOME_DIR/cache/state" npm_config_cache="$HOME_DIR/cache/npm" NODE_COMPILE_CACHE="$HOME_DIR/cache/node" UV_PYTHON_INSTALL_DIR="$HOME_DIR/tools/python"
  work=
  app=
  trap 'rm -rf ${work:+"$work"} ${app:+"$app"} ${lock:+"$lock"}' EXIT
  trap 'exit 1' INT TERM
  only_once
  work=$(mktemp -d "$HOME_DIR/work.XXXXXX")

  say "Bluebox goes into $HOME_DIR and the command into $BIN_DIR/bluebox. It takes one to six minutes."
  say "An AI agent that runs this: give it ten minutes, or let it run in the background."
  get_node
  PATH=$HOME_DIR/tools/node_modules/.bin:$HOME_DIR/tools/bin:$NODE_DIR:$PATH
  export PATH

  say "Getting Bluebox"
  curl -fsSL "$SOURCE" -o "$work/bluebox.tar.gz"
  app=$HOME_DIR/app-$(date +%Y%m%d%H%M%S)
  mkdir "$app"
  tar -xzf "$work/bluebox.tar.gz" -C "$app" --strip-components 1
  if [ -f "$HOME_DIR/current/.env" ]; then cp -p "$HOME_DIR/current/.env" "$app/.env"; fi
  npm install --silent --no-fund --no-audit --prefix "$HOME_DIR/tools" "pnpm@$PNPM_VERSION"

  say "Building it."
  (
    cd "$app"
    if ! { pnpm install --frozen-lockfile --store-dir "$HOME_DIR/packages" && pnpm build; } >"$HOME_DIR/install.log" 2>&1; then
      tail -n 20 "$HOME_DIR/install.log" >&2
      exit 1
    fi
  ) || stop "building it failed. The whole story is in $HOME_DIR/install.log"
  get_bridge

  before=$(readlink "$HOME_DIR/current" 2>/dev/null || true)
  ln -sfn "$app" "$HOME_DIR/current"
  cat >"$BIN_DIR/bluebox" <<END
#!/bin/sh
export BLUEBOX_COMMAND="~/.local/bin/bluebox"
exec "$NODE_DIR/node" "$HOME_DIR/current/packages/cli/src/main.ts" "\$@"
END
  chmod 755 "$BIN_DIR/bluebox"
  for old in "$HOME_DIR"/app-*; do
    [ "$old" = "$app" ] || [ "$old" = "$before" ] || rm -rf "$old"
  done
  app=

  say ""
  say "Bluebox is installed."
  if [ -n "$before" ]; then say "This was an update. The one that is awake makes room for it by itself when no call is running."; fi
  connect_the_agent
  say ""
  if [ "$(uname -s)" = Darwin ]; then
    say "An AI agent goes on now, in this same chat:"
    say "  1. Read $HOME_DIR/current/skills/bluebox/SKILL.md, it is short."
    say "  2. Run: $BIN_DIR/bluebox do setup_next"
    say "     It opens one window after the other and says what to tell the person. Nobody types anything here."
  else
    say "An AI agent stops here and tells its person: Bluebox belongs on a Mac with an iPhone, and the same line installs it there. Here nobody can be called, and nothing has to be set up."
  fi
  say "A person without an agent starts with: $BIN_DIR/bluebox serve, and then in a second window: $BIN_DIR/bluebox console"
}

main "$@"
