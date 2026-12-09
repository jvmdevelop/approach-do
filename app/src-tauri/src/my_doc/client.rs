use std::time::Duration;

use super::{ApiError, ApiResponse, Mutation, Query, Resource, rate_limiter::RateLimiter};
use reqwest::{
    Client, Method,
    header::{AUTHORIZATION, HeaderValue},
};
use serde::Serialize;
use serde_json::Value;

const BASE_URL: &str = "https://api.my-doc.kz/api/";
const MIN_REQUEST_INTERVAL: Duration = Duration::from_secs(2);

pub struct MyDocClient {
    http: Client,
    token: HeaderValue,
    rate_limiter: RateLimiter,
}

impl MyDocClient {
    pub fn from_token(token: &str) -> Result<Self, ApiError> {
        Ok(Self {
            http: Client::new(),
            token: Self::parse_token(token)?,
            rate_limiter: RateLimiter::new(MIN_REQUEST_INTERVAL),
        })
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
        query: Query,
    ) -> Result<ApiResponse<Value>, ApiError> {
        self.send(Method::DELETE, &format!("appointments/{id}"), &query, None)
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
        self.rate_limiter.wait().await;

        let mut request = self
            .http
            .request(method, format!("{BASE_URL}{path}"))
            .header(AUTHORIZATION, self.token.clone())
            .query(query);
        if let Some(body) = body {
            request = request.json(&body);
        }

        let response = request.send().await.map_err(ApiError::Transport)?;
        let status = response.status();
        let text = response.text().await.map_err(ApiError::Transport)?;
        let envelope: ApiResponse<Value> =
            serde_json::from_str(&text).map_err(ApiError::InvalidResponse)?;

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
