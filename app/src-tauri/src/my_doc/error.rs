use std::fmt;

use reqwest::StatusCode;
use rust_i18n::t;

#[derive(Debug)]
pub enum ApiError {
    TokenNotConfigured,
    UnknownClinic,
    InvalidToken,
    Transport(reqwest::Error),
    InvalidResponse(serde_json::Error),
    Http { status: StatusCode, message: String },
    RejectedByApi { message: String },
}

impl fmt::Display for ApiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&t!(self.translation_key()))
    }
}

impl ApiError {
    fn translation_key(&self) -> &'static str {
        match self {
            Self::TokenNotConfigured => "errors.token_not_configured",
            Self::UnknownClinic => "errors.unknown_clinic",
            Self::InvalidToken => "errors.invalid_token",
            Self::Transport(_) => "errors.network_request_failed",
            Self::InvalidResponse(_) => "errors.invalid_api_response",
            Self::RejectedByApi { .. } => "errors.api_request_rejected",
            Self::Http { status, .. } => match status.as_u16() {
                400 => "errors.bad_request",
                401 => "errors.unauthorized",
                403 => "errors.forbidden",
                404 => "errors.not_found",
                405 => "errors.method_not_allowed",
                429 => "errors.too_many_requests",
                500..=599 => "errors.server_error",
                _ => "errors.unexpected_http_error",
            },
        }
    }

    pub fn api_message(&self) -> Option<&str> {
        match self {
            Self::Http { message, .. } | Self::RejectedByApi { message } => Some(message),
            _ => None,
        }
    }
}

impl std::error::Error for ApiError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Transport(error) => Some(error),
            Self::InvalidResponse(error) => Some(error),
            _ => None,
        }
    }
}
