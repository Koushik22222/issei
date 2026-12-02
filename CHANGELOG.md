# Changelog

All notable changes to Inex Island are documented in this file.

## [1.2.3] - 2026-12-02

### Added
- **Spotlight Smart Search (`src-tauri/src/spotlight/`, `src/js/features/spotlight/`)**:
  - Replaced plain browser-only search with modular Rust + TypeScript smart search indexing installed Win32 shortcuts, Windows `AppsFolder` (Store / MSIX / UWP apps with native icons via `IShellItemImageFactory`), user folders/files, and instant quick-math evaluation while filtering out internal CLI helper binaries.
  - Added right-side persistent browser search mode toggle (queries route directly to the selected browser while active), single-match detail card vs scrollable list, and automatic reset when closing/navigating away.

### Changed & Fixed
- **Quick Notes & Theme Editor Polish (`src/js/features/notes/`, `src/js/settings/notes.ts`)**:
  - Anchored per-note screenshot thumbnails at the bottom of the Deck/Classic note editor, updated the Keep-Open button to a monochrome Sun icon toggle, removed the blue box styling on Save, fixed checklist `Backspace` / `Enter` editing ergonomics, and stopped Settings Themes controls from auto-closing while picking themes.
- **Widgets Speed Test Ring**: Enlarged `<svg>` viewBox padding (`52x52` with `r=22`) and `overflow: visible` so the progress arc stays completely unclipped on hover and during live runs.
- **UI Brand Assets**: Updated application icons and logo assets cleanly.

## [1.2.2] - 2026-12-01

### Added
- **Disk-Backed Quick Notes (`src-tauri/src/notes.rs`, `src/js/features/notes/`, `src/js/settings/notes.ts`)**:
  - Replaced the simple in-memory notepad with disk-backed notes stored in `<LOCALAPPDATA>/InexIsland/notes/<id>/` (`note.md`, `meta.json`, `shots/*.png`) so idle RAM remains near zero.
  - Added per-note screenshot capture (`ms-screenclip:` auto-attach) with an active snip capture hover lock (`appState.snipCapturing`), clipboard PNG paste (`Ctrl+V`), inline gallery thumbnails + lightbox preview with per-shot delete/clear, and inline note row deletion.
  - Added a dedicated **Quick Notes** tab in Settings with markdown note browsing, screenshot previews, directory path configuration, and configurable global Win32 hotkey (`RegisterHotKey` / `WM_HOTKEY` in `native_events.rs`).
- **Control Deck Quick Action Layout**: Promoted **Quick Notes** (`#deck-notes-btn`) into the Control Deck top bar and moved **Keep Awake** into the bottom quick-action row.

### Changed & Fixed
- **Screen Time Midnight Rollover & App Filtering (`src-tauri/src/screentime.rs`)**:
  - Added live midnight rollover detection (`flush_midnight_rollover()`) so daily counters and app usage roll cleanly at 00:00 without requiring an app restart.
  - Excluded temporary installers, uninstallers, setup stubs (`.tmp`, `unins*`, `*setup*`, `*installer*`, `msiexec.exe`, `feedbackhub.exe`, `windowsapp.exe`), and `%TEMP%` paths in both live tracking and persisted day history (`sanitize_day_apps`).
  - Persisted executable paths (`screentime_paths.json`) and added common install-folder + UWP Store asset (`find_uwp_asset_png()`) icon resolution.
- **Quick Share Completion Handshake & File Transfer Chime (`quick_share/`, `sounds.rs`, `file-transfer/`)**:
  - Implemented explicit `request_safe_to_disconnect` + clean socket shutdown waits (`await_clean_disconnect` / `await_server_clean_disconnect`) in Quick Share client/server transfers.
  - Replaced `transfer.wav` with a synthesized warm two-tone chime (`generate_transfer_complete_wav()`) and enabled completion chimes for both **send** and **receive** in Quick Share and P2P Link.
