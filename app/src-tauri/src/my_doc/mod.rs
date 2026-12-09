mod client;
mod clinics;
mod endpoint;
mod error;
mod models;
mod rate_limiter;

pub use client::MyDocClient;
pub use clinics::{Clinic, ClinicRegistry};
pub use endpoint::{Mutation, Resource};
pub use error::ApiError;
pub use models::{ApiResponse, Query};
