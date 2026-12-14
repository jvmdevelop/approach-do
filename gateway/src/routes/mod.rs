mod ai;
mod auth;
mod calendar;
mod catalog;
mod chats;
mod doctor;
mod expo;
mod iin;
mod input;
mod labs;
mod manager;
mod notifications;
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
const BOOKING_CACHE: [&str; 5] = [
    "journal",
    "journaldatalog",
    "bookingavailability",
    "bookingservices",
    "bookingstaff",
];

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(|| async { Json(json!({ "ok": true })) }))
        .merge(auth::routes())
        .merge(registration::routes())
        .merge(catalog::routes())
        .merge(patient::routes())
        .merge(labs::routes())
        .merge(chats::routes())
        .merge(waitlist::routes())
        .merge(doctor::routes())
        .merge(manager::routes())
        .merge(protocols::routes())
        .merge(notifications::routes())
        .merge(expo::routes())
        .merge(calendar::routes())
        .merge(ai::routes())
        .with_state(state)
}

fn first(value: Value) -> Option<Value> {
    value.as_array().and_then(|items| items.first().cloned())
}

fn only_published(seeings: &mut Value) {
    if let Some(items) = seeings.as_array_mut() {
        items.retain(|seeing| seeing["status"].as_i64() == Some(1));
    }
}

fn add_protocols(seeings: &mut Value, protocols: Vec<Value>) {
    if let Some(items) = seeings.as_array_mut() {
        items.retain(|seeing| {
            !protocols
                .iter()
                .any(|p| p["mis_id"].as_u64().is_some_and(|id| seeing["id"].as_u64() == Some(id)))
        });
    }
    extend(seeings, protocols);
}

fn extend(list: &mut Value, extra: Vec<Value>) {
    if let Some(list) = list.as_array_mut() {
        list.extend(extra);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sent_protocol_is_not_shown_twice() {
        let mut seeings = json!([{ "id": 777 }, { "id": 778 }]);
        add_protocols(
            &mut seeings,
            vec![json!({ "id": 1, "mis_id": 777 }), json!({ "id": 2, "mis_id": null })],
        );
        assert_eq!(
            seeings,
            json!([{ "id": 778 }, { "id": 1, "mis_id": 777 }, { "id": 2, "mis_id": null }])
        );
    }
}
