use serde::Deserialize;
use serde_json::{Value, json};

use super::input::{is_date, is_id_list, is_time};
use crate::{
    error::AppResult,
    requests::{Booking, DAY, almaty_midnight, hm, iso_day},
    state::AppState,
    store::{NewOpening, Opening, User},
};

#[derive(Debug, Clone)]
pub(super) struct Visit {
    pub id: u64,
    pub branch_id: u64,
    pub master_id: u64,
    pub active: bool,
    day: i64,
    from: i64,
    to: i64,
    service_ids: String,
}

impl Visit {
    pub(super) fn parse(record: &Value) -> Option<Self> {
        let day = record["day"].as_i64()?;
        let seconds = |key: &str| {
            let value = record[key].as_i64()?;
            Some(if value < 2 * DAY { value } else { value - day })
        };
        let service_ids: Vec<String> = record["details"]
            .as_array()?
            .iter()
            .filter(|detail| detail["detail_status"].as_i64().is_none_or(|status| status == 1))
            .filter_map(|detail| detail["service_id"].as_u64())
            .map(|id| id.to_string())
            .collect();
        Some(Self {
            id: record["id"].as_u64()?,
            branch_id: record["branch_id"].as_u64()?,
            master_id: record["master_id"].as_u64()?,
            active: record["rec_status"].as_i64() == Some(1),
            day,
            from: seconds("timefrom")?,
            to: seconds("timeto")?,
            service_ids: service_ids.join(","),
        })
    }

    pub(super) fn starts(&self) -> i64 {
        self.day + self.from
    }

    pub(super) fn ends(&self) -> i64 {
        self.day + self.to
    }

    pub(super) fn duration(&self) -> i64 {
        self.to - self.from
    }

    pub(super) fn is_upcoming(&self, now: i64) -> bool {
        self.active && self.starts() > now
    }

    pub(super) fn opening<'a>(&self, clinic: &'a str, freed_by: u64) -> NewOpening<'a> {
        NewOpening {
            clinic,
            freed_by,
            branch_id: self.branch_id,
            master_id: self.master_id,
            day: self.day,
            timefrom: self.from,
            timeto: self.to,
        }
    }
}

#[derive(Deserialize)]
pub(super) struct VisitBody {
    pub branch_id: u64,
    master_id: u64,
    service_ids: String,
    day: String,
    time_from: String,
}

impl VisitBody {
    pub(super) fn is_valid(&self) -> bool {
        is_date(&self.day) && is_time(&self.time_from) && is_id_list(&self.service_ids)
    }

    pub(super) fn moved(visit: &Visit, opening: &Opening) -> Self {
        Self {
            branch_id: opening.branch_id,
            master_id: opening.master_id,
            service_ids: visit.service_ids.clone(),
            day: iso_day(opening.day),
            time_from: hm(opening.timefrom),
        }
    }

    pub(super) fn rescheduled(visit: &Visit, day: String, time_from: String) -> Self {
        Self {
            branch_id: visit.branch_id,
            master_id: visit.master_id,
            service_ids: visit.service_ids.clone(),
            day,
            time_from,
        }
    }

    fn seconds(&self) -> i64 {
        let number = |range: std::ops::Range<usize>| self.time_from[range].parse::<i64>().unwrap_or(0);
        number(0..2) * 3600 + number(3..5) * 60
    }

    pub(super) fn starts(&self) -> i64 {
        almaty_midnight(&self.day) + self.seconds()
    }

    pub(super) fn change(&self) -> Value {
        json!({ "day": self.day, "time_from": self.time_from, "master_id": self.master_id, "service_ids": self.service_ids })
    }

    pub(super) fn close_opening(&self, state: &AppState, clinic: &str) -> AppResult<()> {
        state
            .store
            .close_opening(clinic, self.master_id, almaty_midnight(&self.day), self.seconds())?;
        Ok(())
    }

    pub(super) fn booking<'a>(&'a self, clinic: &'a str) -> Booking<'a> {
        Booking {
            clinic,
            branch_id: self.branch_id,
            master_id: self.master_id,
            service_ids: &self.service_ids,
            day: &self.day,
            time_from: &self.time_from,
        }
    }

    pub(super) async fn payload(&self, state: &AppState, clinic: &str) -> AppResult<Value> {
        let (country_id, source) = state.appointment_defaults(clinic).await?;
        Ok(json!({
            "branch_id": self.branch_id, "master_id": self.master_id, "service_ids": self.service_ids,
            "day": self.day, "time_from": self.time_from, "country_id": country_id, "source": source,
        }))
    }
}

pub(super) fn mark_waiting(state: &AppState, user: &User, records: &mut Value) -> AppResult<()> {
    let waiting = state.store.waiting(&user.clinic, user.person_id)?;
    for record in records.as_array_mut().into_iter().flatten() {
        if record["id"].as_u64().is_some_and(|id| waiting.contains(&id)) {
            record["waiting"] = json!(true);
        }
    }
    Ok(())
}

pub(super) fn mark_confirmed(state: &AppState, clinic: &str, records: &mut Value) -> AppResult<()> {
    let confirmed = state.store.confirmations(clinic)?;
    for record in records.as_array_mut().into_iter().flatten() {
        if let (Some(id), Some(day), Some(from)) = (
            record["id"].as_u64(),
            record["day"].as_i64(),
            record["timefrom"].as_i64(),
        ) && confirmed.contains(&(id, day, from))
        {
            record["confirmed"] = json!(true);
        }
    }
    Ok(())
}
