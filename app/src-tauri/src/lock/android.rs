use serde::{Deserialize, Serialize, de::DeserializeOwned};
use tauri::{
    AppHandle, Manager, Wry,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

struct Lock(PluginHandle<Wry>);

#[derive(Serialize)]
struct KeyArgs {
    key: String,
}

#[derive(Serialize)]
struct SetArgs {
    key: String,
    value: String,
}

#[derive(Serialize)]
struct CheckArgs {
    reason: String,
    cancel: String,
}

#[derive(Deserialize)]
struct Value {
    value: Option<String>,
}

#[derive(Deserialize)]
struct Kind {
    kind: Option<String>,
}

#[derive(Deserialize)]
struct Check {
    ok: bool,
}

#[derive(Deserialize)]
struct Empty {}

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("lock")
        .setup(|app, api| {
            let handle = api.register_android_plugin("kz.mydoc.app", "LockPlugin")?;
            app.manage(Lock(handle));
            Ok(())
        })
        .build()
}

async fn call<T: DeserializeOwned>(
    app: &AppHandle,
    command: &str,
    args: impl Serialize,
) -> Result<T, String> {
    app.state::<Lock>()
        .0
        .run_mobile_plugin_async::<T>(command, args)
        .await
        .map_err(|error| error.to_string())
}

pub async fn vault_get(app: &AppHandle, key: String) -> Result<Option<String>, String> {
    call::<Value>(app, "vaultGet", KeyArgs { key })
        .await
        .map(|result| result.value)
}

pub async fn vault_set(app: &AppHandle, key: String, value: String) -> Result<(), String> {
    call::<Empty>(app, "vaultSet", SetArgs { key, value })
        .await
        .map(|_| ())
}

pub async fn vault_delete(app: &AppHandle, key: String) -> Result<(), String> {
    call::<Empty>(app, "vaultDelete", KeyArgs { key })
        .await
        .map(|_| ())
}

pub async fn biometric_kind(app: &AppHandle) -> Result<Option<String>, String> {
    call::<Kind>(app, "biometricKind", ())
        .await
        .map(|result| result.kind)
}

pub async fn biometric_check(
    app: &AppHandle,
    reason: String,
    cancel: String,
) -> Result<bool, String> {
    call::<Check>(app, "biometricCheck", CheckArgs { reason, cancel })
        .await
        .map(|result| result.ok)
}
