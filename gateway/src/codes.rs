use std::{collections::HashMap, sync::Mutex, time::Duration};

use rand::Rng;
use reqwest::Client;
use serde_json::json;

use crate::{auth::token_hash, error::AppError, limit::RateLimit};

const TTL: i64 = 300;
const MAX_ATTEMPTS: u32 = 5;
const PER_HOUR: u32 = 5;

struct Pending {
    hash: String,
    expires: i64,
    attempts: u32,
}

#[derive(Default)]
pub struct Codes {
    pending: Mutex<HashMap<String, Pending>>,
    minute: RateLimit,
    hour: RateLimit,
}

fn digest(key: &str, code: &str) -> String {
    token_hash(&format!("{key}:{code}"))
}

impl Codes {
    pub fn issue(&self, key: &str, now: i64) -> Result<String, AppError> {
        if !self.minute.allow(key.to_owned(), 1, Duration::from_secs(60)) {
            return Err(AppError::Conflict("code_wait"));
        }
        if !self.hour.allow(key.to_owned(), PER_HOUR, Duration::from_secs(3600)) {
            return Err(AppError::Locked);
        }
        let code = format!("{:06}", rand::thread_rng().gen_range(0..1_000_000));
        let mut pending = self.pending.lock().expect("codes lock");
        pending.retain(|_, p| p.expires > now);
        pending.insert(
            key.to_owned(),
            Pending {
                hash: digest(key, &code),
                expires: now + TTL,
                attempts: 0,
            },
        );
        Ok(code)
    }

    pub fn check(&self, key: &str, code: &str, now: i64) -> Result<(), AppError> {
        let mut pending = self.pending.lock().expect("codes lock");
        let Some(entry) = pending.get_mut(key).filter(|p| p.expires > now) else {
            pending.remove(key);
            return Err(AppError::Conflict("code_expired"));
        };
        let code: String = code.chars().filter(char::is_ascii_digit).collect();
        if entry.hash == digest(key, &code) {
            pending.remove(key);
            return Ok(());
        }
        entry.attempts += 1;
        if entry.attempts >= MAX_ATTEMPTS {
            pending.remove(key);
            return Err(AppError::Conflict("code_expired"));
        }
        Err(AppError::BadRequest("bad_code"))
    }
}

pub struct WhatsApp {
    http: Client,
    url: String,
}

impl WhatsApp {
    pub fn new(api_url: &str, instance: &str, token: &str) -> Self {
        Self {
            http: Client::builder()
                .timeout(Duration::from_secs(15))
                .build()
                .unwrap_or_default(),
            url: format!(
                "{}/waInstance{}/sendMessage/{}",
                api_url.trim_end_matches('/'),
                instance.trim(),
                token.trim()
            ),
        }
    }

    pub async fn send(&self, phone: &str, text: &str) -> bool {
        let body = json!({ "chatId": format!("{phone}@c.us"), "message": text });
        match self.http.post(&self.url).json(&body).send().await {
            Ok(response) => response.status().is_success(),
            Err(error) => {
                tracing::warn!(%error, "whatsapp message was not sent");
                false
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_works_once() {
        let codes = Codes::default();
        let code = codes.issue("k", 1000).unwrap();
        let wrong = if code == "111111" { "222222" } else { "111111" };
        assert!(matches!(codes.check("k", wrong, 1001), Err(AppError::BadRequest(_))));
        codes.check("k", &code, 1002).unwrap();
        assert!(matches!(
            codes.check("k", &code, 1003),
            Err(AppError::Conflict("code_expired"))
        ));
    }

    #[test]
    fn code_expires_and_burns_after_five_mistakes() {
        let codes = Codes::default();
        let code = codes.issue("a", 0).unwrap();
        assert!(matches!(codes.check("a", &code, TTL + 1), Err(AppError::Conflict(_))));

        let code = codes.issue("b", 0).unwrap();
        let wrong = if code == "111111" { "222222" } else { "111111" };
        for _ in 0..MAX_ATTEMPTS - 1 {
            assert!(matches!(codes.check("b", wrong, 1), Err(AppError::BadRequest(_))));
        }
        assert!(matches!(codes.check("b", wrong, 1), Err(AppError::Conflict(_))));
        assert!(codes.check("b", &code, 1).is_err());
    }

    #[test]
    fn new_code_waits_a_minute() {
        let codes = Codes::default();
        codes.issue("c", 0).unwrap();
        assert!(matches!(codes.issue("c", 1), Err(AppError::Conflict("code_wait"))));
        codes.issue("d", 1).unwrap();
    }
}
