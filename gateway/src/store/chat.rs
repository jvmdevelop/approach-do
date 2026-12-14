use rusqlite::{Row, params};
use serde_json::{Value, json};

use super::Store;

pub const CLINIC_DESK: u64 = 0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Patient,
    Staff,
}

impl Side {
    fn as_str(self) -> &'static str {
        match self {
            Self::Patient => "patient",
            Self::Staff => "staff",
        }
    }

    fn other(self) -> Self {
        match self {
            Self::Patient => Self::Staff,
            Self::Staff => Self::Patient,
        }
    }
}

pub(super) const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clinic TEXT NOT NULL,
  patient_id INTEGER NOT NULL,
  doctor_id INTEGER NOT NULL,
  author TEXT NOT NULL,
  author_id INTEGER NOT NULL,
  author_name TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS messages_thread ON messages(clinic, patient_id, doctor_id, id);
CREATE INDEX IF NOT EXISTS messages_doctor ON messages(clinic, doctor_id, id);
CREATE TRIGGER IF NOT EXISTS messages_no_update BEFORE UPDATE ON messages
BEGIN SELECT RAISE(ABORT, 'messages are append-only'); END;
CREATE TRIGGER IF NOT EXISTS messages_no_delete BEFORE DELETE ON messages
BEGIN SELECT RAISE(ABORT, 'messages are append-only'); END;
CREATE TABLE IF NOT EXISTS chat_reads (
  clinic TEXT NOT NULL,
  patient_id INTEGER NOT NULL,
  doctor_id INTEGER NOT NULL,
  reader TEXT NOT NULL,
  last_id INTEGER NOT NULL,
  PRIMARY KEY (clinic, patient_id, doctor_id, reader)
);
";

const MESSAGE_COLUMNS: &str = "id, author, author_name, text, at";

fn row_to_message(row: &Row<'_>) -> rusqlite::Result<Value> {
    Ok(json!({
        "id": row.get::<_, i64>(0)?, "author": row.get::<_, String>(1)?, "author_name": row.get::<_, String>(2)?,
        "text": row.get::<_, String>(3)?, "at": row.get::<_, i64>(4)?,
    }))
}

pub struct NewMessage<'a> {
    pub clinic: &'a str,
    pub patient_id: u64,
    pub doctor_id: u64,
    pub author: Side,
    pub author_id: u64,
    pub author_name: &'a str,
    pub text: &'a str,
}

impl Store {
    pub fn add_message(&self, m: NewMessage<'_>) -> rusqlite::Result<Value> {
        let db = self.db.lock().expect("db lock");
        db.execute(
            "INSERT INTO messages (clinic, patient_id, doctor_id, author, author_id, author_name, text) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![m.clinic, m.patient_id as i64, m.doctor_id as i64, m.author.as_str(), m.author_id as i64, m.author_name, m.text],
        )?;
        let id = db.last_insert_rowid();
        Self::mark_read(&db, m.clinic, m.patient_id, m.doctor_id, m.author, id)?;
        db.query_row(
            &format!("SELECT {MESSAGE_COLUMNS} FROM messages WHERE id = ?1"),
            [id],
            row_to_message,
        )
    }

    fn mark_read(
        db: &rusqlite::Connection,
        clinic: &str,
        patient_id: u64,
        doctor_id: u64,
        reader: Side,
        last_id: i64,
    ) -> rusqlite::Result<()> {
        db.execute(
            "INSERT INTO chat_reads (clinic, patient_id, doctor_id, reader, last_id) VALUES (?1, ?2, ?3, ?4, ?5) \
             ON CONFLICT (clinic, patient_id, doctor_id, reader) DO UPDATE SET last_id = max(last_id, excluded.last_id)",
            params![clinic, patient_id as i64, doctor_id as i64, reader.as_str(), last_id],
        )?;
        Ok(())
    }

