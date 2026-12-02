//! Disk-backed Quick Notes with per-note screenshot folders (0 MB idle RAM).
//!
//! Layout inside the active notes folder (`<root>`):
//!   `<root>/<note_id>/note.md`      - UTF-8 note text
//!   `<root>/<note_id>/meta.json`    - metadata (title, pin, color, updated_at_ms, shots)
//!   `<root>/<note_id>/shots/<file>` - PNG/JPEG/WEBP screenshots belonging to that note

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

static STORE_LOCK: Mutex<()> = Mutex::new(());
static ID_SEQ: AtomicU64 = AtomicU64::new(1);
static SNIP_WAIT_GEN: AtomicU64 = AtomicU64::new(0);

const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;
const COLOR_COUNT: u8 = 5;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteMeta {
    pub id: String,
    pub title: String,
    pub pin: bool,
    pub color: u8,
    #[serde(default)]
    pub theme: String,
    pub updated_at_ms: u64,
    #[serde(default)]
    pub shots: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteSummary {
    pub id: String,
    pub title: String,
    pub preview: String,
    pub pin: bool,
    pub color: u8,
    #[serde(default)]
    pub theme: String,
    pub updated_at_ms: u64,
    pub shot_count: usize,
    pub char_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteDetail {
    pub id: String,
    pub title: String,
    pub text: String,
    #[serde(default)]
    pub html: String,
    pub pin: bool,
    pub color: u8,
    #[serde(default)]
    pub theme: String,
    pub updated_at_ms: u64,
    pub shots: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotesConfig {
    pub dir: String,
    pub default_dir: String,
    pub shortcut: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct StoredNotesConfig {
    #[serde(default)]
    dir: Option<String>,
    #[serde(default)]
    shortcut: Option<String>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn default_notes_dir() -> PathBuf {
    crate::startup::data_dir().join("notes")
}

fn config_file_path() -> PathBuf {
    crate::startup::data_dir().join("notes_config.json")
}

fn load_stored_config() -> StoredNotesConfig {
    let path = config_file_path();
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return StoredNotesConfig::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save_stored_config(cfg: &StoredNotesConfig) -> Result<(), String> {
    let path = config_file_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

pub fn active_notes_dir() -> PathBuf {
    let cfg = load_stored_config();
    if let Some(d) = cfg.dir.as_deref() {
        let trimmed = d.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    default_notes_dir()
}

pub fn active_shortcut() -> String {
    let cfg = load_stored_config();
    cfg.shortcut
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Ctrl+Alt+N".to_string())
}

pub(crate) fn sanitize_component(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 120 {
        return Err("invalid identifier".to_string());
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains("..") {
        return Err("invalid identifier".to_string());
    }
    let valid = trimmed
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'));
    if !valid || trimmed.starts_with('.') {
        return Err("invalid identifier".to_string());
    }
    Ok(trimmed.to_string())
}

fn make_note_id() -> String {
    let seq = ID_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("n_{}_{}", now_ms(), seq)
}

fn make_shot_name(ext: &str) -> String {
    let seq = ID_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("shot_{}_{}.{}", now_ms(), seq, ext)
}

fn note_preview(text: &str) -> String {
    let first_non_empty = text
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    first_non_empty.chars().take(72).collect()
}

fn read_note_detail_in_dir(root: &Path, id: &str) -> Result<NoteDetail, String> {
    let safe_id = sanitize_component(id)?;
    let dir = root.join(&safe_id);
    if !dir.is_dir() {
        return Err("note not found".to_string());
    }
    let meta_raw = std::fs::read_to_string(dir.join("meta.json")).map_err(|e| e.to_string())?;
    let mut meta: NoteMeta = serde_json::from_str(&meta_raw).map_err(|e| e.to_string())?;
    let text = std::fs::read_to_string(dir.join("note.md")).unwrap_or_default();
    let html = std::fs::read_to_string(dir.join("note.html")).unwrap_or_default();

    let shots_dir = dir.join("shots");
    meta.shots
        .retain(|s| sanitize_component(s).map(|n| shots_dir.join(n).is_file()).unwrap_or(false));

    Ok(NoteDetail {
        id: safe_id,
        title: meta.title,
        text,
        html,
        pin: meta.pin,
        color: meta.color % COLOR_COUNT,
        theme: meta.theme,
        updated_at_ms: meta.updated_at_ms,
        shots: meta.shots,
    })
}

fn write_note_in_dir(root: &Path, detail: &NoteDetail) -> Result<(), String> {
    let safe_id = sanitize_component(&detail.id)?;
    let dir = root.join(&safe_id);
    std::fs::create_dir_all(dir.join("shots")).map_err(|e| e.to_string())?;

    let meta = NoteMeta {
        id: safe_id,
        title: detail.title.clone(),
        pin: detail.pin,
        color: detail.color % COLOR_COUNT,
        theme: detail.theme.clone(),
        updated_at_ms: detail.updated_at_ms,
        shots: detail.shots.clone(),
    };
    let meta_json = serde_json::to_string_pretty(&meta).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("meta.json"), meta_json).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("note.md"), detail.text.as_bytes()).map_err(|e| e.to_string())?;
    let html_path = dir.join("note.html");
    if detail.html.trim().is_empty() {
        if html_path.is_file() {
            let _ = std::fs::remove_file(html_path);
        }
    } else {
        std::fs::write(html_path, detail.html.as_bytes()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub(crate) fn list_notes_in_dir(root: &Path) -> Vec<NoteSummary> {
    if !root.is_dir() {
        return Vec::new();
    }
    let Ok(rd) = std::fs::read_dir(root) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    for entry in rd.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let Some(id) = p.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if let Ok(detail) = read_note_detail_in_dir(root, id) {
            items.push(NoteSummary {
                id: detail.id,
                title: detail.title,
                preview: note_preview(&detail.text),
                pin: detail.pin,
                color: detail.color,
                theme: detail.theme,
                updated_at_ms: detail.updated_at_ms,
                shot_count: detail.shots.len(),
                char_count: detail.text.chars().count(),
            });
        }
    }
    items.sort_by(|a, b| {
        b.pin
            .cmp(&a.pin)
            .then_with(|| b.updated_at_ms.cmp(&a.updated_at_ms))
    });
    items
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn save_note_in_dir(
    root: &Path,
    id: Option<&str>,
    title: String,
    text: String,
    pin: bool,
    color: u8,
    theme: Option<String>,
    html: Option<String>,
) -> Result<NoteDetail, String> {
    std::fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let existing = match id.map(str::trim).filter(|s| !s.is_empty()) {
        Some(existing_id) => Some(read_note_detail_in_dir(root, existing_id)?),
        None => None,
    };

    let detail = match existing {
        Some(mut prev) => {
            prev.title = title;
            prev.text = text;
            if let Some(h) = html {
                prev.html = h;
            }
            prev.pin = pin;
            prev.color = color % COLOR_COUNT;
            if let Some(t) = theme {
                prev.theme = t;
            }
            prev.updated_at_ms = now_ms();
            prev
        }
        None => NoteDetail {
            id: id
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(sanitize_component)
                .transpose()?
                .unwrap_or_else(make_note_id),
            title,
            text,
            html: html.unwrap_or_default(),
            pin,
            color: color % COLOR_COUNT,
            theme: theme.unwrap_or_default(),
            updated_at_ms: now_ms(),
            shots: Vec::new(),
        },
    };
    write_note_in_dir(root, &detail)?;
    Ok(detail)
}

pub(crate) fn delete_note_in_dir(root: &Path, id: &str) -> Result<Vec<NoteSummary>, String> {
    let safe_id = sanitize_component(id)?;
    let dir = root.join(&safe_id);
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(list_notes_in_dir(root))
}

fn detect_image_ext_and_mime(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some(("png", "image/png"))
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("jpg", "image/jpeg"))
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some(("gif", "image/gif"))
    } else {
        None
    }
}

pub(crate) fn attach_image_bytes_in_dir(
    root: &Path,
    id: &str,
    bytes: &[u8],
) -> Result<NoteDetail, String> {
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err("invalid image size".to_string());
    }
    let (ext, _) = detect_image_ext_and_mime(bytes).ok_or_else(|| "unsupported image".to_string())?;
    let mut detail = read_note_detail_in_dir(root, id)?;
    let shot_name = make_shot_name(ext);
    let shots_dir = root.join(&detail.id).join("shots");
    std::fs::create_dir_all(&shots_dir).map_err(|e| e.to_string())?;
    std::fs::write(shots_dir.join(&shot_name), bytes).map_err(|e| e.to_string())?;
    detail.shots.push(shot_name);
    detail.updated_at_ms = now_ms();
    write_note_in_dir(root, &detail)?;
    Ok(detail)
}

pub(crate) fn remove_shot_in_dir(root: &Path, id: &str, shot: &str) -> Result<NoteDetail, String> {
    let safe_shot = sanitize_component(shot)?;
    let mut detail = read_note_detail_in_dir(root, id)?;
    detail.shots.retain(|s| s != &safe_shot);
    let shot_path = root.join(&detail.id).join("shots").join(&safe_shot);
    if shot_path.is_file() {
        let _ = std::fs::remove_file(shot_path);
    }
    detail.updated_at_ms = now_ms();
    write_note_in_dir(root, &detail)?;
    Ok(detail)
}

pub(crate) fn get_shot_data_url_in_dir(
    root: &Path,
    id: &str,
    shot: &str,
) -> Result<String, String> {
    let safe_id = sanitize_component(id)?;
    let safe_shot = sanitize_component(shot)?;
    let path = root.join(&safe_id).join("shots").join(&safe_shot);
    let meta = std::fs::metadata(&path).map_err(|_| "screenshot not found".to_string())?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_IMAGE_BYTES as u64 {
        return Err("unreadable screenshot".to_string());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    let mime = detect_image_ext_and_mime(&bytes)
        .map(|(_, m)| m)
        .unwrap_or("image/png");
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{mime};base64,{b64}"))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct DibLayout {
    pub width: usize,
    pub height: usize,
    pub top_down: bool,
    pub bpp: usize,
    pub pixel_offset: usize,
    pub row_stride: usize,
    pub needed: usize,
}

/// Validates a 40-byte Windows `BITMAPINFOHEADER` prefix and returns the exact DIB byte size.
pub(crate) fn parse_dib_layout(hdr: &[u8]) -> Option<DibLayout> {
    if hdr.len() < 40 {
        return None;
    }
    let header_size = u32::from_le_bytes(hdr[0..4].try_into().ok()?) as usize;
    if !(40..=1024).contains(&header_size) {
        return None;
    }
    let width = i32::from_le_bytes(hdr[4..8].try_into().ok()?);
    let raw_height = i32::from_le_bytes(hdr[8..12].try_into().ok()?);
    let planes = u16::from_le_bytes(hdr[12..14].try_into().ok()?);
    let bpp = u16::from_le_bytes(hdr[14..16].try_into().ok()?) as usize;
    let compression = u32::from_le_bytes(hdr[16..20].try_into().ok()?);
    let clr_used = u32::from_le_bytes(hdr[32..36].try_into().ok()?) as usize;

    if planes != 1 || width <= 0 || raw_height == 0 || width > 8192 {
        return None;
    }
    let top_down = raw_height < 0;
    let height = raw_height.unsigned_abs() as usize;
    if height > 8192 || !matches!(bpp, 24 | 32) || !matches!(compression, 0 | 3) {
        return None;
    }

    let masks_bytes = if compression == 3 && header_size == 40 { 12 } else { 0 };
    let palette_bytes = clr_used.min(256).saturating_mul(4);
    let pixel_offset = header_size.checked_add(masks_bytes)?.checked_add(palette_bytes)?;
    let row_stride = (width as usize * bpp).div_ceil(32) * 4;
    let needed = pixel_offset.checked_add(row_stride.checked_mul(height)?)?;
    if needed > 64 * 1024 * 1024 {
        return None;
    }
    Some(DibLayout {
        width: width as usize,
        height,
        top_down,
        bpp,
        pixel_offset,
        row_stride,
        needed,
    })
}

/// Decodes a Windows `CF_DIB` / `CF_DIBV5` buffer (24bpp or 32bpp uncompressed/bitfields) into `(width, height, rgba)`.
pub(crate) fn dib_to_rgba(dib: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    let layout = parse_dib_layout(dib)?;
    if dib.len() < layout.needed {
        return None;
    }

    let w = layout.width;
    let h = layout.height;
    let mut rgba = vec![0u8; w * h * 4];
    let pixels = &dib[layout.pixel_offset..];

    let mut any_nonzero_alpha = false;
    for y in 0..h {
        let src_y = if layout.top_down { y } else { h - 1 - y };
        let src_row = &pixels[src_y * layout.row_stride..(src_y + 1) * layout.row_stride];
        let dst_row = &mut rgba[y * w * 4..(y + 1) * w * 4];
        if layout.bpp == 32 {
            for x in 0..w {
                let s = x * 4;
                let a = src_row[s + 3];
                if a != 0 {
                    any_nonzero_alpha = true;
                }
                dst_row[s] = src_row[s + 2];
                dst_row[s + 1] = src_row[s + 1];
                dst_row[s + 2] = src_row[s];
                dst_row[s + 3] = a;
            }
        } else {
            any_nonzero_alpha = true;
            for x in 0..w {
                let s = x * 3;
                let d = x * 4;
                dst_row[d] = src_row[s + 2];
                dst_row[d + 1] = src_row[s + 1];
                dst_row[d + 2] = src_row[s];
                dst_row[d + 3] = 255;
            }
        }
    }

    if layout.bpp == 32 && !any_nonzero_alpha {
        for px in rgba.as_chunks_mut::<4>().0 {
            px[3] = 255;
        }
    }

    Some((w as u32, h as u32, rgba))
}

#[cfg(windows)]
fn read_clipboard_image_bytes() -> Option<Vec<u8>> {
    use windows::Win32::Foundation::{HGLOBAL, HWND};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows::Win32::System::Memory::{GlobalFlags, GlobalLock, GlobalSize, GlobalUnlock};
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

    const CF_DIB: u32 = 8;
    const CF_HDROP: u32 = 15;
    const CF_DIBV5: u32 = 17;
    const GMEM_INVALID_HANDLE: u32 = 0x8000;

    // Prefer concrete CF_DIB over delayed CF_DIBV5, and validate header length before copying pixel bytes.
    unsafe {
        for _ in 0..6 {
            if OpenClipboard(HWND::default()).is_ok() {
                for fmt in [CF_DIB, CF_DIBV5] {
                    if IsClipboardFormatAvailable(fmt).is_ok() {
                        if let Ok(h) = GetClipboardData(fmt) {
                            if !h.0.is_null() {
                                let hg = HGLOBAL(h.0);
                                if GlobalFlags(hg) == GMEM_INVALID_HANDLE {
                                    continue;
                                }
                                let size = GlobalSize(hg);
                                if (40..=64 * 1024 * 1024).contains(&size) {
                                    let ptr = GlobalLock(hg) as *const u8;
                                    let copied = if !ptr.is_null() {
                                        let hdr = std::slice::from_raw_parts(ptr, 40);
                                        parse_dib_layout(hdr).and_then(|layout| {
                                            (layout.needed <= size).then(|| {
                                                std::slice::from_raw_parts(ptr, layout.needed).to_vec()
                                            })
                                        })
                                    } else {
                                        None
                                    };
                                    let _ = GlobalUnlock(hg);
                                    if let Some(dib_bytes) = copied {
                                        let _ = CloseClipboard();
                                        if let Some((w, h, rgba)) = dib_to_rgba(&dib_bytes) {
                                            return Some(crate::screentime::png_rgba(w, h, &rgba));
                                        }
                                        return None;
                                    }
                                }
                            }
                        }
                    }
                }
                if IsClipboardFormatAvailable(CF_HDROP).is_ok() {
                    if let Ok(h) = GetClipboardData(CF_HDROP) {
                        if !h.0.is_null() {
                            let hdrop = HDROP(h.0);
                            let count = DragQueryFileW(hdrop, 0xFFFFFFFF, None);
                            for i in 0..count {
                                let len = DragQueryFileW(hdrop, i, None);
                                if len == 0 {
                                    continue;
                                }
                                let mut buf = vec![0u16; len as usize + 1];
                                DragQueryFileW(hdrop, i, Some(&mut buf));
                                let path_str = String::from_utf16_lossy(&buf[..len as usize]);
                                let pb = Path::new(&path_str);
                                let is_img = pb
                                    .extension()
                                    .and_then(|e| e.to_str())
                                    .map(|e| {
                                        matches!(
                                            e.to_ascii_lowercase().as_str(),
                                            "png" | "jpg" | "jpeg" | "webp" | "gif"
                                        )
                                    })
                                    .unwrap_or(false);
                                if is_img {
                                    if let Ok(bytes) = std::fs::read(pb) {
                                        if detect_image_ext_and_mime(&bytes).is_some()
                                            && bytes.len() <= MAX_IMAGE_BYTES
                                        {
                                            let _ = CloseClipboard();
                                            return Some(bytes);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                let _ = CloseClipboard();
                return None;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
    None
}

#[cfg(not(windows))]
fn read_clipboard_image_bytes() -> Option<Vec<u8>> {
    None
}

fn emit_notes_changed(app: &AppHandle, action: &str, id: &str) {
    let _ = app.emit(
        "notes:changed",
        serde_json::json!({ "action": action, "id": id }),
    );
}

#[tauri::command]
pub fn notes_list() -> Vec<NoteSummary> {
    let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    list_notes_in_dir(&active_notes_dir())
}

#[tauri::command]
pub fn notes_get(id: String) -> Result<NoteDetail, String> {
    let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    read_note_detail_in_dir(&active_notes_dir(), &id)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn notes_save(
    app: AppHandle,
    id: Option<String>,
    title: String,
    text: String,
    pin: bool,
    color: u8,
    theme: Option<String>,
    html: Option<String>,
) -> Result<NoteDetail, String> {
    let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let detail = save_note_in_dir(
        &active_notes_dir(),
        id.as_deref(),
        title,
        text,
        pin,
        color,
        theme,
        html,
    )?;
    emit_notes_changed(&app, "save", &detail.id);
    Ok(detail)
}

#[tauri::command]
pub fn notes_delete(app: AppHandle, id: String) -> Result<Vec<NoteSummary>, String> {
    let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let next = delete_note_in_dir(&active_notes_dir(), &id)?;
    emit_notes_changed(&app, "delete", &id);
    Ok(next)
}

#[tauri::command]
pub async fn notes_get_shot(id: String, shot: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        get_shot_data_url_in_dir(&active_notes_dir(), &id, &shot)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn notes_attach_image(
    app: AppHandle,
    id: String,
    data_url: String,
) -> Result<NoteDetail, String> {
    let raw_b64 = data_url
        .split_once(";base64,")
        .map(|(_, b)| b)
        .unwrap_or(data_url.as_str())
        .trim()
        .to_string();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|_| "invalid image data".to_string())?;
    let detail = tauri::async_runtime::spawn_blocking(move || {
        let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        attach_image_bytes_in_dir(&active_notes_dir(), &id, &bytes)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_notes_changed(&app, "attach", &detail.id);
    Ok(detail)
}

#[tauri::command]
pub async fn notes_attach_path(
    app: AppHandle,
    id: String,
    path: String,
) -> Result<NoteDetail, String> {
    let pb = PathBuf::from(path.trim());
    let detail = tauri::async_runtime::spawn_blocking(move || {
        let meta = std::fs::metadata(&pb).map_err(|_| "image file not found".to_string())?;
        if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_IMAGE_BYTES as u64 {
            return Err("invalid image size".to_string());
        }
        let bytes = std::fs::read(&pb).map_err(|e| e.to_string())?;
        let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        attach_image_bytes_in_dir(&active_notes_dir(), &id, &bytes)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_notes_changed(&app, "attach", &detail.id);
    Ok(detail)
}

pub(crate) fn extract_url_from_shortcut_str(contents: &str) -> Option<String> {
    for line in contents.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("URL=").or_else(|| trimmed.strip_prefix("url=")) {
            let url = rest.trim();
            if url.starts_with("https://") || url.starts_with("http://") {
                return Some(url.to_string());
            }
        }
    }
    None
}

#[tauri::command]
pub fn notes_read_url_file(path: String) -> Option<String> {
    let pb = PathBuf::from(path.trim());
    let ext = pb.extension().and_then(|e| e.to_str()).unwrap_or("");
    if !ext.eq_ignore_ascii_case("url") {
        return None;
    }
    let meta = std::fs::metadata(&pb).ok()?;
    if !meta.is_file() || meta.len() > 64 * 1024 {
        return None;
    }
    let raw = std::fs::read_to_string(&pb).ok()?;
    extract_url_from_shortcut_str(&raw)
}

#[tauri::command]
pub async fn notes_attach_clipboard(
    app: AppHandle,
    id: String,
) -> Result<Option<NoteDetail>, String> {
    let bytes = tauri::async_runtime::spawn_blocking(read_clipboard_image_bytes)
        .await
        .map_err(|e| e.to_string())?;
    let Some(bytes) = bytes else {
        return Ok(None);
    };
    let detail = tauri::async_runtime::spawn_blocking(move || {
        let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        attach_image_bytes_in_dir(&active_notes_dir(), &id, &bytes)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_notes_changed(&app, "attach", &detail.id);
    Ok(Some(detail))
}

#[tauri::command]
pub fn notes_remove_shot(
    app: AppHandle,
    id: String,
    shot: String,
) -> Result<NoteDetail, String> {
    let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let detail = remove_shot_in_dir(&active_notes_dir(), &id, &shot)?;
    emit_notes_changed(&app, "detach", &detail.id);
    Ok(detail)
}

#[tauri::command]
pub fn notes_start_snip(app: AppHandle, id: String) -> Result<bool, String> {
    let safe_id = sanitize_component(&id)?;
    let seq_before = crate::clipboard::clipboard_seq();
    let gen = SNIP_WAIT_GEN.fetch_add(1, Ordering::SeqCst) + 1;

    crate::startup::shell_open("ms-screenclip:");

    std::thread::Builder::new()
        .name("inex-notes-snip".to_string())
        .spawn(move || {
            let start = Instant::now();
            let mut last_seq = seq_before;
            while start.elapsed() < Duration::from_secs(35) {
                if SNIP_WAIT_GEN.load(Ordering::SeqCst) != gen {
                    return;
                }
                let seq = crate::clipboard::clipboard_seq();
                if seq != last_seq {
                    last_seq = seq;
                    // Let Windows Snipping Tool finish committing CF_DIB before reading
                    std::thread::sleep(Duration::from_millis(240));
                    let bytes_opt = read_clipboard_image_bytes().or_else(|| {
                        std::thread::sleep(Duration::from_millis(180));
                        read_clipboard_image_bytes()
                    });
                    if let Some(bytes) = bytes_opt {
                        let res = {
                            let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
                            attach_image_bytes_in_dir(&active_notes_dir(), &safe_id, &bytes)
                        };
                        if let Ok(detail) = res {
                            emit_notes_changed(&app, "attach", &detail.id);
                            let _ = app.emit(
                                "notes:snip-attached",
                                serde_json::json!({ "id": detail.id }),
                            );
                        }
                        return;
                    }
                }
                std::thread::sleep(Duration::from_millis(220));
            }
        })
        .map_err(|e| e.to_string())?;

    Ok(true)
}

#[tauri::command]
pub fn notes_get_config() -> NotesConfig {
    NotesConfig {
        dir: active_notes_dir().to_string_lossy().to_string(),
        default_dir: default_notes_dir().to_string_lossy().to_string(),
        shortcut: active_shortcut(),
    }
}

#[tauri::command]
pub async fn notes_choose_dir(app: AppHandle) -> Result<Option<String>, String> {
    let start_dir = active_notes_dir();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new().set_title("Choose Quick Notes Folder");
        if start_dir.is_dir() {
            dialog = dialog.set_directory(&start_dir);
        }
        dialog.pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;

    let Some(folder) = picked else {
        return Ok(None);
    };
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let folder_str = folder.to_string_lossy().to_string();
    {
        let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut cfg = load_stored_config();
        cfg.dir = Some(folder_str.clone());
        save_stored_config(&cfg)?;
    }
    emit_notes_changed(&app, "dir", "");
    Ok(Some(folder_str))
}

#[tauri::command]
pub fn notes_open_dir() -> Result<(), String> {
    let dir = active_notes_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    crate::startup::shell_open(&dir.to_string_lossy());
    Ok(())
}

#[tauri::command]
pub fn notes_set_shortcut(app: AppHandle, shortcut: String) -> Result<bool, String> {
    let trimmed = shortcut.trim().to_string();
    if trimmed.is_empty() {
        return Err("empty shortcut".to_string());
    }
    #[cfg(windows)]
    {
        if !crate::native_events::set_notes_hotkey(&app, &trimmed) {
            return Err("invalid or unavailable shortcut".to_string());
        }
    }
    #[cfg(not(windows))]
    let _ = &app;

    {
        let _g = STORE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut cfg = load_stored_config();
        cfg.shortcut = Some(trimmed);
        save_stored_config(&cfg)?;
    }
    emit_notes_changed(&app, "config", "");
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("inex_notes_{name}_{}", now_ms()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn crud_roundtrip_and_pinned_sorting() {
        let root = temp_dir("crud");
        let n1 = save_note_in_dir(
            &root,
            None,
            "First".into(),
            "hello world".into(),
            false,
            1,
            Some("art-aurora".into()),
            Some("<div><span data-fg=\"amber\">hello</span> world</div>".into()),
        )
        .unwrap();
        std::thread::sleep(Duration::from_millis(2));
        let n2 = save_note_in_dir(&root, None, "Second".into(), "line two".into(), true, 2, None, None).unwrap();

        let list = list_notes_in_dir(&root);
        assert_eq!(list.len(), 2);
        // Pinned note comes first regardless of timestamp
        assert_eq!(list[0].id, n2.id);
        assert_eq!(list[1].id, n1.id);
        assert_eq!(list[1].theme, "art-aurora");
        assert_eq!(list[0].char_count, 8);
        assert!(root.join(&n1.id).join("note.md").is_file());
        assert!(root.join(&n1.id).join("note.html").is_file());
        assert!(root.join(&n1.id).join("meta.json").is_file());

        // Update existing note preserves id & theme when None
        let updated = save_note_in_dir(&root, Some(&n1.id), "First edited".into(), "updated".into(), false, 3, None, Some("".into())).unwrap();
        assert_eq!(updated.id, n1.id);
        let reread = read_note_detail_in_dir(&root, &n1.id).unwrap();
        assert_eq!(reread.text, "updated");
        assert_eq!(reread.theme, "art-aurora");
        assert!(!root.join(&n1.id).join("note.html").exists());

        // Delete removes directory completely
        let after = delete_note_in_dir(&root, &n2.id).unwrap();
        assert_eq!(after.len(), 1);
        assert!(!root.join(&n2.id).exists());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_path_traversal_components() {
        assert!(sanitize_component("..").is_err());
        assert!(sanitize_component("../secret").is_err());
        assert!(sanitize_component("a/b").is_err());
        assert!(sanitize_component("a\\b").is_err());
        assert!(sanitize_component(".hidden").is_err());
        assert!(sanitize_component("").is_err());
        assert_eq!(sanitize_component("n_123_1").unwrap(), "n_123_1");
        assert_eq!(sanitize_component("shot_1_1.png").unwrap(), "shot_1_1.png");
    }

    #[test]
    fn attach_and_remove_png_shot_in_note_folder() {
        let root = temp_dir("shots");
        let n = save_note_in_dir(&root, None, "With shot".into(), "body".into(), false, 0, None, None).unwrap();
        let png = crate::screentime::png_rgba(1, 1, &[255, 0, 0, 255]);

        let with_shot = attach_image_bytes_in_dir(&root, &n.id, &png).unwrap();
        assert_eq!(with_shot.shots.len(), 1);
        let shot_name = with_shot.shots[0].clone();
        assert!(shot_name.ends_with(".png"));
        assert!(root.join(&n.id).join("shots").join(&shot_name).is_file());

        let url = get_shot_data_url_in_dir(&root, &n.id, &shot_name).unwrap();
        assert!(url.starts_with("data:image/png;base64,"));

        let removed = remove_shot_in_dir(&root, &n.id, &shot_name).unwrap();
        assert!(removed.shots.is_empty());
        assert!(!root.join(&n.id).join("shots").join(&shot_name).exists());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn dib_to_rgba_roundtrips_32bit_bottom_up_and_handles_24bit_stride() {
        // 32-bit bottom-up via clipboard::rgba_to_dib
        let rgba = [
            255, 0, 0, 255,   0, 255, 0, 255,
            0, 0, 255, 255,   255, 255, 255, 128,
        ];
        let dib = crate::clipboard::rgba_to_dib(&rgba, 2, 2).unwrap();
        let (w, h, decoded) = dib_to_rgba(&dib).unwrap();
        assert_eq!((w, h), (2, 2));
        assert_eq!(decoded, rgba);

        // 24-bit 1x1 BGR (3 bytes + 1 padding byte to 4-byte stride)
        let mut dib24 = vec![0u8; 44];
        dib24[0..4].copy_from_slice(&40u32.to_le_bytes());
        dib24[4..8].copy_from_slice(&1i32.to_le_bytes());
        dib24[8..12].copy_from_slice(&(-1i32).to_le_bytes()); // top-down
        dib24[12..14].copy_from_slice(&1u16.to_le_bytes());
        dib24[14..16].copy_from_slice(&24u16.to_le_bytes());
        dib24[40..43].copy_from_slice(&[10, 20, 30]); // B=10, G=20, R=30
        let (w2, h2, rgba24) = dib_to_rgba(&dib24).unwrap();
        assert_eq!((w2, h2), (1, 1));
        assert_eq!(rgba24, vec![30, 20, 10, 255]);
    }

    #[test]
    fn rejects_unsupported_image_bytes_and_parses_only_http_url_shortcuts() {
        let root = temp_dir("unsupported");
        let n = save_note_in_dir(&root, None, "Test".into(), "".into(), false, 0, None, None).unwrap();
        // Simulated video / MP4 ftyp header must be rejected as unsupported
        let fake_mp4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom";
        assert!(attach_image_bytes_in_dir(&root, &n.id, fake_mp4).is_err());

        assert_eq!(
            extract_url_from_shortcut_str("[InternetShortcut]\r\nURL=https://github.com/inrwxyz\r\n"),
            Some("https://github.com/inrwxyz".to_string())
        );
        assert_eq!(
            extract_url_from_shortcut_str("[InternetShortcut]\nURL=javascript:alert(1)\n"),
            None
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn parse_dib_layout_validates_headers_and_bounds() {
        let make_hdr = |sz: u32, w: i32, h: i32, planes: u16, bpp: u16, comp: u32| -> [u8; 40] {
            let mut b = [0u8; 40];
            b[0..4].copy_from_slice(&sz.to_le_bytes());
            b[4..8].copy_from_slice(&w.to_le_bytes());
            b[8..12].copy_from_slice(&h.to_le_bytes());
            b[12..14].copy_from_slice(&planes.to_le_bytes());
            b[14..16].copy_from_slice(&bpp.to_le_bytes());
            b[16..20].copy_from_slice(&comp.to_le_bytes());
            b
        };

        // 24bpp bottom-up 3x2: stride = ((3*24 + 31)/32)*4 = 12 -> needed = 40 + 24 = 64
        let l24 = parse_dib_layout(&make_hdr(40, 3, 2, 1, 24, 0)).unwrap();
        assert_eq!((l24.width, l24.height, l24.top_down), (3, 2, false));
        assert_eq!((l24.pixel_offset, l24.row_stride, l24.needed), (40, 12, 64));

        // 32bpp BITMAPV5HEADER (124 bytes, compression=3 bitfields): masks are inside V5 header
        let lv5 = parse_dib_layout(&make_hdr(124, 1920, -1080, 1, 32, 3)).unwrap();
        assert!(lv5.top_down);
        assert_eq!(lv5.pixel_offset, 124);
        assert_eq!(lv5.needed, 124 + 1920 * 1080 * 4);

        // Rejects truncated header, invalid dims/bpp/planes, and >64MiB allocations
        assert!(parse_dib_layout(&[0u8; 39]).is_none());
        assert!(parse_dib_layout(&make_hdr(40, 8193, 10, 1, 32, 0)).is_none());
        assert!(parse_dib_layout(&make_hdr(40, 10, 0, 1, 32, 0)).is_none());
        assert!(parse_dib_layout(&make_hdr(40, 10, 10, 2, 32, 0)).is_none());
        assert!(parse_dib_layout(&make_hdr(40, 10, 10, 1, 16, 0)).is_none());
        assert!(parse_dib_layout(&make_hdr(40, 5000, 5000, 1, 32, 0)).is_none()); // ~95 MiB > 64 MiB
    }
}
