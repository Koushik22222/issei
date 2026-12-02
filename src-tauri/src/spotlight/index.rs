//! Fast, read-only local index for installed apps, user folders, and files.
//! Never executes commands or inspects protected system internals.

use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct IndexEntry {
    pub name: String,
    pub name_lower: String,
    pub path: String,
    pub kind: &'static str, // "app" | "folder" | "file"
}

struct CachedIndex {
    entries: Vec<IndexEntry>,
    built_at: Option<Instant>,
    building: bool,
}

const MAX_INDEX_ENTRIES: usize = 8000;
const REFRESH_TTL: Duration = Duration::from_secs(45);

static INDEX: OnceLock<Mutex<CachedIndex>> = OnceLock::new();

fn state() -> &'static Mutex<CachedIndex> {
    INDEX.get_or_init(|| {
        Mutex::new(CachedIndex {
            entries: Vec::new(),
            built_at: None,
            building: false,
        })
    })
}

fn should_skip_dir_name(name_lower: &str) -> bool {
    matches!(
        name_lower,
        "windows"
            | "$recycle.bin"
            | "system volume information"
            | "programdata"
            | "appdata"
            | "node_modules"
            | ".git"
            | "target"
            | ".cache"
            | "__pycache__"
            | "recovery"
            | "perflogs"
            | "msocache"
            | "$winreagent"
    ) || name_lower.starts_with('.')
}

fn is_skippable_app_name(name_lower: &str) -> bool {
    name_lower.contains("uninstall")
        || name_lower.starts_with("unins")
        || name_lower.contains("readme")
        || name_lower.contains("help")
        || name_lower.contains("manual")
        || name_lower.ends_with("_cli")
        || name_lower.ends_with("-cli")
        || name_lower.ends_with(".cli")
        || name_lower.contains("askpass")
        || name_lower.contains("ssh-proxy")
        || name_lower.contains("make-data-folder")
        || name_lower.contains("crashpad")
        || name_lower.contains("crashreporter")
}

fn is_helper_or_cli_app_path(stem_lower: &str, raw_path_lower: &str) -> bool {
    is_skippable_app_name(stem_lower) || raw_path_lower.contains("\\windowsapps\\")
}

fn push_unique(
    out: &mut Vec<IndexEntry>,
    seen: &mut HashSet<String>,
    name: String,
    path: String,
    kind: &'static str,
) {
    if name.trim().is_empty() || path.trim().is_empty() || out.len() >= MAX_INDEX_ENTRIES {
        return;
    }
    let key = format!("{}|{}", kind, path.to_ascii_lowercase());
    if seen.insert(key) {
        let name_lower = name.to_ascii_lowercase();
        out.push(IndexEntry {
            name,
            name_lower,
            path,
            kind,
        });
    }
}

fn push_app_unique(
    out: &mut Vec<IndexEntry>,
    seen: &mut HashSet<String>,
    seen_app_names: &mut HashSet<String>,
    name: String,
    path: String,
) {
    let trimmed = name.trim();
    if trimmed.is_empty() || path.trim().is_empty() || out.len() >= MAX_INDEX_ENTRIES {
        return;
    }
    let name_lower = trimmed.to_ascii_lowercase();
    if !seen_app_names.insert(name_lower.clone()) {
        return;
    }
    let key = format!("app|{}", path.to_ascii_lowercase());
    if seen.insert(key) {
        out.push(IndexEntry {
            name: trimmed.to_string(),
            name_lower,
            path,
            kind: "app",
        });
    }
}

fn collect_shortcuts(
    dir: &Path,
    max_depth: usize,
    out: &mut Vec<IndexEntry>,
    seen: &mut HashSet<String>,
    seen_app_names: &mut HashSet<String>,
) {
    if !dir.is_dir() {
        return;
    }
    let mut queue = VecDeque::from([(dir.to_path_buf(), 0usize)]);
    while let Some((cur, depth)) = queue.pop_front() {
        if out.len() >= MAX_INDEX_ENTRIES {
            break;
        }
        let Ok(rd) = std::fs::read_dir(&cur) else {
            continue;
        };
        for entry in rd.flatten() {
            let p = entry.path();
            if p.is_dir() {
                if depth < max_depth {
                    queue.push_back((p, depth + 1));
                }
                continue;
            }
            let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
            if !ext.eq_ignore_ascii_case("lnk") {
                continue;
            }
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").trim();
            if stem.is_empty() {
                continue;
            }
            let sl = stem.to_ascii_lowercase();
            if is_skippable_app_name(&sl) {
                continue;
            }
            push_app_unique(
                out,
                seen,
                seen_app_names,
                stem.to_string(),
                p.to_string_lossy().into_owned(),
            );
        }
    }
}

