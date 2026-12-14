use std::collections::{BTreeMap, BTreeSet, HashMap};

use axum::{
    Json, Router,
    extract::{Query as QueryParams, State},
    routing::get,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{HALF_MINUTE, MIN, input::is_date};
use crate::{
    auth::unix_now,
    error::{AppError, AppResult},
    requests::{self, DAY, TRAVEL, almaty_midnight, free_slots, hm, iso_day, today},
    state::{AppState, CurrentUser, query},
    store::{Role, User},
};

const SLOT: i64 = 30 * 60;
const WEEK_BACK: i64 = 6;
const WEEK_AHEAD: i64 = 7;
const APP_DAYS: i64 = 30;
const EVENTS: usize = 40;

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/manager/pulse", get(pulse))
        .route("/api/manager/app", get(app_stats))
        .route("/api/manager/audit", get(audit))
}

#[derive(Deserialize)]
pub(super) struct PulseQuery {
    pub(super) day: String,
    pub(super) branch_id: Option<u64>,
}

#[derive(Serialize, Default, Clone, Copy)]
struct Tally {
    records: u32,
    arrived: u32,
    missed: u32,
    waiting: u32,
    cancelled: u32,
    booked: i64,
    revenue: f64,
    planned: f64,
}

impl Tally {
    fn add(&mut self, record: &Value) {
        if record["rec_status"].as_i64() == Some(0) {
            self.cancelled += 1;
            return;
        }
        let price = cost(record);
        self.records += 1;
        self.planned += price;
        if let Some((from, to)) = span(record) {
            self.booked += to - from;
        }
        match record["status"].as_i64() {
            Some(2) => {
                self.arrived += 1;
                self.revenue += price;
            }
            Some(3) => self.missed += 1,
            _ => self.waiting += 1,
        }
    }

    fn merge(&mut self, other: &Tally) {
        self.records += other.records;
        self.arrived += other.arrived;
        self.missed += other.missed;
        self.waiting += other.waiting;
        self.cancelled += other.cancelled;
        self.booked += other.booked;
        self.revenue += other.revenue;
        self.planned += other.planned;
    }
}

