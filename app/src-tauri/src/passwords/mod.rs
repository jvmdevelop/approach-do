#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "android")]
use android as platform;

#[cfg(not(target_os = "android"))]
mod unsupported;
#[cfg(not(target_os = "android"))]
use unsupported as platform;

use tauri::{AppHandle, Wry, plugin::TauriPlugin};

pub fn init() -> TauriPlugin<Wry> {
    platform::init()
}

#[tauri::command]
pub async fn save_password(
    app: AppHandle,
    login: String,
    password: String,
) -> Result<String, String> {
    platform::save(&app, login, password).await
}
