# Obsidian

A Matrix client for Linux with encrypted calls and screen sharing that has sound. No connection to Obsidian.md, the notes app.

Still an alpha. Calls and streaming work on Linux but haven't seen much real use yet.

![A call with a shared screen and two cameras](docs/call.png)

## Screen sharing

Pick a quality (720p up to source, 30 or 60 fps) and which apps your viewers should hear. Obsidian's own sound is left out, so nobody hears themselves back.

<img src="docs/go-live.png" width="720" alt="Go live window">

Calls in encrypted rooms are end-to-end encrypted, including the camera, the screen and its sound. Calls in unencrypted rooms are not. New rooms are encrypted by default.

Video is H264 and uses the graphics card when it can. If a friend can't see your stream, turn on "Compatible call video" to switch to VP8.

## Other features

- Private defaults: private read receipts, typing and online status hidden, no link previews, media loads on click
- Blocks Element Call's analytics and crash reporting, and keeps your local IP out of calls
- Themes, plus your own CSS in `~/.config/obsidian-matrix/quickCss.css`
- Plugins: silent typing, clean links, fixupx links, Bluesky preview hider, media blur
- Several accounts, one open at a time
- Login fill from 1Password if you have the `op` CLI
- Diagnostics are only sent when you press Send, and you see the report first

<img src="docs/themes.png" width="720" alt="Themes page">

## Install

Downloads are on the [Releases](https://github.com/AkiQ1776/obsidian-matrix/releases) page (x86_64 only). The black theme, several accounts and the app list for stream sound are newer than alpha.2, so build from source if you want those now.

| System | Install |
|---|---|
| Arch, CachyOS, Manjaro | `sudo pacman -U ./obsidian-matrix-*.pkg.tar.zst` |
| Debian, Ubuntu, Mint | `sudo apt install ./obsidian-matrix_*.deb` |
| Others | `chmod +x Obsidian-Matrix-*.AppImage`, then open it |

On Ubuntu 23.10 or newer use the `.deb`, because Ubuntu blocks the AppImage sandbox.

Stream sound needs PipeWire, `pactl`, `pw-dump` and `pw-link`.

## Building

```sh
scripts/build.sh             # fetches Cinny, applies the patch, builds into app/web
scripts/obsidian-matrix      # run it (needs Electron 44)
scripts/install-launcher.sh  # menu entry, --remove to undo
scripts/package.sh           # pacman, deb and AppImage packages
```

## License

AGPL-3.0. Based on [Cinny](https://github.com/cinnyapp/cinny) 4.12.8, with the changes to it in `patches/`.
