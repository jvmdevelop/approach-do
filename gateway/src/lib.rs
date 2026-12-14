pub mod ai;
pub mod auth;
pub mod cache;
pub mod codes;
pub mod config;
pub mod demo;
pub mod error;
pub mod journal;
pub mod limit;
pub mod mis;
pub mod mydoc;
pub mod requests;
pub mod routes;
pub mod state;
pub mod store;
pub mod tidy;

use axum::{
    Router,
    http::{HeaderValue, Method, header},
};
use tower_http::cors::{AllowOrigin, CorsLayer};

pub fn app(state: state::AppState, cors_origins: &[String]) -> Router {
    let origins = if cors_origins.is_empty() {
        AllowOrigin::any()
    } else {
        AllowOrigin::list(
            cors_origins
                .iter()
                .filter_map(|origin| HeaderValue::from_str(origin).ok()),
        )
    };
    let cors = CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([Method::GET, Method::POST, Method::DELETE])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE]);
    routes::router(state)
        .layer(cors)
        .layer(tower_http::trace::TraceLayer::new_for_http())
}
