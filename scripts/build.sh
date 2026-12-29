#!/usr/bin/env bash
# Builds the client's web bundle and copies it into app/web, which main.js serves first.
# Usage: scripts/build.sh            (npm ci only when client/node_modules is missing)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Fresh checkout: fetch the base client (pinned) and apply Obsidian's changes to it.
if [ ! -d "$ROOT/client" ]; then
  git clone --depth 1 --branch v4.12.8 https://github.com/cinnyapp/cinny.git "$ROOT/client"
  git -C "$ROOT/client" apply "$ROOT/patches/client.patch"
fi
cd "$ROOT/client"
[ -d node_modules ] || npm ci --no-audit --no-fund
npm run build
rm -rf "$ROOT/app/web.new"
cp -r dist "$ROOT/app/web.new"
node "$ROOT/scripts/tune-call.js" "$ROOT/app/web.new"
rm -rf "$ROOT/app/web"
mv "$ROOT/app/web.new" "$ROOT/app/web"
for f in "$ROOT"/app/*.js; do node --check "$f"; done
echo "Built: $ROOT/app/web ($(du -sh "$ROOT/app/web" | cut -f1))"
