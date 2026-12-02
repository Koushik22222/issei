//! Modular Smart Search & Browser Switcher backend for the Control Deck Spotlight card.
//! Organized cleanly into `browsers`, `math`, `index`, and `icons` with read-only safe launching.

pub mod browsers;
pub mod icons;
pub mod index;
pub mod math;

use serde::Serialize;
use std::path::Path;

#[derive(Clone, Debug, Serialize)]
pub struct SearchItem {
    pub id: String,
    pub name: String,
    pub path: String,
    pub kind: String, // "app" | "folder" | "file" | "math"
    pub icon: String, // data:image/png;base64,... or ""
    pub score: i32,
}

#[tauri::command]
pub fn spotlight_warmup() {
    index::warmup_async();
}

#[tauri::command]
pub async fn spotlight_search(query: String) -> Vec<SearchItem> {
    tauri::async_runtime::spawn_blocking(move || search_sync(&query))
        .await
        .unwrap_or_default()
}

pub(crate) fn search_sync(query: &str) -> Vec<SearchItem> {
    let q = query.trim();
    if q.is_empty() {
        return Vec::new();
    }

    let mut items: Vec<SearchItem> = Vec::new();

    if let Some(ans) = math::eval_math(q) {
        items.push(SearchItem {
            id: format!("math:{ans}"),
            name: format!("= {ans}"),
            path: format!("{q} · Click to copy"),
            kind: "math".to_string(),
            icon: String::new(),
            score: 2000,
        });
    }

    let hits = index::query_index(q, 10);
    let icon_inputs: Vec<(String, String)> = hits
        .iter()
        .map(|(e, _)| (e.path.clone(), e.kind.to_string()))
        .collect();
    let icon_map = icons::resolve_icons_batch(&icon_inputs);

    for (entry, score) in hits {
        let icon = icon_map.get(&entry.path).cloned().unwrap_or_default();
        items.push(SearchItem {
            id: format!("{}:{}", entry.kind, entry.path),
            name: entry.name,
            path: entry.path,
            kind: entry.kind.to_string(),
            icon,
            score,
        });
    }

    items
}

fn is_valid_apps_folder_target(clean: &str, kind: &str) -> bool {
    if kind != "app" || clean.len() <= 17 || !clean[..17].eq_ignore_ascii_case("shell:AppsFolder\\") {
        return false;
    }
    let suffix = &clean[17..];
    !suffix.is_empty()
        && !suffix.contains("..")
        && !suffix
            .chars()
            .any(|c| matches!(c, '\0' | '\r' | '\n' | '"' | '&' | '|' | ';' | '<' | '>'))
}

#[tauri::command]
pub fn spotlight_launch(path: String, kind: String, reveal: Option<bool>) -> Result<(), String> {
    if !matches!(kind.as_str(), "app" | "folder" | "file") {
        return Err("unsupported spotlight item kind".into());
    }
    let clean = path.trim();
    let is_apps_folder = is_valid_apps_folder_target(clean, &kind);
    if !is_apps_folder && !Path::new(clean).exists() {
        return Err("target does not exist".into());
    }
    if reveal.unwrap_or(false) && kind == "file" {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            std::process::Command::new("explorer.exe")
                .arg(format!("/select,{clean}"))
                .creation_flags(0x0800_0000)
                .spawn()
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
    }
    if crate::startup::shell_open(clean) {
        Ok(())
    } else {
        Err("failed to open target".into())
    }
}

#[cfg(test)]
mod tests {
    use super::{is_valid_apps_folder_target, spotlight_launch};

    #[test]
    fn launch_rejects_shell_or_nonexistent_targets() {
        assert!(spotlight_launch("cmd.exe".into(), "shell".into(), None).is_err());
        assert!(spotlight_launch("https://example.com".into(), "url".into(), None).is_err());
        assert!(spotlight_launch("shell:ControlPanelFolder".into(), "app".into(), None).is_err());
        assert!(spotlight_launch(
            r"shell:AppsFolder\..\bad.exe".into(),
            "app".into(),
            None
        )
        .is_err());
        assert!(spotlight_launch(
            r"shell:AppsFolder\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify".into(),
            "file".into(),
            None
        )
        .is_err());
        assert!(spotlight_launch(
            r"C:\definitely_missing_path_xyz_999\app.exe".into(),
            "app".into(),
            None
        )
        .is_err());
    }

    #[test]
    fn validates_safe_apps_folder_aumids() {
        assert!(is_valid_apps_folder_target(
            r"shell:AppsFolder\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify",
            "app"
        ));
        assert!(is_valid_apps_folder_target(
            r"shell:AppsFolder\Claude_pzs8sxrjxfjjc!Claude",
            "app"
        ));
        assert!(!is_valid_apps_folder_target(r"shell:AppsFolder\", "app"));
        assert!(!is_valid_apps_folder_target(r"shell:AppsFolder\foo&calc", "app"));
    }
}
