use std::{collections::BTreeMap, fmt, time::Duration};

use reqwest::{Client, Method, StatusCode, header::HeaderValue};
use serde::Deserialize;
use serde_json::Value;
use tokio::sync::Mutex;
use tokio::time::Instant;

pub const DEFAULT_BASE_URL: &str = "https://api.my-doc.kz/api/";
const MIN_INTERVAL: Duration = Duration::from_secs(2);

pub type Query = BTreeMap<String, String>;

#[derive(Debug)]
pub enum ApiError {
    InvalidToken,
    Transport(reqwest::Error),
    InvalidResponse(serde_json::Error),
    Http { status: StatusCode, message: String },
    Rejected { message: String },
}

impl ApiError {
    pub fn api_message(&self) -> Option<&str> {
        match self {
            Self::Http { message, .. } | Self::Rejected { message } if !message.is_empty() => Some(message),
            _ => None,
        }
    }
}

impl fmt::Display for ApiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidToken => f.write_str("invalid MyDoc token"),
            Self::Transport(error) => write!(f, "MyDoc transport error: {error}"),
            Self::InvalidResponse(error) => write!(f, "MyDoc invalid response: {error}"),
            Self::Http { status, message } => write!(f, "MyDoc HTTP {status}: {message}"),
            Self::Rejected { message } => write!(f, "MyDoc rejected: {message}"),
        }
    }
}

impl std::error::Error for ApiError {}

#[derive(Deserialize)]
struct Envelope {
    #[serde(rename = "IsSuccess")]
    is_success: bool,
    #[serde(rename = "Error")]
    error: Option<String>,
    #[serde(rename = "Data")]
    data: Option<Value>,
}

pub struct MyDocClient {
    http: Client,
    base_url: String,
    token: HeaderValue,
    last_request: Mutex<Option<Instant>>,
    min_interval: Duration,
}

impl MyDocClient {
    pub fn new(base_url: &str, token: &str) -> Result<Self, ApiError> {
        Self::with_interval(base_url, token, MIN_INTERVAL)
    }

    pub fn with_interval(base_url: &str, token: &str, min_interval: Duration) -> Result<Self, ApiError> {
        let mut base_url = base_url.to_owned();
        if !base_url.ends_with('/') {
            base_url.push('/');
        }
        Ok(Self {
            http: Client::builder().timeout(Duration::from_secs(20)).build().map_err(ApiError::Transport)?,
            base_url,
            token: HeaderValue::from_str(token.trim()).map_err(|_| ApiError::InvalidToken)?,
            last_request: Mutex::new(None),
            min_interval,
        })
    }

    pub async fn get(&self, path: &str, query: &Query) -> Result<Value, ApiError> {
        self.send(Method::GET, path, query, None).await
    }

    pub async fn post(&self, path: &str, body: Value) -> Result<Value, ApiError> {
        self.send(Method::POST, path, &Query::new(), Some(body)).await
    }

    pub async fn delete(&self, path: &str, query: &Query) -> Result<Value, ApiError> {
        self.send(Method::DELETE, path, query, None).await
    }

    async fn wait_turn(&self) {
        let mut last = self.last_request.lock().await;
        if let Some(previous) = *last {
            let remaining = self.min_interval.saturating_sub(previous.elapsed());
            if !remaining.is_zero() {
                tokio::time::sleep(remaining).await;
            }
        }
        *last = Some(Instant::now());
    }

    async fn send(&self, method: Method, path: &str, query: &Query, body: Option<Value>) -> Result<Value, ApiError> {
        self.wait_turn().await;
        let mut request = self
            .http
            .request(method, format!("{}{}", self.base_url, path.trim_start_matches('/')))
            .header(reqwest::header::AUTHORIZATION, self.token.clone())
            .query(query);
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response = request.send().await.map_err(ApiError::Transport)?;
        let status = response.status();
        let text = response.text().await.map_err(ApiError::Transport)?;
        let envelope: Envelope = serde_json::from_str(&text).map_err(ApiError::InvalidResponse)?;
        if !status.is_success() {
            return Err(ApiError::Http { status, message: envelope.error.unwrap_or_default() });
        }
        if !envelope.is_success {
            return Err(ApiError::Rejected { message: envelope.error.unwrap_or_default() });
        }
        Ok(envelope.data.unwrap_or(Value::Null))
    }
}
