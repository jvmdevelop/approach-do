use std::{collections::BTreeSet, time::Duration};

use axum::{
    Json, Router,
    extract::{Path, Query as QueryParams, State},
    routing::get,
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    doctor::{authorize_patient, patient_names},
    patient::visits_of,
};
use crate::{
    error::{AppError, AppResult},
    state::{AppState, CurrentUser},
    store::{CLINIC_DESK, NewMessage, Role, Side, User, is_local},
};

const MAX_TEXT: usize = 2000;
const MAX_MESSAGES: u32 = 30;
const WINDOW: Duration = Duration::from_secs(300);

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/me/chats", get(patient_threads))
        .route("/api/me/chats/{doctor}", get(patient_read).post(patient_send))
        .route("/api/doctor/chats", get(doctor_threads))
        .route("/api/doctor/chats/{patient}", get(doctor_read).post(doctor_send))
        .route("/api/manager/chats", get(desk_threads))
        .route("/api/manager/chats/{patient}", get(desk_read).post(desk_send))
}

#[derive(Deserialize)]
struct After {
    after: Option<i64>,
}

#[derive(Deserialize)]
struct MessageBody {
    text: String,
}

fn checked(state: &AppState, user: &User, body: &MessageBody) -> AppResult<String> {
    let text = body.text.trim();
    if text.is_empty() || text.chars().count() > MAX_TEXT {
        return Err(AppError::BadRequest("invalid_message"));
    }
    let key = format!("{}:{}:{}", user.clinic, user.role.as_str(), user.person_id);
    if !state.messages.allow(key, MAX_MESSAGES, WINDOW) {
        return Err(AppError::Locked);
    }
    Ok(text.to_owned())
}

fn send(state: &AppState, user: &User, patient_id: u64, doctor_id: u64, text: &str) -> AppResult<Json<Value>> {
    let author = if user.role == Role::Patient {
        Side::Patient
    } else {
        Side::Staff
    };
    Ok(Json(state.store.add_message(NewMessage {
        clinic: &user.clinic,
        patient_id,
        doctor_id,
        author,
        author_id: user.person_id,
        author_name: &user.name,
        text,
    })?))
}

async fn treating_doctors(state: &AppState, user: &User) -> AppResult<BTreeSet<u64>> {
    let visits = visits_of(state, user).await?;
    Ok(visits
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v["master_id"].as_u64())
        .collect())
}

async fn patient_may_write(state: &AppState, user: &User, doctor: u64) -> AppResult<()> {
    if doctor == CLINIC_DESK || treating_doctors(state, user).await?.contains(&doctor) {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

async fn patient_threads(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let mut threads = state.store.threads(&user.clinic, Side::Patient, user.person_id)?;
    let mut doctors = treating_doctors(&state, user).await?;
    doctors.insert(CLINIC_DESK);
    for doctor in doctors {
        if !threads.iter().any(|t| t["doctor_id"].as_u64() == Some(doctor)) {
            threads.push(json!({ "patient_id": user.person_id, "doctor_id": doctor, "last": null, "unread": 0 }));
        }
    }
    Ok(Json(json!(threads)))
}

async fn patient_read(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(doctor): Path<u64>,
    QueryParams(q): QueryParams<After>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    patient_may_write(&state, user, doctor).await?;
    let after = q.after.unwrap_or(0);
    Ok(Json(json!(state.store.read_thread(
        &user.clinic,
        user.person_id,
        doctor,
        Side::Patient,
        after
    )?)))
}

async fn patient_send(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(doctor): Path<u64>,
    Json(body): Json<MessageBody>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    patient_may_write(&state, user, doctor).await?;
    let text = checked(&state, user, &body)?;
    let sent = send(&state, user, user.person_id, doctor, &text)?;
    if doctor == CLINIC_DESK
        && state.ai.is_some()
        && let Some(id) = sent["id"].as_i64()
    {
        tokio::spawn(super::ai::desk_reply(state.clone(), user.clone(), id));
    }
    Ok(sent)
}

async fn with_names(state: &AppState, clinic: &str, mut threads: Vec<Value>) -> AppResult<Json<Value>> {
    let names = patient_names(state, clinic).await;
    for thread in &mut threads {
        let id = thread["patient_id"].as_u64().unwrap_or(0);
        thread["fio"] = if is_local(id) {
            state
                .store
                .patient(clinic, id)?
                .map(|p| p["fio"].clone())
                .unwrap_or(Value::Null)
        } else {
            names.get(&id).map_or(Value::Null, |name| json!(name))
        };
    }
    Ok(Json(json!(threads)))
}

async fn doctor_threads(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Doctor)?;
    let threads = state.store.threads(&user.clinic, Side::Staff, user.person_id)?;
    with_names(&state, &user.clinic, threads).await
}

async fn doctor_read(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(patient): Path<u64>,
    QueryParams(q): QueryParams<After>,
) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, patient).await?;
    let after = q.after.unwrap_or(0);
    Ok(Json(json!(state.store.read_thread(
        &clinic,
        patient,
        current.user.person_id,
        Side::Staff,
        after
    )?)))
}

async fn doctor_send(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(patient): Path<u64>,
    Json(body): Json<MessageBody>,
) -> AppResult<Json<Value>> {
    authorize_patient(&state, &current, patient).await?;
    let text = checked(&state, &current.user, &body)?;
    send(&state, &current.user, patient, current.user.person_id, &text)
}

fn desk_thread(state: &AppState, current: &CurrentUser, patient: u64) -> AppResult<()> {
    let user = current.require(Role::Manager)?;
    if state.store.has_thread(&user.clinic, patient, CLINIC_DESK)? {
        Ok(())
    } else {
        Err(AppError::NotFound)
    }
}

async fn desk_threads(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Manager)?;
    let threads = state.store.threads(&user.clinic, Side::Staff, CLINIC_DESK)?;
    with_names(&state, &user.clinic, threads).await
}

async fn desk_read(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(patient): Path<u64>,
    QueryParams(q): QueryParams<After>,
) -> AppResult<Json<Value>> {
    desk_thread(&state, &current, patient)?;
    let after = q.after.unwrap_or(0);
    Ok(Json(json!(state.store.read_thread(
        &current.user.clinic,
        patient,
        CLINIC_DESK,
        Side::Staff,
        after
    )?)))
}

async fn desk_send(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(patient): Path<u64>,
    Json(body): Json<MessageBody>,
) -> AppResult<Json<Value>> {
    desk_thread(&state, &current, patient)?;
    let text = checked(&state, &current.user, &body)?;
    send(&state, &current.user, patient, CLINIC_DESK, &text)
}
