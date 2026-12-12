use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Manager, Wry,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

struct Documents(PluginHandle<Wry>);

#[derive(Serialize)]
struct PrintArgs {
    html: String,
    title: String,
}

#[derive(Deserialize)]
struct Printed {
    ok: bool,
}

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("documents")
        .setup(|app, api| {
            let handle = api.register_android_plugin("kz.mydoc.app", "DocumentsPlugin")?;
            app.manage(Documents(handle));
            Ok(())
        })
        .build()
}

pub async fn print_html(app: &AppHandle, html: String, title: String) -> Result<bool, String> {
    app.state::<Documents>()
        .0
        .run_mobile_plugin_async::<Printed>("printHtml", PrintArgs { html, title })
        .await
        .map(|result| result.ok)
        .map_err(|error| error.to_string())
}
