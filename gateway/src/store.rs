mod chat;
mod waitlist;

pub use chat::{CLINIC_DESK, NewMessage, Side};
pub use waitlist::{NewOpening, Opening};

use std::{collections::HashSet, path::Path, sync::Mutex};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::{Value, json};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Patient,
    Doctor,
    Manager,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Patient => "patient",
            Self::Doctor => "doctor",
            Self::Manager => "manager",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "patient" => Some(Self::Patient),
            "doctor" => Some(Self::Doctor),
            "manager" => Some(Self::Manager),
            _ => None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct User {
    pub id: i64,
    pub clinic: String,
    pub role: Role,
    pub login: String,
    pub person_id: u64,
    pub name: String,
    pub branch_id: Option<u64>,
    pub password_hash: String,
}

pub struct NewUser<'a> {
    pub clinic: &'a str,
    pub role: Role,
    pub login: &'a str,
    pub person_id: u64,
    pub name: &'a str,
    pub branch_id: Option<u64>,
    pub password_hash: &'a str,
}

pub const LOCAL_ID_BASE: u64 = 9_000_000_000;

pub fn is_local(id: u64) -> bool {
    id > LOCAL_ID_BASE
}

pub struct NewRequest<'a> {
    pub clinic: &'a str,
    pub patient_id: u64,
    pub branch_id: u64,
    pub master_id: u64,
    pub day: i64,
    pub timefrom: i64,
    pub timeto: i64,
    pub details: &'a str,
}

pub struct NewPatient<'a> {
    pub clinic: &'a str,
    pub branch_id: u64,
    pub fio: &'a str,
    pub dob: &'a str,
    pub sex: u8,
    pub phone: &'a str,
    pub iin: &'a str,
}

