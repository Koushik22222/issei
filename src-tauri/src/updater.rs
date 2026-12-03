use serde::Serialize;

#[derive(Serialize)]
pub struct UpdateCheck {
    pub available: bool,
    pub current_version: String,
    pub latest_version: String,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn check_update(app: tauri::AppHandle) -> UpdateCheck {
    let current_version = app.package_info().version.to_string();
    UpdateCheck {
        available: false,
        current_version,
        latest_version: String::new(),
        error: None,
    }
}

#[tauri::command]
pub fn get_app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub async fn apply_update(_app: tauri::AppHandle) -> Result<bool, String> {
    Ok(false)
}
