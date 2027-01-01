#!/usr/bin/env bash
# OmaKarDeck installer for Omarchy. Run as your normal user.
set -euo pipefail

main() {
  local repo="https://github.com/KarPage/omakardeck"
  local base="$HOME/.local/share/omakardeck"
  local units="$HOME/.config/systemd/user"
  local conf="$HOME/.config/omakardeck"
  local desktop="$HOME/.local/share/applications/omakardeck.desktop"
  local bin="$HOME/.local/bin/omakardeck"
  local start=1 raptor=0 year=0 arg c candidate p f
  for arg in "$@"; do
    case "$arg" in
      --no-start) start=0 ;;
      --raptor-bridge) raptor=1 ;;
      --omayear-bridge) year=1 ;;
      -h|--help)
        echo "Usage: install.sh [--no-start] [--raptor-bridge] [--omayear-bridge]"
        return 0 ;;
      *) echo "Unknown option: $arg" >&2; return 1 ;;
    esac
  done
  [[ $(id -u) -ne 0 ]] || { echo "Run this installer as your normal user, not root." >&2; return 1; }
  for c in curl tar python3; do
    command -v "$c" >/dev/null || { echo "Missing $c. Install it with: sudo pacman -S --needed $c" >&2; return 1; }
  done

  local node=""
  for candidate in "$(command -v node || true)" "$HOME/.local/share/mise/shims/node" /usr/bin/node /usr/local/bin/node "$(command -v mise >/dev/null && mise which node 2>/dev/null || true)"; do
    if [[ -n $candidate && -x $candidate ]] && "$candidate" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' 2>/dev/null; then
      node=$candidate; break
    fi
  done
  [[ -n $node ]] || { echo "OmaKarDeck needs Node.js 20 or newer. Install it with: sudo pacman -S --needed nodejs" >&2; return 1; }
  node=$("$node" -p 'process.execPath')

  if (( start )); then
    command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1 || {
      echo "A systemd user session is required. Run this from your Omarchy desktop session." >&2; return 1;
    }
  fi

  if [[ -e $base/app || -L $base/app ]]; then
    if [[ -L $base || -L $base/app ]] || ! { [[ -f $base/.omakardeck-installed ]] || { [[ -f $base/app/dev-server.mjs && -f $base/install.conf ]] && grep -q '^mode=local$' "$base/install.conf"; }; }; then
      echo "Refusing to replace an unrecognized $base/app." >&2; return 1
    fi
  fi
  for p in "$units/omakardeck.service" "$units/omakardeck-raptor-bridge.service" "$units/omakardeck-omayear-bridge.service" "$bin" "$desktop"; do
    if [[ -e $p || -L $p ]]; then
      if [[ -L $p ]] || ! grep -q -e 'omakardeck-managed' -e 'X-OmaKarDeck=1' "$p" 2>/dev/null; then
        echo "Refusing to replace an unrecognized file: $p" >&2; return 1
      fi
    fi
  done

  # Keep optional bridges that an existing installation already uses.
  if [[ -f $base/install.conf ]]; then
    if grep -q '^bridge=1$' "$base/install.conf" && [[ -f $units/omakardeck-raptor-bridge.service ]]; then raptor=1; fi
    if grep -q '^omayear_bridge=1$' "$base/install.conf" && [[ -f $units/omakardeck-omayear-bridge.service ]]; then year=1; fi
  fi

  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
  local src="" here="" self=""
  self=${BASH_SOURCE[0]:-}
  if [[ -n $self && -f $self ]]; then here=$(cd -- "$(dirname -- "$self")" && pwd); fi
  if [[ ${OMAKARDECK_DOWNLOAD:-0} != 1 && -n $here && -f $here/app/dev-server.mjs && -f $here/app/index.html && -f $here/uninstall.sh ]]; then
    src=$here
  else
    echo "Downloading the latest OmaKarDeck..."
    curl -fL --retry 3 "$repo/archive/refs/heads/main.tar.gz" -o "$tmp/deck.tar.gz"
    tar -xzf "$tmp/deck.tar.gz" -C "$tmp"
    src="$tmp/omakardeck-main"
  fi
  [[ -f $src/app/dev-server.mjs && -f $src/app/index.html && -f $src/uninstall.sh ]] || { echo "The downloaded package is incomplete." >&2; return 1; }
  for f in "$src"/app/*.mjs; do "$node" --check "$f"; done

  mkdir -p "$base" "$units" "$HOME/.local/bin" "$HOME/.local/share/applications"
  local stage
  stage=$(mktemp -d "$base/.install.XXXXXX")
  cp -a "$src/app/." "$stage/"
  chmod 755 "$stage"
  cp "$src/uninstall.sh" "$base/uninstall.sh"
  chmod 755 "$base/uninstall.sh"

  if (( raptor || year )); then
    mkdir -p "$conf"
    chmod 700 "$conf"
  fi
  if (( raptor )); then ensure_token "$conf/bridge.token"; fi
  if (( year )); then ensure_token "$conf/omayear.token"; fi

  if [[ -e $base/app ]]; then
    rm -rf -- "$base/previous-app"
    mv "$base/app" "$base/previous-app"
  fi
  mv "$stage" "$base/app"

  {
    cat <<'EOF'
# omakardeck-managed
[Unit]
Description=OmaKarDeck local dashboard server (127.0.0.1:5178)

[Service]
EOF
    echo "ExecStart=$(unit_quote "$node") $(unit_quote "$base/app/dev-server.mjs")"
    echo "Environment=PORT=5178"
    if (( raptor )); then echo "Environment=\"$(unit_escape "OMAKARDECK_BRIDGE_TOKEN_FILE=$conf/bridge.token")\""; fi
    if (( year )); then echo "Environment=\"$(unit_escape "OMAKARDECK_OMAYEAR_TOKEN_FILE=$conf/omayear.token")\""; fi
    cat <<'EOF'
Restart=on-failure
RestartSec=3
NoNewPrivileges=yes
LockPersonality=yes
RestrictRealtime=yes
RestrictAddressFamilies=AF_INET AF_INET6
MemoryMax=160M
CPUQuota=50%

[Install]
WantedBy=default.target
EOF
  } > "$units/omakardeck.service"

  local services=(omakardeck.service)
  if (( raptor )); then
    write_bridge "$units/omakardeck-raptor-bridge.service" "$node" "$base/app/raptor-bridge.mjs" OMAKARDECK_BRIDGE 5179 "$conf/bridge.token"
    services+=(omakardeck-raptor-bridge.service)
  fi
  if (( year )); then
    write_bridge "$units/omakardeck-omayear-bridge.service" "$node" "$base/app/omayear-bridge.mjs" OMAKARDECK_OMAYEAR 5180 "$conf/omayear.token"
    services+=(omakardeck-omayear-bridge.service)
  fi

  cat > "$bin" <<'LAUNCH'
#!/usr/bin/env bash
# omakardeck-managed
set -u
url="http://127.0.0.1:5178/"
if ! curl -fsS --max-time 2 -o /dev/null "$url"; then
  systemctl --user start omakardeck.service || true
  for _ in $(seq 1 30); do
    curl -fsS -s --max-time 1 -o /dev/null "$url" && break
    sleep 0.2
  done
fi
if ! curl -fsS --max-time 2 -o /dev/null "$url"; then
  echo "OmaKarDeck is not responding. Check: journalctl --user -u omakardeck.service" >&2
  command -v notify-send >/dev/null && notify-send OmaKarDeck "The dashboard server did not start." || true
  exit 1
fi
for browser in chromium chromium-browser google-chrome-stable brave brave-browser; do
  if command -v "$browser" >/dev/null; then
    exec "$browser" --app="$url" --class=OmaKarDeck --user-data-dir="$HOME/.local/share/omakardeck/browser-profile" --no-first-run --no-default-browser-check "$@"
  fi
done
exec xdg-open "$url"
LAUNCH
  chmod 755 "$bin"

  python3 - "$desktop" "$bin" <<'PY'
import sys
desktop, exe = sys.argv[1:]
escaped = exe
for ch in ["\\", '"', chr(96), "$"]:
    escaped = escaped.replace(ch, "\\" + ch)
escaped = escaped.replace("%", "%%")
with open(desktop, "w") as f:
    f.write("[Desktop Entry]\nType=Application\nName=OmaKarDeck\n"
            "Comment=Local dashboard for markets, world radio, clocks and system sensors\n"
            f'Exec="{escaped}"\nIcon=utilities-system-monitor\nTerminal=false\n'
            "Categories=Utility;\nStartupWMClass=OmaKarDeck\nX-OmaKarDeck=1\n")
PY
  printf 'mode=local\nbridge=%s\nomayear_bridge=%s\nnode=%s\n' "$raptor" "$year" "$node" > "$base/install.conf"
  touch "$base/.omakardeck-installed"

  if (( start )); then
    systemctl --user daemon-reload
    systemctl --user enable "${services[@]}"
    systemctl --user restart "${services[@]}"
    local ready=0
    for _ in $(seq 1 30); do
      if curl -fs --max-time 1 -o /dev/null http://127.0.0.1:5178/; then ready=1; break; fi
      sleep 0.2
    done
    (( ready )) || { echo "Installed, but the server did not start. Check: journalctl --user -u omakardeck.service" >&2; return 1; }
  fi
  echo "OmaKarDeck is installed. Open OmaKarDeck from your app launcher or run ~/.local/bin/omakardeck."
  echo "Uninstall: ~/.local/share/omakardeck/uninstall.sh"
}

unit_escape() {
  python3 -c 'import sys; print(sys.argv[1].replace("\\", "\\\\").replace("\"", "\\\"").replace("%", "%%"), end="")' "$1"
}
unit_quote() {
  python3 -c 'import sys; s=sys.argv[1].replace("\\", "\\\\").replace("\"", "\\\"").replace("%", "%%").replace("$", "$$"); print(chr(34)+s+chr(34), end="")' "$1"
}

ensure_token() {
  python3 - "$1" <<'PY'
import os, secrets, sys
p = sys.argv[1]
if not os.path.exists(p):
    fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(secrets.token_hex(32) + "\n")
PY
}

write_bridge() {
  local dest=$1 node=$2 script=$3 prefix=$4 port=$5 token=$6
  {
    echo "# omakardeck-managed"
    printf '[Unit]\nDescription=OmaKarDeck optional local bridge (127.0.0.1:%s)\n\n[Service]\n' "$port"
    echo "ExecStart=$(unit_quote "$node") $(unit_quote "$script")"
    echo "Environment=${prefix}_PORT=$port"
    echo "Environment=\"$(unit_escape "${prefix}_TOKEN_FILE=$token")\""
    echo "Environment=OMAKARDECK_ORIGINS=http://127.0.0.1:5178,http://localhost:5178"
    cat <<'EOF'
Restart=on-failure
RestartSec=3
NoNewPrivileges=yes
LockPersonality=yes
RestrictRealtime=yes
RestrictAddressFamilies=AF_INET AF_UNIX
MemoryMax=64M
CPUQuota=20%

[Install]
WantedBy=default.target
EOF
  } > "$dest"
}

main "$@"