#[cfg(target_os = "windows")]
unsafe fn take_pwstr(pwstr: windows::core::PWSTR) -> Option<String> {
    if pwstr.is_null() {
        return None;
    }
    let text = pwstr.to_string().ok();
    windows::Win32::System::Com::CoTaskMemFree(Some(pwstr.0.cast()));
    text
}

/// Enumerates Windows AppsFolder (Store, MSIX, UWP, PWAs, and registered Start Menu apps) via COM.
#[cfg(target_os = "windows")]
pub(crate) fn collect_apps_folder(
    out: &mut Vec<IndexEntry>,
    seen: &mut HashSet<String>,
    seen_app_names: &mut HashSet<String>,
) {
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, SHGetKnownFolderItem,
        KF_FLAG_DEFAULT, SIGDN_DESKTOPABSOLUTEPARSING, SIGDN_NORMALDISPLAY,
    };

    let com_ok = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() };

    let res: windows::core::Result<()> = (|| unsafe {
        let folder: IShellItem =
            SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None)?;
        let enum_items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems)?;
        loop {
            if out.len() >= MAX_INDEX_ENTRIES {
                break;
            }
            let mut batch: [Option<IShellItem>; 1] = [None];
            let mut fetched = 0u32;
            let hr = enum_items.Next(&mut batch, Some(&mut fetched));
            if hr.is_err() || fetched == 0 {
                break;
            }
            let Some(item) = batch[0].take() else {
                continue;
            };
            let Some(display) = item
                .GetDisplayName(SIGDN_NORMALDISPLAY)
                .ok()
                .and_then(|p| take_pwstr(p))
            else {
                continue;
            };
            let name = display.trim();
            if name.is_empty() || is_skippable_app_name(&name.to_ascii_lowercase()) {
                continue;
            }
            let Some(parsing) = item
                .GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING)
                .ok()
                .and_then(|p| take_pwstr(p))
            else {
                continue;
            };
            let raw = parsing.trim();
            if raw.is_empty() {
                continue;
            }
            let target = if raw.len() >= 6 && raw[..6].eq_ignore_ascii_case("shell:") {
                raw.to_string()
            } else {
                format!("shell:AppsFolder\\{raw}")
            };
            push_app_unique(out, seen, seen_app_names, name.to_string(), target);
        }
        Ok(())
    })();
    let _ = res;

    if com_ok {
        unsafe { CoUninitialize() };
    }
}

