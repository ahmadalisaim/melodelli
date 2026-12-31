<div align="center">
  <img src="apps/ui/public/favicon.svg" alt="Melodelli" width="96" height="96" />
  <h1>Melodelli</h1>
  <p>
    A self-hosted music player for Windows, macOS, Android, and the web. Stream music, live radio,
    and lossless concerts, shape your sound with a built-in Audio Studio, save tracks for offline
    listening, and keep your library on your own device.
  </p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="License: AGPL-3.0" /></a>
</div>

## Features

- **Search, Voice Search & Spotlight (`Ctrl+K` / `Ctrl+F`)**: Instant suggestions with autocomplete, tabbed results (`All`, `Songs`, `Albums`, `Artists`, `Playlists`, `Videos`), direct link pasting, and optional voice search with an on-demand TinyASR voice pack (`32 MB`, SHA-256 verified, toggleable in **Settings → General**).
- **Home & Explore**: Personalized Home feed, regional charts (29 countries), new releases, and moods & genres.
- **Multi-Source Playback**:
  - YouTube Music catalog & audio streaming with quality selection (`Best`, `Balanced`, `Data saver`).
  - **Live Radio**: 50,000+ worldwide stations via Radio Browser with dynamic mirror discovery & failover, lossless FLAC streams, and saved favorites.
  - **Lossless Concerts**: 16-bit & 24-bit FLAC live recordings from the Internet Archive.
  - **Personal Music Server**: Connect Navidrome, Subsonic, OpenSubsonic, Gonic, or Ampache for raw streaming and synced lyrics.
  - **Local Files**: Scan your own music folders (native OS folder picker on desktop) and play straight from disk.
- **Audio Studio**:
  - 10-band graphic EQ with a live 64-band FFT spectrum visualizer and 11 built-in presets, plus custom saved presets, Undo/Redo, and Hold-to-Compare bypass.
  - Up to 12-band parametric EQ with **AutoEq** headphone search (8,800+ models) and Equalizer APO `.txt` import.
  - Tone & space controls (Bass boost, Clarity, Warmth tube saturation, Room reverb, L/R balance, Mono mixdown, Speed & pitch preserve).
  - Moods & remixes (`Original`, `Slowed`, `Nightcore`, `8D Audio`, `Sing`, `Concert Hall`, `Vinyl Warm`, `Club Bass`).
- **Now Playing & Lyrics**:
  - 3 stage modes: **Cover**, spinning **Vinyl**, and **Orbit** circular FFT visualizer, plus optional music video.
  - Synced lyrics with word-by-word highlight, timing offset (`-1500ms` to `+1500ms`), font scale (`70%`–`150%`), and offline **Original / Hinglish / Both** transliteration for Hindi, Punjabi, and Urdu.
  - Multi-source lyrics resolution: personal server, local sidecar `.lrc`/`.txt`, SQLite cache, LRCLIB, YouTube Music, and Lyrics.ovh.
- **Karaoke**: Live in-browser vocal removal using ONNX Runtime Web (WebGPU/WASM) with UVR MDX-Net models, cached locally for instant replay.
- **Library, Playlists & Backup**:
  - Likes, custom playlists, offline downloads with lyrics, playlist export (`JSON`, `CSV`, `TXT`).
  - Playlist import from YouTube, Spotify, Apple Music, Deezer, Tidal, JioSaavn, Gaana, JSON, CSV, or plain text.
  - Full JSON **Backup & Restore**.
- **Integrations & Extras**:
  - **SponsorBlock**: Skip intros, outros, and non-music sections on YouTube tracks (toggle in **Settings → General**).
  - **ListenBrainz**: Optional listening-history scrobbling with token validation.
  - **Lyrics Translation**: Translate lyrics via Google Translate with a configurable target language.
  - **Wikimedia Commons**: Artist imagery lookup endpoint (`/api/artist-image`).
  - **DNS-over-HTTPS (DoH)**: Built-in Cloudflare → Google fallback resolver test in **Settings → General**.
- **Desktop Experience**:
  - Custom frameless title bar matching the app theme with drag-to-move, double-click maximize, and window controls.
  - Collapsible sidebar (`60px` icon rail) with responsive 4-tab bottom dock on narrow screens and mobile.
  - In-app **Updates** section (GitHub Releases auto-check, optional background download, resumable SHA-256 verified installer) and separate **About** page.
  - Floating **Mini Player** (bottom-right on the active monitor) with 4 cycleable shapes (`strip`, `card`, `square`, `lyrics`).
  - System tray integration with playback controls and optional **Minimize to system tray**.
  - Themes (`Dark`, `Black AMOLED`, `Light`, `Match system`), 10 accent colors, and 5 font families.