    pub fn recent(&self, clinic: &str, patient_id: u64, doctor_id: u64, limit: u32) -> rusqlite::Result<Vec<Value>> {
        let db = self.db.lock().expect("db lock");
        let mut messages = db
            .prepare(
                "SELECT id, author, author_id, text, at FROM messages WHERE clinic = ?1 AND patient_id = ?2 AND doctor_id = ?3 ORDER BY id DESC LIMIT ?4",
            )?
            .query_map(params![clinic, patient_id as i64, doctor_id as i64, limit], |row| {
                Ok(json!({
                    "id": row.get::<_, i64>(0)?, "author": row.get::<_, String>(1)?, "author_id": row.get::<_, i64>(2)?,
                    "text": row.get::<_, String>(3)?, "at": row.get::<_, i64>(4)?,
                }))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        messages.reverse();
        Ok(messages)
    }

    pub fn has_thread(&self, clinic: &str, patient_id: u64, doctor_id: u64) -> rusqlite::Result<bool> {
        let db = self.db.lock().expect("db lock");
        db.query_row(
            "SELECT EXISTS (SELECT 1 FROM messages WHERE clinic = ?1 AND patient_id = ?2 AND doctor_id = ?3)",
            params![clinic, patient_id as i64, doctor_id as i64],
            |row| row.get(0),
        )
    }

    pub fn read_thread(
        &self,
        clinic: &str,
        patient_id: u64,
        doctor_id: u64,
        reader: Side,
        after: i64,
    ) -> rusqlite::Result<Vec<Value>> {
        let db = self.db.lock().expect("db lock");
        let messages = db
            .prepare(&format!(
                "SELECT {MESSAGE_COLUMNS} FROM messages WHERE clinic = ?1 AND patient_id = ?2 AND doctor_id = ?3 AND id > ?4 ORDER BY id LIMIT 200"
            ))?
            .query_map(params![clinic, patient_id as i64, doctor_id as i64, after], row_to_message)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        if let Some(last) = messages.last().and_then(|m| m["id"].as_i64()) {
            Self::mark_read(&db, clinic, patient_id, doctor_id, reader, last)?;
        }
        Ok(messages)
    }

    pub fn threads(&self, clinic: &str, reader: Side, id: u64) -> rusqlite::Result<Vec<Value>> {
        let column = match reader {
            Side::Patient => "patient_id",
            Side::Staff => "doctor_id",
        };
        let db = self.db.lock().expect("db lock");
        let sql = format!(
            "SELECT m.patient_id, m.doctor_id, {columns}, \
               (SELECT count(*) FROM messages u WHERE u.clinic = m.clinic AND u.patient_id = m.patient_id AND u.doctor_id = m.doctor_id \
                  AND u.author = ?3 AND u.id > coalesce((SELECT last_id FROM chat_reads r WHERE r.clinic = m.clinic \
                  AND r.patient_id = m.patient_id AND r.doctor_id = m.doctor_id AND r.reader = ?4), 0)) \
             FROM messages m WHERE m.clinic = ?1 AND m.{column} = ?2 AND m.id = (SELECT max(id) FROM messages l \
               WHERE l.clinic = m.clinic AND l.patient_id = m.patient_id AND l.doctor_id = m.doctor_id) \
             ORDER BY m.id DESC",
            columns = MESSAGE_COLUMNS
                .split(", ")
                .map(|c| format!("m.{c}"))
                .collect::<Vec<_>>()
                .join(", "),
        );
        db.prepare(&sql)?
            .query_map(
                params![clinic, id as i64, reader.other().as_str(), reader.as_str()],
                |row| {
                    let last = json!({
                        "id": row.get::<_, i64>(2)?, "author": row.get::<_, String>(3)?, "author_name": row.get::<_, String>(4)?,
                        "text": row.get::<_, String>(5)?, "at": row.get::<_, i64>(6)?,
                    });
                    Ok(json!({
                        "patient_id": row.get::<_, i64>(0)?, "doctor_id": row.get::<_, i64>(1)?,
                        "last": last, "unread": row.get::<_, i64>(7)?,
                    }))
                },
            )?
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn say(store: &Store, doctor_id: u64, author: Side, text: &str) -> Value {
        store
            .add_message(NewMessage {
                clinic: "c",
                patient_id: 7,
                doctor_id,
                author,
                author_id: if author == Side::Patient { 7 } else { doctor_id },
                author_name: "x",
                text,
            })
            .unwrap()
    }

    #[test]
    fn unread_counts_follow_each_side() {
        let store = Store::in_memory().unwrap();
        say(&store, 5, Side::Patient, "Здравствуйте");
        say(&store, 5, Side::Patient, "Можно вопрос?");
        say(&store, CLINIC_DESK, Side::Patient, "Где оплатить?");

        let doctor = store.threads("c", Side::Staff, 5).unwrap();
        assert_eq!((doctor.len(), &doctor[0]["unread"]), (1, &json!(2)));
        assert_eq!(doctor[0]["last"]["text"], json!("Можно вопрос?"));

        let read = store.read_thread("c", 7, 5, Side::Staff, 0).unwrap();
        assert_eq!(read.len(), 2);
        assert_eq!(store.threads("c", Side::Staff, 5).unwrap()[0]["unread"], json!(0));

        let first = read[0]["id"].as_i64().unwrap();
        say(&store, 5, Side::Staff, "Да");
        let patient = store.threads("c", Side::Patient, 7).unwrap();
        assert_eq!(patient.len(), 2);
        assert_eq!(
            (&patient[0]["doctor_id"], &patient[0]["unread"]),
            (&json!(5), &json!(1))
        );
        assert_eq!(store.read_thread("c", 7, 5, Side::Patient, first).unwrap().len(), 2);
        assert!(store.has_thread("c", 7, CLINIC_DESK).unwrap());
        assert!(!store.has_thread("c", 8, CLINIC_DESK).unwrap());
    }

    #[test]
    fn messages_cannot_be_changed() {
        let store = Store::in_memory().unwrap();
        say(&store, 5, Side::Patient, "a");
        let db = store.db.lock().unwrap();
        assert!(db.execute("UPDATE messages SET text = 'b'", []).is_err());
        assert!(db.execute("DELETE FROM messages", []).is_err());
    }
}
