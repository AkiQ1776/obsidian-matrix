#!/usr/bin/env bash
# Makes the Linux x64 downloads in release/: .deb and AppImage with official Electron inside,
# and an Arch package that uses Arch's own electron44 package. Usage: scripts/build.sh && scripts/package.sh
# Needs: curl unzip bsdtar ar xz zstd
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ELECTRON=44.11.2
VERSION="$(sed -n 's/.*"version": "\(.*\)".*/\1/p' "$ROOT/app/package.json")"
DEBVER="$(echo "$VERSION" | sed 's/-\([a-z]*\)\./~\1/')"      # 0.1.0~alpha2: sorts before 0.1.0
ARCHVER="$(echo "$VERSION" | sed 's/-\([a-z]*\)\./\1/')-1"    # 0.1.0alpha2-1: same
URL="https://github.com/electron/electron/releases/download/v$ELECTRON"
HOME_URL="https://github.com/AkiQ1776/obsidian-matrix"
WHO="AkiQ1776 <306378880+AkiQ1776@users.noreply.github.com>"
DESC="Private Matrix client with calls and screen share"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/obsidian-matrix-build"
OUT="$ROOT/release"
[ -f "$ROOT/app/web/index.html" ] || { echo "Run scripts/build.sh first" >&2; exit 1; }
umask 022
mkdir -p "$CACHE" "$OUT"; rm -f "$OUT"/*
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

zip="electron-v$ELECTRON-linux-x64.zip"
[ -f "$CACHE/$zip" ] || curl -fL "$URL/$zip" -o "$CACHE/$zip"
curl -sfL "$URL/SHASUMS256.txt" -o "$WORK/sums"
(cd "$CACHE" && grep " \*\?$zip\$" "$WORK/sums" | sha256sum -c -)
tool="$CACHE/appimagetool"
if [ ! -f "$tool" ]; then
  curl -fL https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage -o "$tool.part"
  mv "$tool.part" "$tool"
fi
chmod +x "$tool"

# The app itself
A="$WORK/app"; mkdir -p "$A/scripts" "$A/electron"
(cd "$ROOT" && git ls-files -z app LICENSE README.md | xargs -0 cp --parents -t "$A")
cp "$ROOT/scripts/obsidian-matrix" "$A/scripts/"
cp -r "$ROOT/app/web" "$A/app/"
find "$A/app/web" -name '*.map' -delete
find "$A/app/web" -name 'Twemoji*.ttf' -delete   # fallback for browsers without woff2
unzip -q "$CACHE/$zip" -d "$A/electron"
find "$A/electron/locales" -name '*.pak' ! -name en-US.pak -delete   # main.js always runs in en-US
gzip -9n "$A/electron/LICENSES.chromium.html"
chmod -R u=rwX,go=rX "$A"; chmod 755 "$A/scripts/obsidian-matrix"

# Installed layout, shared by the .deb and the Arch package
P="$WORK/pkg"
mkdir -p "$P/opt" "$P/usr/bin" "$P/usr/share/applications" "$P/usr/share/icons/hicolor/512x512/apps" "$P/usr/share/licenses/obsidian-matrix"
cp -r "$A" "$P/opt/obsidian-matrix"
chmod 4755 "$P/opt/obsidian-matrix/electron/chrome-sandbox"   # works where user namespaces are blocked (Ubuntu)
ln -s /opt/obsidian-matrix/scripts/obsidian-matrix "$P/usr/bin/obsidian-matrix"
sed 's|@RUN@|obsidian-matrix|' "$ROOT/obsidian-matrix.desktop.in" > "$P/usr/share/applications/obsidian-matrix.desktop"
cp "$ROOT/app/icon.png" "$P/usr/share/icons/hicolor/512x512/apps/obsidian-matrix.png"
cp "$ROOT/LICENSE" "$P/usr/share/licenses/obsidian-matrix/"
chmod 644 "$P/usr/share/applications/"* "$P/usr/share/icons/hicolor/512x512/apps/"* "$P/usr/share/licenses/obsidian-matrix/"*
KB="$(du -sk "$P" | cut -f1)"

# .deb
D="$WORK/deb"; mkdir -p "$D/c"
cat > "$D/c/control" <<E
Package: obsidian-matrix
Version: $DEBVER
Architecture: amd64
Maintainer: $WHO
Installed-Size: $KB
Depends: libgtk-3-0t64 | libgtk-3-0, libnss3, libasound2t64 | libasound2, libgbm1, fontconfig
Recommends: pulseaudio-utils, pipewire-bin, pipewire-pulse, xdg-utils
Section: net
Priority: optional
Homepage: $HOME_URL
Description: $DESC
E
echo 2.0 > "$D/debian-binary"
tar -C "$D/c" --owner=0 --group=0 --numeric-owner -cJf "$D/control.tar.xz" ./control
tar -C "$P" --owner=0 --group=0 --numeric-owner -c . | xz -9e > "$D/data.tar.xz"
(cd "$D" && ar rc "$OUT/obsidian-matrix_${DEBVER/\~/-}_amd64.deb" debian-binary control.tar.xz data.tar.xz)

# Arch package. Written by hand: makepkg would record this PC's package list and paths.
rm -r "$P/opt/obsidian-matrix/electron"
KB="$(du -sk "$P" | cut -f1)"
cat > "$P/.PKGINFO" <<E
pkgname = obsidian-matrix
pkgbase = obsidian-matrix
xdata = pkgtype=pkg
pkgver = $ARCHVER
pkgdesc = $DESC
url = $HOME_URL
builddate = $(date +%s)
packager = $WHO
size = $((KB * 1024))
arch = x86_64
license = AGPL-3.0-only
depend = electron44
depend = ttf-font
optdepend = libpulse: sound in screen shares
optdepend = pipewire: sound in screen shares
optdepend = pipewire-pulse: sound in screen shares
E
chmod 644 "$P/.PKGINFO"
(cd "$P"
 own="--uid 0 --gid 0 --uname root --gname root"
 bsdtar -czf .MTREE $own --format=mtree --options='!all,use-set,type,uid,gid,mode,time,size,sha256,link' .PKGINFO opt usr
 bsdtar -cf - $own .MTREE .PKGINFO opt usr | zstd -q --ultra -22 -o "$OUT/obsidian-matrix-$ARCHVER-x86_64.pkg.tar.zst")

# AppImage
cp "$P/usr/share/applications/obsidian-matrix.desktop" "$A/"
cp "$ROOT/app/icon.png" "$A/obsidian-matrix.png"
printf '#!/bin/sh\nexec "$(dirname "$(readlink -f "$0")")/scripts/obsidian-matrix" "$@"\n' > "$A/AppRun"; chmod 755 "$A/AppRun"
ARCH=x86_64 "$tool" --appimage-extract-and-run --no-appstream --comp zstd --mksquashfs-opt -Xcompression-level --mksquashfs-opt 22 --mksquashfs-opt -b --mksquashfs-opt 1M "$A" "$OUT/Obsidian-Matrix-$VERSION-x86_64.AppImage" > "$WORK/ai.log" 2>&1 || { tail -20 "$WORK/ai.log"; exit 1; }

(cd "$OUT" && sha256sum *.deb *.zst *.AppImage | tee SHA256SUMS)
