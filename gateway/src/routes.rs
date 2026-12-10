use std::time::Duration;

use axum::{
    Json, Router,
    extract::{Path, Query as QueryParams, State},
    routing::{delete, get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    auth::{self, SESSION_TTL},
    error::{AppError, AppResult},
    requests::{self, Booking, almaty_midnight},
    state::{AppState, CurrentUser, SessionUser, query},
    store::{NewPatient, NewUser, Role, Section, User, is_local},
};

const MIN: Duration = Duration::from_secs(60);

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(|| async { Json(json!({ "ok": true })) }))
        .route("/api/clinics", get(clinics))
        .route("/api/auth/login", post(login))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/me", get(me))
        .route("/api/auth/register", post(register))
        .route("/api/public/{clinic}/branches", get(public_branches))
        .route("/api/public/{clinic}/booking/services", get(public_services))
        .route("/api/public/{clinic}/booking/staff", get(public_staff))
        .route("/api/public/{clinic}/booking/slots", get(public_slots))
        .route("/api/dir/services", get(dir_services))
        .route("/api/dir/staff", get(dir_staff))
        .route("/api/me/visits", get(my_visits))
        .route("/api/me/seeings", get(my_seeings))
        .route("/api/me/payments", get(my_payments))
        .route("/api/me/checks", get(my_checks))
        .route("/api/me/appointments", post(book))
        .route("/api/me/appointments/{id}", delete(cancel))
        .route("/api/me/appointments/{id}/confirm", post(confirm))
        .route("/api/doctor/schedule", get(schedule))
        .route("/api/doctor/patients/{id}", get(doctor_patient))
        .route("/api/doctor/patients/{id}/visits", get(doctor_patient_visits))
        .route("/api/doctor/patients/{id}/seeings", get(doctor_patient_seeings))
        .route("/api/doctor/patients/{id}/password", post(issue_password))
        .route("/api/doctor/patients/{id}/protocols", post(create_protocol))
        .route("/api/doctor/protocols/{id}", post(update_protocol))
        .with_state(state)
}

fn is_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 10 && bytes[4] == b'-' && bytes[7] == b'-' && value.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

fn is_time(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 5 && bytes[2] == b':' && value.chars().enumerate().all(|(i, c)| i == 2 || c.is_ascii_digit())
}

fn is_id_list(value: &str) -> bool {
    !value.is_empty() && value.split(',').all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_digit()))
}

fn first(value: Value) -> Option<Value> {
    value.as_array().and_then(|items| items.first().cloned())
}

async fn clinics(State(state): State<AppState>) -> Json<Value> {
    Json(json!(state.clinics.list()))
}

#[derive(Deserialize)]
struct LoginBody {
    clinic: String,
    role: Role,
    login: String,
    password: String,
}

fn normalize_login(role: Role, login: &str) -> AppResult<String> {
    match role {
        Role::Patient => auth::normalize_phone(login).ok_or(AppError::BadRequest("invalid_phone")),
        Role::Doctor => {
            let login = login.trim().to_lowercase();
            if login.is_empty() || login.len() > 64 { Err(AppError::BadRequest("invalid_login")) } else { Ok(login) }
        }
    }
}

fn start_session(state: &AppState, user: &User) -> AppResult<Value> {
    let token = auth::new_token();
    state.store.create_session(&auth::token_hash(&token), user.id, auth::unix_now() + SESSION_TTL.as_secs() as i64)?;
    Ok(json!({ "token": token, "user": SessionUser::from(user, state.clinic(&user.clinic)?) }))
}

async fn login(State(state): State<AppState>, Json(body): Json<LoginBody>) -> AppResult<Json<Value>> {
    state.clinic(&body.clinic)?;
    let login = normalize_login(body.role, &body.login)?;
    let key = format!("{}:{}:{login}", body.clinic, body.role.as_str());
    if state.throttle.locked(&key) {
        return Err(AppError::Locked);
    }
    let user = state.store.find_user(&body.clinic, body.role, &login)?;
    let password = body.password;
    let valid = match &user {
        Some(user) => {
            let hash = user.password_hash.clone();
            tokio::task::spawn_blocking(move || auth::verify_password(&password, &hash)).await.unwrap_or(false)
        }
        None => {
            let _ = tokio::task::spawn_blocking(move || auth::dummy_verify(&password)).await;
            false
        }
    };
    let Some(user) = user.filter(|_| valid) else {
        state.throttle.fail(&key);
        return Err(AppError::InvalidCredentials);
    };
    state.throttle.reset(&key);
    Ok(Json(start_session(&state, &user)?))
}