- **Stats**: Listening heatmap, streaks, top songs and artists, and forgotten likes.

## Run it

### Prerequisites

- [Node](https://nodejs.org) 22.18+ or [Bun](https://bun.sh), and [pnpm](https://pnpm.io/installation)
- [Rust](https://www.rust-lang.org/tools/install) 1.89+
- For the standalone web version: [yt-dlp](https://github.com/yt-dlp/yt-dlp) on your `PATH` (and [Deno](https://deno.com)). The desktop app manages its own copies automatically.
- For building the desktop app: [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

### Web App

**From source:**

```sh
pnpm install
pnpm web:build
pnpm web:start
```

Open <http://127.0.0.1:4517>. Set `MELODELLI_HOST=0.0.0.0` to expose it on your local network.

**Using a prebuilt web release (`Melodelli-web.zip`):**

1. Download `Melodelli-web.zip` (or `Melodelli_<version>_web.zip`) from the [Releases](https://github.com/ahmadalisaim/melodelli/releases) page.
2. Extract it into a folder (for example `./web`), then point the Melodelli server at it:

```sh
MELODELLI_UI_DIR=./web MELODELLI_HOST=0.0.0.0 cargo run --manifest-path apps/native/server/Cargo.toml --release
```

### Desktop & Mobile Apps

Download prebuilt installers from the [Releases](https://github.com/ahmadalisaim/melodelli/releases) page:

- **Windows**: `Melodelli-Setup.exe`
- **macOS (Apple Silicon)**: `Melodelli.dmg`
- **Android (arm64)**: `Melodelli-<version>.apk`

Or build the desktop installer from source:

```sh
pnpm desktop:build
```

The NSIS installer is written to `apps/native/src-tauri/target/release/bundle/nsis/`.

### Building Releases with GitHub Actions

After committing and pushing your changes to `main`, push a version tag (`v*`) to build all platforms (**Windows**, **macOS Apple Silicon**, **Android**, and **Web zip**) automatically in the cloud:

```sh
# 1. Bump "version" in apps/native/src-tauri/tauri.conf.json
git add apps/native/src-tauri/tauri.conf.json
git commit -m "Bump version to v0.3.10"
git tag v0.3.10
git push origin main
git push origin v0.3.10
```

GitHub Actions creates a **draft** release with `Melodelli-Setup.exe`, `Melodelli.dmg`, `Melodelli-<version>.apk`, and `Melodelli-web.zip`. Review and publish it from the **Releases** page (or run `gh release edit v0.3.10 --draft=false --latest`).

You can also trigger a build without creating a release via **Actions → release → Run workflow**.

### Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `MELODELLI_HOST` | Address the server binds to | `127.0.0.1` |
| `MELODELLI_PORT` | Port the server listens on | `4517` |
| `MELODELLI_DATA_DIR` | Library and cache storage directory | Platform app data folder |
| `MELODELLI_UI_DIR` | Folder containing the built web app (`apps/ui/dist`) | `apps/ui/dist` |
| `MELODELLI_TOKEN` | Optional bearer token for securing remote web access | Unset (open locally) |
| `MELODELLI_YTDLP` | Path to a custom `yt-dlp` binary | `yt-dlp` on `PATH` or desktop managed copy |

## Architecture

Everything runs locally on your own device using a Rust server paired with a React + Vite frontend:

- **UI (`apps/ui`)**: React 19, Vite, TanStack Query, Web Audio DSP engine, and in-browser ONNX Runtime Web karaoke.
- **Server (`apps/native/server`)**: Rust + Axum + SQLite (`rusqlite`). Serves the UI, streams local/external/YouTube audio with byte-range requests, manages downloads, lyrics, settings, backups, and external music sources.
- **Desktop / Mobile Shell (`apps/native`)**: Tauri v2 wrapper embedding the Rust server with a custom title bar, system tray, native folder picker, and floating mini player.
- **Shared Core (`packages/core`)**: Shared TypeScript types, queue logic, lyric/transliteration helpers, and STFT/MDX math.

## License

[AGPL-3.0](LICENSE).

## Disclaimer

Melodelli is not affiliated with YouTube, Google, Spotify, Apple, Deezer, Tidal, or any third-party service. It is intended for personal use; you are responsible for complying with the terms of the services you access and applicable local laws.
