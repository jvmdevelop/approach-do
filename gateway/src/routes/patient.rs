use std::time::Duration;

use axum::{
    Json, Router,
    extract::{Path, State},
    routing::{delete, get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    BOOKING_CACHE, HALF_MINUTE, MIN, add_protocols, extend, first, only_published,
    visits::{Visit, VisitBody, mark_confirmed, mark_waiting},
};
use crate::{
    auth::unix_now,
    error::{AppError, AppResult},
    requests,
    state::{AppState, CurrentUser, query},
    store::{Role, User, is_local},
};

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/me/visits", get(my_visits))
        .route("/api/me/seeings", get(my_seeings))
        .route("/api/me/access", get(my_access))
        .route("/api/me/payments", get(my_payments))
        .route("/api/me/checks", get(my_checks))
        .route("/api/me/appointments", post(book))
        .route("/api/me/appointments/{id}", delete(cancel))
        .route("/api/me/appointments/{id}/confirm", post(confirm))
        .route("/api/me/appointments/{id}/move", post(move_visit))
}

async fn patient_list(state: &AppState, user: &User, path: &'static str, key: &str, ttl: Duration) -> AppResult<Value> {
    if is_local(user.person_id) {
        return Ok(json!([]));
    }
    let mine = query([(key, user.person_id.to_string()), ("limit", "100".into())]);
    state.cached_all(&user.clinic, path, mine, ttl).await
}

pub(super) async fn visits_of(state: &AppState, user: &User) -> AppResult<Value> {
    let mut visits = patient_list(state, user, "journal", "patient_id", HALF_MINUTE).await?;
    extend(&mut visits, state.store.patient_requests(&user.clinic, user.person_id)?);
    Ok(visits)
}

async fn my_visits(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let mut visits = visits_of(&state, user).await?;
    mark_confirmed(&state, &user.clinic, &mut visits)?;
    mark_waiting(&state, user, &mut visits)?;
    Ok(Json(visits))
}

async fn my_seeings(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let mut seeings = patient_list(&state, user, "patientseeing", "patient_id", MIN).await?;
    only_published(&mut seeings);
    add_protocols(&mut seeings, state.store.protocols(&user.clinic, user.person_id)?);
    Ok(Json(seeings))
}

async fn my_access(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    Ok(Json(json!(state.store.patient_audit(&user.clinic, user.person_id)?)))
}

async fn my_payments(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    Ok(Json(
        patient_list(&state, user, "journalpayments", "client_id", MIN).await?,
    ))
}

async fn my_checks(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    Ok(Json(
        patient_list(&state, user, "paymentchecks", "patient_id", MIN).await?,
    ))
}

pub(super) async fn own_record(state: &AppState, user: &User, id: u64) -> AppResult<Value> {
    let found = if is_local(id) {
        state
            .store
            .patient_requests(&user.clinic, user.person_id)?
            .into_iter()
            .find(|r| r["id"].as_u64() == Some(id))
    } else {
        first(
            state
                .fresh(
                    &user.clinic,
                    "journal",
                    query([("id", id.to_string()), ("limit", "1".into())]),
                )
                .await?,
        )
    };
    found
        .filter(|r| r["patient_id"].as_u64() == Some(user.person_id))
        .ok_or(AppError::NotFound)
}

async fn confirm(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let record = own_record(&state, user, id).await?;
    let visit = Visit::parse(&record).ok_or(AppError::NotFound)?;
    let (Some(day), Some(from)) = (record["day"].as_i64(), record["timefrom"].as_i64()) else {
        return Err(AppError::NotFound);
    };
    if !visit.active || visit.ends() < unix_now() {
        return Err(AppError::Conflict("visit_closed"));
    }
    state.store.confirm_visit(&user.clinic, id, day, from)?;
    Ok(Json(json!({ "ok": true })))
}

async fn cancel(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    Ok(Json(cancel_visit(&state, user, id).await?))
}

pub(super) async fn cancel_visit(state: &AppState, user: &User, id: u64) -> AppResult<Value> {
    let record = own_record(state, user, id).await?;
    let result = if is_local(id) {
        state.store.cancel_request(&user.clinic, user.person_id, id)?;
        json!({ "id": id, "status": 0, "calling_res": null, "comment": null, "cancelled_at": unix_now().to_string() })
    } else {
        let comment = query([("comment", "Отменено пациентом в приложении MyDoc".into())]);
        let result = state
            .client(&user.clinic)?
            .delete(&format!("appointments/{id}"), &comment)
            .await;
        state.invalidate(&user.clinic, &BOOKING_CACHE);
        result?
    };
    state.store.stop_waiting(&user.clinic, id, user.person_id)?;
    if let Some(visit) = Visit::parse(&record).filter(|visit| visit.is_upcoming(unix_now())) {
        state.store.add_opening(visit.opening(&user.clinic, user.person_id))?;
    }
    Ok(result)
}

#[derive(Deserialize)]
struct MoveBody {
    day: String,
    time_from: String,
}

async fn move_visit(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<u64>,
    Json(body): Json<MoveBody>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let visit = Visit::parse(&own_record(&state, user, id).await?).ok_or(AppError::NotFound)?;
    let now = unix_now();
    if !visit.is_upcoming(now) {
        return Err(AppError::Conflict("visit_closed"));
    }
    let target = VisitBody::rescheduled(&visit, body.day, body.time_from);
    if !target.is_valid() || target.starts() <= now || target.starts() == visit.starts() {
        return Err(AppError::BadRequest("invalid_booking"));
    }
    let moved = if is_local(id) {
        let booking = target.booking(&user.clinic);
        let checked = requests::check(&state, &booking).await?;
        requests::reschedule(&state, &booking, &checked, id)?
    } else {
        requests::ensure_free_elsewhere(&state, &target.booking(&user.clinic)).await?;
        let moved = state
            .client(&user.clinic)?
            .patch(&format!("appointments/{id}"), target.change())
            .await;
        state.invalidate(&user.clinic, &BOOKING_CACHE);
        moved?
    };
    target.close_opening(&state, &user.clinic)?;
    let overlaps = target.starts() < visit.ends() && target.starts() + visit.duration() > visit.starts();
    if !overlaps {
        state.store.add_opening(visit.opening(&user.clinic, user.person_id))?;
    }
    Ok(Json(moved))
}

async fn book(
    State(state): State<AppState>,
    current: CurrentUser,
    Json(body): Json<VisitBody>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    if !body.is_valid() {
        return Err(AppError::BadRequest("invalid_booking"));
    }
    Ok(Json(book_visit(&state, user, &body).await?))
}

pub(super) async fn book_visit(state: &AppState, user: &User, body: &VisitBody) -> AppResult<Value> {
    let online = !is_local(user.person_id)
        && requests::online_booking(state, &user.clinic, body.branch_id)
            .await?
            .is_some();
    let created = if online {
        requests::ensure_free_elsewhere(state, &body.booking(&user.clinic)).await?;
        let mut payload = body.payload(state, &user.clinic).await?;
        payload["cl_id"] = json!(user.person_id);
        let created = state.client(&user.clinic)?.post("appointments", payload).await;
        state.invalidate(&user.clinic, &BOOKING_CACHE);
        created?
    } else {
        let booking = body.booking(&user.clinic);
        let checked = requests::check(state, &booking).await?;
        requests::save(state, &booking, &checked, user.person_id, false)?
    };
    body.close_opening(state, &user.clinic)?;
    Ok(created)
}