async fn logout(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    state.store.delete_session(&current.token_hash)?;
    Ok(Json(json!({ "ok": true })))
}

async fn me(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    Ok(Json(json!(SessionUser::from(&current.user, state.clinic(&current.user.clinic)?))))
}

#[derive(Deserialize)]
struct RegisterBody {
    clinic: String,
    branch_id: u64,
    master_id: u64,
    service_ids: String,
    day: String,
    time_from: String,
    fio: String,
    dob: String,
    sex: u8,
    phone: String,
    iin: String,
}

async fn register(State(state): State<AppState>, Json(body): Json<RegisterBody>) -> AppResult<Json<Value>> {
    state.clinic(&body.clinic)?;
    let phone = auth::normalize_phone(&body.phone).ok_or(AppError::BadRequest("invalid_phone"))?;
    let fio = body.fio.split_whitespace().collect::<Vec<_>>().join(" ");
    if fio.is_empty() || fio.chars().count() > 200 {
        return Err(AppError::BadRequest("invalid_fio"));
    }
    if body.iin.len() != 12 || !body.iin.chars().all(|c| c.is_ascii_digit()) {
        return Err(AppError::BadRequest("invalid_iin"));
    }
    if !is_date(&body.dob) || !is_date(&body.day) || !is_time(&body.time_from) || !is_id_list(&body.service_ids) || body.sex > 1 {
        return Err(AppError::BadRequest("invalid_booking"));
    }
    if state.store.find_user(&body.clinic, Role::Patient, &phone)?.is_some() {
        return Err(AppError::Conflict("account_exists"));
    }
    let existing = state.fresh(&body.clinic, "patients", query([("iin", body.iin.clone()), ("limit", "1".into())])).await?;
    if first(existing).is_some() {
        return Err(AppError::Conflict("patient_known"));
    }
    let dob = format!("{}.{}.{}", &body.dob[8..10], &body.dob[5..7], &body.dob[0..4]);
    if requests::online_booking(&state, &body.clinic, body.branch_id).await?.is_none() {
        let booking = Booking { clinic: &body.clinic, branch_id: body.branch_id, master_id: body.master_id, service_ids: &body.service_ids, day: &body.day, time_from: &body.time_from };
        let checked = requests::check(&state, &booking).await?;
        let patient_id = state
            .store
            .insert_patient(NewPatient { clinic: &body.clinic, branch_id: body.branch_id, fio: &fio, dob: &dob, sex: body.sex, phone: &phone, iin: &body.iin })?
            .ok_or(AppError::Conflict("patient_known"))?;
        let created = match requests::save(&state, &booking, &checked, patient_id, true) {
            Ok(created) => created,
            Err(error) => {
                state.store.delete_patient(patient_id)?;
                return Err(error);
            }
        };
        return open_account(&state, &body, &phone, &fio, created).await;
    }
    let (country_id, source) = state.appointment_defaults(&body.clinic).await?;
    let created = state
        .client(&body.clinic)?
        .post(
            "appointments",
            json!({
                "branch_id": body.branch_id, "master_id": body.master_id, "service_ids": body.service_ids,
                "day": body.day, "time_from": body.time_from, "country_id": country_id, "source": source,
                "cl_name": fio, "cl_dob": dob, "cl_sex": body.sex.to_string(), "cl_phone": phone,
                "cl_resident": 1, "cl_iin": body.iin, "cl_need_update": 0,
            }),
        )
        .await?;
    state.invalidate(&body.clinic, &["journal", "bookingavailability", "bookingservices", "bookingstaff"]);
    if created["is_new_patient"].as_bool() != Some(true) {
        let id = created["id"].as_u64().ok_or(AppError::Internal("appointment without id".into()))?;
        state
            .client(&body.clinic)?
            .delete(&format!("appointments/{id}"), &query([("comment", "Запись отменена: пациент уже есть в базе".into())]))
            .await?;
        return Err(AppError::Conflict("patient_known"));
    }
    open_account(&state, &body, &phone, &fio, created).await
}

async fn new_password() -> AppResult<(String, String)> {
    tokio::task::spawn_blocking(|| {
        let password = auth::generate_password();
        let hash = auth::hash_password(&password);
        (password, hash)
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))
}

