use std::{
    collections::{BTreeSet, HashMap, HashSet},
    sync::Arc,
    time::Duration,
};

use serde_json::{Value, json};

use crate::{
    auth::unix_now,
    error::{AppError, AppResult},
    state::{AppState, query},
    store::NewRequest,
};

pub const DAY: i64 = 86400;
pub const ALMATY_OFFSET: i64 = 5 * 3600;
const STEP: i64 = 1800;
pub const DAYS_AHEAD: i64 = 14;
const MIN: Duration = Duration::from_secs(60);

pub fn almaty_midnight(date: &str) -> i64 {
    let (y, m, d) = (
        date[0..4].parse::<i64>().unwrap_or(1970),
        date[5..7].parse::<i64>().unwrap_or(1),
        date[8..10].parse::<i64>().unwrap_or(1),
    );
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    (era * 146097 + doe - 719468) * DAY - ALMATY_OFFSET
}

pub fn iso_day(ts: i64) -> String {
    let z = (ts + ALMATY_OFFSET).div_euclid(DAY) + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

pub fn today() -> i64 {
    (unix_now() + ALMATY_OFFSET).div_euclid(DAY) * DAY - ALMATY_OFFSET
}

pub fn is_sunday(day: i64) -> bool {
    ((day + ALMATY_OFFSET).div_euclid(DAY) + 4).rem_euclid(7) == 0
}

pub fn hm(seconds: i64) -> String {
    format!("{:02}:{:02}", seconds / 3600, seconds % 3600 / 60)
}

fn number(value: &Value) -> f64 {
    value
        .as_f64()
        .or_else(|| value.as_str().and_then(|text| text.parse().ok()))
        .unwrap_or(0.0)
}

fn rows(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn parse_ids(ids: &str) -> Vec<u64> {
    ids.split(',').filter_map(|id| id.parse().ok()).collect()
}

pub async fn online_booking(state: &AppState, clinic: &str, branch_id: u64) -> AppResult<Option<Value>> {
    let data = state
        .cached(
            clinic,
            "bookingservices",
            query([("branch_id", branch_id.to_string())]),
            MIN * 2,
        )
        .await?;
    if data["services"].as_array().is_none_or(|services| services.is_empty()) {
        return Ok(None);
    }
    if state.source_id.is_none() {
        let sources = state
            .cached(clinic, "patientsources", query([("limit", "100".into())]), MIN * 10)
            .await?;
        if sources.as_array().is_none_or(|items| items.is_empty()) {
            return Ok(None);
        }
    }
    Ok(Some(data))
}

pub async fn journal(state: &AppState, clinic: &str) -> AppResult<Arc<Value>> {
    state.journals.get(state, clinic).await
}

async fn services(state: &AppState, clinic: &str, branch_id: u64) -> AppResult<Vec<Value>> {
    let all = state
        .directory(
            clinic,
            "services",
            query([("branch_id", branch_id.to_string()), ("limit", "100".into())]),
        )
        .await?;
    Ok(rows(&all)
        .filter(|s| s["status"].as_i64() != Some(0) && s["isonline"].as_i64() != Some(0))
        .cloned()
        .collect())
}

fn performers(journal: &Value, branch_id: u64, service_id: u64) -> BTreeSet<u64> {
    rows(journal)
        .filter(|r| {
            r["branch_id"].as_u64() == Some(branch_id)
                && rows(&r["details"]).any(|d| d["service_id"].as_u64() == Some(service_id))
        })
        .filter_map(|r| r["master_id"].as_u64())
        .collect()
}

fn masters_for(journal: &Value, branch_id: u64, ids: &[u64]) -> BTreeSet<u64> {
    ids.iter()
        .map(|id| performers(journal, branch_id, *id))
        .reduce(|a, b| &a & &b)
        .unwrap_or_default()
}

pub async fn catalog(state: &AppState, clinic: &str, branch_id: u64) -> AppResult<Value> {
    let journal = journal(state, clinic).await?;
    let categories = state
        .directory(clinic, "servicecategories", query([("limit", "100".into())]))
        .await?;
    let items: Vec<Value> = services(state, clinic, branch_id)
        .await?
        .iter()
        .filter(|s| s["id"].as_u64().is_some_and(|id| !performers(&journal, branch_id, id).is_empty()))
        .map(|s| {
            let cost = number(&s["cost"]);
            json!({
                "id": s["id"], "cat_id": s["cat_id"], "branch_id": s["branch_id"], "name": s["name"], "cost": cost, "minCost": cost,
                "maxCost": cost, "duration": s["duration"], "slots_count": 0, "first_date": null,
            })
        })
        .collect();
    Ok(json!({ "categories": categories, "services": items, "mode": "request" }))
}

pub struct Card {
    pub position: Option<String>,
    pub photo: Option<String>,
}

pub async fn staff_cards(state: &AppState, clinic: &str) -> HashMap<u64, Card> {
    let Ok(branches) = state
        .directory(clinic, "branches", query([("limit", "100".into())]))
        .await
    else {
        return HashMap::new();
    };
    let mut cards = HashMap::new();
    for id in rows(&branches).filter_map(|b| b["id"].as_u64()) {
        let Ok(list) = state
            .directory(clinic, "compilereviews", query([("branch_id", id.to_string())]))
            .await
        else {
            continue;
        };
        for row in rows(&list) {
            let Some(id) = row["id"].as_u64() else {
                continue;
            };
            let text = |key: &str| {
                row[key]
                    .as_str()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_owned)
            };
            let photo = text("photo").filter(|url| url.starts_with("https://"));
            let card = cards.entry(id).or_insert(Card {
                position: None,
                photo: None,
            });
            card.position = card.position.take().or_else(|| text("position"));
            card.photo = card.photo.take().or(photo);
        }
    }
    cards
}

pub async fn staff(state: &AppState, clinic: &str, branch_id: u64, service_ids: &str) -> AppResult<Value> {
    let ids = parse_ids(service_ids);
    let masters = masters_for(&*journal(state, clinic).await?, branch_id, &ids);
    let list = || query([("limit", "100".into())]);
    let users = state.directory(clinic, "users", list()).await?;
    let links = state.directory(clinic, "userpositions", list()).await?;
    let positions = state.directory(clinic, "positions", list()).await?;
    let known = services(state, clinic, branch_id).await?;
    let chosen: Vec<&Value> = known
        .iter()
        .filter(|s| s["id"].as_u64().is_some_and(|id| ids.contains(&id)))
        .collect();
    let cost: f64 = chosen.iter().map(|s| number(&s["cost"])).sum();
    let duration: i64 = chosen.iter().filter_map(|s| s["duration"].as_i64()).sum();
    let position = |user: &Value| {
        let link = rows(&links).find(|l| l["user_id"] == user["id"])?;
        let id = number(&link["pos_id"]) as u64;
        rows(&positions)
            .find(|p| p["id"].as_u64() == Some(id))
            .map(|p| p["name"].clone())
    };
    let cards = staff_cards(state, clinic).await;
    let doctors: Vec<Value> = rows(&users)
        .filter_map(|u| u["id"].as_u64().filter(|id| masters.contains(id)).map(|id| (id, u)))
        .map(|(id, u)| {
            let card = cards.get(&id);
            let position = card
                .and_then(|c| c.position.clone())
                .map(Value::from)
                .or_else(|| position(u));
            let photo = card.and_then(|c| c.photo.clone());
            json!({ "id": id, "fullname": u["fullname"], "position": position, "photo": photo, "reviews_count": 0, "rating": null, "duration": duration, "cost": cost })
        })
        .collect();
    Ok(json!(doctors))
}

fn shifts_for(worktime: &[(i64, i64, i64)], day: i64, today: i64) -> Vec<(i64, i64)> {
    let on = |target: i64| {
        worktime
            .iter()
            .filter(|(d, _, _)| *d == target)
            .map(|(_, from, to)| (*from, *to))
            .collect::<Vec<_>>()
    };
    let exact = on(day);
    if !exact.is_empty() || day == today || is_sunday(day) || worktime.iter().any(|(d, _, _)| *d > today) {
        return exact;
    }
    worktime.iter().map(|(d, _, _)| *d).max().map(on).unwrap_or_default()
}

pub fn split_windows(availability: &mut Value) {
    let Some(duration) = availability["min_duration"].as_i64().filter(|d| *d > 0) else {
        return;
    };
    let windows: Vec<(i64, i64)> = rows(&availability["slots"])
        .filter_map(|w| Some((w["from"].as_i64()?, w["to"].as_i64()?)))
        .collect();
    let now = unix_now();
    let earliest = match availability["date_ts"].as_i64() {
        Some(day) if day == today() => now - day,
        _ => 0,
    };
    let slots: Vec<Value> = free_slots(&windows, &[], duration, earliest)
        .into_iter()
        .map(|(from, to)| json!({ "from": from, "to": to, "from_time": hm(from), "to_time": hm(to) }))
        .collect();
    availability["slots"] = json!(slots);
}

pub fn free_slots(shifts: &[(i64, i64)], busy: &[(i64, i64)], duration: i64, earliest: i64) -> Vec<(i64, i64)> {
    let mut slots = BTreeSet::new();
    for &(start, end) in shifts {
        let mut from = start;
        while from + duration <= end {
            let to = from + duration;
            if from >= earliest && busy.iter().all(|&(a, b)| from >= b || to <= a) {
                slots.insert((from, to));
            }
            from += STEP;
        }
    }
    slots.into_iter().collect()
}

pub async fn slots(
    state: &AppState,
    clinic: &str,
    branch_id: u64,
    service_ids: &str,
    staff_id: u64,
    date: &str,
) -> AppResult<Value> {
    let ids = parse_ids(service_ids);
    let journal = journal(state, clinic).await?;
    let known = services(state, clinic, branch_id).await?;
    let durations: Vec<i64> = known
        .iter()
        .filter(|s| s["id"].as_u64().is_some_and(|id| ids.contains(&id)))
        .filter_map(|s| s["duration"].as_i64())
        .collect();
    let duration: i64 = durations.iter().sum();
    let unique: HashSet<&u64> = ids.iter().collect();
    if duration <= 0
        || durations.len() != unique.len()
        || unique.len() != ids.len()
        || !masters_for(&journal, branch_id, &ids).contains(&staff_id)
    {
        return Err(AppError::BadRequest("invalid_booking"));
    }
    let worktime = state
        .cached_all(
            clinic,
            "worktime",
            query([("doc_id", staff_id.to_string()), ("limit", "100".into())]),
            MIN * 5,
        )
        .await?;
    let worktime: Vec<(i64, i64, i64)> = rows(&worktime)
        .filter(|w| w["branch_id"].as_u64() == Some(branch_id) && w["doc_id"].as_u64() == Some(staff_id))
        .filter_map(|w| Some((w["day"].as_i64()?, w["time_from"].as_i64()?, w["time_to"].as_i64()?)))
        .collect();
    let today = today();
    let mut days = Vec::new();
    for day in (0..DAYS_AHEAD).map(|i| today + i * DAY) {
        let mut busy: Vec<(i64, i64)> = rows(&journal)
            .filter(|r| {
                r["master_id"].as_u64() == Some(staff_id)
                    && r["day"].as_i64() == Some(day)
                    && r["rec_status"].as_i64() != Some(0)
            })
            .filter_map(|r| Some((r["timefrom"].as_i64()?, r["timeto"].as_i64()?)))
            .collect();
        busy.extend(state.store.busy_requests(clinic, staff_id, day)?);
        busy.extend(with_travel(&elsewhere(state, clinic, staff_id, day).await));
        let earliest = if day == today { unix_now() - day } else { 0 };
        let free = free_slots(&shifts_for(&worktime, day, today), &busy, duration, earliest);
        if !free.is_empty() {
            days.push((day, free));
        }
    }
    let wanted = if date.is_empty() {
        days.first().map(|(day, _)| *day)
    } else {
        Some(almaty_midnight(date))
    };
    let free = days
        .iter()
        .find(|(day, _)| Some(*day) == wanted)
        .map(|(_, free)| free.clone())
        .unwrap_or_default();
    Ok(json!({
        "date": wanted.map(iso_day), "date_ts": wanted, "master_id": staff_id, "service_ids": ids, "min_duration": duration,
        "slots": free.iter().map(|(from, to)| json!({ "from": from, "to": to, "from_time": hm(*from), "to_time": hm(*to) })).collect::<Vec<_>>(),
        "available_dates": days.iter().map(|(day, _)| iso_day(*day)).collect::<Vec<_>>(),
    }))
}

pub const TRAVEL: i64 = 30 * 60;

pub struct Elsewhere {
    pub clinic: String,
    pub from: i64,
    pub to: i64,
}

pub async fn elsewhere(state: &AppState, clinic: &str, master_id: u64, day: i64) -> Vec<Elsewhere> {
    let links = state.store.linked_doctors(clinic, master_id).unwrap_or_else(|error| {
        tracing::warn!(%error, "doctor links unavailable");
        Vec::new()
    });
    let mut busy = Vec::new();
    for (other, person) in links {
        let mut times: Vec<(i64, i64)> = match journal(state, &other).await {
            Ok(records) => rows(&records)
                .filter(|r| {
                    r["master_id"].as_u64() == Some(person)
                        && r["day"].as_i64() == Some(day)
                        && r["rec_status"].as_i64() != Some(0)
                })
                .filter_map(|r| Some((r["timefrom"].as_i64()?, r["timeto"].as_i64()?)))
                .collect(),
            Err(_) => {
                tracing::warn!(clinic = other, "linked clinic journal unavailable");
                Vec::new()
            }
        };
        times.extend(state.store.busy_requests(&other, person, day).unwrap_or_default());
        busy.extend(times.into_iter().map(|(from, to)| Elsewhere {
            clinic: other.clone(),
            from,
            to,
        }));
    }
    busy.sort_by_key(|b| b.from);
    busy
}

fn with_travel(busy: &[Elsewhere]) -> Vec<(i64, i64)> {
    busy.iter().map(|b| (b.from - TRAVEL, b.to + TRAVEL)).collect()
}

pub fn other_branch_times(journal: &Value, branch_id: u64, master_id: u64, day: i64) -> Vec<(i64, i64)> {
    rows(journal)
        .filter(|r| {
            r["master_id"].as_u64() == Some(master_id)
                && r["day"].as_i64() == Some(day)
                && r["rec_status"].as_i64() != Some(0)
                && r["branch_id"].as_u64().is_some_and(|b| b != branch_id)
        })
        .filter_map(|r| Some((r["timefrom"].as_i64()? - TRAVEL, r["timeto"].as_i64()? + TRAVEL)))
        .collect()
}

async fn busy_around(state: &AppState, clinic: &str, branch_id: u64, master_id: u64, day: i64) -> Vec<(i64, i64)> {
    let mut busy = with_travel(&elsewhere(state, clinic, master_id, day).await);
    match journal(state, clinic).await {
        Ok(records) => busy.extend(other_branch_times(&records, branch_id, master_id, day)),
        Err(_) => tracing::warn!(clinic, "journal unavailable for branch check"),
    }
    busy
}

fn clashes(busy: &[(i64, i64)], from: i64, to: i64) -> bool {
    busy.iter().any(|(start, end)| from < *end && to > *start)
}

pub async fn drop_elsewhere(state: &AppState, clinic: &str, branch_id: u64, master_id: u64, availability: &mut Value) {
    let Some(day) = availability["date_ts"].as_i64() else {
        return;
    };
    let busy = busy_around(state, clinic, branch_id, master_id, day).await;
    if busy.is_empty() {
        return;
    }
    let slots: Vec<Value> = rows(&availability["slots"])
        .filter(|s| match (s["from"].as_i64(), s["to"].as_i64()) {
            (Some(from), Some(to)) => !clashes(&busy, from, to),
            _ => true,
        })
        .cloned()
        .collect();
    availability["slots"] = json!(slots);
}

pub async fn ensure_free_elsewhere(state: &AppState, b: &Booking<'_>) -> AppResult<()> {
    let day = almaty_midnight(b.day);
    let busy = busy_around(state, b.clinic, b.branch_id, b.master_id, day).await;
    if busy.is_empty() {
        return Ok(());
    }
    let ids = parse_ids(b.service_ids);
    let duration: i64 = services(state, b.clinic, b.branch_id)
        .await?
        .iter()
        .filter(|s| s["id"].as_u64().is_some_and(|id| ids.contains(&id)))
        .filter_map(|s| s["duration"].as_i64())
        .sum();
    let minutes = |range: std::ops::Range<usize>| b.time_from.get(range).and_then(|v| v.parse::<i64>().ok());
    let from = minutes(0..2).unwrap_or(0) * 3600 + minutes(3..5).unwrap_or(0) * 60;
    if clashes(&busy, from, from + duration.max(15 * 60)) {
        return Err(AppError::Conflict("doctor_elsewhere"));
    }
    Ok(())
}

pub struct Booking<'a> {
    pub clinic: &'a str,
    pub branch_id: u64,
    pub master_id: u64,
    pub service_ids: &'a str,
    pub day: &'a str,
    pub time_from: &'a str,
}

