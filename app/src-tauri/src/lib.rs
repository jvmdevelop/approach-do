use std::time::Duration;

use reqwest::{Client, Method};
use serde::{Deserialize, Serialize};
use serde_json::Value;

struct Gateway {
    http: Client,
    base_url: Option<String>,
}

impl Gateway {
    fn from_environment() -> Self {
        let _ = dotenvy::dotenv();
        let base_url = std::env::var("MYDOC_GATEWAY_URL")
            .ok()
            .or_else(|| option_env!("MYDOC_GATEWAY_URL").map(str::to_owned))
            .map(|url| url.trim().trim_end_matches('/').to_owned())
            .filter(|url| url.starts_with("http://") || url.starts_with("https://"));
        Self {
            http: Client::builder()
                .timeout(Duration::from_secs(30))
                .build()
                .expect("http client"),
            base_url,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GatewayRequest {
    method: String,
    path: String,
    body: Option<Value>,
    token: Option<String>,
}

#[derive(Serialize)]
struct GatewayResponse {
    status: u16,
    body: Value,
}

#[tauri::command]
fn gateway_configured(gateway: tauri::State<'_, Gateway>) -> bool {
    gateway.base_url.is_some()
}

#[tauri::command]
async fn gateway_request(
    gateway: tauri::State<'_, Gateway>,
    request: GatewayRequest,
) -> Result<GatewayResponse, String> {
    let base_url = gateway
        .base_url
        .as_deref()
        .ok_or("gateway_not_configured")?;
    if !request.path.starts_with("/api/") || request.path.contains("..") {
        return Err("invalid_path".into());
    }
    let method = match request.method.as_str() {
        "GET" => Method::GET,
        "POST" => Method::POST,
        "DELETE" => Method::DELETE,
        _ => return Err("invalid_method".into()),
    };
    let mut builder = gateway
        .http
        .request(method, format!("{base_url}{}", request.path));
    if let Some(token) = request.token.filter(|token| !token.is_empty()) {
        builder = builder.bearer_auth(token);
    }
    if let Some(body) = request.body {
        builder = builder.json(&body);
    }
    let response = builder
        .send()
        .await
        .map_err(|_| "gateway_unreachable".to_owned())?;
    let status = response.status().as_u16();
    let text = response
        .text()
        .await
        .map_err(|_| "gateway_unreachable".to_owned())?;
    let body = serde_json::from_str(&text).unwrap_or(Value::Null);
    Ok(GatewayResponse { status, body })
}

#[cfg(target_os = "android")]
struct Passwords(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
#[derive(Deserialize)]
struct SavedPassword {
    outcome: String,
}

#[cfg(target_os = "android")]
fn passwords_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("passwords")
        .setup(|app, api| {
            let handle = api.register_android_plugin("kz.mydoc.app", "PasswordsPlugin")?;
            tauri::Manager::manage(app, Passwords(handle));
            Ok(())
        })
        .build()
}

#[cfg(target_os = "android")]
#[tauri::command]
async fn save_password(
    passwords: tauri::State<'_, Passwords>,
    login: String,
    password: String,
) -> Result<String, String> {
    passwords
        .0
        .run_mobile_plugin_async::<SavedPassword>(
            "save",
            serde_json::json!({ "login": login, "password": password }),
        )
        .await
        .map(|saved| saved.outcome)
        .map_err(|error| error.to_string())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
async fn save_password(_login: String, _password: String) -> Result<String, String> {
    Ok("unavailable".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder.plugin(passwords_plugin());
    builder
        .manage(Gateway::from_environment())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            gateway_configured,
            gateway_request,
            save_password
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
