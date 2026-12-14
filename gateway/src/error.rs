use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;

use crate::mydoc::ApiError;

#[derive(Debug)]
pub enum AppError {
    Unauthorized,
    InvalidCredentials,
    Locked,
    Forbidden,
    NotFound,
    UnknownClinic,
    BadRequest(&'static str),
    Conflict(&'static str),
    Unavailable(&'static str),
    Upstream(ApiError),
    Internal(String),
}

impl From<ApiError> for AppError {
    fn from(error: ApiError) -> Self {
        Self::Upstream(error)
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Internal(error.to_string())
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code, details) = match &self {
            Self::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized", None),
            Self::InvalidCredentials => (StatusCode::UNAUTHORIZED, "invalid_credentials", None),
            Self::Locked => (StatusCode::TOO_MANY_REQUESTS, "too_many_attempts", None),
            Self::Forbidden => (StatusCode::FORBIDDEN, "forbidden", None),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found", None),
            Self::UnknownClinic => (StatusCode::NOT_FOUND, "unknown_clinic", None),
            Self::BadRequest(code) => (StatusCode::BAD_REQUEST, *code, None),
            Self::Conflict(code) => (StatusCode::CONFLICT, *code, None),
            Self::Unavailable(code) => (StatusCode::SERVICE_UNAVAILABLE, *code, None),
            Self::Upstream(error) => match error {
                ApiError::Rejected { .. } => (
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "upstream_rejected",
                    error.api_message().map(str::to_owned),
                ),
                ApiError::Http { status, .. } if status.as_u16() == 404 => (
                    StatusCode::NOT_FOUND,
                    "not_found",
                    error.api_message().map(str::to_owned),
                ),
                ApiError::Http { status, .. }
                    if status.is_client_error() && status.as_u16() != 401 && status.as_u16() != 403 =>
                {
                    (
                        StatusCode::UNPROCESSABLE_ENTITY,
                        "upstream_rejected",
                        error.api_message().map(str::to_owned),
                    )
                }
                _ => (StatusCode::BAD_GATEWAY, "upstream_unavailable", None),
            },
            Self::Internal(_) => (StatusCode::INTERNAL_SERVER_ERROR, "internal", None),
        };
        if matches!(self, Self::Upstream(_) | Self::Internal(_)) {
            tracing::warn!(error = ?self, "request failed");
        }
        (status, Json(json!({ "error": code, "details": details }))).into_response()
    }
}

pub type AppResult<T> = Result<T, AppError>;