pub struct CheckedBooking {
    details: Value,
    day: i64,
    from: i64,
    to: i64,
    cost: f64,
}

pub async fn check(state: &AppState, b: &Booking<'_>) -> AppResult<CheckedBooking> {
    let available = slots(state, b.clinic, b.branch_id, b.service_ids, b.master_id, b.day).await?;
    let slot = rows(&available["slots"])
        .find(|s| s["from_time"] == b.time_from)
        .ok_or(AppError::Conflict("slot_taken"))?;
    let ids = parse_ids(b.service_ids);
    let known = services(state, b.clinic, b.branch_id).await?;
    let mut cost = 0.0;
    let details: Vec<Value> = known
        .iter()
        .filter(|s| s["id"].as_u64().is_some_and(|id| ids.contains(&id)))
        .enumerate()
        .map(|(i, s)| {
            let price = number(&s["cost"]);
            cost += price;
            json!({ "detail_id": i + 1, "service_id": s["id"], "cost": price, "serv_cost": price, "duration": s["duration"], "detail_status": 1 })
        })
        .collect();
    Ok(CheckedBooking {
        details: json!(details),
        day: almaty_midnight(b.day),
        from: slot["from"].as_i64().unwrap_or(0),
        to: slot["to"].as_i64().unwrap_or(0),
        cost,
    })
}