pub struct Store {
    db: Mutex<Connection>,
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  clinic TEXT NOT NULL,
  role TEXT NOT NULL,
  login TEXT NOT NULL,
  person_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  branch_id INTEGER,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (clinic, role, login)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clinic TEXT NOT NULL,
  patient_id INTEGER NOT NULL,
  branch_id INTEGER NOT NULL,
  master_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  timefrom INTEGER NOT NULL,
  timeto INTEGER NOT NULL,
  details TEXT NOT NULL,
  rec_status INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS requests_master ON requests(clinic, master_id, day);
CREATE INDEX IF NOT EXISTS requests_patient ON requests(clinic, patient_id);
CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clinic TEXT NOT NULL,
  branch_id INTEGER NOT NULL,
  fio TEXT NOT NULL,
  dob TEXT NOT NULL,
  sex INTEGER NOT NULL,
  phone TEXT NOT NULL,
  iin TEXT NOT NULL,
  UNIQUE (clinic, iin)
);
CREATE TABLE IF NOT EXISTS protocols (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clinic TEXT NOT NULL,
  patient_id INTEGER NOT NULL,
  doctor_id INTEGER NOT NULL,
  sections TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS protocols_patient ON protocols(clinic, patient_id);
CREATE TABLE IF NOT EXISTS sent_protocols (
  protocol_id INTEGER PRIMARY KEY,
  mis_id INTEGER NOT NULL,
  sections TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS confirmations (
  clinic TEXT NOT NULL,
  record_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  timefrom INTEGER NOT NULL,
  PRIMARY KEY (clinic, record_id)
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL DEFAULT (unixepoch()),
  clinic TEXT NOT NULL,
  patient_id INTEGER NOT NULL,
  actor_id INTEGER NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_patient ON audit_log(clinic, patient_id, at);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TABLE IF NOT EXISTS doctor_links (
  clinic TEXT NOT NULL,
  person_id INTEGER NOT NULL,
  person TEXT NOT NULL,
  PRIMARY KEY (clinic, person_id)
);
";

const AUDIT_REPEAT: i64 = 600;

fn row_to_user(row: &rusqlite::Row<'_>) -> rusqlite::Result<User> {
    let role: String = row.get(2)?;
    Ok(User {
        id: row.get(0)?,
        clinic: row.get(1)?,
        role: Role::parse(&role).unwrap_or(Role::Patient),
        login: row.get(3)?,
        person_id: row.get::<_, i64>(4)? as u64,
        name: row.get(5)?,
        branch_id: row.get::<_, Option<i64>>(6)?.map(|value| value as u64),
        password_hash: row.get(7)?,
    })
}

const USER_COLUMNS: &str = "id, clinic, role, login, person_id, name, branch_id, password_hash";

fn row_to_request(row: &rusqlite::Row<'_>) -> rusqlite::Result<Value> {
    let details: String = row.get(7)?;
    Ok(json!({
        "id": LOCAL_ID_BASE + row.get::<_, i64>(0)? as u64, "patient_id": row.get::<_, i64>(1)?, "branch_id": row.get::<_, i64>(2)?,
        "master_id": row.get::<_, i64>(3)?, "day": row.get::<_, i64>(4)?, "timefrom": row.get::<_, i64>(5)?, "timeto": row.get::<_, i64>(6)?,
        "details": serde_json::from_str::<Value>(&details).unwrap_or_else(|_| json!([])), "rec_status": row.get::<_, i64>(8)?,
        "status": 1, "comment": null, "request": true,
    }))
}

#[derive(Serialize, serde::Deserialize)]
pub struct Section {
    pub name: String,
    pub text: String,
}

fn row_to_protocol(row: &rusqlite::Row<'_>) -> rusqlite::Result<Value> {
    let sections: String = row.get(3)?;
    let sections: Vec<Section> = serde_json::from_str(&sections).unwrap_or_default();
    let details: Vec<Value> = sections
        .iter()
        .enumerate()
        .map(|(i, s)| json!({ "detail_id": i + 1, "group_num": i + 1, "group_name": s.name, "data": s.text }))
        .collect();
    Ok(json!({
        "id": LOCAL_ID_BASE + row.get::<_, i64>(0)? as u64, "patient_id": row.get::<_, i64>(1)?, "user_id": row.get::<_, i64>(2)?,
        "create_date": row.get::<_, i64>(4)?, "status": 1, "branch_id": 0, "local": true, "details": details,
        "mis_id": row.get::<_, Option<i64>>(5)?, "sent": row.get::<_, bool>(6)?,
    }))
}

const PROTOCOL_COLUMNS: &str = "id, patient_id, doctor_id, sections, created_at, \
    (SELECT mis_id FROM sent_protocols s WHERE s.protocol_id = protocols.id), \
    EXISTS (SELECT 1 FROM sent_protocols s WHERE s.protocol_id = protocols.id AND s.sections = protocols.sections)";
const UNSENT_BATCH: i64 = 10;

pub struct Protocol {
    pub id: u64,
    pub clinic: String,
    pub patient_id: u64,
    pub doctor_id: u64,
    pub sections: Vec<Section>,
    pub created_at: i64,
    pub mis_id: Option<u64>,
}

const REQUEST_COLUMNS: &str = "id, patient_id, branch_id, master_id, day, timefrom, timeto, details, rec_status";

impl Store {
    pub fn confirm_visit(&self, clinic: &str, record_id: u64, day: i64, timefrom: i64) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "INSERT OR REPLACE INTO confirmations (clinic, record_id, day, timefrom) VALUES (?1, ?2, ?3, ?4)",
            params![clinic, record_id as i64, day, timefrom],
        )?;
        Ok(())
    }

    pub fn confirmations(&self, clinic: &str) -> rusqlite::Result<HashSet<(u64, i64, i64)>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare("SELECT record_id, day, timefrom FROM confirmations WHERE clinic = ?1")?;
        let rows = statement.query_map(params![clinic], |row| {
            Ok((row.get::<_, i64>(0)? as u64, row.get(1)?, row.get(2)?))
        })?;
        rows.collect()
    }

    pub fn audit(&self, clinic: &str, patient_id: u64, actor: &User, action: &str) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "INSERT INTO audit_log (clinic, patient_id, actor_id, actor_name, action)
             SELECT ?1, ?2, ?3, ?4, ?5
             WHERE NOT EXISTS (
               SELECT 1 FROM audit_log WHERE clinic = ?1 AND patient_id = ?2 AND actor_id = ?3 AND action = ?5
               AND at > unixepoch() - ?6
             )",
            params![
                clinic,
                patient_id as i64,
                actor.person_id as i64,
                actor.name,
                action,
                AUDIT_REPEAT
            ],
        )?;
        Ok(())
    }

    pub fn clinic_audit(&self, clinic: &str, limit: u32) -> rusqlite::Result<Vec<Value>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(
            "SELECT at, actor_id, actor_name, action, patient_id FROM audit_log
             WHERE clinic = ?1 ORDER BY at DESC, id DESC LIMIT ?2",
        )?;
        statement
            .query_map(params![clinic, limit], |row| {
                Ok(json!({
                    "at": row.get::<_, i64>(0)?,
                    "actor_id": row.get::<_, i64>(1)?,
                    "actor_name": row.get::<_, String>(2)?,
                    "action": row.get::<_, String>(3)?,
                    "patient_id": row.get::<_, i64>(4)?,
                }))
            })?
            .collect()
    }

    pub fn app_stats(&self, clinic: &str, since: i64) -> rusqlite::Result<Value> {
        let db = self.db.lock().expect("db lock");
        let count = |sql: &str| db.query_row(sql, params![clinic, since], |row| row.get::<_, i64>(0));
        Ok(json!({
            "confirmed": count("SELECT COUNT(*) FROM confirmations WHERE clinic = ?1 AND day >= ?2")?,
            "refilled": count("SELECT COUNT(*) FROM openings WHERE clinic = ?1 AND taken = 1 AND day >= ?2")?,
            "waiting": count("SELECT COUNT(*) FROM waitlist WHERE clinic = ?1 AND ?2 >= 0")?,
            "protocols": count("SELECT COUNT(*) FROM protocols WHERE clinic = ?1 AND created_at >= ?2")?,
            "sent": count("SELECT COUNT(*) FROM sent_protocols s JOIN protocols p ON p.id = s.protocol_id WHERE p.clinic = ?1 AND p.created_at >= ?2")?,
            "accounts": count("SELECT COUNT(*) FROM users WHERE clinic = ?1 AND role = 'patient' AND created_at >= ?2")?,
            "requests": count("SELECT COUNT(*) FROM requests WHERE clinic = ?1 AND created_at >= ?2")?,
        }))
    }

    pub fn patient_audit(&self, clinic: &str, patient_id: u64) -> rusqlite::Result<Vec<Value>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(
            "SELECT at, actor_id, actor_name, action FROM audit_log
             WHERE clinic = ?1 AND patient_id = ?2 ORDER BY at DESC, id DESC LIMIT 50",
        )?;
        statement
            .query_map(params![clinic, patient_id as i64], |row| {
                Ok(json!({
                    "at": row.get::<_, i64>(0)?,
                    "actor_id": row.get::<_, i64>(1)?,
                    "actor_name": row.get::<_, String>(2)?,
                    "action": row.get::<_, String>(3)?,
                }))
            })?
            .collect()
    }

    pub fn insert_protocol(
        &self,
        clinic: &str,
        patient_id: u64,
        doctor_id: u64,
        sections: &[Section],
    ) -> rusqlite::Result<Value> {
        let db = self.db.lock().expect("db lock");
        db.query_row(
            &format!("INSERT INTO protocols (clinic, patient_id, doctor_id, sections) VALUES (?1, ?2, ?3, ?4) RETURNING {PROTOCOL_COLUMNS}"),
            params![clinic, patient_id as i64, doctor_id as i64, json!(sections).to_string()],
            row_to_protocol,
        )
    }

    pub fn update_protocol(
        &self,
        clinic: &str,
        id: u64,
        doctor_id: u64,
        sections: &[Section],
    ) -> rusqlite::Result<Option<Value>> {
        let db = self.db.lock().expect("db lock");
        db.query_row(
            &format!("UPDATE protocols SET sections = ?4, updated_at = unixepoch() WHERE clinic = ?1 AND id = ?2 AND doctor_id = ?3 RETURNING {PROTOCOL_COLUMNS}"),
            params![clinic, id.saturating_sub(LOCAL_ID_BASE) as i64, doctor_id as i64, json!(sections).to_string()],
            row_to_protocol,
        )
        .optional()
    }

    pub fn protocols(&self, clinic: &str, patient_id: u64) -> rusqlite::Result<Vec<Value>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(&format!(
            "SELECT {PROTOCOL_COLUMNS} FROM protocols WHERE clinic = ?1 AND patient_id = ?2"
        ))?;
        let rows = statement.query_map(params![clinic, patient_id as i64], row_to_protocol)?;
        rows.collect()
    }

    pub fn unsent_protocols(&self, clinic: &str) -> rusqlite::Result<Vec<Protocol>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(
            "SELECT p.id, p.clinic, p.patient_id, p.doctor_id, p.sections, p.created_at, s.mis_id \
             FROM protocols p LEFT JOIN sent_protocols s ON s.protocol_id = p.id \
             WHERE p.clinic = ?1 AND p.patient_id <= ?2 AND (s.sections IS NULL OR s.sections <> p.sections) \
             ORDER BY RANDOM() LIMIT ?3",
        )?;
        let rows = statement.query_map(params![clinic, LOCAL_ID_BASE as i64, UNSENT_BATCH], |row| {
            let sections: String = row.get(4)?;
            Ok(Protocol {
                id: row.get::<_, i64>(0)? as u64,
                clinic: row.get(1)?,
                patient_id: row.get::<_, i64>(2)? as u64,
                doctor_id: row.get::<_, i64>(3)? as u64,
                sections: serde_json::from_str(&sections).unwrap_or_default(),
                created_at: row.get(5)?,
                mis_id: row.get::<_, Option<i64>>(6)?.map(|id| id as u64),
            })
        })?;
        rows.collect()
    }

    pub fn mark_protocol_sent(&self, protocol: &Protocol, mis_id: u64) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "INSERT OR REPLACE INTO sent_protocols (protocol_id, mis_id, sections) VALUES (?1, ?2, ?3)",
            params![protocol.id as i64, mis_id as i64, json!(protocol.sections).to_string()],
        )?;
        Ok(())
    }

    pub fn insert_request(&self, r: NewRequest<'_>) -> rusqlite::Result<Option<u64>> {
        let db = self.db.lock().expect("db lock");
        let taken: bool = db.query_row(
            "SELECT EXISTS (SELECT 1 FROM requests WHERE clinic = ?1 AND master_id = ?2 AND day = ?3 AND rec_status = 1 AND timefrom < ?5 AND timeto > ?4)",
            params![r.clinic, r.master_id as i64, r.day, r.timefrom, r.timeto],
            |row| row.get(0),
        )?;
        if taken {
            return Ok(None);
        }
        db.execute(
            "INSERT INTO requests (clinic, patient_id, branch_id, master_id, day, timefrom, timeto, details) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![r.clinic, r.patient_id as i64, r.branch_id as i64, r.master_id as i64, r.day, r.timefrom, r.timeto, r.details],
        )?;
        Ok(Some(LOCAL_ID_BASE + db.last_insert_rowid() as u64))
    }

    pub fn busy_requests(&self, clinic: &str, master_id: u64, day: i64) -> rusqlite::Result<Vec<(i64, i64)>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare("SELECT timefrom, timeto FROM requests WHERE clinic = ?1 AND master_id = ?2 AND day = ?3 AND rec_status = 1")?;
        let rows = statement.query_map(params![clinic, master_id as i64, day], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?;
        rows.collect()
    }

    pub fn link_doctor(&self, person: &str, clinic: &str, person_id: u64) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "INSERT INTO doctor_links (clinic, person_id, person) VALUES (?1, ?2, ?3) ON CONFLICT (clinic, person_id) DO UPDATE SET person = excluded.person",
            params![clinic, person_id as i64, person],
        )?;
        Ok(())
    }

    pub fn linked_doctors(&self, clinic: &str, person_id: u64) -> rusqlite::Result<Vec<(String, u64)>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(
            "SELECT other.clinic, other.person_id FROM doctor_links me JOIN doctor_links other ON other.person = me.person AND other.clinic <> me.clinic WHERE me.clinic = ?1 AND me.person_id = ?2 ORDER BY other.clinic",
        )?;
        let rows = statement.query_map(params![clinic, person_id as i64], |row| {
            Ok((row.get(0)?, row.get::<_, i64>(1)? as u64))
        })?;
        rows.collect()
    }

    pub fn patient_requests(&self, clinic: &str, patient_id: u64) -> rusqlite::Result<Vec<Value>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(&format!(
            "SELECT {REQUEST_COLUMNS} FROM requests WHERE clinic = ?1 AND patient_id = ?2"
        ))?;
        let rows = statement.query_map(params![clinic, patient_id as i64], row_to_request)?;
        rows.collect()
    }

    pub fn clinic_requests(&self, clinic: &str, from: i64, to: i64) -> rusqlite::Result<Vec<Value>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(&format!(
            "SELECT {REQUEST_COLUMNS} FROM requests WHERE clinic = ?1 AND day >= ?2 AND day < ?3"
        ))?;
        let rows = statement.query_map(params![clinic, from, to], row_to_request)?;
        rows.collect()
    }

    pub fn doctor_requests(&self, clinic: &str, master_id: u64, day: i64) -> rusqlite::Result<Vec<Value>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(&format!("SELECT {REQUEST_COLUMNS} FROM requests WHERE clinic = ?1 AND master_id = ?2 AND day = ?3 AND rec_status = 1"))?;
        let rows = statement.query_map(params![clinic, master_id as i64, day], row_to_request)?;
        rows.collect()
    }

    pub fn request_patients(&self, clinic: &str, master_id: u64) -> rusqlite::Result<Vec<(u64, i64)>> {
        let db = self.db.lock().expect("db lock");
        let mut statement =
            db.prepare("SELECT patient_id, MAX(day) FROM requests WHERE clinic = ?1 AND master_id = ?2 AND rec_status = 1 GROUP BY patient_id")?;
        let rows = statement.query_map(params![clinic, master_id as i64], |row| {
            Ok((row.get::<_, i64>(0)? as u64, row.get(1)?))
        })?;
        rows.collect()
    }

    pub fn has_request(&self, clinic: &str, patient_id: u64, master_id: u64) -> rusqlite::Result<bool> {
        let db = self.db.lock().expect("db lock");
        db.query_row(
            "SELECT EXISTS (SELECT 1 FROM requests WHERE clinic = ?1 AND patient_id = ?2 AND master_id = ?3 AND rec_status = 1)",
            params![clinic, patient_id as i64, master_id as i64],
            |row| row.get(0),
        )
    }

    pub fn cancel_request(&self, clinic: &str, patient_id: u64, id: u64) -> rusqlite::Result<bool> {
        let db = self.db.lock().expect("db lock");
        let changed = db.execute(
            "UPDATE requests SET rec_status = 0 WHERE clinic = ?1 AND patient_id = ?2 AND id = ?3",
            params![clinic, patient_id as i64, id.saturating_sub(LOCAL_ID_BASE) as i64],
        )?;
        Ok(changed > 0)
    }

    pub fn move_request(&self, clinic: &str, id: u64, day: i64, timefrom: i64, timeto: i64) -> rusqlite::Result<bool> {
        let db = self.db.lock().expect("db lock");
        let changed = db.execute(
            "UPDATE requests SET day = ?3, timefrom = ?4, timeto = ?5 WHERE clinic = ?1 AND id = ?2 AND rec_status = 1
             AND NOT EXISTS (SELECT 1 FROM requests other WHERE other.clinic = ?1 AND other.id <> ?2 AND other.master_id = requests.master_id
                             AND other.day = ?3 AND other.rec_status = 1 AND other.timefrom < ?5 AND other.timeto > ?4)",
            params![clinic, id.saturating_sub(LOCAL_ID_BASE) as i64, day, timefrom, timeto],
        )?;
        Ok(changed > 0)
    }

    pub fn insert_patient(&self, p: NewPatient<'_>) -> rusqlite::Result<Option<u64>> {
        let db = self.db.lock().expect("db lock");
        let changed = db.execute(
            "INSERT OR IGNORE INTO patients (clinic, branch_id, fio, dob, sex, phone, iin) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![p.clinic, p.branch_id as i64, p.fio, p.dob, p.sex, p.phone, p.iin],
        )?;
        Ok((changed > 0).then(|| LOCAL_ID_BASE + db.last_insert_rowid() as u64))
    }

    pub fn delete_patient(&self, id: u64) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "DELETE FROM patients WHERE id = ?1",
            params![id.saturating_sub(LOCAL_ID_BASE) as i64],
        )?;
        Ok(())
    }

    pub fn patient(&self, clinic: &str, id: u64) -> rusqlite::Result<Option<Value>> {
        let db = self.db.lock().expect("db lock");
        db.query_row(
            "SELECT branch_id, fio, dob, sex, phone, iin FROM patients WHERE clinic = ?1 AND id = ?2",
            params![clinic, id.saturating_sub(LOCAL_ID_BASE) as i64],
            |row| {
                Ok(json!({
                    "id": id, "branch_id": row.get::<_, i64>(0)?, "fio": row.get::<_, String>(1)?, "dob": row.get::<_, String>(2)?,
                    "sex": row.get::<_, i64>(3)?, "phone": row.get::<_, String>(4)?, "iin": row.get::<_, String>(5)?, "online_access": 1,
                }))
            },
        )
        .optional()
    }

    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        Self::init(Connection::open(path)?)
    }

    pub fn in_memory() -> rusqlite::Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(connection: Connection) -> rusqlite::Result<Self> {
        connection.pragma_update(None, "foreign_keys", "ON")?;
        connection.pragma_update(None, "journal_mode", "WAL")?;
        connection.execute_batch(SCHEMA)?;
        connection.execute_batch(waitlist::SCHEMA)?;
        connection.execute_batch(chat::SCHEMA)?;
        Ok(Self {
            db: Mutex::new(connection),
        })
    }

    pub fn find_user(&self, clinic: &str, role: Role, login: &str) -> rusqlite::Result<Option<User>> {
        let db = self.db.lock().expect("db lock");
        db.query_row(
            &format!("SELECT {USER_COLUMNS} FROM users WHERE clinic = ?1 AND role = ?2 AND login = ?3"),
            params![clinic, role.as_str(), login],
            row_to_user,
        )
        .optional()
    }

    pub fn insert_user(&self, user: NewUser<'_>) -> rusqlite::Result<i64> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "INSERT INTO users (clinic, role, login, person_id, name, branch_id, password_hash) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![user.clinic, user.role.as_str(), user.login, user.person_id as i64, user.name, user.branch_id.map(|v| v as i64), user.password_hash],
        )?;
        Ok(db.last_insert_rowid())
    }

    pub fn set_password(&self, user_id: i64, password_hash: &str) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "UPDATE users SET password_hash = ?1 WHERE id = ?2",
            params![password_hash, user_id],
        )?;
        db.execute("DELETE FROM sessions WHERE user_id = ?1", params![user_id])?;
        Ok(())
    }

    pub fn list_users(&self) -> rusqlite::Result<Vec<User>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(&format!(
            "SELECT {USER_COLUMNS} FROM users ORDER BY clinic, role, login"
        ))?;
        let rows = statement.query_map([], row_to_user)?;
        rows.collect()
    }

    pub fn create_session(&self, token_hash: &str, user_id: i64, expires_at: i64) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute("DELETE FROM sessions WHERE expires_at < unixepoch()", [])?;
        db.execute(
            "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?1, ?2, ?3)",
            params![token_hash, user_id, expires_at],
        )?;
        Ok(())
    }

    pub fn session_user(&self, token_hash: &str, now: i64) -> rusqlite::Result<Option<User>> {
        let db = self.db.lock().expect("db lock");
        db.query_row(
            &format!("SELECT {} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1 AND s.expires_at > ?2", USER_COLUMNS.split(", ").map(|c| format!("u.{c}")).collect::<Vec<_>>().join(", ")),
            params![token_hash, now],
            row_to_user,
        )
        .optional()
    }

    pub fn delete_session(&self, token_hash: &str) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute("DELETE FROM sessions WHERE token_hash = ?1", params![token_hash])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audit_log_is_append_only() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("t.db")).unwrap();
        let doctor = User {
            id: 1,
            clinic: "c".into(),
            role: Role::Doctor,
            login: "d".into(),
            person_id: 7,
            name: "Doc".into(),
            branch_id: None,
            password_hash: String::new(),
        };
        store.audit("c", 5, &doctor, "card").unwrap();
        store.audit("c", 5, &doctor, "card").unwrap();
        assert_eq!(store.patient_audit("c", 5).unwrap().len(), 1);
        let db = store.db.lock().unwrap();
        assert!(db.execute("DELETE FROM audit_log", []).is_err());
        assert!(db.execute("UPDATE audit_log SET action = 'x'", []).is_err());
    }
}
