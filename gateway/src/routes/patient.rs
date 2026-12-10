use std::time::Duration;

use axum::{
    Json, Router,
    extract::{Path, State},
    routing::{delete, get, post},
};
use serde_json::{Value, json};

use super::{
    BOOKING_CACHE, HALF_MINUTE, MIN, extend, first,
    visits::{VisitBody, mark_confirmed},
};
use crate::{
    auth,
    error::{AppError, AppResult},
    requests,
    state::{AppState, CurrentUser, query},
    store::{Role, User, is_local},
};

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/me/visits", get(my_visits))
        .route("/api/me/seeings", get(my_seeings))
        .route("/api/me/payments", get(my_payments))
        .route("/api/me/checks", get(my_checks))
        .route("/api/me/appointments", post(book))
        .route("/api/me/appointments/{id}", delete(cancel))
        .route("/api/me/appointments/{id}/confirm", post(confirm))
}

async fn patient_list(
    state: &AppState,
    current: &CurrentUser,
    path: &'static str,
    key: &str,
    ttl: Duration,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    if is_local(user.person_id) {
        return Ok(Json(json!([])));
    }
    Ok(Json(
        state
            .cached_all(
                &user.clinic,
                path,
                query([(key, user.person_id.to_string()), ("limit", "100".into())]),
                ttl,
            )
            .await?,
    ))
}

async fn my_visits(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let Json(mut visits) = patient_list(&state, &current, "journal", "patient_id", HALF_MINUTE).await?;
    extend(
        &mut visits,
        state
            .store
            .patient_requests(&current.user.clinic, current.user.person_id)?,
    );
    mark_confirmed(&state, &current.user.clinic, &mut visits)?;
    Ok(Json(visits))
}

async fn my_seeings(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let Json(mut seeings) = patient_list(&state, &current, "patientseeing", "patient_id", MIN).await?;
    extend(
        &mut seeings,
        state.store.protocols(&current.user.clinic, current.user.person_id)?,
    );
    Ok(Json(seeings))
}

async fn my_payments(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    patient_list(&state, &current, "journalpayments", "client_id", MIN).await
}

async fn my_checks(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    patient_list(&state, &current, "paymentchecks", "patient_id", MIN).await
}

async fn own_record(state: &AppState, user: &User, id: u64) -> AppResult<Value> {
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
    let (Some(day), Some(from), Some(to)) = (
        record["day"].as_i64(),
        record["timefrom"].as_i64(),
        record["timeto"].as_i64(),
    ) else {
        return Err(AppError::NotFound);
    };
    let ends = if to < 2 * requests::DAY { day + to } else { to };
    if record["rec_status"].as_i64() != Some(1) || ends < auth::unix_now() {
        return Err(AppError::Conflict("visit_closed"));
    }
    state.store.confirm_visit(&user.clinic, id, day, from)?;
    Ok(Json(json!({ "ok": true })))
}

async fn cancel(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    if is_local(id) {
        if !state.store.cancel_request(&user.clinic, user.person_id, id)? {
            return Err(AppError::NotFound);
        }
        return Ok(Json(
            json!({ "id": id, "status": 0, "calling_res": null, "comment": null, "cancelled_at": auth::unix_now().to_string() }),
        ));
    }
    own_record(&state, user, id).await?;
    let result = state
        .client(&user.clinic)?
        .delete(
            &format!("appointments/{id}"),
            &query([("comment", "Отменено пациентом в приложении MyDoc".into())]),
        )
        .await;
    state.invalidate(&user.clinic, &BOOKING_CACHE);
    Ok(Json(result?))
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
    if is_local(user.person_id)
        || requests::online_booking(&state, &user.clinic, body.branch_id)
            .await?
            .is_none()
    {
        let booking = body.booking(&user.clinic);
        let checked = requests::check(&state, &booking).await?;
        return Ok(Json(requests::save(&state, &booking, &checked, user.person_id, false)?));
    }
    let mut payload = body.payload(&state, &user.clinic).await?;
    payload["cl_id"] = json!(user.person_id);
    let created = state.client(&user.clinic)?.post("appointments", payload).await;
    state.invalidate(&user.clinic, &BOOKING_CACHE);
    Ok(Json(created?))
}
