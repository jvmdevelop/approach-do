mod auth;
mod catalog;
mod doctor;
mod input;
mod patient;
mod protocols;
mod registration;
mod visits;
mod waitlist;

use std::time::Duration;

use axum::{Json, Router, routing::get};
use serde_json::{Value, json};

use crate::state::AppState;

const HALF_MINUTE: Duration = Duration::from_secs(30);
const MIN: Duration = Duration::from_secs(60);
const BOOKING_CACHE: [&str; 4] = ["journal", "bookingavailability", "bookingservices", "bookingstaff"];

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(|| async { Json(json!({ "ok": true })) }))
        .merge(auth::routes())
        .merge(registration::routes())
        .merge(catalog::routes())
        .merge(patient::routes())
        .merge(waitlist::routes())
        .merge(doctor::routes())
        .merge(protocols::routes())
        .with_state(state)
}

fn first(value: Value) -> Option<Value> {
    value.as_array().and_then(|items| items.first().cloned())
}

fn extend(list: &mut Value, extra: Vec<Value>) {
    if let Some(list) = list.as_array_mut() {
        list.extend(extra);
    }
}
