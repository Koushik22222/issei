<div align="center">

<img src="src/logo.png" alt="Issei Logo" width="96" />

# Issei

**A personalized Dynamic Island and control center for Windows 10 & 11.**  
Built with Tauri 2 and Rust — customized from [inrwxyz/inex-island](https://github.com/inrwxyz/inex-island) under **GPL-3.0**.

![Platform](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?style=flat-square&logo=windows)
![Tauri](https://img.shields.io/badge/Tauri-2-FFC131?style=flat-square&logo=tauri)
![Rust](https://img.shields.io/badge/Rust-2021-DEA584?style=flat-square&logo=rust)
![Version](https://img.shields.io/badge/version-1.2.3-brightgreen?style=flat-square)
![License](https://img.shields.io/badge/license-GPLv3-blue?style=flat-square)

<br/><br/>

<a href="https://github.com/Koushik22222/issei/releases/latest">
  <img src="https://img.shields.io/badge/Download%20for%20Windows%20(x64)-Issei_1.2.3_x64--setup.exe-0ea5e9?style=for-the-badge&logo=windows" alt="Download Issei for Windows" />
</a>

[Direct Installer Download (.exe)](https://github.com/Koushik22222/issei/releases/latest/download/Issei_1.2.3_x64-setup.exe) · [All Releases](https://github.com/Koushik22222/issei/releases)

</div>

---

## Download & Install (Windows 10 / 11)

1. Go to [**Releases**](https://github.com/Koushik22222/issei/releases/latest) or click [**Download `Issei_1.2.3_x64-setup.exe`**](https://github.com/Koushik22222/issei/releases/latest/download/Issei_1.2.3_x64-setup.exe).
2. Run the setup `.exe` file (if Windows SmartScreen shows an unknown publisher prompt, click **More info → Run anyway**).
3. Launch **Issei** from the Start Menu or Desktop shortcut.

---

## Features

### The Island (Notch)

- Three display styles: **Bezel** (flat notch on screen top), **Curved** (smooth concave curved ears), and **Floating** (standalone capsule pill below the top edge).
- Three window modes: **Smart** (auto-hides in fullscreen apps and games), **Fixed** (stays visible), and **Ghost** (subtle transparent outline).
- Resting pill content: Clock, Weather, CPU %, RAM %, Battery %, Companion Pet, or an automatic cycle timer.
- Hover expansion widgets: Stretching the pill on hover reveals customizable left and right widgets (Weather, CPU, RAM, GPU, Battery, Disk, or Network speed).
- Microphone privacy indicator: Displays a dot next to the clock whenever any application records audio via Windows Core Audio sessions.
- Appearance customization: Island background color picker, opacity slider, 13 custom font pairings, and UI zoom scaling (100% to 140%).
- Notch media expansion: Switchable **Glass Media Card** (default frosted glass player with blurred album art backdrop, canvas animated sine-wave progress bar, source app badge, and active audio device label) or **Classic** dark ambient card, both with progress seek, 5-band visualizer, audio device selector, and inline volume slider.
- **Animations System**: Dedicated Tray Drop, File Receive (choose between **Radar Card** or classic **Notch Prompt**), and File Send animations — off by default and individually configurable with live previews in Settings.
- Focus timer & Prayer alerts: Shows active timer countdown directly on the pill, plus offline solar/prayer times with a full-length sequential alert loop.

### Pop-ups & System HUDs

- Power & battery alerts: Charger connected / disconnected status, live charging percentage, and customizable low-battery warnings.
- Bluetooth HUD: Device connection alerts with live battery level rings.
- Clipboard toast: Subtle "Copied" alert on clipboard text changes.
- Biometric & lock screen animation: Scanning card animation that transitions into an "Unlocked" check on Windows session unlock.
- File transfer toasts: Incoming file notifications, progress tracking, and transfer complete confirmations.
- Wellness reminders: Water, eye-rest, and posture stretch reminder alerts.
- Configurable sound effects: Individual audio toggle switches for power, Bluetooth, file transfer (both sending and receiving in Quick Share & P2P Link with a synthesized completion chime), and lock states.

### Control Menus

Two distinct layouts, switchable from Settings:

- **Classic Menu**:
  - Wireless tiles: Wi-Fi, Bluetooth, Issei Drop, and File Tray.
  - Smooth volume and brightness slider bars with hardware sync.
  - Audio output device switcher menu.
  - Configurable 7-slot quick action bar (Keep Awake, Mic Mute, Snip Tool, Calendar, Focus Timer, Clipboard, Lock PC, Settings, Calculator, Restart, Quick Notes).

- **Control Deck**:
  - Top header strip with system clock, weather status, **Quick Notes** toggle, compact monochrome battery gauge, and widget toggle.
  - **Spotlight Search**: Smart local search for installed Windows & Store/MSIX apps (with native icons), folders, files, and quick math calculations—plus an integrated browser switcher & dedicated web search mode (Chrome, Edge, Firefox, Brave, Opera, Vivaldi) with keyboard navigation and auto-reset.
  - System performance card: CPU and RAM load rings, battery state, and disk space usage.
  - Action tiles and sliders for network, Bluetooth, P2P transfer, volume, and brightness (with **Keep Awake** in the bottom quick-action row).
  - **Quick Notes & Per-Note Screenshots**: Disk-backed markdown notes (`note.md`, `meta.json`, and per-note `shots/*.png`) with Windows Snip capture (`ms-screenclip:`) auto-attach, clipboard PNG paste (`Ctrl+V`), inline gallery thumbnails and lightbox preview, configurable Win32 global hotkey (`RegisterHotKey`), and a dedicated **Quick Notes** Settings tab.
  - Multi-tab **Widgets Deck**: Black-styled **Weather Deck** (sky solar arc + dark metric cards with unified coordinate/cache sync), Screen Time tracking overview, interactive world clock, speed test tool, Quick Notes, and prayer times.

### Media & Audio

- Windows Media Integration: Reads title, artist, playback status, timeline progress, duration, and album art from active media sessions (Spotify, YouTube / Chrome browsers, media players).
- 5-band audio spectrum visualizer (60 Hz to 16 kHz) powered by native WASAPI loopback 512-point FFT sampling, automatically paused when media stops, when Smart Mode hides the island in fullscreen, or on views without 5-band bars.
- Real-time volume and mute synchronization across Windows audio sessions.
- Audio output switcher: Matched-size, flicker-free switching between default playback devices, synchronized with Classic/Glass media theme.
- Hardware brightness control via WMI, matching Windows Fn keys and action center sliders.

### Connectivity & File Transfer

- **Issei Drop (Quick Share)**: Native Rust implementation of Google Nearby / Quick Share protocols using mDNS discovery, Bluetooth LE beacons, UKEY2 SHA-512 commitment verification, strict sequence-number replay protection, clean transfer disconnect handshakes (`request_safe_to_disconnect`), encrypted peer-to-peer Wi-Fi channels, and completion chimes on both send and receive. Compatible with Android and Windows Quick Share without third-party phone utilities.
- **P2P Link**: Direct PC-to-PC WebRTC encrypted data channel connection with completion sound alerts on send and receive. Establishes serverless connections via QR code image exchange (click to copy, `Ctrl+V` paste, or drag-and-drop).
- **File Tray**: Drag-and-drop file parking shelf on the island. Retains absolute file paths without duplication, enabling drag-out to desktop, file explorer, or apps. Includes color-coded file type icons (`.fico`) with extension badges for documents, media, archives, and code.

### Screen Time & Analytics

- Local disk-backed Screen Time tracking engine in Rust with live midnight rollover (`00:00`) while running continuously.
- Tracks active foreground application usage with 30-day rolling history, automatic pruning, and filtering of temporary installers, uninstallers, setup stubs, and `%TEMP%` paths in both live tracking and stored history.
- Resolves desktop and UWP Store application icons (with cached path lookup).
- Master toggle switch in Settings to disable/enable tracking at any time without data loss.
- Summary display in Settings and Control Deck widgets.

---

## Tech Stack

| Component | Technologies |
| --- | --- |
| **Backend** | Rust (2021 edition), Tauri 2, Windows API (`windows` crate: Core Audio, WLAN, Bluetooth, WinRT Media, Shell, Registry, Windows Event Log), `wmi`, `rustfft`, `tokio` |
| **Quick Share** | `prost` (Protobuf), `p256`, `hkdf`, `aes`, `hmac`, `mdns-sd`, `socket2`, BLE advertisement |
| **Frontend** | Strict TypeScript (ES2022 modules), Vite 8 bundler, modular CSS transitions, WebView2 runtime (zero React / JS UI frameworks) |
| **File Transfer** | Quick Share (Rust), WebRTC data channels for P2P Link |
| **Signaling** | Fully serverless WebRTC signaling via QR code image exchange (copy, paste, or drag-and-drop) |
| **Testing & CI** | Vitest (TypeScript unit tests), Cargo `#[test]` suite, Clippy (`-D warnings`), Playwright + Pixelmatch golden visual regression harness, GitHub Actions |
| **Packaging** | WiX Toolset (`.msi`) and NSIS (`.exe`) installers |

Minimum system requirement: Windows 10 (version 1903+) or Windows 11 with WebView2 Runtime.

---

## Engineering Architecture & Performance

Issei is engineered for minimal idle overhead (low idle CPU usage, disk-backed notes loaded on demand, and reduced WebView2 working-set footprint via `MEMORY_USAGE_TARGET_LEVEL_LOW` and working-set trimming) while preserving smooth native-feeling animations:

- **Fixed-Size Click-Through Win32 Window**: Rather than resizing the HWND on every expand/collapse frame (which causes DWM flicker and lateral jitter), [`src-tauri/src/island_window.rs`](src-tauri/src/island_window.rs) positions the transparent overlay once via `SetWindowPos` and dynamically toggles `set_ignore_cursor_events` from a lightweight cursor hit-poller (`16ms` near the notch bounds, `70ms` elsewhere).
- **Event-Driven over Polling**: Power state (`live.rs`), WMI display brightness (`brightness.rs`), Core Audio session mute/device switches (`audio_events.rs`), Windows SMTC media changes (`media.rs`), Wi-Fi & Bluetooth radios (`radios.rs`), and Win32 hotkeys / session lock events (`native_events.rs`) are pushed to the UI via OS callbacks. Hardware telemetry (`sys_stats.rs`) runs only when stats widgets are active, and WASAPI loopback FFT (`visualizer.rs`) starts paused and auto-suspends whenever audio pauses, Smart Mode fullscreen hides the island, or a non-visualizer view (like Control Deck or Glass Media Card) is active.
- **Privacy & Local-First Storage**: Zero cloud telemetry. Settings stay in WebView2 `localStorage` (`issei.settings.v1`), Quick Notes save locally as plain Markdown + PNG files, Screen Time & app icon caches live in `%LOCALAPPDATA%`, external HTTP widget lookups are restricted in Rust (`webget.rs`) to an explicit HTTPS allowlist, and browser launches validate `http(s)://` URLs without shell interpolation.

For deeper component diagrams and module responsibilities, see [ARCHITECTURE.md](ARCHITECTURE.md) and [SECURITY.md](SECURITY.md).

---

## Project Structure

```
issei/
├── styles-parts/       Modular CSS sheets, assembled into src/styles.css
├── scripts/            Style assembly (build-styles.mjs) and Playwright Golden UI harness
├── tests/              Vitest unit test suite (settings, solar/prayer, currency, spotlight, clipboard, notes, weather-sync)
├── src/
│   ├── js/
│   │   ├── core/       Strict TypeScript core (DOM utilities, typed EventBus, state store, Tauri bridge, views)
│   │   ├── features/   Modular feature engines (animations, spotlight, media, media-glass, notes, tray, controls, widgets, prayer, etc.)
│   │   └── settings/   Modular Settings window pages, Quick Notes manager, live previews, and state bindings
│   ├── types/          Shared domain models and global window augmentation (.d.ts)
│   ├── index.html      Island, Control Deck, and Notch markup
│   ├── settings.html   Standalone Settings application window
│   ├── main.ts         Island entrypoint
│   ├── settings.ts     Settings window bootstrap and event wiring
│   └── shared.ts       Theme token computation, defaults, migrations, and cross-window sync
└── src-tauri/
    ├── src/
    │   ├── main.rs     Tauri setup, command dispatch, window management, system tray
    │   ├── actions.rs  Power/snip/URL/quick actions
    │   ├── audio.rs    Core Audio session endpoints and device switcher
    │   ├── audio_events.rs Core Audio endpoint/volume change notifications
    │   ├── bluetooth.rs Native Windows Bluetooth LE discovery and battery polling
    │   ├── brightness.rs WMI brightness controller
    │   ├── clipboard.rs Clipboard history watcher and DIB/file reader
    │   ├── island_window.rs Fixed window sizing, click-through hit-testing, and cursor probe
    │   ├── live.rs     System event listeners (power, radios, media)
    │   ├── media.rs    Windows SMTC media status, artwork, timeline & browser source detection
    │   ├── native_events.rs Session lock/unlock events and Win32 global hotkey listener
    │   ├── notes.rs    Disk-backed Quick Notes storage, screenshot management, and settings sync
    │   ├── radios.rs   Wi-Fi & Bluetooth adapter state control
    │   ├── screentime.rs Local foreground process monitor, midnight rollover & rolling history
    │   ├── session_history.rs Native Windows Event Log (`wevtapi`) PC session reader
    │   ├── settings_win.rs Settings window lifecycle & sync
    │   ├── sounds.rs   Synthesized status SFX, completion chime, and repeating alarm player
    │   ├── spotlight/  Smart local search index, Windows AppsFolder & icon resolver, math evaluator, and browser launcher
    │   ├── sys_stats.rs CPU, RAM, GPU, disk, battery, and network telemetry
    │   ├── visualizer.rs System output capture and 5-band FFT pipeline
    │   ├── volume.rs   System & per-app audio session volume control
    │   ├── webget.rs   Allowlisted HTTPS widget fetcher
    │   ├── wifi.rs     WLAN scanning and profile management
    │   └── quick_share/ Google Nearby protocol implementation
    ├── Cargo.toml
    └── tauri.conf.json
```

---

## Building & Testing from Source

### Prerequisites
- [Node.js](https://nodejs.org/) (v20 LTS)
- [Rust](https://rustup.rs/) (stable toolchain with `clippy`)
- Visual Studio C++ Build Tools with the Windows 10/11 SDK

### Build & Verification Commands

```bash
# Clone the repository
git clone https://github.com/Koushik22222/issei.git
cd issei

# Install dependencies
npm ci

# Run in live development mode (Vite dev server + Tauri)
npm run dev

# Static typechecking, frontend production bundle, and unit tests
npm run typecheck
npm test
npm run build:frontend

# Rust unit tests & strict lints
npm run test:rust
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings

# Playwright visual regression + UI interaction harness (requires Microsoft Edge on Windows)
npm run test:golden

# Compile release binaries and installers (.exe and .msi)
npm run build
```

The compiled release installers are generated in:
- `src-tauri/target/release/bundle/nsis/Issei_1.2.3_x64-setup.exe`
- `src-tauri/target/release/bundle/msi/Issei_1.2.3_x64_en-US.msi`

---

## License & Modifications Notice

**GNU General Public License v3.0 (GPL-3.0-or-later).** See [LICENSE](LICENSE) for full terms.

- **Modified & customized as Issei (2026-12-04):** Copyright © 2026 [@Koushik22222](https://github.com/Koushik22222).  
  Summary of modifications: rebranded as **Issei** (`com.issei.island`), custom app icon & cyber-obsidian floating pill theme, isolated settings/data directories and single-instance port (`49872`), disabled upstream updater, updated CI/release workflow, and patched `tauri-winres` resource path escaping on Windows.
- **Original upstream work:** **Inex Island** by [@inrwxyz](https://github.com/inrwxyz) ([inrwxyz/inex-island](https://github.com/inrwxyz/inex-island)), licensed under GPL-3.0-or-later.
