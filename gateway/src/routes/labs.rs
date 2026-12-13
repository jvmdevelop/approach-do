use std::collections::{HashMap, HashSet};

use axum::{
    Json, Router,
    extract::{Path, State},
    routing::get,
};
use serde_json::{Value, json};

use super::{doctor::authorize_patient, doctor::patient_journal, extend, patient::visits_of};
use crate::{
    auth::unix_now,
    demo,
    error::AppResult,
    requests::DAY,
    state::{AppState, CurrentUser, query},
    store::{Role, is_local},
};

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/me/labs", get(my_labs))
        .route("/api/doctor/patients/{id}/labs", get(patient_labs))
}

const LAB_WORDS: [&str; 7] = ["анализ", "кров", "мазок", "мазка", "цитолог", "впч", "лаборатор"];
const LAB_CODES: [&str; 4] = ["оак", "оам", "хгч", "лг"];

fn is_lab(name: &str) -> bool {
    let lower = name.to_lowercase();
    LAB_WORDS.iter().any(|word| lower.contains(word))
        || lower
            .split(|c: char| !c.is_alphanumeric())
            .any(|word| LAB_CODES.contains(&word))
}

async fn lab_services(state: &AppState, clinic: &str) -> AppResult<HashMap<u64, String>> {
    let page = || query([("limit", "100".into())]);
    let categories = state.directory(clinic, "servicecategories", page()).await?;
    let lab_categories: HashSet<u64> = categories
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| c["name"].as_str().is_some_and(is_lab))
        .filter_map(|c| c["id"].as_u64())
        .collect();
    let services = state.directory(clinic, "services", page()).await?;
    Ok(services
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|s| {
            let name = s["name"].as_str()?;
            let lab = s["cat_id"].as_u64().is_some_and(|c| lab_categories.contains(&c)) || is_lab(name);
            if !lab {
                return None;
            }
            Some((s["id"].as_u64()?, name.to_owned()))
        })
        .collect())
}

fn ordered(visits: &Value, services: &HashMap<u64, String>, now: i64) -> Vec<Value> {
    visits
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| r["rec_status"].as_i64() == Some(1) && r["status"].as_i64() != Some(3))
        .filter_map(|r| {
            let day = r["day"].as_i64()?;
            let moment = |key: &str| r[key].as_i64().map(|t| if t < 2 * DAY { day + t } else { t });
            let at = moment("timefrom")?;
            let ends = moment("timeto")?;
            let names: Vec<&str> = r["details"]
                .as_array()?
                .iter()
                .filter(|d| d["detail_status"].as_i64().is_none_or(|s| s == 1))
                .filter_map(|d| services.get(&d["service_id"].as_u64()?).map(String::as_str))
                .collect();
            (!names.is_empty()).then(|| {
                json!({
                    "id": format!("visit-{}", r["id"]), "at": at, "name": names.join(", "),
                    "state": if ends > now { "planned" } else { "taken" }, "values": [],
                })
            })
        })
        .collect()
}

async fn labs(state: &AppState, clinic: &str, patient_id: u64, visits: &Value) -> AppResult<Value> {
    let services = lab_services(state, clinic).await?;
    let mut items = json!(ordered(visits, &services, unix_now()));
    extend(&mut items, demo::lab_results(clinic, patient_id));
    if let Some(list) = items.as_array_mut() {
        list.sort_by_key(|item| -item["at"].as_i64().unwrap_or(0));
    }
    Ok(json!({ "results": demo::is_demo(clinic), "items": items }))
}

async fn my_labs(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = current.require(Role::Patient)?;
    let visits = visits_of(&state, user).await?;
    Ok(Json(labs(&state, &user.clinic, user.person_id, &visits).await?))
}

async fn patient_labs(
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
    Ok(Json(labs(&state, &clinic, id, &visits).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lab_services_are_found_by_name() {
        assert!(is_lab("Общий анализ крови (ОАК)"));
        assert!(is_lab("ЛГ"));
        assert!(is_lab("Мазок на жидкостную цитологию"));
        assert!(!is_lab("Консультация кардиолога"));
        assert!(!is_lab("УЗИ органов малого таза"));
    }

    #[test]
    fn only_active_lab_visits_are_listed() {
        let services = HashMap::from([(9419, "Общий анализ крови (ОАК)".to_owned())]);
        let record = |id: u64, service: u64, day: i64, status: i64, rec_status: i64| {
            json!({ "id": id, "day": day, "timefrom": 36000, "timeto": 37800, "status": status, "rec_status": rec_status,
                "details": [{ "service_id": service, "detail_status": 1 }] })
        };
        let visits = json!([
            record(1, 9419, 1000, 2, 1),
            record(2, 9419, 5_000_000, 1, 1),
            record(3, 9419, 1000, 1, 0),
            record(4, 9419, 1000, 3, 1),
            record(5, 9370, 1000, 2, 1),
        ]);
        let items = ordered(&visits, &services, 1_000_000);
        let states: Vec<(&str, &str)> = items
            .iter()
            .map(|i| (i["id"].as_str().unwrap(), i["state"].as_str().unwrap()))
            .collect();
        assert_eq!(states, [("visit-1", "taken"), ("visit-2", "planned")]);
    }
}
