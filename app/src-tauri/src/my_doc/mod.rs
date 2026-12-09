//! Интеграция с публичным REST API MY-DOC.

mod client;
mod endpoint;
mod error;
mod locale;
mod models;
mod rate_limiter;

pub use client::MyDocClient;
pub use endpoint::{Mutation, Resource};
pub use error::ApiError;
pub use locale::configure_system_locale;
pub use models::{ApiResponse, Query};
