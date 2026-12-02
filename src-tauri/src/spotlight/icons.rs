//! Win32 Shell icon extraction & caching for Spotlight search items.
//! Reuses `screentime::extract_icon_png` and `media::base64_encode` with zero duplicate GDI decoders.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

const MAX_ICON_CACHE: usize = 600;

static ICON_CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<String, String>> {
    ICON_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cache_key(path: &str, kind: &str) -> String {
    if kind == "app" {
        return format!("app:{}", path.to_ascii_lowercase());
    }
    if kind == "folder" {
        return "folder:default".to_string();
    }
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if matches!(ext.as_str(), "exe" | "lnk" | "ico" | "url") {
        format!("path:{}", path.to_ascii_lowercase())
    } else if !ext.is_empty() {
        format!("ext:.{ext}")
    } else {
        "file:default".to_string()
    }
}

/// Resolves PNG data URLs for a small batch of search hits on a single COM-initialized pass.
pub(crate) fn resolve_icons_batch(paths: &[(String, String)]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut missing: Vec<(String, String, String)> = Vec::new();

    if let Ok(guard) = cache().lock() {
        for (path, kind) in paths {
            if kind == "math" || path.is_empty() {
                continue;
            }
            let key = cache_key(path, kind);
            if let Some(cached) = guard.get(&key) {
                if !cached.is_empty() {
                    out.insert(path.clone(), cached.clone());
                }
            } else {
                missing.push((path.clone(), kind.clone(), key));
            }
        }
    }

    if missing.is_empty() {
        return out;
    }

    #[cfg(target_os = "windows")]
    let com_ok = unsafe {
        windows::Win32::System::Com::CoInitializeEx(
            None,
            windows::Win32::System::Com::COINIT_APARTMENTTHREADED,
        )
        .is_ok()
    };

    let mut extracted: Vec<(String, String)> = Vec::with_capacity(missing.len());
    for (path, _kind, key) in missing {
        if let Some(png) = resolve_icon_bytes(&path) {
            let data_url = format!("data:image/png;base64,{}", crate::media::base64_encode(&png));
            out.insert(path, data_url.clone());
            extracted.push((key, data_url));
        } else {
            extracted.push((key, String::new()));
        }
    }

    #[cfg(target_os = "windows")]
    if com_ok {
        unsafe { windows::Win32::System::Com::CoUninitialize() };
    }

    if let Ok(mut guard) = cache().lock() {
        if guard.len() > MAX_ICON_CACHE {
            guard.clear();
        }
        for (key, url) in extracted {
            guard.insert(key, url);
        }
    }

    out
}

fn resolve_icon_bytes(path: &str) -> Option<Vec<u8>> {
    #[cfg(target_os = "windows")]
    {
        if path.len() >= 17 && path[..17].eq_ignore_ascii_case("shell:AppsFolder\\") {
            return extract_shell_item_png(path);
        }
        if let Some(png) = crate::screentime::extract_icon_png(path) {
            return Some(png);
        }
        extract_shell_item_png(path)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
        None
    }
}

#[cfg(target_os = "windows")]
unsafe fn hbitmap_to_png(hbmp: windows::Win32::Graphics::Gdi::HBITMAP) -> Option<Vec<u8>> {
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, GetDIBits, GetObjectW, BITMAP, BITMAPINFO, BITMAPINFOHEADER,
        BI_RGB, DIB_RGB_COLORS,
    };

    let mut bm = BITMAP::default();
    let got = GetObjectW(
        hbmp,
        std::mem::size_of::<BITMAP>() as i32,
        Some((&mut bm as *mut BITMAP).cast()),
    );
    if got == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 || bm.bmWidth > 256 || bm.bmHeight > 256 {
        return None;
    }

    let w = bm.bmWidth as usize;
    let h = bm.bmHeight as usize;
    let dc = CreateCompatibleDC(None);
    if dc.is_invalid() {
        return None;
    }

    let mut bi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w as i32,
            biHeight: -(h as i32),
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };

    let mut px = vec![0u8; w * h * 4];
    let lines = GetDIBits(
        dc,
        hbmp,
        0,
        h as u32,
        Some(px.as_mut_ptr().cast()),
        &mut bi,
        DIB_RGB_COLORS,
    );
    let _ = DeleteDC(dc);
    if lines == 0 {
        return None;
    }

    if px.as_chunks::<4>().0.iter().all(|c| c[3] == 0) {
        for c in px.as_chunks_mut::<4>().0 {
            c[3] = 255;
        }
    }
    for c in px.as_chunks_mut::<4>().0 {
        c.swap(0, 2); // BGRA -> RGBA
    }
    Some(crate::screentime::png_rgba(w as u32, h as u32, &px))
}

#[cfg(target_os = "windows")]
fn extract_shell_item_png(parsing_path: &str) -> Option<Vec<u8>> {
    use windows::core::{Interface, PCWSTR};
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::DeleteObject;
    use windows::Win32::UI::Shell::{
        IShellItem, IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK,
        SIIGBF_ICONONLY,
    };

    let wide: Vec<u16> = parsing_path.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None).ok()?;
        let factory: IShellItemImageFactory = item.cast().ok()?;
        let size = SIZE { cx: 48, cy: 48 };
        let hbmp = factory
            .GetImage(size, SIIGBF_ICONONLY)
            .or_else(|_| factory.GetImage(size, SIIGBF_BIGGERSIZEOK))
            .ok()?;
        let png = hbitmap_to_png(hbmp);
        let _ = DeleteObject(hbmp);
        png
    }
}

#[cfg(test)]
mod tests {
    use super::cache_key;

    #[test]
    fn groups_generic_documents_by_extension_and_apps_by_path() {
        assert_eq!(
            cache_key(r"C:\Docs\notes.PDF", "file"),
            cache_key(r"D:\Other\report.pdf", "file")
        );
        assert_ne!(
            cache_key(r"C:\ProgramData\...\Chrome.lnk", "app"),
            cache_key(r"C:\ProgramData\...\Code.lnk", "app")
        );
        assert_ne!(
            cache_key(r"shell:AppsFolder\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "app"),
            cache_key(r"shell:AppsFolder\Claude_pzs8sxrjxfjjc!Claude", "app")
        );
        assert_eq!(cache_key(r"C:\Users\a\Downloads", "folder"), "folder:default");
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn resolves_png_icon_for_live_windows_apps_folder_item() {
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut seen_names = std::collections::HashSet::new();
        crate::spotlight::index::collect_apps_folder(&mut out, &mut seen, &mut seen_names);
        let sample: Vec<(String, String)> = out
            .iter()
            .filter(|e| e.name_lower == "spotify" || e.name_lower == "claude")
            .chain(out.iter())
            .take(5)
            .map(|e| (e.path.clone(), e.kind.to_string()))
            .collect();
        let resolved = super::resolve_icons_batch(&sample);
        assert!(
            resolved.values().any(|u| u.starts_with("data:image/png;base64,")),
            "expected AppsFolder items to resolve PNG icons"
        );
    }
}