- **Spotlight Browser Scrollbar**: Automatically enables a slim `2.5px` horizontal scrollbar when 3 or more browsers are installed (`shouldEnableSpotlightScroll`), keeping 1–2 browser setups scrollbar-free without clipping Firefox/extra browsers.
- **Weather Sync Consistency**: Unified weather coordinate keys (`wxCoordKey`), 10-minute cache TTL (`WX_CACHE_TTL_MS`), and immediate resync (`syncWeatherFromCurrent`) across Settings and Deck.
- **Settings Cleanup**: Removed the unused legacy `Connect` Settings tab and updated static fallback metadata.

## [1.2.1] - 2026-11-28

### Fixed
- **Bluetooth Connect, Disconnect & Remove**: Fixed frontend command mismatch in `src/js/features/bluetooth/index.ts` (`bt_set_connection` and `bt_unpair`), enabled Control Deck subview refresh on master toggle, emitted immediate `bluetooth-changed` events from Rust on connection changes, and ensured audio oneshot reconnect/disconnect signals all matching endpoints (A2DP + Hands-Free).
- **Wi-Fi Live Refresh & Connected SSID Display**: Fixed `refreshWifiNow()` and radio toggle checks to recognize Control Deck subview (`isWifiViewOpen()`), prevented stale scan races with `wifiLoadSeq`, synced `#deck-wifi-sub` with `mqFit` and live `Connected` row labels, and triggered immediate refreshes after connect/disconnect/join actions.
- **Severe Thunderstorm Island Status Style**: Matched live Island severe thunderstorm alerts (`#c-toast.t-storm`) to the Settings `Severe weather alerts` preview danger triangle icon and red tinted badge while keeping the compact pill size unchanged.
- **Quick Share / Inex Drop Compatibility Fix**: Fixed `QuickShareEngine` generating random non-ASCII bytes for the 4-byte `endpoint_id`, which could encode to fewer than 4 UTF-8 characters and crash Android Google Play Services (`NearbySharingChimeraService`); `endpoint_id` is now always generated as 4 ASCII alphanumeric characters and validated in `QuickShareClient`.

## [1.2.0] - 2026-11-26

### Added
- Migrated frontend from plain JavaScript to **Vite 8 + Strict TypeScript** (`strict: true`, `allowJs: false`, zero unused locals/parameters).
- Automated testing and CI suite:
  - Vitest frontend unit tests (`tests/`).
  - Native Rust `#[test]` unit suite (`npm run test:rust`) and strict `cargo clippy -- -D warnings`.
  - Playwright + Pixelmatch Golden UI regression harness (`scripts/golden-ui-harness.mjs`).
  - GitHub Actions CI workflow (`.github/workflows/ci.yml`).
- Engineering documentation: `ARCHITECTURE.md` and `SECURITY.md`.

### Changed & Improved
- **Quick Share / Inex Drop Engine Hardening**: Synced hardened `wquickshare` engine (`UKEY2` `client_commitment` SHA-512 verification, strict `sequence_number` replay rejection, 2 MB peer chunk buffer limits, path-traversal sanitization, and lock-free download path updates).
- **Speed Test Upload Accuracy**: Upgraded `wgSpeedUpload` from 1x `1 MB` sequential upload to 4x `4 MB` parallel upload streams matching download throughput.
- **Screen Time Instant Sync**: Added 5-second today session caching in `session_history.rs`, pre-warmed cache & app icons on Deck/Settings open, and eliminated repeated `"Reading event log..."` reloads when switching `Apps | Screen Time` tabs.
- **Lower Idle Memory Footprint**: Enabled WebView2 `COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW` when the island or Settings window is idle/hidden, plus `SetProcessWorkingSetSize` trim when closing Settings.
- **5-Band Audio Visualizer Efficiency**: Pauses Rust WASAPI loopback FFT capture automatically on startup, when fullscreen Smart Mode hides the island (`.smart-hidden`), when the UI window is hidden, or when viewing panels without 5-band bars (such as Control Deck or Glass Media Card).
- **Settings Dropdown Polish**: Made all Settings popup menus (`.mn`, including Fonts) viewport-clamped and scrollable with crisp high-contrast acrylic opacity (`0.92`).
- **Accurate Documentation**: Corrected `README.md` P2P Link signaling notes (QR image exchange) and documented FFT/memory/Quick Share updates.
- Removed 23 dead legacy `main-parts/` stub files and unused `build-main.mjs`.