#[cfg(target_os = "windows")]
fn collect_registry_app_paths(
    out: &mut Vec<IndexEntry>,
    seen: &mut HashSet<String>,
    seen_app_names: &mut HashSet<String>,
) {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER,
        HKEY_LOCAL_MACHINE, KEY_READ, REG_EXPAND_SZ, REG_SZ, REG_VALUE_TYPE,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    const SUBKEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\App Paths";
    let subkey_w = to_wide(SUBKEY);

    for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        let mut hparent = HKEY::default();
        if unsafe { RegOpenKeyExW(root, PCWSTR(subkey_w.as_ptr()), 0, KEY_READ, &mut hparent) }
            != ERROR_SUCCESS
        {
            continue;
        }
        let mut idx = 0u32;
        loop {
            let mut name_buf = [0u16; 260];
            let mut name_len = name_buf.len() as u32;
            let rc = unsafe {
                RegEnumKeyExW(
                    hparent,
                    idx,
                    windows::core::PWSTR(name_buf.as_mut_ptr()),
                    &mut name_len,
                    None,
                    windows::core::PWSTR::null(),
                    None,
                    None,
                )
            };
            if rc != ERROR_SUCCESS {
                break;
            }
            idx += 1;
            let sub = String::from_utf16_lossy(&name_buf[..name_len as usize]);
            let full_w = to_wide(&format!("{SUBKEY}\\{sub}"));
            let mut hsub = HKEY::default();
            if unsafe { RegOpenKeyExW(root, PCWSTR(full_w.as_ptr()), 0, KEY_READ, &mut hsub) }
                != ERROR_SUCCESS
            {
                continue;
            }
            let mut val_buf = [0u8; 1024];
            let mut val_len = val_buf.len() as u32;
            let mut kind = REG_VALUE_TYPE::default();
            let qrc = unsafe {
                RegQueryValueExW(
                    hsub,
                    PCWSTR::null(),
                    None,
                    Some(&mut kind),
                    Some(val_buf.as_mut_ptr()),
                    Some(&mut val_len),
                )
            };
            unsafe {
                let _ = RegCloseKey(hsub);
            }
            if qrc != ERROR_SUCCESS || (kind != REG_SZ && kind != REG_EXPAND_SZ) || val_len < 2 {
                continue;
            }
            let u16s: Vec<u16> = val_buf[..val_len as usize]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|c| u16::from_le_bytes(*c))
                .take_while(|&ch| ch != 0)
                .collect();
            let raw_path = String::from_utf16_lossy(&u16s).trim().trim_matches('"').to_string();
            let path = Path::new(&raw_path);
            if !path.is_file() {
                continue;
            }
            let stem = sub
                .strip_suffix(".exe")
                .or_else(|| sub.strip_suffix(".EXE"))
                .unwrap_or(&sub)
                .trim();
            if stem.is_empty()
                || is_helper_or_cli_app_path(&stem.to_ascii_lowercase(), &raw_path.to_ascii_lowercase())
            {
                continue;
            }
            push_app_unique(out, seen, seen_app_names, stem.to_string(), raw_path);
        }
        unsafe {
            let _ = RegCloseKey(hparent);
        }
    }
}

/// Scans apps from Start Menu / Desktop shortcuts, Windows AppsFolder, Registry App Paths, and user roots.
pub(crate) fn scan_entries_in_roots(
    shortcut_roots: &[PathBuf],
    user_roots: &[(PathBuf, usize)],
    include_system_apps: bool,
) -> Vec<IndexEntry> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut seen_app_names = HashSet::new();

    for sr in shortcut_roots {
        collect_shortcuts(sr, 4, &mut out, &mut seen, &mut seen_app_names);
    }

    #[cfg(target_os = "windows")]
    if include_system_apps {
        collect_apps_folder(&mut out, &mut seen, &mut seen_app_names);
        collect_registry_app_paths(&mut out, &mut seen, &mut seen_app_names);
    }
    #[cfg(not(target_os = "windows"))]
    let _ = include_system_apps;

    let mut queue: VecDeque<(PathBuf, usize, usize)> = VecDeque::new();
    for (root, max_depth) in user_roots {
        if root.is_dir() {
            if let Some(name) = root.file_name().and_then(|s| s.to_str()) {
                push_unique(
                    &mut out,
                    &mut seen,
                    name.to_string(),
                    root.to_string_lossy().into_owned(),
                    "folder",
                );
            }
            queue.push_back((root.clone(), 0, *max_depth));
        }
    }

    while let Some((dir, depth, max_depth)) = queue.pop_front() {
        if out.len() >= MAX_INDEX_ENTRIES {
            break;
        }
        let Ok(rd) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in rd.flatten() {
            if out.len() >= MAX_INDEX_ENTRIES {
                break;
            }
            let p = entry.path();
            let Some(name) = p.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            let nl = name.to_ascii_lowercase();
            if p.is_dir() {
                if should_skip_dir_name(&nl) {
                    continue;
                }
                push_unique(
                    &mut out,
                    &mut seen,
                    name.to_string(),
                    p.to_string_lossy().into_owned(),
                    "folder",
                );
                if depth < max_depth {
                    queue.push_back((p, depth + 1, max_depth));
                }
            } else if p.is_file() {
                if nl.ends_with(".tmp")
                    || nl.ends_with(".lnk")
                    || nl.ends_with(".dll")
                    || nl.ends_with(".sys")
                    || nl.ends_with(".drv")
                    || nl == "desktop.ini"
                    || nl == "thumbs.db"
                {
                    continue;
                }
                push_unique(
                    &mut out,
                    &mut seen,
                    name.to_string(),
                    p.to_string_lossy().into_owned(),
                    "file",
                );
            }
        }
    }

    out
}

