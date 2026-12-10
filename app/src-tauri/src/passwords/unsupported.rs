use tauri::{
    AppHandle, Wry,
    plugin::{Builder, TauriPlugin},
};

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("passwords").build()
}

pub async fn save(_app: &AppHandle, _login: String, _password: String) -> Result<String, String> {
    Ok("unavailable".into())
}
