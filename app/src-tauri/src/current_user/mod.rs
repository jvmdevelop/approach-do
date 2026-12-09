//! Application session for the person currently using this desktop app.

mod error;
mod model;
mod persistence;
mod service;
mod store;

pub use error::SessionError;
pub use model::{CurrentUser, SignInRequest};
pub use service::CurrentUserService;
