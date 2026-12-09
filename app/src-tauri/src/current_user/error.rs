use std::fmt;

use rust_i18n::t;

use crate::my_doc::ApiError;

#[derive(Debug)]
pub enum SessionError {
    InvalidDisplayName,
    NotSignedIn,
    StorageUnavailable(std::io::Error),
    StorageInvalid(serde_json::Error),
    Api(ApiError),
}

impl From<ApiError> for SessionError {
    fn from(error: ApiError) -> Self {
        Self::Api(error)
    }
}

impl fmt::Display for SessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidDisplayName => f.write_str(&t!("session.invalid_display_name")),
            Self::NotSignedIn => f.write_str(&t!("session.not_signed_in")),
            Self::StorageUnavailable(_) => f.write_str(&t!("session.storage_unavailable")),
            Self::StorageInvalid(_) => f.write_str(&t!("session.storage_invalid")),
            Self::Api(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for SessionError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::StorageUnavailable(error) => Some(error),
            Self::StorageInvalid(error) => Some(error),
            Self::Api(error) => Some(error),
            _ => None,
        }
    }
}