fn default_roots() -> (Vec<PathBuf>, Vec<(PathBuf, usize)>) {
    let mut shortcut_roots = Vec::new();
    let mut user_roots = Vec::new();

    if let Some(pd) = std::env::var_os("PROGRAMDATA") {
        shortcut_roots.push(PathBuf::from(pd).join("Microsoft\\Windows\\Start Menu\\Programs"));
    }
    if let Some(ad) = std::env::var_os("APPDATA") {
        shortcut_roots.push(PathBuf::from(ad).join("Microsoft\\Windows\\Start Menu\\Programs"));
    }
    if let Some(up) = std::env::var_os("USERPROFILE") {
        let base = PathBuf::from(up);
        shortcut_roots.push(base.join("Desktop"));
        for sub in ["Desktop", "Downloads", "Documents", "Pictures", "Videos", "Music"] {
            let p = base.join(sub);
            if p.is_dir() {
                user_roots.push((p, 3));
            }
        }
    }

    // Also include top-level non-system drive folders (depth 2) so secondary workspace drives match quickly.
    for letter in b'C'..=b'Z' {
        let root = PathBuf::from(format!("{}:\\", letter as char));
        if !root.is_dir() {
            continue;
        }
        let Ok(rd) = std::fs::read_dir(&root) else {
            continue;
        };
        for entry in rd.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if name.is_empty()
                || should_skip_dir_name(&name)
                || matches!(name.as_str(), "users" | "program files" | "program files (x86)")
            {
                continue;
            }
            user_roots.push((p, 2));
        }
    }

    (shortcut_roots, user_roots)
}

fn build_default_index() -> Vec<IndexEntry> {
    let (shortcuts, users) = default_roots();
    scan_entries_in_roots(&shortcuts, &users, true)
}

/// Ensures the background index is populated once at startup without blocking UI.
pub(crate) fn warmup_async() {
    let should_spawn = match state().lock() {
        Ok(mut g) => {
            let stale = g
                .built_at
                .map(|t| t.elapsed() >= REFRESH_TTL)
                .unwrap_or(true);
            if stale && !g.building {
                g.building = true;
                true
            } else {
                false
            }
        }
        Err(_) => false,
    };
    if should_spawn {
        std::thread::spawn(|| {
            let built = build_default_index();
            if let Ok(mut g) = state().lock() {
                g.entries = built;
                g.built_at = Some(Instant::now());
                g.building = false;
            }
        });
    }
}

pub(crate) fn rank_entries(entries: &[IndexEntry], query: &str, limit: usize) -> Vec<(IndexEntry, i32)> {
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return Vec::new();
    }
    let tokens: Vec<&str> = q.split_whitespace().collect();
    let mut scored: Vec<(IndexEntry, i32)> = Vec::new();

    for e in entries {
        let stem = Path::new(&e.name_lower)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&e.name_lower);
        let base_score = if e.name_lower == q || stem == q {
            1000
        } else if e.name_lower.starts_with(&q) || stem.starts_with(&q) {
            700
        } else if e.name_lower.split([' ', '-', '_', '.']).any(|w| w.starts_with(&q)) {
            500
        } else if tokens.len() > 1 && tokens.iter().all(|t| e.name_lower.contains(t)) {
            420
        } else if e.name_lower.contains(&q) {
            280
        } else {
            continue;
        };

        let kind_bonus = match e.kind {
            "app" => 150,
            "folder" => 50,
            _ => 0,
        };
        let len_penalty = (e.name.len().min(60) as i32) / 2;
        scored.push((e.clone(), base_score + kind_bonus - len_penalty));
    }

    scored.sort_by(|a, b| {
        b.1.cmp(&a.1)
            .then_with(|| a.0.name.len().cmp(&b.0.name.len()))
            .then_with(|| a.0.name_lower.cmp(&b.0.name_lower))
    });
    scored.truncate(limit);
    scored
}

pub(crate) fn query_index(query: &str, limit: usize) -> Vec<(IndexEntry, i32)> {
    let need_sync = {
        let g = state().lock().ok();
        g.as_ref().map(|x| x.entries.is_empty()).unwrap_or(true)
    };
    if need_sync {
        let built = build_default_index();
        if let Ok(mut g) = state().lock() {
            g.entries = built;
            g.built_at = Some(Instant::now());
            g.building = false;
        }
    } else {
        warmup_async();
    }

    let entries = state()
        .lock()
        .map(|g| g.entries.clone())
        .unwrap_or_default();
    rank_entries(&entries, query, limit)
}

