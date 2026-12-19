<div align="center">

<img src="src/assets/logo.png" alt="Golden Nanmu Wood Music Logo" width="112" height="112" />

# Golden Nanmu Wood Music · 金丝楠音乐

**Warm obsidian-and-gold aesthetics meets native performance — a cross-platform local lossless music player built with Tauri v2 & Rust.**

[简体中文](README.md) · English · [Changelog](CHANGELOG.md) · [Download Latest](https://github.com/PGD618/Golden-Nanmu-Wood-Music/releases/latest)

[![Latest Release](https://img.shields.io/github/v/release/PGD618/Golden-Nanmu-Wood-Music?style=flat-square&color=d49b38&label=Release)](https://github.com/PGD618/Golden-Nanmu-Wood-Music/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/PGD618/Golden-Nanmu-Wood-Music/total?style=flat-square&color=b8862d&label=Downloads)](https://github.com/PGD618/Golden-Nanmu-Wood-Music/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/PGD618/Golden-Nanmu-Wood-Music/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/PGD618/Golden-Nanmu-Wood-Music/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/PGD618/Golden-Nanmu-Wood-Music?style=flat-square&color=2d6a4f&label=License)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-1f1812?style=flat-square)](#download--installation)
[![Tech Stack](https://img.shields.io/badge/Tauri%20v2-Rust%20%2B%20React%2019-9c6b27?style=flat-square)](#architecture)

</div>

---

<div align="center">
  <img src="docs/screenshots/lyrics.png" alt="Fullscreen Enhanced LRC Karaoke Stage" width="96%" />
  <p><em>Fullscreen Lyrics Stage · 60fps Word-by-Word Karaoke Sweep · Bilingual Toggle · Global ±ms Clock Calibration</em></p>
</div>

## Screenshots

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/library.png" alt="Golden Nanmu Library View" />
      <p align="center"><sub>Music Library Grid · Instant Search, Multi-Sort, Artists & Albums</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/settings.png" alt="Settings and Global Shortcuts Modal" />
      <p align="center"><sub>Settings · Tray Behavior, Lyric Offset Calibration, Multi-Folder & Shortcuts</sub></p>
    </td>
  </tr>
</table>

---

## Features

- **🪵 Dual Theme Aesthetics ("Obsidian Gold" ↔ "Warm Xuan Paper") & Smooth Performance**
  - Instant switching between dark obsidian-gold and warm xuan-paper light themes (synced with native Linux GTK headerbars), paired with an offscreen `48×48` Canvas pre-blurred lyrics backdrop;
  - Collapsible sidebar, global topbar search (`Ctrl+F`), dedicated full-page Settings & minimal About view (with one-click update check), zero heavy `backdrop-blur`, and `content-visibility: auto`.
- **✨ 60fps Enhanced LRC Word-by-Word Lyrics Engine**
  - Full support for `<mm:ss.xx>` / `<mm:ss.xxx>` word anchors, explicit closing `<t_end>` tags, mid-line breath-pause spacing, and graceful whole-line fallback for standard LRC & credit lines;
  - Zero-React-rerender DOM karaoke sweep with 60fps line switching for razor-sharp first-word onset;
  - Automatic bilingual line merging (`<= 50ms`), one-click **translation toggle (`译`)**, and **global `±ms` lyric clock offset calibration** for Bluetooth headphones, external DACs, or Linux PipeWire latency.
- **🎵 Native Lossless Streaming, Real Audio Specs & Smooth Fade**
  - Embedded Rust HTTP/1.1 Range server bound exclusively to `127.0.0.1` with per-launch token authentication and directory allowlisting for instant seeking on 24-bit FLAC/WAV;
  - Extracts real sample rate, bit depth, bitrate, channels, and file size into a bottom-bar `Hi-Res` / `FLAC` specs popover (with reveal-in-file-manager), plus configurable cosine fade-in / fade-out transitions.
- **📂 Recursive Multi-Folder Library & SHA-256 Cover Cache**
  - Persistently manages multiple music directories with async `walkdir` + `spawn_blocking` recursive scanning and `lofty` metadata extraction;
  - Embedded artwork is content-hashed (SHA-256) and deduplicated on disk with `cover.jpg` / `folder.png` fallback.
- **⌨️ Deep Desktop Integration & First-Class Linux Wayland Support**
  - System tray residence, launch-at-login, `MediaSession` OS media controls, and customizable global shortcuts with conflict detection;
  - Native **Linux Wayland** global shortcuts via D-Bus `org.freedesktop.portal.GlobalShortcuts`, plus native GTK `HeaderBar` fixes for tray restore and border rendering.

---

## Download & Installation

Grab the latest native installer from [**GitHub Releases**](https://github.com/PGD618/Golden-Nanmu-Wood-Music/releases/latest):

| Platform | Installer | Notes |
| :--- | :--- | :--- |
| **Windows (x64)** | `*-setup.exe` / `*_zh-CN.msi` | NSIS installer or WiX MSI package |
| **Linux (x64)** | `*.deb` / `*.rpm` / `*.AppImage` | Built on Ubuntu 22.04 for broad glibc compatibility (X11 & Wayland) |
| **macOS (Apple Silicon)** | `*_aarch64.dmg` | For M1 / M2 / M3 / M4 Macs |
| **macOS (Intel)** | `*_x64.dmg` | For Intel-based Macs |

### Quick Platform Notes

- **Ubuntu / Debian (`.deb`)**:
  ```bash
  sudo apt install ./golden-nanmu-wood-music_*_amd64.deb
  ```
- **macOS Gatekeeper warning**: Since open-source builds are currently unsigned, clear the quarantine attribute once after moving the app into `/Applications`:
  ```bash
  xattr -cr "/Applications/金丝楠音乐.app"
  ```
- **Windows SmartScreen**: Click **More info → Run anyway** to proceed with installation.
- **Linux Wayland Global Shortcuts**: Open **Settings** and click the system shortcut authorization button to bind triggers via your desktop's XDG Portal.

---

## Supported Formats

| Category | Details |
| :--- | :--- |
| **Audio** | `FLAC`, `WAV`, `MP3`, `M4A`, `AAC`, `OGG`, `OPUS` |
| **Lyrics Sources** | Sidecar `.lrc` (UTF-8 / UTF-8 BOM / UTF-16 LE & BE) prioritized over embedded audio lyric tags |
| **Enhanced LRC** | Word-level `<mm:ss.xx>` / `<mm:ss.xxx>`, closing `<t_end>`, pause whitespace, `[offset:ms]`, multi-timestamp chorus lines, same-timestamp bilingual lines |

---

## Default Shortcuts

All global shortcuts can be customized in **Settings → Global Shortcuts**:

| Action | Default Shortcut | Scope |
| :--- | :--- | :--- |
| Play / Pause | `Alt + P` (`Space` when focused) | Global / In-app |
| Next Track | `Alt + Right` | Global |
| Previous Track | `Alt + Left` | Global |
| Volume Up | `Alt + Up` | Global |
| Volume Down | `Alt + Down` | Global |
| Focus Search | `Ctrl + F` / `Cmd + F` | In-app |
| Close Fullscreen Lyrics / Modals | `Esc` | In-app |

---

## Architecture

- **Frontend**: React 19 · TypeScript 5 · Vite 7 · Tailwind CSS v4 · Lucide Icons
- **Backend**: Tauri v2 · Rust · `lofty` · `walkdir` · `sha2` · `zbus` (Linux Wayland Portal)

```text
Golden-Nanmu-Wood-Music/
├── src/
│   ├── components/          # Sidebar, LibraryView, PlayerBar, LyricDetailView, QueueDrawer, SettingsModal
│   ├── hooks/               # useLibrary, useAudioPlayer, useSettings, useAmbientCover
│   ├── services/            # tauriBridge, demoData (browser preview demo library)
│   ├── utils/               # lrc (Enhanced LRC parser), shortcuts, format
│   └── types/               # music.ts
├── src-tauri/src/
│   ├── lib.rs               # Tauri commands, tray lifecycle, Linux GTK/Wayland patches
│   ├── scanner.rs           # Async recursive scanner & SHA-256 cover disk cache
│   ├── lyrics.rs            # Multi-encoding .lrc sidecar & embedded tag reader
│   ├── media_server.rs      # Localhost HTTP/1.1 Range streaming server
│   └── wayland_shortcuts.rs # XDG Desktop Portal GlobalShortcuts integration
├── tests/                   # Frontend utility & Enhanced LRC unit tests
├── scripts/                 # Automated changelog-driven release notes generator
└── .github/workflows/       # ci.yml (PR verification) & release.yml (3-OS build pipeline)
```

---

## Development

### Prerequisites

- Node.js 22+ & `pnpm` 12+
- Rust stable toolchain (`rustup`)
- **Linux (Ubuntu / Debian) system packages**:
  ```bash
  sudo apt update && sudo apt install -y \
    libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
    librsvg2-dev libssl-dev libxdo-dev patchelf
  ```

### Commands

```bash
pnpm install                 # Install frontend dependencies
pnpm dev                     # Preview UI in browser (includes built-in demo library)
pnpm tauri dev               # Launch full Tauri desktop app with hot reload
pnpm test                    # Run frontend & Enhanced LRC unit tests
cd src-tauri && cargo test   # Run Rust unit tests
pnpm tauri build             # Build native installer for current platform
```

---

## Roadmap

- [x] Multi-folder recursive scanning, SHA-256 cover cache & embedded HTTP/1.1 Range lossless streaming
- [x] 60fps Enhanced LRC word-by-word karaoke sweep, bilingual toggle & global `±ms` offset calibration
- [x] Automated Windows / Linux (X11 & Wayland) / macOS release builds & changelog generation
- [x] Dual Dark/Light themes, dedicated Settings/About pages, real Hi-Res audio specs card & smooth fade-in/out
- [ ] Local home dashboard, listening statistics & NAS library workflow
- [ ] Floating desktop lyrics & audio spectrum visualizer
- [ ] Package manager submissions (AUR, Homebrew Cask, Scoop, Winget)

---

## Contributing & License

Contributions, bug reports, and feature ideas are welcome via [Issues](https://github.com/PGD618/Golden-Nanmu-Wood-Music/issues) and [Discussions](https://github.com/PGD618/Golden-Nanmu-Wood-Music/discussions). Please check [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.

Licensed under the [MIT License](LICENSE).
