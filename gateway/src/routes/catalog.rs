use std::time::Duration;

use axum::{
    Json, Router,
    extract::{Path, Query as QueryParams, State},
    routing::get,
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    MIN,
    input::{is_date, is_id_list},
};
use crate::{
    error::{AppError, AppResult},
    requests,
    state::{AppState, CurrentUser, query},
};

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/clinics", get(clinics))
        .route("/api/public/{clinic}/branches", get(public_branches))
        .route("/api/public/{clinic}/booking/services", get(public_services))
        .route("/api/public/{clinic}/booking/staff", get(public_staff))
        .route("/api/public/{clinic}/booking/slots", get(public_slots))
        .route("/api/dir/services", get(dir_services))
        .route("/api/dir/staff", get(dir_staff))
}

#[derive(Deserialize)]
struct BranchQuery {
    branch_id: u64,
}

#[derive(Deserialize)]
struct StaffQuery {
    branch_id: u64,
    service_ids: String,
}

#[derive(Deserialize)]
struct SlotsQuery {
    branch_id: u64,
    service_ids: String,
    staff_id: u64,
    date: Option<String>,
}

async fn clinics(State(state): State<AppState>) -> Json<Value> {
    let list: Vec<Value> = state
        .clinics
        .list()
        .iter()
        .map(|c| json!({ "id": c.id, "name": c.name, "code_login": super::auth::code_login(&state, &c.id) }))
        .collect();
    Json(json!(list))
}

async fn public_branches(State(state): State<AppState>, Path(clinic): Path<String>) -> AppResult<Json<Value>> {
    Ok(Json(
        state
            .directory(&clinic, "branches", query([("limit", "100".into())]))
            .await?,
    ))
}

async fn public_services(
    State(state): State<AppState>,
    Path(clinic): Path<String>,
    QueryParams(q): QueryParams<BranchQuery>,
) -> AppResult<Json<Value>> {
    Ok(Json(
        match requests::online_booking(&state, &clinic, q.branch_id).await? {
            Some(data) => data,
            None => requests::catalog(&state, &clinic, q.branch_id).await?,
        },
    ))
}

async fn public_staff(
    State(state): State<AppState>,
    Path(clinic): Path<String>,
    QueryParams(q): QueryParams<StaffQuery>,
) -> AppResult<Json<Value>> {
    if !is_id_list(&q.service_ids) {
        return Err(AppError::BadRequest("invalid_services"));
    }
    if requests::online_booking(&state, &clinic, q.branch_id).await?.is_none() {
        return Ok(Json(
            requests::staff(&state, &clinic, q.branch_id, &q.service_ids).await?,
        ));
    }
    Ok(Json(
        state
            .cached(
                &clinic,
                "bookingstaff",
                query([("branch_id", q.branch_id.to_string()), ("service_ids", q.service_ids)]),
                MIN * 2,
            )
            .await?,
    ))
}

async fn public_slots(
    State(state): State<AppState>,
    Path(clinic): Path<String>,
    QueryParams(q): QueryParams<SlotsQuery>,
) -> AppResult<Json<Value>> {
    let date = q.date.unwrap_or_default();
    if !is_id_list(&q.service_ids) || (!date.is_empty() && !is_date(&date)) {
        return Err(AppError::BadRequest("invalid_slots_query"));
    }
    if requests::online_booking(&state, &clinic, q.branch_id).await?.is_none() {
        return Ok(Json(
            requests::slots(&state, &clinic, q.branch_id, &q.service_ids, q.staff_id, &date).await?,
        ));
    }
    let params = query([
        ("branch_id", q.branch_id.to_string()),
        ("service_ids", q.service_ids),
        ("staff_id", q.staff_id.to_string()),
        ("datetime", date),
    ]);
    let mut availability = state
        .cached(&clinic, "bookingavailability", params, Duration::from_secs(20))
        .await?;
    requests::split_windows(&mut availability);
    requests::drop_elsewhere(&state, &clinic, q.branch_id, q.staff_id, &mut availability).await;
    Ok(Json(availability))
}

async fn dir_services(
    State(state): State<AppState>,
    current: CurrentUser,
    QueryParams(q): QueryParams<BranchQuery>,
) -> AppResult<Json<Value>> {
    Ok(Json(
        state
            .directory(
                &current.user.clinic,
                "services",
                query([("branch_id", q.branch_id.to_string()), ("limit", "100".into())]),
            )
            .await?,
    ))
}

async fn dir_staff(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let users = state
        .directory(&current.user.clinic, "users", query([("limit", "100".into())]))
        .await?;
    let cards = requests::staff_cards(&state, &current.user.clinic).await;
    let public: Vec<Value> = users
        .as_array()
        .into_iter()
        .flatten()
        .map(|u| {
            let card = u["id"].as_u64().and_then(|id| cards.get(&id));
            json!({
                "id": u["id"],
                "fullname": u["fullname"],
                "position": card.and_then(|c| c.position.as_deref()),
                "photo": card.and_then(|c| c.photo.as_deref()),
            })
        })
        .collect();
    Ok(Json(json!(public)))
}