#[cfg(test)]
mod tests {
    use super::{
        is_helper_or_cli_app_path, push_app_unique, rank_entries, scan_entries_in_roots, IndexEntry,
    };
    use std::collections::HashSet;
    use std::path::PathBuf;

    fn temp_root(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "inex_sp_{tag}_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn scans_shortcuts_folders_and_files_while_skipping_uninstallers() {
        let root = temp_root("scan");
        let start = root.join("Start");
        let docs = root.join("Docs");
        let sub = docs.join("Projects");
        let nm = docs.join("node_modules");
        std::fs::create_dir_all(&start).unwrap();
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::create_dir_all(&nm).unwrap();

        std::fs::write(start.join("Visual Studio Code.lnk"), b"").unwrap();
        std::fs::write(start.join("Uninstall Code.lnk"), b"").unwrap();
        std::fs::write(sub.join("notes.txt"), b"hi").unwrap();
        std::fs::write(nm.join("ignored.js"), b"x").unwrap();

        let entries = scan_entries_in_roots(&[start], &[(docs.clone(), 2)], false);
        assert!(entries.iter().any(|e| e.name == "Visual Studio Code" && e.kind == "app"));
        assert!(!entries.iter().any(|e| e.name.contains("Uninstall")));
        assert!(entries.iter().any(|e| e.name == "Projects" && e.kind == "folder"));
        assert!(entries.iter().any(|e| e.name == "notes.txt" && e.kind == "file"));
        assert!(!entries.iter().any(|e| e.name == "ignored.js"));

        let ranked = rank_entries(&entries, "projects", 5);
        assert_eq!(ranked[0].0.name, "Projects");
        assert!(ranked[0].1 >= 1000);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn filters_cli_helpers_and_dedups_app_names_with_apps_above_files() {
        assert!(is_helper_or_cli_app_path(
            "spotify_cli",
            r"c:\program files\windowsapps\spotifyab.spotifymusic\spotify_cli.exe"
        ));
        assert!(is_helper_or_cli_app_path(
            "claude-ssh-askpass",
            r"c:\program files\windowsapps\claude\app\claude-ssh-askpass.exe"
        ));
        assert!(is_helper_or_cli_app_path("tool-cli", r"c:\tools\tool-cli.exe"));
        assert!(!is_helper_or_cli_app_path("chrome", r"c:\program files\google\chrome\chrome.exe"));

        let mut entries = Vec::new();
        let mut seen = HashSet::new();
        let mut seen_names = HashSet::new();
        push_app_unique(
            &mut entries,
            &mut seen,
            &mut seen_names,
            "Spotify".into(),
            r"shell:AppsFolder\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify".into(),
        );
        push_app_unique(
            &mut entries,
            &mut seen,
            &mut seen_names,
            "spotify".into(),
            r"C:\Users\demo\Desktop\Spotify.lnk".into(),
        );
        assert_eq!(entries.len(), 1);

        entries.push(IndexEntry {
            name: "spotify".into(),
            name_lower: "spotify".into(),
            path: r"C:\Users\demo\Downloads\spotify.txt".into(),
            kind: "file",
        });
        entries.push(IndexEntry {
            name: "Claude".into(),
            name_lower: "claude".into(),
            path: r"shell:AppsFolder\Claude_pzs8sxrjxfjjc!Claude".into(),
            kind: "app",
        });

        let ranked_spot = rank_entries(&entries, "spotify", 5);
        assert_eq!(ranked_spot[0].0.kind, "app");
        let ranked_claude = rank_entries(&entries, "claude", 5);
        assert_eq!(ranked_claude[0].0.name, "Claude");
        assert_eq!(ranked_claude[0].0.kind, "app");
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_apps_folder_enumerates_installed_apps() {
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        let mut seen_names = HashSet::new();
        super::collect_apps_folder(&mut out, &mut seen, &mut seen_names);
        assert!(
            !out.is_empty(),
            "FOLDERID_AppsFolder should return installed Windows apps"
        );
        assert!(out
            .iter()
            .all(|e| e.kind == "app" && e.path.to_ascii_lowercase().starts_with("shell:appsfolder\\")));
    }
}