async fn open_account(state: &AppState, body: &RegisterBody, phone: &str, fio: &str, created: Value) -> AppResult<Json<Value>> {
    let person_id = created["patient_id"].as_u64().ok_or(AppError::Internal("appointment without patient_id".into()))?;
    let (password, hash) = new_password().await?;
    let id = state.store.insert_user(NewUser { clinic: &body.clinic, role: Role::Patient, login: phone, person_id, name: fio, branch_id: Some(body.branch_id), password_hash: &hash })?;
    let user = state.store.find_user(&body.clinic, Role::Patient, phone)?.filter(|u| u.id == id).ok_or(AppError::Internal("user insert".into()))?;
    let mut session = start_session(state, &user)?;
    session["password"] = json!(password);
    session["appointment"] = created;
    Ok(Json(session))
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

async fn public_branches(State(state): State<AppState>, Path(clinic): Path<String>) -> AppResult<Json<Value>> {
    Ok(Json(state.cached(&clinic, "branches", query([("limit", "100".into())]), MIN * 10).await?))
}

async fn public_services(State(state): State<AppState>, Path(clinic): Path<String>, QueryParams(q): QueryParams<BranchQuery>) -> AppResult<Json<Value>> {
    Ok(Json(match requests::online_booking(&state, &clinic, q.branch_id).await? {
        Some(data) => data,
        None => requests::catalog(&state, &clinic, q.branch_id).await?,
    }))
}

async fn public_staff(State(state): State<AppState>, Path(clinic): Path<String>, QueryParams(q): QueryParams<StaffQuery>) -> AppResult<Json<Value>> {
    if !is_id_list(&q.service_ids) {
        return Err(AppError::BadRequest("invalid_services"));
    }
    if requests::online_booking(&state, &clinic, q.branch_id).await?.is_none() {
        return Ok(Json(requests::staff(&state, &clinic, q.branch_id, &q.service_ids).await?));
    }
    Ok(Json(state.cached(&clinic, "bookingstaff", query([("branch_id", q.branch_id.to_string()), ("service_ids", q.service_ids)]), MIN * 2).await?))
}

async fn public_slots(State(state): State<AppState>, Path(clinic): Path<String>, QueryParams(q): QueryParams<SlotsQuery>) -> AppResult<Json<Value>> {
    let date = q.date.unwrap_or_default();
    if !is_id_list(&q.service_ids) || (!date.is_empty() && !is_date(&date)) {
        return Err(AppError::BadRequest("invalid_slots_query"));
    }
    if requests::online_booking(&state, &clinic, q.branch_id).await?.is_none() {
        return Ok(Json(requests::slots(&state, &clinic, q.branch_id, &q.service_ids, q.staff_id, &date).await?));
    }
    let params = query([("branch_id", q.branch_id.to_string()), ("service_ids", q.service_ids), ("staff_id", q.staff_id.to_string()), ("datetime", date)]);
    Ok(Json(state.cached(&clinic, "bookingavailability", params, Duration::from_secs(20)).await?))
}

async fn dir_services(State(state): State<AppState>, current: CurrentUser, QueryParams(q): QueryParams<BranchQuery>) -> AppResult<Json<Value>> {
    Ok(Json(state.cached(&current.user.clinic, "services", query([("branch_id", q.branch_id.to_string()), ("limit", "100".into())]), MIN * 10).await?))
}

async fn dir_staff(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let users = state.cached(&current.user.clinic, "users", query([("limit", "100".into())]), MIN * 10).await?;
    let public: Vec<Value> = users.as_array().into_iter().flatten().map(|u| json!({ "id": u["id"], "fullname": u["fullname"] })).collect();
    Ok(Json(json!(public)))
}

async fn patient_list(state: &AppState, current: &CurrentUser, path: &'static str, key: &str, ttl: Duration) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    if is_local(user.person_id) {
        return Ok(Json(json!([])));
    }
    Ok(Json(state.cached_all(&user.clinic, path, query([(key, user.person_id.to_string()), ("limit", "100".into())]), ttl).await?))
}

fn mark_confirmed(state: &AppState, clinic: &str, records: &mut Value) -> AppResult<()> {
    let confirmed = state.store.confirmations(clinic)?;
    for record in records.as_array_mut().into_iter().flatten() {
        if let (Some(id), Some(day), Some(from)) = (record["id"].as_u64(), record["day"].as_i64(), record["timefrom"].as_i64()) {
            if confirmed.contains(&(id, day, from)) {
                record["confirmed"] = json!(true);
            }
        }
    }
    Ok(())
}

