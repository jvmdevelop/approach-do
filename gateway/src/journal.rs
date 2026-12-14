use std::{
    collections::{BTreeMap, HashMap},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use serde_json::Value;

use crate::{
    auth::unix_now,
    error::AppResult,
    mydoc,
    requests::{ALMATY_OFFSET, DAY, iso_day, today},
    state::{AppState, query},
};

const FRESH: Duration = Duration::from_secs(60);
const REBUILD: Duration = Duration::from_secs(30 * 60);
const OVERLAP: i64 = 120;
const HISTORY: i64 = 365 * DAY;

#[derive(Default)]
pub struct Journals {
    clinics: Mutex<HashMap<String, Arc<Journal>>>,
}

#[derive(Default)]
struct Journal {
    view: Mutex<View>,
    records: tokio::sync::Mutex<Records>,
}

#[derive(Default)]
struct View {
    loaded: Option<(Instant, Arc<Value>)>,
    epoch: u64,
    synced_epoch: u64,
    refreshing: bool,
}

#[derive(Default)]
struct Records {
    by_id: BTreeMap<u64, Value>,
    since: Option<i64>,
    rebuilt: Option<Instant>,
}

#[derive(Clone, Copy, PartialEq)]
enum Need {
    Nothing,
    Background,
    Now,
}

impl View {
    fn need(&self) -> Need {
        match &self.loaded {
            None => Need::Now,
            Some(_) if self.synced_epoch != self.epoch => Need::Now,
            Some((at, _)) if at.elapsed() >= FRESH => Need::Background,
            Some(_) => Need::Nothing,
        }
    }

    fn rows(&self) -> Option<Arc<Value>> {
        self.loaded.as_ref().map(|(_, rows)| Arc::clone(rows))
    }
}

impl Journals {
    pub async fn get(&self, state: &AppState, clinic: &str) -> AppResult<Arc<Value>> {
        let journal = self.entry(clinic);
        let (need, rows) = {
            let mut view = journal.view.lock().expect("journal lock");
            let need = match view.need() {
                Need::Background if view.refreshing => Need::Nothing,
                Need::Background => {
                    view.refreshing = true;
                    Need::Background
                }
                need => need,
            };
            (need, view.rows())
        };
        match (need, rows) {
            (Need::Nothing, Some(rows)) => Ok(rows),
            (Need::Background, Some(rows)) => {
                let state = state.clone();
                let clinic = clinic.to_owned();
                tokio::spawn(mydoc::in_background(async move {
                    if let Err(error) = sync(&state, &clinic, &journal, true).await {
                        tracing::warn!(clinic, ?error, "journal refresh failed");
                    }
                    journal.view.lock().expect("journal lock").refreshing = false;
                }));
                Ok(rows)
            }
            (_, rows) => match sync(state, clinic, &journal, false).await {
                Ok(fresh) => Ok(fresh),
                Err(error) => {
                    tracing::warn!(clinic, ?error, "journal sync failed");
                    rows.ok_or(error)
                }
            },
        }
    }

    pub fn touch(&self, clinic: &str) {
        if let Some(journal) = self.clinics.lock().expect("journals lock").get(clinic) {
            journal.view.lock().expect("journal lock").epoch += 1;
        }
    }

    fn entry(&self, clinic: &str) -> Arc<Journal> {
        Arc::clone(
            self.clinics
                .lock()
                .expect("journals lock")
                .entry(clinic.to_owned())
                .or_default(),
        )
    }
}

async fn sync(state: &AppState, clinic: &str, journal: &Journal, background: bool) -> AppResult<Arc<Value>> {
    let mut records = journal.records.lock().await;
    let epoch = {
        let view = journal.view.lock().expect("journal lock");
        if view.need() == Need::Nothing
            && let Some(rows) = view.rows()
        {
            return Ok(rows);
        }
        view.epoch
    };
    let started = unix_now();
    let rebuild = match records.since {
        None => true,
        Some(_) => background && records.rebuilt.is_none_or(|at| at.elapsed() >= REBUILD),
    };
    let client = state.client(clinic)?;
    if rebuild {
        let since = format!("{} 00:00:00", iso_day(today() - HISTORY));
        let rows = client
            .get_all(
                "journal",
                &query([
                    ("last_update_time", since),
                    ("rec_status", "1".into()),
                    ("limit", "100".into()),
                ]),
            )
            .await?;
        records.by_id = BTreeMap::new();
        merge(&mut records.by_id, rows);
        records.rebuilt = Some(Instant::now());
    } else {
        let since = local_time(records.since.unwrap_or(started) - OVERLAP);
        let rows = client
            .get_all(
                "journal",
                &query([("last_update_time", since), ("limit", "100".into())]),
            )
            .await?;
        merge(&mut records.by_id, rows);
    }
    records.since = Some(started);
    tracing::debug!(clinic, rebuild, rows = records.by_id.len(), "journal synced");
    let rows = Arc::new(Value::Array(records.by_id.values().cloned().collect()));
    let mut view = journal.view.lock().expect("journal lock");
    view.loaded = Some((Instant::now(), Arc::clone(&rows)));
    view.synced_epoch = epoch;
    Ok(rows)
}

fn merge(by_id: &mut BTreeMap<u64, Value>, rows: Value) {
    let Value::Array(rows) = rows else {
        return;
    };
    for row in rows {
        let Some(id) = row["id"].as_u64() else {
            continue;
        };
        if row["rec_status"].as_i64() == Some(1) {
            by_id.insert(id, row);
        } else {
            by_id.remove(&id);
        }
    }
}

fn local_time(ts: i64) -> String {
    let seconds = (ts + ALMATY_OFFSET).rem_euclid(DAY);
    format!(
        "{} {:02}:{:02}:{:02}",
        iso_day(ts),
        seconds / 3600,
        seconds % 3600 / 60,
        seconds % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn delta_adds_updates_and_drops_cancelled() {
        let mut by_id = BTreeMap::new();
        merge(
            &mut by_id,
            json!([{ "id": 1, "rec_status": 1, "day": 10 }, { "id": 2, "rec_status": 1, "day": 10 }]),
        );
        merge(
            &mut by_id,
            json!([{ "id": 1, "rec_status": 1, "day": 11 }, { "id": 2, "rec_status": 0 }, { "id": 3, "rec_status": 1 }]),
        );
        assert_eq!(by_id.keys().copied().collect::<Vec<_>>(), [1, 3]);
        assert_eq!(by_id[&1]["day"], 11);
    }

    #[test]
    fn local_time_is_almaty() {
        assert_eq!(local_time(1_797_256_218), "2026-12-14 18:50:18");
    }
}
