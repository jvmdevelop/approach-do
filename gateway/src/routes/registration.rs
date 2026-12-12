use std::time::Duration;

use axum::{Json, Router, extract::State, http::HeaderMap, routing::post};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    BOOKING_CACHE,
    auth::{new_password, start_session},
    first, iin,
    input::is_date,
    visits::VisitBody,
};
use crate::{
    auth,
    error::{AppError, AppResult},
    limit::client_ip,
    requests,
    state::{AppState, query},
    store::{NewPatient, NewUser, Role},
};

const LIMIT_WINDOW: Duration = Duration::from_secs(5 * 60);
const MAX_PER_ADDRESS: u32 = 10;
const MAX_PER_CLINIC: u32 = 30;

pub(super) fn routes() -> Router<AppState> {
    Router::new().route("/api/auth/register", post(register))
}

#[derive(Deserialize)]
struct RegisterBody {
    clinic: String,
    #[serde(flatten)]
    visit: VisitBody,
    fio: String,
    dob: String,
    sex: u8,
    phone: String,
    iin: String,
}

struct Applicant {
    phone: String,
    fio: String,
    dob: String,
}

impl RegisterBody {
    fn applicant(&self) -> AppResult<Applicant> {
        let phone = auth::normalize_phone(&self.phone).ok_or(AppError::BadRequest("invalid_phone"))?;
        let fio = self.fio.split_whitespace().collect::<Vec<_>>().join(" ");
        if fio.is_empty() || fio.chars().count() > 200 {
            return Err(AppError::BadRequest("invalid_fio"));
        }
        if !iin::is_iin(&self.iin) {
            return Err(AppError::BadRequest("invalid_iin"));
        }
        if !is_date(&self.dob) || !iin::matches_dob(&self.iin, &self.dob) {
            return Err(AppError::BadRequest("invalid_dob"));
        }
        if !self.visit.is_valid() || self.sex > 1 {
            return Err(AppError::BadRequest("invalid_booking"));
        }
        let dob = format!("{}.{}.{}", &self.dob[8..10], &self.dob[5..7], &self.dob[0..4]);
        Ok(Applicant { phone, fio, dob })
    }
}

async fn register(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<RegisterBody>,
) -> AppResult<Json<Value>> {
    state.clinic(&body.clinic)?;
    let applicant = body.applicant()?;
    check_limit(&state, &body.clinic, client_ip(&headers))?;
    if state
        .store
        .find_user(&body.clinic, Role::Patient, &applicant.phone)?
        .is_some()
    {
        return Err(AppError::Conflict("account_exists"));
    }
    let same_iin = query([("iin", body.iin.clone()), ("limit", "1".into())]);
    if first(state.fresh(&body.clinic, "patients", same_iin).await?).is_some() {
        return Err(AppError::Conflict("patient_known"));
    }
    let online = requests::online_booking(&state, &body.clinic, body.visit.branch_id)
        .await?
        .is_some();
    let appointment = if online {
        book_online(&state, &body, &applicant).await?
    } else {
        book_request(&state, &body, &applicant).await?
    };
    Ok(Json(open_account(&state, &body, &applicant, appointment).await?))
}

fn check_limit(state: &AppState, clinic: &str, ip: &str) -> AppResult<()> {
    let allowed = |key: String, max| state.registrations.allow(key, max, LIMIT_WINDOW);
    if allowed(format!("{clinic}:{ip}"), MAX_PER_ADDRESS) && allowed(clinic.to_owned(), MAX_PER_CLINIC) {
        Ok(())
    } else {
        Err(AppError::Locked)
    }
}

async fn book_request(state: &AppState, body: &RegisterBody, applicant: &Applicant) -> AppResult<Value> {
    let booking = body.visit.booking(&body.clinic);
    let checked = requests::check(state, &booking).await?;
    let patient = NewPatient {
        clinic: &body.clinic,
        branch_id: body.visit.branch_id,
        fio: &applicant.fio,
        dob: &applicant.dob,
        sex: body.sex,
        phone: &applicant.phone,
        iin: &body.iin,
    };
    let patient_id = state
        .store
        .insert_patient(patient)?
        .ok_or(AppError::Conflict("patient_known"))?;
    match requests::save(state, &booking, &checked, patient_id, true) {
        Ok(appointment) => Ok(appointment),
        Err(error) => {
            state.store.delete_patient(patient_id)?;
            Err(error)
        }
    }
}

async fn book_online(state: &AppState, body: &RegisterBody, applicant: &Applicant) -> AppResult<Value> {
    let client = state.client(&body.clinic)?;
    requests::ensure_free_elsewhere(state, &body.visit.booking(&body.clinic)).await?;
    let mut payload = body.visit.payload(state, &body.clinic).await?;
    payload["cl_name"] = json!(applicant.fio);
    payload["cl_dob"] = json!(applicant.dob);
    payload["cl_sex"] = json!(body.sex.to_string());
    payload["cl_phone"] = json!(applicant.phone);
    payload["cl_resident"] = json!(1);
    payload["cl_iin"] = json!(body.iin);
    payload["cl_need_update"] = json!(0);
    let appointment = client.post("appointments", payload).await?;
    state.invalidate(&body.clinic, &BOOKING_CACHE);
    if appointment["is_new_patient"].as_bool() == Some(true) {
        return Ok(appointment);
    }
    let id = appointment["id"]
        .as_u64()
        .ok_or(AppError::Internal("appointment without id".into()))?;
    let comment = query([("comment", "Запись отменена: пациент уже есть в базе".into())]);
    client.delete(&format!("appointments/{id}"), &comment).await?;
    state.invalidate(&body.clinic, &BOOKING_CACHE);
    Err(AppError::Conflict("patient_known"))
}

async fn open_account(
    state: &AppState,
    body: &RegisterBody,
    applicant: &Applicant,
    appointment: Value,
) -> AppResult<Value> {
    let person_id = appointment["patient_id"]
        .as_u64()
        .ok_or(AppError::Internal("appointment without patient_id".into()))?;
    let (password, hash) = new_password().await?;
    let id = state.store.insert_user(NewUser {
        clinic: &body.clinic,
        role: Role::Patient,
        login: &applicant.phone,
        person_id,
        name: &applicant.fio,
        branch_id: Some(body.visit.branch_id),
        password_hash: &hash,
    })?;
    let user = state
        .store
        .find_user(&body.clinic, Role::Patient, &applicant.phone)?
        .filter(|user| user.id == id)
        .ok_or(AppError::Internal("user insert".into()))?;
    let mut session = start_session(state, &user)?;
    session["password"] = json!(password);
    session["appointment"] = appointment;
    Ok(session)
}