async fn my_visits(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let Json(mut visits) = patient_list(&state, &current, "journal", "patient_id", Duration::from_secs(30)).await?;
    if let Some(list) = visits.as_array_mut() {
        list.extend(state.store.patient_requests(&current.user.clinic, current.user.person_id)?);
    }
    mark_confirmed(&state, &current.user.clinic, &mut visits)?;
    Ok(Json(visits))
}

async fn my_seeings(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let Json(mut seeings) = patient_list(&state, &current, "patientseeing", "patient_id", MIN).await?;
    if let Some(list) = seeings.as_array_mut() {
        list.extend(state.store.protocols(&current.user.clinic, current.user.person_id)?);
    }
    Ok(Json(seeings))
}

async fn my_payments(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    patient_list(&state, &current, "journalpayments", "client_id", MIN).await
}

async fn my_checks(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    patient_list(&state, &current, "paymentchecks", "patient_id", MIN).await
}

#[derive(Deserialize)]
struct BookBody {
    branch_id: u64,
    master_id: u64,
    service_ids: String,
    day: String,
    time_from: String,
}

async fn book(State(state): State<AppState>, current: CurrentUser, Json(body): Json<BookBody>) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    if !is_date(&body.day) || !is_time(&body.time_from) || !is_id_list(&body.service_ids) {
        return Err(AppError::BadRequest("invalid_booking"));
    }
    if is_local(user.person_id) || requests::online_booking(&state, &user.clinic, body.branch_id).await?.is_none() {
        let booking = Booking { clinic: &user.clinic, branch_id: body.branch_id, master_id: body.master_id, service_ids: &body.service_ids, day: &body.day, time_from: &body.time_from };
        let checked = requests::check(&state, &booking).await?;
        return Ok(Json(requests::save(&state, &booking, &checked, user.person_id, false)?));
    }
    let (country_id, source) = state.appointment_defaults(&user.clinic).await?;
    let created = state
        .client(&user.clinic)?
        .post(
            "appointments",
            json!({
                "branch_id": body.branch_id, "master_id": body.master_id, "service_ids": body.service_ids,
                "day": body.day, "time_from": body.time_from, "country_id": country_id, "source": source, "cl_id": user.person_id,
            }),
        )
        .await;
    state.invalidate(&user.clinic, &["journal", "bookingavailability", "bookingservices", "bookingstaff"]);
    Ok(Json(created?))
}

async fn own_record(state: &AppState, user: &User, id: u64) -> AppResult<Value> {
    let found = if is_local(id) {
        state.store.patient_requests(&user.clinic, user.person_id)?.into_iter().find(|r| r["id"].as_u64() == Some(id))
    } else {
        first(state.fresh(&user.clinic, "journal", query([("id", id.to_string()), ("limit", "1".into())])).await?)
    };
    found.filter(|r| r["patient_id"].as_u64() == Some(user.person_id)).ok_or(AppError::NotFound)
}

async fn confirm(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let record = own_record(&state, user, id).await?;
    let (Some(day), Some(from), Some(to)) = (record["day"].as_i64(), record["timefrom"].as_i64(), record["timeto"].as_i64()) else {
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
        return Ok(Json(json!({ "id": id, "status": 0, "calling_res": null, "comment": null, "cancelled_at": auth::unix_now().to_string() })));
    }
    own_record(&state, user, id).await?;
    let result = state
        .client(&user.clinic)?
        .delete(&format!("appointments/{id}"), &query([("comment", "Отменено пациентом в приложении MyDoc".into())]))
        .await;
    state.invalidate(&user.clinic, &["journal", "bookingavailability", "bookingservices", "bookingstaff"]);
    Ok(Json(result?))
}

#[derive(Deserialize)]
struct DayQuery {
    day: String,
}

async fn schedule(State(state): State<AppState>, current: CurrentUser, QueryParams(q): QueryParams<DayQuery>) -> AppResult<Json<Value>> {
    let user = current.require(Role::Doctor)?;
    if !is_date(&q.day) {
        return Err(AppError::BadRequest("invalid_day"));
    }
    let me = user.person_id.to_string();
    let mut records = state.cached_all(&user.clinic, "journal", query([("master_id", me.clone()), ("day", q.day.clone()), ("rec_status", "1".into()), ("limit", "100".into())]), Duration::from_secs(30)).await?;
    if let Some(list) = records.as_array_mut() {
        list.extend(state.store.doctor_requests(&user.clinic, user.person_id, almaty_midnight(&q.day))?);
    }
    mark_confirmed(&state, &user.clinic, &mut records)?;
    let worktime = state.cached(&user.clinic, "worktime", query([("doc_id", me), ("day", almaty_midnight(&q.day).to_string()), ("limit", "50".into())]), MIN * 5).await?;
    Ok(Json(json!({ "records": records, "worktime": worktime })))
}

