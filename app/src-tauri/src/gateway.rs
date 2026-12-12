use std::time::Duration;

use reqwest::{Client, Method};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

const TIMEOUT: Duration = Duration::from_secs(90);
const NOT_CONFIGURED: &str = "gateway_not_configured";
const UNREACHABLE: &str = "gateway_unreachable";
const INVALID_PATH: &str = "invalid_path";
const INVALID_METHOD: &str = "invalid_method";

pub struct Gateway {
    http: Client,
    base_url: Option<String>,
}

#[derive(Deserialize)]
pub struct GatewayRequest {
    method: String,
    path: String,
    body: Option<Value>,
    token: Option<String>,
}

#[derive(Serialize)]
pub struct GatewayResponse {
    status: u16,
    body: Value,
}

impl Gateway {
    pub fn from_environment() -> Self {
        let _ = dotenvy::dotenv();
        let base_url = std::env::var("MYDOC_GATEWAY_URL")
            .ok()
            .or_else(|| option_env!("MYDOC_GATEWAY_URL").map(str::to_owned))
            .and_then(|url| normalize_url(&url));
        let http = Client::builder()
            .timeout(TIMEOUT)
            .build()
            .expect("http client");
        Self { http, base_url }
    }

    async fn send(&self, request: GatewayRequest) -> Result<GatewayResponse, &'static str> {
        let base_url = self.base_url.as_deref().ok_or(NOT_CONFIGURED)?;
        check_path(&request.path)?;
        let method = parse_method(&request.method)?;
        let url = format!("{base_url}{}", request.path);

        let mut builder = self.http.request(method, url);
        if let Some(token) = request.token.filter(|token| !token.is_empty()) {
            builder = builder.bearer_auth(token);
        }
        if let Some(body) = request.body {
            builder = builder.json(&body);
        }

        let response = builder.send().await.map_err(|_| UNREACHABLE)?;
        let status = response.status().as_u16();
        let text = response.text().await.map_err(|_| UNREACHABLE)?;
        let body = serde_json::from_str(&text).unwrap_or_default();
        Ok(GatewayResponse { status, body })
    }
}

fn normalize_url(url: &str) -> Option<String> {
    let url = url.trim().trim_end_matches('/');
    let valid = url.starts_with("http://") || url.starts_with("https://");
    valid.then(|| url.to_owned())
}

fn check_path(path: &str) -> Result<(), &'static str> {
    if path.starts_with("/api/") && !path.contains("..") {
        Ok(())
    } else {
        Err(INVALID_PATH)
    }
}

fn parse_method(method: &str) -> Result<Method, &'static str> {
    match method {
        "GET" => Ok(Method::GET),
        "POST" => Ok(Method::POST),
        "DELETE" => Ok(Method::DELETE),
        _ => Err(INVALID_METHOD),
    }
}

#[tauri::command]
pub fn gateway_configured(gateway: State<'_, Gateway>) -> bool {
    gateway.base_url.is_some()
}

#[tauri::command]
pub fn gateway_url(gateway: State<'_, Gateway>) -> Option<String> {
    gateway.base_url.clone()
}

#[tauri::command]
pub async fn gateway_request(
    gateway: State<'_, Gateway>,
    request: GatewayRequest,
) -> Result<GatewayResponse, String> {
    gateway.send(request).await.map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_gateway_url() {
        assert_eq!(
            normalize_url(" https://example.kz/ ").as_deref(),
            Some("https://example.kz")
        );
        assert_eq!(normalize_url("example.kz"), None);
        assert_eq!(normalize_url(""), None);
    }

    #[test]
    fn allows_only_api_paths() {
        assert!(check_path("/api/clinics").is_ok());
        assert!(check_path("/admin").is_err());
        assert!(check_path("/api/../admin").is_err());
    }

    #[test]
    fn allows_only_known_methods() {
        assert_eq!(parse_method("DELETE"), Ok(Method::DELETE));
        assert_eq!(parse_method("PUT"), Err(INVALID_METHOD));
    }
}
