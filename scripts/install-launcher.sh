#!/bin/sh
# Installs the launcher for the current user (menu entry + icon). --remove undoes it.
set -eu
ROOT="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICONS="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/512x512/apps"
if [ "${1:-}" = "--remove" ]; then
  rm -f "$APPS/obsidian-matrix.desktop" "$ICONS/obsidian-matrix.png"
  echo "Launcher removed"; exit 0
fi
chmod +x "$ROOT/scripts/obsidian-matrix"
"$ROOT/scripts/obsidian-matrix" --setup
mkdir -p "$APPS" "$ICONS"
cp "$ROOT/app/icon.png" "$ICONS/obsidian-matrix.png"
sed "s|@RUN@|\"$ROOT/scripts/obsidian-matrix\"|" "$ROOT/obsidian-matrix.desktop.in" > "$APPS/obsidian-matrix.desktop"
update-desktop-database "$APPS" 2>/dev/null || true
echo "Launcher installed: $APPS/obsidian-matrix.desktop"