async fn authorize_patient(state: &AppState, current: &CurrentUser, patient_id: u64) -> AppResult<String> {
    let user = current.require(Role::Doctor)?;
    if state.store.has_request(&user.clinic, patient_id, user.person_id)? {
        return Ok(user.clinic.clone());
    }
    if is_local(patient_id) {
        return Err(AppError::Forbidden);
    }
    let relation = state
        .cached(&user.clinic, "journal", query([("patient_id", patient_id.to_string()), ("master_id", user.person_id.to_string()), ("limit", "1".into())]), MIN * 5)
        .await?;
    if relation.as_array().is_none_or(|items| items.is_empty()) {
        return Err(AppError::Forbidden);
    }
    Ok(user.clinic.clone())
}

async fn find_patient(state: &AppState, clinic: &str, id: u64) -> AppResult<Value> {
    let found = if is_local(id) {
        state.store.patient(clinic, id)?
    } else {
        first(state.cached(clinic, "patients", query([("id", id.to_string()), ("limit", "1".into())]), MIN * 5).await?)
    };
    found.ok_or(AppError::NotFound)
}

async fn doctor_patient(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    Ok(Json(find_patient(&state, &clinic, id).await?))
}

async fn issue_password(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    let patient = find_patient(&state, &clinic, id).await?;
    let phone = auth::normalize_phone(patient["phone"].as_str().unwrap_or_default()).ok_or(AppError::BadRequest("invalid_phone"))?;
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
            state.store.insert_user(NewUser { clinic: &clinic, role: Role::Patient, login: &phone, person_id: id, name, branch_id, password_hash: &hash })?;
        }
    }
    state.throttle.reset(&format!("{clinic}:{}:{phone}", Role::Patient.as_str()));
    Ok(Json(json!({ "login": phone, "password": password })))
}

async fn doctor_patient_visits(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    let mut visits = if is_local(id) {
        json!([])
    } else {
        state.cached_all(&clinic, "journal", query([("patient_id", id.to_string()), ("limit", "100".into())]), Duration::from_secs(30)).await?
    };
    if let Some(list) = visits.as_array_mut() {
        list.extend(state.store.patient_requests(&clinic, id)?);
    }
    mark_confirmed(&state, &clinic, &mut visits)?;
    Ok(Json(visits))
}

async fn doctor_patient_seeings(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    let mut seeings = if is_local(id) {
        json!([])
    } else {
        state.cached_all(&clinic, "patientseeing", query([("patient_id", id.to_string()), ("limit", "50".into())]), MIN).await?
    };
    if let Some(list) = seeings.as_array_mut() {
        list.extend(state.store.protocols(&clinic, id)?);
    }
    Ok(Json(seeings))
}

#[derive(Deserialize)]
struct ProtocolBody {
    sections: Vec<Section>,
}

fn filled_sections(body: ProtocolBody) -> AppResult<Vec<Section>> {
    let sections: Vec<Section> = body
        .sections
        .into_iter()
        .map(|s| Section { name: s.name.trim().to_owned(), text: s.text.trim().to_owned() })
        .filter(|s| !s.text.is_empty())
        .collect();
    let valid = (1..=20).contains(&sections.len()) && sections.iter().all(|s| !s.name.is_empty() && s.name.chars().count() <= 100 && s.text.chars().count() <= 5000);
    if valid { Ok(sections) } else { Err(AppError::BadRequest("invalid_protocol")) }
}

async fn create_protocol(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>, Json(body): Json<ProtocolBody>) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    Ok(Json(state.store.insert_protocol(&clinic, id, current.user.person_id, &filled_sections(body)?)?))
}

async fn update_protocol(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>, Json(body): Json<ProtocolBody>) -> AppResult<Json<Value>> {
    let user = current.require(Role::Doctor)?;
    Ok(Json(state.store.update_protocol(&user.clinic, id, user.person_id, &filled_sections(body)?)?.ok_or(AppError::NotFound)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_inputs() {
        assert!(is_date("2026-12-10") && !is_date("10.12.2026"));
        assert!(is_time("09:30") && !is_time("9:30"));
        assert!(is_id_list("1,22,333") && !is_id_list("1,,2") && !is_id_list("1;2"));
    }
}
