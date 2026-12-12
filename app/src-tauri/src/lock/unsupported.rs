use tauri::{
    AppHandle, Wry,
    plugin::{Builder, TauriPlugin},
};

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("lock").build()
}

const UNAVAILABLE: &str = "unavailable";

pub async fn vault_get(_app: &AppHandle, _key: String) -> Result<Option<String>, String> {
    Err(UNAVAILABLE.into())
}

pub async fn vault_set(_app: &AppHandle, _key: String, _value: String) -> Result<(), String> {
    Err(UNAVAILABLE.into())
}

pub async fn vault_delete(_app: &AppHandle, _key: String) -> Result<(), String> {
    Err(UNAVAILABLE.into())
}

pub async fn biometric_kind(_app: &AppHandle) -> Result<Option<String>, String> {
    Ok(None)
}

pub async fn biometric_check(
    _app: &AppHandle,
    _reason: String,
    _cancel: String,
) -> Result<bool, String> {
    Ok(false)
}