fn rows(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn number(value: &Value) -> f64 {
    value
        .as_f64()
        .or_else(|| value.as_str().and_then(|text| text.parse().ok()))
        .unwrap_or(0.0)
}

fn cost(record: &Value) -> f64 {
    rows(&record["details"])
        .filter(|d| d["detail_status"].as_i64() != Some(0))
        .map(|d| number(&d["cost"]))
        .sum()
}

fn span(record: &Value) -> Option<(i64, i64)> {
    Some((record["timefrom"].as_i64()?, record["timeto"].as_i64()?))
}

fn active(record: &Value) -> bool {
    record["rec_status"].as_i64() != Some(0)
}

fn manager(current: &CurrentUser) -> AppResult<&User> {
    current.require(Role::Manager)
}

async fn staff_names(state: &AppState, clinic: &str) -> AppResult<HashMap<u64, (Value, Value)>> {
    let list = || query([("limit", "100".into())]);
    let users = state.directory(clinic, "users", list()).await?;
    let links = state
        .directory(clinic, "userpositions", list())
        .await
        .unwrap_or_default();
    let positions = state.directory(clinic, "positions", list()).await.unwrap_or_default();
    let position = |user: &Value| {
        let link = rows(&links).find(|l| l["user_id"] == user["id"])?;
        let id = number(&link["pos_id"]) as u64;
        rows(&positions)
            .find(|p| p["id"].as_u64() == Some(id))
            .map(|p| p["name"].clone())
    };
    Ok(rows(&users)
        .filter_map(|u| {
            Some((
                u["id"].as_u64()?,
                (u["fullname"].clone(), position(u).unwrap_or(Value::Null)),
            ))
        })
        .collect())
}

async fn pulse(
    State(state): State<AppState>,
    current: CurrentUser,
    QueryParams(q): QueryParams<PulseQuery>,
) -> AppResult<Json<Value>> {
    let user = manager(&current)?;
    Ok(Json(pulse_data(&state, user, &q).await?))
}

pub(super) async fn pulse_data(state: &AppState, user: &User, q: &PulseQuery) -> AppResult<Value> {
    if !is_date(&q.day) {
        return Err(AppError::BadRequest("invalid_day"));
    }
    let clinic = user.clinic.as_str();
    let day = almaty_midnight(&q.day);
    let in_branch = |r: &Value| q.branch_id.is_none_or(|b| r["branch_id"].as_u64() == Some(b));

    let journal = state
        .cached_all(
            clinic,
            "journal",
            query([("day", q.day.clone()), ("limit", "100".into())]),
            HALF_MINUTE,
        )
        .await?;
    let local = state
        .store
        .clinic_requests(clinic, day - WEEK_BACK * DAY, day + (WEEK_AHEAD + 1) * DAY)?;
    let day_records: Vec<Value> = rows(&journal)
        .chain(local.iter())
        .filter(|r| r["day"].as_i64() == Some(day) && in_branch(r))
        .cloned()
        .collect();

    let names = staff_names(state, clinic).await?;
    let worktime = state
        .cached_all(
            clinic,
            "worktime",
            query([("day", day.to_string()), ("limit", "100".into())]),
            MIN * 5,
        )
        .await
        .unwrap_or_else(|_| json!([]));
    let mut shifts: BTreeMap<u64, Vec<(i64, i64)>> = BTreeMap::new();
    for w in rows(&worktime).filter(|w| w["day"].as_i64() == Some(day) && in_branch(w)) {
        if let (Some(id), Some(from), Some(to)) = (w["doc_id"].as_u64(), w["time_from"].as_i64(), w["time_to"].as_i64())
        {
            shifts.entry(id).or_default().push((from, to));
        }
    }

    let now = unix_now();
    let earliest = if day < today() {
        None
    } else if day == today() {
        Some(now - day)
    } else {
        Some(0)
    };
    let clinic_name = |id: &str| state.clinics.get(id).map_or_else(|| id.to_owned(), |c| c.name.clone());
    let ids: BTreeSet<u64> = day_records
        .iter()
        .filter_map(|r| r["master_id"].as_u64())
        .chain(shifts.keys().copied())
        .collect();

    let mut totals = Tally::default();
    let mut shift_total = 0;
    let mut free_total = 0;
    let mut doctors = Vec::new();
    for id in ids {
        let mine: Vec<&Value> = day_records
            .iter()
            .filter(|r| r["master_id"].as_u64() == Some(id))
            .collect();
        let mut tally = Tally::default();
        mine.iter().for_each(|r| tally.add(r));
        let mut shift = shifts.remove(&id).unwrap_or_default();
        shift.sort_unstable();
        let shift_seconds: i64 = shift.iter().map(|(from, to)| to - from).sum();
        let elsewhere = requests::elsewhere(state, clinic, id, day).await;
        let mut busy: Vec<(i64, i64)> = mine.iter().filter(|r| active(r)).filter_map(|r| span(r)).collect();
        busy.extend(elsewhere.iter().map(|b| (b.from - TRAVEL, b.to + TRAVEL)));
        let free = earliest.map_or_else(Vec::new, |earliest| free_slots(&shift, &busy, SLOT, earliest));
        let mut timeline: Vec<Value> = mine
            .iter()
            .filter(|r| active(r))
            .filter_map(|r| {
                let (from, to) = span(r)?;
                Some(json!({ "from": from, "to": to, "status": r["status"], "request": r["request"].as_bool().unwrap_or(false) }))
            })
            .chain(
                elsewhere
                    .iter()
                    .map(|b| json!({ "from": b.from, "to": b.to, "clinic": clinic_name(&b.clinic) })),
            )
            .collect();
        timeline.sort_by_key(|item| item["from"].as_i64());
        let linked: Vec<String> = state
            .store
            .linked_doctors(clinic, id)?
            .iter()
            .map(|(other, _)| clinic_name(other))
            .collect();
        let (name, position) = names.get(&id).cloned().unwrap_or((Value::Null, Value::Null));
        totals.merge(&tally);
        shift_total += shift_seconds;
        free_total += free.len();
        doctors.push(json!({
            "id": id, "name": name, "position": position, "tally": tally, "shift": shift_seconds,
            "hours": shift.first().zip(shift.last()).map(|(first, last)| [first.0, last.1]),
            "free_slots": free.len(), "next_free": free.first().map(|(from, _)| hm(*from)),
            "timeline": timeline, "linked": linked,
        }));
    }

    let all = requests::journal(state, clinic).await?;
    let week: Vec<Value> = (-WEEK_BACK..=WEEK_AHEAD)
        .map(|offset| {
            let date = day + offset * DAY;
            let mut tally = Tally::default();
            rows(&all)
                .chain(local.iter())
                .filter(|r| r["day"].as_i64() == Some(date) && in_branch(r))
                .for_each(|r| tally.add(r));
            json!({ "day": iso_day(date), "tally": tally })
        })
        .collect();

    let log = state
        .cached_all(
            clinic,
            "journaldatalog",
            query([("operation_date_from", day.to_string()), ("limit", "100".into())]),
            MIN,
        )
        .await
        .unwrap_or_else(|_| json!([]));
    let known: HashMap<u64, &Value> = rows(&all)
        .chain(day_records.iter())
        .chain(local.iter())
        .filter_map(|r| Some((r["id"].as_u64()?, r)))
        .collect();
    let mut events: Vec<Value> = rows(&log)
        .filter_map(|entry| {
            let at = number(&entry["operation_date"]) as i64;
            if at < day || at >= day + DAY {
                return None;
            }
            let kind = match number(&entry["operation_type"]) as i64 {
                14 => "created",
                15 => "moved",
                16 => "cancelled",
                _ => return None,
            };
            let record = entry["jr_id"].as_u64().and_then(|id| known.get(&id).copied());
            if q.branch_id.is_some() && !record.is_some_and(in_branch) {
                return None;
            }
            let doctor = record
                .and_then(|r| r["master_id"].as_u64())
                .and_then(|id| names.get(&id))
                .map(|(name, _)| name.clone());
            Some(json!({
                "at": at, "kind": kind, "doctor": doctor,
                "visit_day": record.and_then(|r| r["day"].as_i64()).map(iso_day),
                "visit_time": record.and_then(|r| r["timefrom"].as_i64()).map(hm),
            }))
        })
        .collect();
    events.sort_by_key(|e| std::cmp::Reverse(e["at"].as_i64()));
    events.truncate(EVENTS);

    Ok(json!({
        "day": q.day, "totals": totals, "shift": shift_total, "free_slots": free_total,
        "doctors": doctors, "week": week, "events": events,
    }))
}

async fn app_stats(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = manager(&current)?;
    let mut stats = state.store.app_stats(&user.clinic, today() - APP_DAYS * DAY)?;
    stats["days"] = json!(APP_DAYS);
    Ok(Json(stats))
}

async fn audit(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    let user = manager(&current)?;
    Ok(Json(json!(state.store.clinic_audit(&user.clinic, 100)?)))
}
