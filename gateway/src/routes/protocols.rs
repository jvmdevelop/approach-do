use axum::{
    Json, Router,
    extract::{Path, State},
    routing::post,
};
use serde::Deserialize;
use serde_json::Value;

use super::doctor::authorize_patient;
use crate::{
    error::{AppError, AppResult},
    state::{AppState, CurrentUser},
    store::{Role, Section},
};

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/doctor/patients/{id}/protocols", post(create_protocol))
        .route("/api/doctor/protocols/{id}", post(update_protocol))
}

#[derive(Deserialize)]
struct ProtocolBody {
    sections: Vec<Section>,
}

fn filled_sections(body: ProtocolBody) -> AppResult<Vec<Section>> {
    let sections: Vec<Section> = body
        .sections
        .into_iter()
        .map(|s| Section {
            name: s.name.trim().to_owned(),
            text: s.text.trim().to_owned(),
        })
        .filter(|s| !s.text.is_empty())
        .collect();
    let valid = (1..=20).contains(&sections.len())
        && sections
            .iter()
            .all(|s| !s.name.is_empty() && s.name.chars().count() <= 100 && s.text.chars().count() <= 5000);
    if valid {
        Ok(sections)
    } else {
        Err(AppError::BadRequest("invalid_protocol"))
    }
}

async fn create_protocol(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<u64>,
    Json(body): Json<ProtocolBody>,
) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    let protocol = state
        .store
        .insert_protocol(&clinic, id, current.user.person_id, &filled_sections(body)?)?;
    state.store.audit(&clinic, id, &current.user, "protocol")?;
    Ok(Json(protocol))
}

async fn update_protocol(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<u64>,
    Json(body): Json<ProtocolBody>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Doctor)?;
    let protocol = state
        .store
        .update_protocol(&user.clinic, id, user.person_id, &filled_sections(body)?)?
        .ok_or(AppError::NotFound)?;
    if let Some(patient_id) = protocol["patient_id"].as_u64() {
        state.store.audit(&user.clinic, patient_id, user, "protocol")?;
    }
    Ok(Json(protocol))
}
