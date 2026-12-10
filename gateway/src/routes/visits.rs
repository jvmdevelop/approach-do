use serde::Deserialize;
use serde_json::{Value, json};

use super::input::{is_date, is_id_list, is_time};
use crate::{error::AppResult, requests::Booking, state::AppState};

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
