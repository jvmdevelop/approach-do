use std::collections::HashSet;

use rusqlite::{OptionalExtension, Row, params};

use super::Store;

#[derive(Debug, Clone)]
pub struct Opening {
    pub id: u64,
    pub freed_by: u64,
    pub branch_id: u64,
    pub master_id: u64,
    pub day: i64,
    pub timefrom: i64,
    pub timeto: i64,
}

pub struct NewOpening<'a> {
    pub clinic: &'a str,
    pub freed_by: u64,
    pub branch_id: u64,
    pub master_id: u64,
    pub day: i64,
    pub timefrom: i64,
    pub timeto: i64,
}

pub(super) const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS waitlist (
  clinic TEXT NOT NULL,
  record_id INTEGER NOT NULL,
  patient_id INTEGER NOT NULL,
  PRIMARY KEY (clinic, record_id)
);
CREATE TABLE IF NOT EXISTS openings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clinic TEXT NOT NULL,
  freed_by INTEGER NOT NULL,
  branch_id INTEGER NOT NULL,
  master_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  timefrom INTEGER NOT NULL,
  timeto INTEGER NOT NULL,
  taken INTEGER NOT NULL DEFAULT 0
);
";

const OPENING_COLUMNS: &str = "id, freed_by, branch_id, master_id, day, timefrom, timeto";

fn row_to_opening(row: &Row<'_>) -> rusqlite::Result<Opening> {
    let id = |index| row.get::<_, i64>(index).map(|value| value as u64);
    Ok(Opening {
        id: id(0)?,
        freed_by: id(1)?,
        branch_id: id(2)?,
        master_id: id(3)?,
        day: row.get(4)?,
        timefrom: row.get(5)?,
        timeto: row.get(6)?,
    })
}

impl Store {
    pub fn wait_for_earlier(&self, clinic: &str, record_id: u64, patient_id: u64) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "INSERT OR REPLACE INTO waitlist (clinic, record_id, patient_id) VALUES (?1, ?2, ?3)",
            params![clinic, record_id as i64, patient_id as i64],
        )?;
        Ok(())
    }

    pub fn stop_waiting(&self, clinic: &str, record_id: u64, patient_id: u64) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "DELETE FROM waitlist WHERE clinic = ?1 AND record_id = ?2 AND patient_id = ?3",
            params![clinic, record_id as i64, patient_id as i64],
        )?;
        Ok(())
    }

    pub fn waiting(&self, clinic: &str, patient_id: u64) -> rusqlite::Result<HashSet<u64>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare("SELECT record_id FROM waitlist WHERE clinic = ?1 AND patient_id = ?2")?;
        let rows = statement.query_map(params![clinic, patient_id as i64], |row| {
            row.get::<_, i64>(0).map(|id| id as u64)
        })?;
        rows.collect()
    }

    pub fn add_opening(&self, o: NewOpening<'_>) -> rusqlite::Result<()> {
        self.close_opening(o.clinic, o.master_id, o.day, o.timefrom)?;
        let db = self.db.lock().expect("db lock");
        db.execute(
            "INSERT INTO openings (clinic, freed_by, branch_id, master_id, day, timefrom, timeto) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![o.clinic, o.freed_by as i64, o.branch_id as i64, o.master_id as i64, o.day, o.timefrom, o.timeto],
        )?;
        Ok(())
    }

    pub fn close_opening(&self, clinic: &str, master_id: u64, day: i64, timefrom: i64) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "DELETE FROM openings WHERE clinic = ?1 AND master_id = ?2 AND day = ?3 AND timefrom = ?4",
            params![clinic, master_id as i64, day, timefrom],
        )?;
        Ok(())
    }

    pub fn openings(&self, clinic: &str, after: i64) -> rusqlite::Result<Vec<Opening>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(&format!(
            "SELECT {OPENING_COLUMNS} FROM openings WHERE clinic = ?1 AND taken = 0 AND day + timefrom > ?2 ORDER BY day, timefrom"
        ))?;
        let rows = statement.query_map(params![clinic, after], row_to_opening)?;
        rows.collect()
    }

    pub fn take_opening(&self, clinic: &str, id: u64) -> rusqlite::Result<bool> {
        self.set_taken(clinic, id, true)
    }

    pub fn release_opening(&self, clinic: &str, id: u64) -> rusqlite::Result<bool> {
        self.set_taken(clinic, id, false)
    }

    fn set_taken(&self, clinic: &str, id: u64, taken: bool) -> rusqlite::Result<bool> {
        let db = self.db.lock().expect("db lock");
        let changed = db
            .query_row(
                "UPDATE openings SET taken = ?3 WHERE clinic = ?1 AND id = ?2 AND taken <> ?3 RETURNING id",
                params![clinic, id as i64, taken],
                |row| row.get::<_, i64>(0),
            )
            .optional()?;
        Ok(changed.is_some())
    }
}
