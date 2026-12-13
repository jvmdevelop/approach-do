use std::collections::HashMap;

use axum::{
    Json, Router,
    extract::{Path, Query as QueryParams, State},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    HALF_MINUTE, MIN, add_protocols,
    auth::{new_password, throttle_key},
    extend, first,
    input::is_date,
    only_published,
    visits::mark_confirmed,
};
use crate::{
    auth,
    error::{AppError, AppResult},
    requests::{self, almaty_midnight},
    state::{AppState, CurrentUser, query},
    store::{NewUser, Role, User, is_local},
};

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/doctor/schedule", get(schedule))
        .route("/api/doctor/patients", get(doctor_patients))
        .route("/api/doctor/patients/{id}", get(doctor_patient))
        .route("/api/doctor/patients/{id}/visits", get(doctor_patient_visits))
        .route("/api/doctor/patients/{id}/seeings", get(doctor_patient_seeings))
        .route("/api/doctor/patients/{id}/password", post(issue_password))
}

#[derive(Deserialize)]
struct DayQuery {
    day: String,
}

async fn schedule(
    State(state): State<AppState>,
    current: CurrentUser,
    QueryParams(q): QueryParams<DayQuery>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Doctor)?;
    if !is_date(&q.day) {
        return Err(AppError::BadRequest("invalid_day"));
    }
    let me = user.person_id.to_string();
    let mut records = state
        .cached_all(
            &user.clinic,
            "journal",
            query([
                ("master_id", me.clone()),
                ("day", q.day.clone()),
                ("rec_status", "1".into()),
                ("limit", "100".into()),
            ]),
            HALF_MINUTE,
        )
        .await?;
    extend(
        &mut records,
        state
            .store
            .doctor_requests(&user.clinic, user.person_id, almaty_midnight(&q.day))?,
    );
    mark_confirmed(&state, &user.clinic, &mut records)?;
    let worktime = state
        .cached(
            &user.clinic,
            "worktime",
            query([
                ("doc_id", me),
                ("day", almaty_midnight(&q.day).to_string()),
                ("limit", "50".into()),
            ]),
            MIN * 5,
        )
        .await?;
    let name = |id: &str| state.clinics.get(id).map_or_else(|| id.to_owned(), |c| c.name.clone());
    let elsewhere: Vec<Value> = requests::elsewhere(&state, &user.clinic, user.person_id, almaty_midnight(&q.day))
        .await
        .into_iter()
        .map(|b| json!({ "clinic": name(&b.clinic), "timefrom": b.from, "timeto": b.to }))
        .collect();
    let linked: Vec<String> = state
        .store
        .linked_doctors(&user.clinic, user.person_id)?
        .iter()
        .map(|(clinic, _)| name(clinic))
        .collect();
    Ok(Json(
        json!({ "records": records, "worktime": worktime, "elsewhere": elsewhere, "linked": linked, "travel": requests::TRAVEL }),
    ))
}

pub(super) async fn doctor_journal(state: &AppState, user: &User) -> AppResult<Value> {
    let mine = query([("master_id", user.person_id.to_string()), ("limit", "100".into())]);
    state.cached_all(&user.clinic, "journal", mine, MIN).await
}

pub(super) async fn patient_names(state: &AppState, clinic: &str) -> HashMap<u64, String> {
    let page = query([("limit", "100".into())]);
    let patients = state
        .cached(clinic, "patients", page, MIN * 5)
        .await
        .unwrap_or_default();
    patients
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|p| Some((p["id"].as_u64()?, p["fio"].as_str()?.to_owned())))
        .collect()
}

async fn doctor_patients(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Doctor)?;
    let journal = doctor_journal(&state, user).await?;
    let mut visits: Vec<(u64, i64)> = journal
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|r| Some((r["patient_id"].as_u64()?, r["day"].as_i64()?)))
        .collect();
    visits.extend(state.store.request_patients(&user.clinic, user.person_id)?);
    let mut last: HashMap<u64, i64> = HashMap::new();
    for (id, day) in visits {
        let latest = last.entry(id).or_insert(day);
        *latest = day.max(*latest);
    }
    let mut list: Vec<(u64, i64)> = last.into_iter().collect();
    list.sort_by_key(|(id, day)| (-day, *id));
    let names = patient_names(&state, &user.clinic).await;
    let mut patients = Vec::with_capacity(list.len());
    for (id, day) in list {
        let fio = if is_local(id) {
            state.store.patient(&user.clinic, id)?.map(|p| p["fio"].clone())
        } else {
            names.get(&id).map(|name| json!(name))
        };
        patients.push(json!({ "id": id, "fio": fio, "day": day }));
    }
    Ok(Json(json!(patients)))
}