pub fn save(
    state: &AppState,
    b: &Booking<'_>,
    checked: &CheckedBooking,
    patient_id: u64,
    is_new: bool,
) -> AppResult<Value> {
    let id = state
        .store
        .insert_request(NewRequest {
            clinic: b.clinic,
            patient_id,
            branch_id: b.branch_id,
            master_id: b.master_id,
            day: checked.day,
            timefrom: checked.from,
            timeto: checked.to,
            details: &checked.details.to_string(),
        })?
        .ok_or(AppError::Conflict("slot_taken"))?;
    Ok(json!({
        "id": id, "day": b.day, "time_from": hm(checked.from), "time_to": hm(checked.to), "master_id": b.master_id, "patient_id": patient_id,
        "is_new_patient": is_new, "total_cost": checked.cost, "duration": checked.to - checked.from, "request": true,
    }))
}

pub fn reschedule(state: &AppState, b: &Booking<'_>, checked: &CheckedBooking, id: u64) -> AppResult<Value> {
    if !state
        .store
        .move_request(b.clinic, id, checked.day, checked.from, checked.to)?
    {
        return Err(AppError::Conflict("slot_taken"));
    }
    Ok(
        json!({ "id": id, "day": b.day, "time_from": hm(checked.from), "time_to": hm(checked.to), "master_id": b.master_id, "request": true }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_doctor_in_another_branch_blocks_time_with_travel() {
        let journal = json!([
            { "master_id": 437, "day": 100, "branch_id": 2, "rec_status": 1, "timefrom": 36000, "timeto": 37800 },
            { "master_id": 437, "day": 100, "branch_id": 19, "rec_status": 1, "timefrom": 50000, "timeto": 51800 },
            { "master_id": 437, "day": 100, "branch_id": 2, "rec_status": 0, "timefrom": 60000, "timeto": 61800 },
            { "master_id": 439, "day": 100, "branch_id": 2, "rec_status": 1, "timefrom": 36000, "timeto": 37800 },
            { "master_id": 437, "day": 200, "branch_id": 2, "rec_status": 1, "timefrom": 36000, "timeto": 37800 },
        ]);
        assert_eq!(
            other_branch_times(&journal, 19, 437, 100),
            vec![(36000 - TRAVEL, 37800 + TRAVEL)]
        );
        assert!(other_branch_times(&journal, 2, 437, 100) == vec![(50000 - TRAVEL, 51800 + TRAVEL)]);
    }

    #[test]
    fn splits_windows_into_visits() {
        let mut data = json!({
            "date_ts": 0, "min_duration": 1800,
            "slots": [{ "from": 32400, "to": 39600 }, { "from": 50400, "to": 52200 }],
        });
        split_windows(&mut data);
        let times: Vec<&str> = rows(&data["slots"]).filter_map(|s| s["from_time"].as_str()).collect();
        assert_eq!(times, ["09:00", "09:30", "10:00", "10:30", "14:00"]);

        let mut empty = json!({ "min_duration": null, "slots": [] });
        split_windows(&mut empty);
        assert_eq!(empty["slots"], json!([]));
    }

    #[test]
    fn converts_days_both_ways() {
        assert_eq!(almaty_midnight("2026-12-10"), 1796842800);
        assert_eq!(almaty_midnight("1970-01-02"), 86400 - 5 * 3600);
        for date in ["2026-12-10", "2028-02-29", "2027-01-01"] {
            assert_eq!(iso_day(almaty_midnight(date)), date);
        }
        assert!(is_sunday(almaty_midnight("2026-12-13")) && !is_sunday(almaty_midnight("2026-12-14")));
    }

    #[test]
    fn free_slots_respect_shifts_visits_and_current_time() {
        let shifts = [(32400, 39600)];
        assert_eq!(free_slots(&shifts, &[], 1800, 0).len(), 4);
        assert_eq!(
            free_slots(&shifts, &[(33300, 34200)], 1800, 0),
            vec![(34200, 36000), (36000, 37800), (37800, 39600)]
        );
        assert_eq!(free_slots(&shifts, &[], 3600, 35000), vec![(36000, 39600)]);
    }

    #[test]
    fn last_known_shift_is_used_only_without_future_worktime() {
        let today = almaty_midnight("2026-12-10");
        let past = [(today, 32400, 46800)];
        assert_eq!(shifts_for(&past, today + DAY, today), vec![(32400, 46800)]);
        assert!(shifts_for(&past, almaty_midnight("2026-12-13"), today).is_empty());
        let planned = [(today, 32400, 46800), (today + 2 * DAY, 32400, 46800)];
        assert!(shifts_for(&planned, today + DAY, today).is_empty());
    }
}
