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
pub async fn vault_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    platform::vault_get(&app, key).await
}

#[tauri::command]
pub async fn vault_set(app: AppHandle, key: String, value: String) -> Result<(), String> {
    platform::vault_set(&app, key, value).await
}

#[tauri::command]
pub async fn vault_delete(app: AppHandle, key: String) -> Result<(), String> {
    platform::vault_delete(&app, key).await
}

#[tauri::command]
pub async fn biometric_kind(app: AppHandle) -> Result<Option<String>, String> {
    platform::biometric_kind(&app).await
}

#[tauri::command]
pub async fn biometric_check(
    app: AppHandle,
    reason: String,
    cancel: String,
) -> Result<bool, String> {
    platform::biometric_check(&app, reason, cancel).await
}
