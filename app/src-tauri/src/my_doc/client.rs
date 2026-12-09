use std::{str::FromStr, sync::Arc, time::Duration};

use reqwest::{
    Client, Method,
    header::{AUTHORIZATION, HeaderValue},
};
use serde::Serialize;
use serde_json::Value;
use tokio::sync::RwLock;

use super::{ApiError, ApiResponse, Mutation, Query, Resource, rate_limiter::RateLimiter};

const BASE_URL: &str = "https://api.my-doc.kz/api/";
const MIN_REQUEST_INTERVAL: Duration = Duration::from_secs(2);

/// Потокобезопасный HTTP-клиент; токен существует только в памяти процесса.
pub struct MyDocClient {
    http: Client,
    token: RwLock<Option<HeaderValue>>,
    rate_limiter: Arc<RateLimiter>,
}

impl Default for MyDocClient {
    fn default() -> Self {
        Self::new()
    }
}

impl MyDocClient {
    pub fn new() -> Self {
        Self {
            http: Client::new(),
            token: RwLock::new(None),
            rate_limiter: Arc::new(RateLimiter::new(MIN_REQUEST_INTERVAL)),
        }
    }

    pub fn from_token(token: &str) -> Result<Self, ApiError> {
        Ok(Self {
            http: Client::new(),
            token: RwLock::new(Some(Self::parse_token(token)?)),
            rate_limiter: Arc::new(RateLimiter::new(MIN_REQUEST_INTERVAL)),
        })
    }

    /// Creates an isolated credential holder sharing the app-wide API quota.
    pub(crate) fn token_candidate(&self) -> Self {
        Self {
            http: self.http.clone(),
            token: RwLock::new(None),
            rate_limiter: Arc::clone(&self.rate_limiter),
        }
    }

    pub async fn configure_token(&self, token: String) -> Result<(), ApiError> {
        let token = Self::parse_token(&token)?;
        *self.token.write().await = Some(token);
        Ok(())
    }

    /// Removes the credential when the application user signs out.
    pub async fn clear_token(&self) {
        *self.token.write().await = None;
    }

    fn parse_token(token: &str) -> Result<HeaderValue, ApiError> {
        HeaderValue::from_str(token.trim()).map_err(|_| ApiError::InvalidToken)
    }

    pub async fn list(
        &self,
        resource: Resource,
        query: Query,
    ) -> Result<ApiResponse<Value>, ApiError> {
        self.send(Method::GET, resource.path(), &query, None).await
    }

    pub async fn branch(&self, id: u64) -> Result<ApiResponse<Value>, ApiError> {
        self.send(Method::GET, &format!("branches/{id}"), &Query::new(), None)
            .await
    }

    pub async fn review(&self, id: u64) -> Result<ApiResponse<Value>, ApiError> {
        self.send(Method::GET, &format!("reviews/{id}"), &Query::new(), None)
            .await
    }

    pub async fn mutate(
        &self,
        action: Mutation,
        body: Value,
    ) -> Result<ApiResponse<Value>, ApiError> {
        let (method, path) = action.request();
        self.send(method, path, &Query::new(), Some(body)).await
    }

    pub async fn cancel_appointment(
        &self,
        id: u64,
        body: Value,
    ) -> Result<ApiResponse<Value>, ApiError> {
        self.send(
            Method::DELETE,
            &format!("appointments/{id}"),
            &Query::new(),
            Some(body),
        )
        .await
    }

    pub async fn reschedule_appointment(
        &self,
        id: u64,
        body: Value,
    ) -> Result<ApiResponse<Value>, ApiError> {
        self.send(
            Method::PATCH,
            &format!("appointments/{id}"),
            &Query::new(),
            Some(body),
        )
        .await
    }

    async fn send<Q: Serialize + ?Sized>(
        &self,
        method: Method,
        path: &str,
        query: &Q,
        body: Option<Value>,
    ) -> Result<ApiResponse<Value>, ApiError> {
        let token = self
            .token
            .read()
            .await
            .clone()
            .ok_or(ApiError::TokenNotConfigured)?;
        self.rate_limiter.wait().await;

        let mut request = self
            .http
            .request(method, format!("{BASE_URL}{path}"))
            .header(AUTHORIZATION, token)
            .query(query);
        if let Some(body) = body {
            request = request.json(&body);
        }

        let response = request.send().await.map_err(ApiError::Transport)?;
        let status = response.status();
        let text = response.text().await.map_err(ApiError::Transport)?;
        let envelope = serde_json::from_str(&text).map_err(ApiError::InvalidResponse)?;

        if !status.is_success() {
            return Err(ApiError::Http {
                status,
                message: envelope.error.unwrap_or_default(),
            });
        }
        if envelope.is_success {
            Ok(envelope)
        } else {
            Err(ApiError::RejectedByApi {
                message: envelope.error.unwrap_or_default(),
            })
        }
    }
}
