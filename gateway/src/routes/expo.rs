use std::path::PathBuf;

use axum::{
    Router,
    extract::Path,
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::{Value, json};

use crate::state::AppState;

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/expo", get(manifest))
        .route("/expo/files/{name}", get(file))
}

fn dir() -> PathBuf {
    std::env::var("GATEWAY_EXPO_DIR")
        .ok()
        .filter(|dir| !dir.trim().is_empty())
        .unwrap_or_else(|| "expo-link".into())
        .into()
}

fn origin(headers: &HeaderMap) -> String {
    let get = |name: &str| headers.get(name).and_then(|value| value.to_str().ok());
    let host = get("x-forwarded-host").or(get("host")).unwrap_or("localhost:8787");
    let local = host.starts_with("localhost") || host.starts_with("127.");
    let proto = get("x-forwarded-proto").unwrap_or(if local { "http" } else { "https" });
    format!("{proto}://{host}")
}

fn build_manifest(build: &Value, platform: &str, origin: &str) -> Option<Value> {
    let item = &build["platforms"][platform];
    let asset = |asset: &Value| {
        let mut asset = asset.clone();
        let file = asset.as_object_mut()?.remove("file")?;
        asset["url"] = json!(format!("{origin}/expo/files/{}", file.as_str()?));
        Some(asset)
    };
    Some(json!({
        "id": item["id"],
        "createdAt": build["createdAt"],
        "runtimeVersion": build["runtimeVersion"],
        "launchAsset": asset(&item["launchAsset"])?,
        "assets": item["assets"].as_array()?.iter().map(asset).collect::<Option<Vec<_>>>()?,
        "metadata": {},
        "extra": { "expoClient": build["config"], "scopeKey": "@anonymous/mydoc-jdev" },
    }))
}

async fn manifest(headers: HeaderMap) -> Response {
    let platform = match headers.get("expo-platform").and_then(|value| value.to_str().ok()) {
        Some("android") => "android",
        _ => "ios",
    };
    let Some(manifest) = tokio::fs::read(dir().join("build.json"))
        .await
        .ok()
        .and_then(|raw| serde_json::from_slice::<Value>(&raw).ok())
        .and_then(|build| build_manifest(&build, platform, &origin(&headers)))
    else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let boundary = format!("mydoc-{}", rand::random::<u64>());
    let body = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"manifest\"; filename=\"manifest\"\r\nContent-Type: application/json\r\n\r\n{manifest}\r\n--{boundary}--\r\n"
    );
    (
        [
            (header::CONTENT_TYPE, format!("multipart/mixed; boundary={boundary}")),
            (header::HeaderName::from_static("expo-protocol-version"), "0".into()),
            (header::HeaderName::from_static("expo-sfv-version"), "0".into()),
            (header::CACHE_CONTROL, "private, max-age=0".into()),
        ],
        body,
    )
        .into_response()
}

fn content_type(name: &str) -> &'static str {
    match name.rsplit('.').next() {
        Some("js") => "application/javascript",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("ttf") => "font/ttf",
        Some("json") => "application/json",
        _ => "application/octet-stream",
    }
}

async fn file(Path(name): Path<String>) -> Response {
    if name.starts_with('.') || !name.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let files = dir().join("files");
    let (data, gzip) = match tokio::fs::read(files.join(format!("{name}.gz"))).await {
        Ok(data) => (data, true),
        Err(_) => match tokio::fs::read(files.join(&name)).await {
            Ok(data) => (data, false),
            Err(_) => return StatusCode::NOT_FOUND.into_response(),
        },
    };
    let mut headers = HeaderMap::new();
    headers.insert(header::CONTENT_TYPE, content_type(&name).parse().unwrap());
    headers.insert(
        header::CACHE_CONTROL,
        "public, max-age=31536000, immutable".parse().unwrap(),
    );
    if gzip {
        headers.insert(header::CONTENT_ENCODING, "gzip".parse().unwrap());
    }
    (headers, data).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_points_files_at_gateway() {
        let build = json!({
            "createdAt": "2026-12-12T00:00:00Z",
            "runtimeVersion": "exposdk:58.0.0",
            "config": { "name": "MyDoc" },
            "platforms": { "ios": {
                "id": "x",
                "launchAsset": { "key": "k", "file": "ios-k.js" },
                "assets": [{ "key": "a", "file": "a.png" }],
            }},
        });
        let manifest = build_manifest(&build, "ios", "https://gw").unwrap();
        assert_eq!(manifest["launchAsset"]["url"], "https://gw/expo/files/ios-k.js");
        assert_eq!(manifest["assets"][0]["url"], "https://gw/expo/files/a.png");
        assert!(manifest["launchAsset"].get("file").is_none());
        assert!(
            manifest["extra"]["scopeKey"]
                .as_str()
                .unwrap()
                .starts_with("@anonymous/")
        );
        assert!(build_manifest(&build, "android", "https://gw").is_none());
    }
}
