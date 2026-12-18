# Obsidian

A private Matrix client for Linux, built on [Cinny](https://github.com/cinnyapp/cinny) and wrapped in Electron.

> **Alpha.** Expect rough edges. Calls and streaming haven't had much real-world testing yet.

## What it adds to Cinny

- **Private out of the box.** On first run it turns on:
  - private read receipts;
  - typing indicators and online status hidden;
  - link previews off;
  - media that loads only when you click it;
  - encryption for new rooms.

  It also blocks Element Call's analytics and crash reporting, turns off Chromium's background calls and crash reporter, and keeps your local IP out of calls.
- **Discord-style streaming.** A Go-live picker lets you choose quality (720p, 1080p, 1440p or Source, at 30 or 60 fps) and whether to share sound. It prefers hardware AV1, VP9 or H264 encoding. Viewers double-click a stream to watch it fullscreen.
- **Stream sound without echo.** On PipeWire, shared audio comes from a virtual mic that carries every app's sound except Obsidian's own, so viewers don't hear the call back.
- **Themes.** It comes with themes and a church-year calendar (LCMS), and loads your own CSS from `~/.config/obsidian-matrix/quickCss.css`.
- **Plugins.** Silent typing, clean links (tracking parameters removed), X links sent as fixupx, a Bluesky preview hider, and a blur button for media.
- **1Password.** If the `op` CLI is installed, it fills your Matrix login.
- **Diagnostics.** A report is sent only when you press Send, and you see the full report first.

## Install (Linux)

You need Electron 44 (`electron44` on Arch and CachyOS) and PipeWire with `pactl` and `pw-dump`.

```sh
tar xf obsidian-matrix-0.1.0-alpha.1-linux.tar.gz
cd obsidian-matrix
scripts/install-launcher.sh      # adds Obsidian to your app menu
# or run it directly:
scripts/obsidian-matrix
```

To remove the menu entry, run `scripts/install-launcher.sh --remove`. Your settings live in `~/.config/obsidian-matrix/`.

## Build from source

```sh
scripts/build.sh    # clones Cinny v4.12.8, applies patches/cinny-v4.12.8.patch, builds into app/web
scripts/obsidian-matrix
```

## License

AGPL-3.0, the same as Cinny. Obsidian's changes to Cinny are in `patches/`, and the Electron shell is in `app/`.
Obsidian has no connection to Obsidian.md, the note-taking app.
