use axum::{
    Json, Router,
    extract::{Path, State},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    patient::{book_visit, cancel_visit, own_record, visits_of},
    visits::{Visit, VisitBody},
};
use crate::{
    auth::unix_now,
    error::{AppError, AppResult},
    state::{AppState, CurrentUser},
    store::{Opening, Role, User},
};

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/me/appointments/{id}/wait", post(wait).delete(stop_waiting))
        .route("/api/me/offers", get(offers))
        .route("/api/me/offers/{id}/accept", post(accept))
}

async fn wait(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let visit = Visit::parse(&own_record(&state, user, id).await?).ok_or(AppError::NotFound)?;
    if !visit.is_upcoming(unix_now()) {
        return Err(AppError::Conflict("visit_closed"));
    }
    state.store.wait_for_earlier(&user.clinic, id, user.person_id)?;
    Ok(Json(json!({ "ok": true })))
}

async fn stop_waiting(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<u64>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    state.store.stop_waiting(&user.clinic, id, user.person_id)?;
    Ok(Json(json!({ "ok": true })))
}

fn suits(opening: &Opening, visit: &Visit, patient_id: u64) -> bool {
    opening.freed_by != patient_id
        && opening.master_id == visit.master_id
        && opening.branch_id == visit.branch_id
        && opening.timeto - opening.timefrom >= visit.duration()
        && opening.day + opening.timefrom < visit.starts()
}

async fn find_offers(state: &AppState, user: &User) -> AppResult<Vec<(Opening, Visit)>> {
    let waiting = state.store.waiting(&user.clinic, user.person_id)?;
    if waiting.is_empty() {
        return Ok(Vec::new());
    }
    let openings = state.store.openings(&user.clinic, unix_now())?;
    if openings.is_empty() {
        return Ok(Vec::new());
    }
    let visits: Vec<Visit> = visits_of(state, user)
        .await?
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Visit::parse)
        .filter(|visit| waiting.contains(&visit.id) && visit.is_upcoming(unix_now()))
        .collect();
    Ok(openings
        .into_iter()
        .filter_map(|opening| {
            let visit = visits.iter().find(|visit| suits(&opening, visit, user.person_id))?;
            Some((opening, visit.clone()))
        })
        .collect())
}

async fn offers(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let offers: Vec<Value> = find_offers(&state, user)
        .await?
        .iter()
        .map(|(opening, visit)| {
            json!({
                "id": opening.id, "record_id": visit.id, "master_id": opening.master_id,
                "day": opening.day, "timefrom": opening.timefrom,
            })
        })
        .collect();
    Ok(Json(json!(offers)))
}

#[derive(Deserialize)]
struct AcceptBody {
    record_id: u64,
}

async fn accept(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<u64>,
    Json(body): Json<AcceptBody>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let visit = Visit::parse(&own_record(&state, user, body.record_id).await?).ok_or(AppError::NotFound)?;
    let opening = state
        .store
        .openings(&user.clinic, unix_now())?
        .into_iter()
        .find(|opening| opening.id == id)
        .ok_or(AppError::Conflict("slot_taken"))?;
    let waits = state.store.waiting(&user.clinic, user.person_id)?.contains(&visit.id);
    if !waits || !visit.is_upcoming(unix_now()) || !suits(&opening, &visit, user.person_id) {
        return Err(AppError::Conflict("slot_taken"));
    }
    if !state.store.take_opening(&user.clinic, id)? {
        return Err(AppError::Conflict("slot_taken"));
    }
    let created = match book_visit(&state, user, &VisitBody::moved(&visit, &opening)).await {
        Ok(created) => created,
        Err(error) => {
            if matches!(error, AppError::Upstream(_)) {
                state.store.release_opening(&user.clinic, id)?;
            }
            return Err(error);
        }
    };
    if let Err(error) = cancel_visit(&state, user, visit.id).await {
        if let Some(new_id) = created["id"].as_u64() {
            cancel_visit(&state, user, new_id).await?;
        }
        return Err(error);
    }
    Ok(Json(created))
}
