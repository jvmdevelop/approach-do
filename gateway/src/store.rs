use std::{path::Path, sync::Mutex};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Patient,
    Doctor,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Patient => "patient",
            Self::Doctor => "doctor",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "patient" => Some(Self::Patient),
            "doctor" => Some(Self::Doctor),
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
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
";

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

impl Store {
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
        Ok(Self { db: Mutex::new(connection) })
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
        db.execute("UPDATE users SET password_hash = ?1 WHERE id = ?2", params![password_hash, user_id])?;
        db.execute("DELETE FROM sessions WHERE user_id = ?1", params![user_id])?;
        Ok(())
    }

    pub fn list_users(&self) -> rusqlite::Result<Vec<User>> {
        let db = self.db.lock().expect("db lock");
        let mut statement = db.prepare(&format!("SELECT {USER_COLUMNS} FROM users ORDER BY clinic, role, login"))?;
        let rows = statement.query_map([], row_to_user)?;
        rows.collect()
    }

    pub fn create_session(&self, token_hash: &str, user_id: i64, expires_at: i64) -> rusqlite::Result<()> {
        let db = self.db.lock().expect("db lock");
        db.execute("DELETE FROM sessions WHERE expires_at < unixepoch()", [])?;
        db.execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?1, ?2, ?3)", params![token_hash, user_id, expires_at])?;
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