pub(super) async fn authorize_patient(state: &AppState, current: &CurrentUser, patient_id: u64) -> AppResult<String> {
    let user = current.require(Role::Doctor)?;
    if state.store.has_request(&user.clinic, patient_id, user.person_id)? {
        return Ok(user.clinic.clone());
    }
    if is_local(patient_id) {
        return Err(AppError::Forbidden);
    }
    let visits = patient_journal(state, &user.clinic, patient_id).await?;
    let treated = visits
        .as_array()
        .into_iter()
        .flatten()
        .any(|visit| visit["master_id"].as_u64() == Some(user.person_id));
    if !treated {
        return Err(AppError::Forbidden);
    }
    Ok(user.clinic.clone())
}

pub(super) async fn patient_journal(state: &AppState, clinic: &str, patient_id: u64) -> AppResult<Value> {
    let visits = query([("patient_id", patient_id.to_string()), ("limit", "100".into())]);
    state.cached_all(clinic, "journal", visits, MIN).await
}

async fn find_patient(state: &AppState, clinic: &str, id: u64) -> AppResult<Value> {
    let found = if is_local(id) {
        state.store.patient(clinic, id)?
    } else {
        first(
            state
                .cached(
                    clinic,
                    "patients",
                    query([("id", id.to_string()), ("limit", "1".into())]),
                    MIN * 5,
                )
                .await?,
        )
    };
    found.ok_or(AppError::NotFound)
}

fn mask_iin(iin: &str) -> String {
    let digits: Vec<char> = iin.chars().collect();
    if digits.len() != 12 {
        return String::new();
    }
    let shown = |range: std::ops::Range<usize>| digits[range].iter().collect::<String>();
    format!("{}••••••••{}", shown(0..2), shown(10..12))
}

fn patient_card(patient: &Value) -> Value {
    json!({
        "id": patient["id"], "branch_id": patient["branch_id"], "fio": patient["fio"], "dob": patient["dob"], "sex": patient["sex"],
        "phone": patient["phone"], "iin": patient["iin"].as_str().map(mask_iin), "online_access": patient["online_access"],
    })
}

async fn doctor_patient(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<u64>,
) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    let card = patient_card(&find_patient(&state, &clinic, id).await?);
    state.store.audit(&clinic, id, &current.user, "card")?;
    Ok(Json(card))
}

async fn issue_password(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<u64>,
) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    let patient = find_patient(&state, &clinic, id).await?;
    let phone = auth::normalize_phone(patient["phone"].as_str().unwrap_or_default())
        .ok_or(AppError::BadRequest("invalid_phone"))?;
    let account = state.store.find_user(&clinic, Role::Patient, &phone)?;
    if account.as_ref().is_some_and(|user| user.person_id != id) {
        return Err(AppError::Conflict("phone_taken"));
    }
    let (password, hash) = new_password().await?;
    match account {
        Some(user) => state.store.set_password(user.id, &hash)?,
        None => {
            let name = patient["fio"].as_str().unwrap_or_default();
            let branch_id = patient["branch_id"].as_u64();
            state.store.insert_user(NewUser {
                clinic: &clinic,
                role: Role::Patient,
                login: &phone,
                person_id: id,
                name,
                branch_id,
                password_hash: &hash,
            })?;
        }
    }
    state.throttle.reset(&throttle_key(&clinic, Role::Patient, &phone));
    Ok(Json(json!({ "login": phone, "password": password })))
}

async fn doctor_patient_visits(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<u64>,
) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    let mut visits = if is_local(id) {
        json!([])
    } else {
        patient_journal(&state, &clinic, id).await?
    };
    extend(&mut visits, state.store.patient_requests(&clinic, id)?);
    mark_confirmed(&state, &clinic, &mut visits)?;
    Ok(Json(visits))
}

async fn doctor_patient_seeings(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<u64>,
) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    let mut seeings = if is_local(id) {
        json!([])
    } else {
        state
            .cached_all(
                &clinic,
                "patientseeing",
                query([("patient_id", id.to_string()), ("limit", "50".into())]),
                MIN,
            )
            .await?
    };
    only_published(&mut seeings);
    add_protocols(&mut seeings, state.store.protocols(&clinic, id)?);
    Ok(Json(seeings))
}
