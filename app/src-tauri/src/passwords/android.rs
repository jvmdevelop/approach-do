use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Manager, Wry,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

struct Passwords(PluginHandle<Wry>);

#[derive(Serialize)]
struct Credentials {
    login: String,
    password: String,
}

#[derive(Deserialize)]
struct SaveResult {
    outcome: String,
}

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("passwords")
        .setup(|app, api| {
            let handle = api.register_android_plugin("kz.mydoc.app", "PasswordsPlugin")?;
            app.manage(Passwords(handle));
            Ok(())
        })
        .build()
}

pub async fn save(app: &AppHandle, login: String, password: String) -> Result<String, String> {
    app.state::<Passwords>()
        .0
        .run_mobile_plugin_async::<SaveResult>("save", Credentials { login, password })
        .await
        .map(|result| result.outcome)
        .map_err(|error| error.to_string())
}
