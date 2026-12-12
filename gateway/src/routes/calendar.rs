use axum::{
    Router,
    extract::Query,
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::{
    auth::unix_now,
    requests::{ALMATY_OFFSET, iso_day},
    state::AppState,
};

const DAY: i64 = 86_400;

pub(super) fn routes() -> Router<AppState> {
    Router::new().route("/api/calendar.ics", get(event))
}

#[derive(Deserialize)]
struct Event {
    title: String,
    start: i64,
    end: i64,
    #[serde(default)]
    location: String,
}

fn stamp(ts: i64) -> String {
    let time = ts.rem_euclid(DAY);
    format!(
        "{}T{:02}{:02}{:02}Z",
        iso_day(ts - ALMATY_OFFSET).replace('-', ""),
        time / 3600,
        time % 3600 / 60,
        time % 60
    )
}

fn escape(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() || *c == '\n')
        .collect::<String>()
        .replace('\\', "\\\\")
        .replace(';', "\\;")
        .replace(',', "\\,")
        .replace('\n', "\\n")
}

fn calendar(event: &Event, now: i64) -> Option<String> {
    let valid = event.end > event.start
        && event.end - event.start <= DAY
        && event.start > now - 365 * DAY
        && event.start < now + 365 * DAY
        && !event.title.trim().is_empty()
        && event.title.chars().count() <= 200
        && event.location.chars().count() <= 200;
    if !valid {
        return None;
    }
    let uid = hex::encode(&Sha256::digest(format!("{}|{}|{}", event.start, event.end, event.title))[..12]);
    let lines = [
        "BEGIN:VCALENDAR".to_owned(),
        "VERSION:2.0".into(),
        "PRODID:-//MyDoc//Visit//RU".into(),
        "BEGIN:VEVENT".into(),
        format!("UID:{uid}@mydoc"),
        format!("DTSTAMP:{}", stamp(now)),
        format!("DTSTART:{}", stamp(event.start)),
        format!("DTEND:{}", stamp(event.end)),
        format!("SUMMARY:{}", escape(event.title.trim())),
        format!("LOCATION:{}", escape(event.location.trim())),
        "BEGIN:VALARM".into(),
        "TRIGGER:-PT2H".into(),
        "ACTION:DISPLAY".into(),
        format!("DESCRIPTION:{}", escape(event.title.trim())),
        "END:VALARM".into(),
        "END:VEVENT".into(),
        "END:VCALENDAR".into(),
    ];
    Some(lines.join("\r\n") + "\r\n")
}

async fn event(Query(event): Query<Event>) -> Response {
    match calendar(&event, unix_now()) {
        Some(body) => (
            [
                (header::CONTENT_TYPE, "text/calendar; charset=utf-8"),
                (header::CONTENT_DISPOSITION, "inline; filename=\"visit.ics\""),
            ],
            body,
        )
            .into_response(),
        None => StatusCode::BAD_REQUEST.into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_event_in_utc() {
        let now = 1_797_000_000;
        let start = 1_797_224_400;
        let event = Event {
            title: "Терапевт; Исаева, М.".into(),
            start,
            end: start + 1800,
            location: "Клиника".into(),
        };
        let body = calendar(&event, now).unwrap();
        assert!(body.contains(&format!("DTSTART:{}", stamp(start))));
        assert!(body.contains("SUMMARY:Терапевт\\; Исаева\\, М."));
        assert_eq!(stamp(0), "19700101T000000Z");
        let bad = Event { end: start, ..event };
        assert!(calendar(&bad, now).is_none());
    }
}
