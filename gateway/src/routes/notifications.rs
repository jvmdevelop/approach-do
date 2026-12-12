use std::collections::HashMap;

use axum::{Json, Router, extract::State, routing::get};
use serde_json::{Value, json};

use super::{
    MIN,
    doctor::{doctor_journal, patient_names},
    patient::visits_of,
};
use crate::{
    error::AppResult,
    requests::{DAY, today},
    state::{AppState, CurrentUser, query},
    store::Role,
};

const DAYS_BACK: i64 = 14;
const MAX_ITEMS: usize = 50;
const CREATED: i64 = 14;
const CHANGED: i64 = 15;
const CANCELLED: i64 = 16;
const ARRIVED: i64 = 2;
const MISSED: i64 = 3;

type Slot = (i64, i64);

pub(super) fn routes() -> Router<AppState> {
    Router::new().route("/api/notifications", get(notifications))
}

async fn notifications(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = &current.user;
    let journal = match user.role {
        Role::Doctor => doctor_journal(&state, user).await?,
        Role::Patient => visits_of(&state, user).await?,
        Role::Manager => return Ok(Json(json!([]))),
    };
    let since = today() - DAYS_BACK * DAY;
    let params = query([("operation_date_from", since.to_string()), ("limit", "100".into())]);
    let log = state.cached_all(&user.clinic, "journaldatalog", params, MIN).await?;
    let mut items = collect(&log, &slots(&journal), user.role, user.person_id);
    items.truncate(MAX_ITEMS);
    if user.role == Role::Doctor {
        let names = patient_names(&state, &user.clinic).await;
        for item in &mut items {
            item["fio"] = json!(item["patient_id"].as_u64().and_then(|id| names.get(&id)));
        }
    }
    Ok(Json(json!(items)))
}

fn number(value: &Value) -> Option<i64> {
    value.as_i64().or_else(|| value.as_str()?.parse().ok())
}

fn slots(journal: &Value) -> HashMap<u64, Slot> {
    journal
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|r| Some((r["id"].as_u64()?, (number(&r["day"])?, number(&r["timefrom"])?))))
        .collect()
}

fn collect(log: &Value, own: &HashMap<u64, Slot>, role: Role, me: u64) -> Vec<Value> {
    let mut entries: Vec<&Value> = log.as_array().into_iter().flatten().collect();
    entries.sort_by_key(|entry| entry["id"].as_u64());
    let mut known: HashMap<u64, Slot> = HashMap::new();
    let mut doctors: HashMap<u64, u64> = HashMap::new();
    let mut items = Vec::new();
    for entry in entries {
        let parsed = match &entry["data"] {
            Value::String(text) => serde_json::from_str(text).unwrap_or(Value::Null),
            Value::Array(list) => list.first().cloned().unwrap_or(Value::Null),
            other => other.clone(),
        };
        let field = |key: &str| number(&parsed[key]);
        let (Some(record), Some(patient)) = (entry["jr_id"].as_u64(), field("v1")) else {
            continue;
        };
        let full = field("v8").is_some();
        let (kind, doctor, slot) = match entry["operation_type"].as_i64() {
            Some(CREATED) => ("created", field("v8"), field("v2").zip(field("v3"))),
            Some(CHANGED) if full => ("moved", field("v8"), field("v2").zip(field("v3"))),
            Some(CHANGED) => ("moved", field("v3"), field("v4").zip(field("v5"))),
            Some(CANCELLED) => ("cancelled", None, None),
            _ => continue,
        };
        let before = known.get(&record).copied();
        let status_only = kind == "moved" && full && (before == slot || matches!(field("v9"), Some(ARRIVED | MISSED)));
        if let Some(slot) = slot {
            known.insert(record, slot);
        }
        if let Some(doctor) = doctor {
            doctors.insert(record, doctor as u64);
        }
        let mine = match role {
            Role::Patient => patient as u64 == me,
            Role::Doctor => match doctors.get(&record) {
                Some(doctor) => *doctor == me,
                None => own.contains_key(&record),
            },
            Role::Manager => false,
        };
        let Some((day, from)) = slot.or(before).or_else(|| own.get(&record).copied()) else {
            continue;
        };
        if mine && !status_only {
            items.push(json!({
                "id": entry["id"], "kind": kind, "record_id": record, "patient_id": patient, "master_id": doctors.get(&record),
                "day": day, "timefrom": from, "at": number(&entry["operation_date"]),
            }));
        }
    }
    items.reverse();
    items
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: u64, record: u64, kind: i64, data: Value) -> Value {
        json!({ "id": id, "jr_id": record, "operation_type": kind, "operation_date": id * 10, "data": data.to_string() })
    }

    fn log() -> Value {
        let full = |patient, from, doctor, status| json!({ "v1": patient, "v2": 1000, "v3": from, "v4": from + 60, "v8": doctor, "v9": status });
        json!([
            entry(1, 70, CREATED, full(5, 100, 9, 1)),
            entry(2, 70, CHANGED, full(5, 100, 9, 2)),
            entry(3, 71, CREATED, full(6, 200, 8, 1)),
            entry(
                4,
                70,
                CHANGED,
                json!({ "v1": 5, "v2": 0, "v3": 9, "v4": 2000, "v5": 300 })
            ),
            entry(5, 70, CANCELLED, json!({ "v1": 5 })),
            entry(6, 72, CANCELLED, json!({ "v1": 6 })),
            entry(7, 73, CANCELLED, json!({ "v1": 5 })),
        ])
    }

    fn kinds(items: &[Value]) -> Vec<(u64, &str, i64, i64)> {
        items
            .iter()
            .map(|i| {
                (
                    i["record_id"].as_u64().unwrap(),
                    i["kind"].as_str().unwrap(),
                    i["day"].as_i64().unwrap(),
                    i["timefrom"].as_i64().unwrap(),
                )
            })
            .collect()
    }

    #[test]
    fn doctor_sees_only_own_changes() {
        let own = HashMap::from([(72, (3000, 400))]);
        assert_eq!(
            kinds(&collect(&log(), &own, Role::Doctor, 9)),
            [
                (72, "cancelled", 3000, 400),
                (70, "cancelled", 2000, 300),
                (70, "moved", 2000, 300),
                (70, "created", 1000, 100)
            ]
        );
    }

    #[test]
    fn patient_sees_only_own_changes() {
        let items = collect(&log(), &HashMap::new(), Role::Patient, 6);
        assert_eq!(kinds(&items), [(71, "created", 1000, 200)]);
    }
}
