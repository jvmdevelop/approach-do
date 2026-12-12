use tauri::{
    AppHandle, Wry,
    plugin::{Builder, TauriPlugin},
};

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("documents").build()
}

pub async fn print_html(_app: &AppHandle, _html: String, _title: String) -> Result<bool, String> {
    Err("unavailable".into())
}
