#!/usr/bin/env bash
# Remove OmaKarDeck. Keeps browser data and user settings unless --purge is given.
set -euo pipefail

main() {
  [[ $(id -u) -ne 0 ]] || { echo "Run this uninstaller as your normal user, not root." >&2; exit 1; }
  local purge=0 use_systemctl=1 arg
  for arg in "$@"; do
    case "$arg" in
      --purge) purge=1 ;;
      --no-systemctl) use_systemctl=0 ;;
      -h|--help) echo "Usage: uninstall.sh [--purge]"; exit 0 ;;
      *) echo "Unknown option: $arg" >&2; exit 1 ;;
    esac
  done
  local base="$HOME/.local/share/omakardeck"
  local units="$HOME/.config/systemd/user"
  if [[ -L $base ]]; then echo "Refusing to remove a symlinked $base." >&2; exit 1; fi
  if [[ ! -f $base/.omakardeck-installed ]]; then
    echo "No OmaKarDeck installation from this installer was found." >&2
    exit 1
  fi

  local s p
  for s in omakardeck.service omakardeck-raptor-bridge.service omakardeck-omayear-bridge.service; do
    p="$units/$s"
    if [[ -f $p && ! -L $p ]] && grep -q '^# omakardeck-managed' "$p"; then
      if (( use_systemctl )) && command -v systemctl >/dev/null; then
        systemctl --user disable --now "$s" || true
      fi
      rm -f -- "$p"
    fi
  done
  if (( use_systemctl )) && command -v systemctl >/dev/null; then
    systemctl --user daemon-reload || true
  fi
  p="$HOME/.local/bin/omakardeck"
  if [[ -f $p && ! -L $p ]] && grep -q '^# omakardeck-managed' "$p"; then rm -f -- "$p"; fi
  p="$HOME/.local/share/applications/omakardeck.desktop"
  if [[ -f $p && ! -L $p ]] && grep -q '^X-OmaKarDeck=1$' "$p"; then rm -f -- "$p"; fi
  rm -rf -- "$base/app" "$base/previous-app"
  rm -f -- "$base/install.conf" "$base/.omakardeck-installed" "$base/uninstall.sh"
  if (( purge )); then
    rm -rf -- "$base/browser-profile" "$HOME/.config/omakardeck"
  fi
  rmdir -- "$base" 2>/dev/null || true
  echo "OmaKarDeck was uninstalled."
  if (( ! purge )); then echo "Browser data and user settings were kept. Use --purge to remove them."; fi
}
main "$@"
