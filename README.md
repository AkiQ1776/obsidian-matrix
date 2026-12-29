# Obsidian

A private Matrix client for Linux, built on [Cinny](https://github.com/cinnyapp/cinny) and wrapped in Electron.

> **Alpha.** Expect rough edges. Calls and streaming with sound work on Linux, but have only been tried in a small number of real calls.

## What it adds to Cinny

- **Private out of the box.** On first run it turns on:
  - private read receipts;
  - typing indicators and online status hidden;
  - link previews off;
  - media that loads only when you click it;
  - encryption for new rooms.

  It also blocks Element Call's analytics and crash reporting, turns off Chromium's background calls and crash reporter, and keeps your local IP out of calls.
- **Discord-style streaming.** A Go-live picker lets you choose quality (720p, 1080p, 1440p or Source, at 30 or 60 fps) and whether to share sound. It prefers hardware AV1, VP9 or H264 encoding. Viewers double-click a stream to watch it fullscreen.
- **Stream sound without echo.** On PipeWire, shared audio comes from a virtual mic that carries every app's sound except Obsidian's own, so viewers don't hear the call back. You can leave single apps out in the Go-live picker or, during a stream, in Settings > Obsidian Plugins.
- **A look of its own.** The default *Obsidian* theme is drawn from the app icon: volcanic-glass panels, frosted and rounded, warm off-white text and ember-orange accents only on focus, selected items and unread markers. It restyles the login page (gem, wordmark, glass card, matrix.org preselected), the sidebar and room list, the Go-live picker and the Element Call screen. The glow is one knob, `--obs-glow` (0 off, 1 subtle, 2 strong), in `app/themes/obsidian.css`.
- **Themes.** It comes with themes and a church-year calendar (LCMS), and loads your own CSS from `~/.config/obsidian-matrix/quickCss.css`.
- **Plugins.** Silent typing, clean links (tracking parameters removed), X links sent as fixupx, a Bluesky preview hider, and a blur button for media.
- **1Password.** If the `op` CLI is installed, it fills your Matrix login.
- **Diagnostics.** A report is sent only when you press Send, and you see the full report first.

## Install (Linux)

Get one file from [Releases](https://github.com/AkiQ1776/obsidian-matrix/releases). Electron is included. All three are for 64-bit PCs (x86_64).

| Your system | File | Install |
|---|---|---|
| Arch, CachyOS, EndeavourOS, Manjaro | `.pkg.tar.zst` | `sudo pacman -U ./obsidian-matrix-*.pkg.tar.zst` |
| Debian, Ubuntu, Mint, Pop!_OS | `.deb` | `sudo apt install ./obsidian-matrix_*.deb` |
| Others (Fedora, openSUSE, ...) | `.AppImage` | `chmod +x Obsidian-Matrix-*.AppImage`, then open it |

On Ubuntu 23.10 and newer use the `.deb`: Ubuntu blocks the sandbox for AppImages.

**Stream sound** needs PipeWire as the sound system, plus `pactl`, `pw-dump` and `pw-link`. Without them you can still share your screen, and Obsidian tells you what is missing.

Your settings live in `~/.config/obsidian-matrix/`.

## Build from source

```sh
scripts/build.sh    # clones Cinny v4.12.8, applies patches/cinny-v4.12.8.patch, builds into app/web
scripts/obsidian-matrix    # uses your installed Electron 44
scripts/install-launcher.sh   # optional: menu entry (--remove undoes it)
scripts/package.sh  # optional: makes the three downloads
```

## License

AGPL-3.0, the same as Cinny. Obsidian's changes to Cinny are in `patches/`, and the Electron shell is in `app/`.
Obsidian has no connection to Obsidian.md, the note-taking app.
