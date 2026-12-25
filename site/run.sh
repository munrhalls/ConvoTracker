#!/bin/sh
# Starts TokenCostLens on macOS and Linux: https://tokencostlens.com
#   curl -fsSL https://tokencostlens.com/run.sh | sh
# It writes only to ~/.tokencostlens and never asks for a password.
# 1. Uses the Node on this computer if it is new enough, or downloads the official one.
# 2. Downloads the app if there is a newer one. Offline, it uses the copy from last time.
# 3. Starts the app at 127.0.0.1, which only this computer can reach, and opens the browser.
# Remove everything:  rm -rf ~/.tokencostlens
set -eu

SITE=${TOKENCOSTLENS_SITE:-https://tokencostlens.com}
HOME_DIR=${TOKENCOSTLENS_HOME:-$HOME/.tokencostlens}
NODE_SITE=${TOKENCOSTLENS_NODE_SITE:-https://nodejs.org/dist}
NODE_VERSION=v22.23.2
# From https://nodejs.org/dist/v22.23.2/SHASUMS256.txt
NODE_SUM_linux_x64=b294a556e639d64338823920e5866c21c02741742d2e1529ee1a225c1ec9252a
NODE_SUM_linux_arm64=013b59cfd2819703a6f4a14ab891fc46fc2a4e3f5bcd92de3fb4929b43e35b30
NODE_SUM_darwin_x64=58e99022c2ff89395576cc7fd4d98cea24bb68081475d5f88b801ee8729fb026
NODE_SUM_darwin_arm64=61130f394c1630d211dd50aecc4353d379480f36d3ac913cd85dbba1aed585c6

say() { printf '%s\n' "$*"; }
stop() { printf '%s\n' "$*" >&2; exit 1; }
get() { curl -fsSL --connect-timeout 10 --retry 2 -o "$2" "$1"; }
sum() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1; }
new_enough() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=23?0:1)' >/dev/null 2>&1; }

find_node() {
  NODE=$(command -v node || true)
  if [ -n "$NODE" ] && new_enough "$NODE"; then return; fi
  NODE=$HOME_DIR/node-$NODE_VERSION/bin/node
  if [ -x "$NODE" ] && new_enough "$NODE"; then return; fi
  case $(uname -m) in
    x86_64 | amd64) cpu=x64 ;;
    aarch64 | arm64) cpu=arm64 ;;
    *) stop "There is no ready-made Node for this processor ($(uname -m)). Install Node 22.23 or later, then run this command again." ;;
  esac
  case $os-$cpu in
    linux-x64) want=$NODE_SUM_linux_x64 ;;
    linux-arm64) want=$NODE_SUM_linux_arm64 ;;
    darwin-x64) want=$NODE_SUM_darwin_x64 ;;
    darwin-arm64) want=$NODE_SUM_darwin_arm64 ;;
  esac
  name=node-$NODE_VERSION-$os-$cpu
  say "Downloading Node (about 50 MB, only once)…"
  get "$NODE_SITE/$NODE_VERSION/$name.tar.gz" "$WORK/node.tar.gz" || stop "Node could not be downloaded. Check the internet connection, then run this command again."
  [ "$(sum "$WORK/node.tar.gz")" = "$want" ] || stop "The downloaded Node is not the official file (its SHA-256 differs). Nothing was installed."
  tar -xzf "$WORK/node.tar.gz" -C "$WORK"
  new_enough "$WORK/$name/bin/node" || stop "The official Node does not run on this system. Install Node 22.23 or later, then run this command again."
  rm -rf "$HOME_DIR/node-$NODE_VERSION"
  mv "$WORK/$name" "$HOME_DIR/node-$NODE_VERSION"
}

find_app() {
  have=$(cat "$HOME_DIR/app/.sum" 2>/dev/null || true)
  if get "$SITE/tokencostlens.tar.gz.sha256" "$WORK/want" 2>"$WORK/error"; then
    want=$(cut -d ' ' -f 1 "$WORK/want")
    if [ -n "$have" ] && [ "$want" = "$have" ]; then return; fi
    if get "$SITE/tokencostlens.tar.gz" "$WORK/app.tar.gz"; then
      [ "$(sum "$WORK/app.tar.gz")" = "$want" ] || stop "The downloaded app is damaged or was changed (its SHA-256 differs). Nothing was installed. Try again in a few minutes."
      mkdir "$WORK/app"
      tar -xzf "$WORK/app.tar.gz" -C "$WORK/app"
      say "$want" > "$WORK/app/.sum"
      rm -rf "$HOME_DIR/app"
      mv "$WORK/app" "$HOME_DIR/app"
      return
    fi
  fi
  [ -n "$have" ] || cat "$WORK/error" >&2
  [ -n "$have" ] || stop "TokenCostLens could not be downloaded. Check the internet connection, then run this command again."
  say "No connection to $SITE. Starting the copy from last time."
}

# free, running (TokenCostLens already runs there) or taken.
port_state() {
  code=0
  page=$(curl -s --noproxy '*' --max-time 3 "http://127.0.0.1:$1/" 2>/dev/null) || code=$?
  case $page in *'<title>TokenCostLens'*) echo running; return ;; esac
  if [ "$code" = 7 ]; then echo free; else echo taken; fi
}
open_browser() {
  if [ "$os" = darwin ]; then open "$1" >/dev/null 2>&1 || true
  elif [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v xdg-open >/dev/null; then xdg-open "$1" >/dev/null 2>&1 || true; fi
}

main() {
  case $(uname -s) in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) stop "This command is for macOS and Linux. For Windows, see $SITE" ;;
  esac
  for tool in curl tar gzip; do command -v "$tool" >/dev/null || stop "This needs the program $tool. Install it, then run this command again."; done
  port=${TOKENCOSTLENS_PORT:-4317} last=$((${TOKENCOSTLENS_PORT:-4317} + 9))
  while :; do
    case $(port_state "$port") in
      running) say "TokenCostLens is already running: http://127.0.0.1:$port"; open_browser "http://127.0.0.1:$port"; exit 0 ;;
      free) break ;;
    esac
    [ "$port" -lt "$last" ] || stop "Other programs use the ports up to $last. Choose another one: curl -fsSL $SITE/run.sh | TOKENCOSTLENS_PORT=5000 sh"
    port=$((port + 1))
  done
  umask 077
  mkdir -p "$HOME_DIR/data"
  WORK=$(mktemp -d "$HOME_DIR/work.XXXXXX")
  trap 'rm -rf "$WORK"' EXIT
  trap 'exit 130' INT TERM HUP
  find_node
  find_app
  rm -rf "$WORK"
  trap - EXIT INT TERM HUP
  url=http://127.0.0.1:$port
  printf '\n  Stop:    Ctrl+C\n  Remove:  rm -rf %s\n\n' "$HOME_DIR"
  # Opens the browser once the app answers. $$ becomes the app: when it stops, so does this.
  (
    tries=0
    while [ "$tries" -lt 150 ] && kill -0 $$ 2>/dev/null; do
      if [ "$(port_state "$port")" = running ]; then open_browser "$url"; exit; fi
      tries=$((tries + 1))
      sleep 0.2
    done
  ) </dev/null &
  TOKENCOSTLENS_DATA=$HOME_DIR/data exec "$NODE" "$HOME_DIR/app/server.mjs" "$port" </dev/null
}
# The last line starts it, so half a download does nothing.
main
