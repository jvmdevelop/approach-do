use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};

use reqwest::Client;
use serde_json::{Value, json};
use tokio::sync::Semaphore;

use crate::limit::RateLimit;

pub const DEFAULT_URL: &str = "https://integrate.api.nvidia.com/v1";
pub const DEFAULT_MODEL: &str = "nvidia/nemotron-3-ultra-550b-a55b";
const TIMEOUT: Duration = Duration::from_secs(45);
const PARALLEL: usize = 4;
const PER_MINUTE: u32 = 35;

#[derive(Debug)]
pub enum AiError {
    Busy,
    Http(String),
    Empty,
}

impl std::fmt::Display for AiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Busy => f.write_str("ai rate limit"),
            Self::Http(message) => write!(f, "ai request failed: {message}"),
            Self::Empty => f.write_str("ai returned nothing"),
        }
    }
}

pub struct Ai {
    http: Client,
    url: String,
    key: String,
    pub model: String,
    slots: Semaphore,
    minute: RateLimit,
    requests: AtomicU64,
    prompt_tokens: AtomicU64,
    completion_tokens: AtomicU64,
}

impl Ai {
    pub fn new(url: &str, key: &str, model: &str) -> Self {
        Self {
            http: Client::builder()
                .timeout(TIMEOUT)
                .build()
                .unwrap_or_else(|_| Client::new()),
            url: url.trim_end_matches('/').to_owned(),
            key: key.trim().to_owned(),
            model: model.to_owned(),
            slots: Semaphore::new(PARALLEL),
            minute: RateLimit::default(),
            requests: AtomicU64::new(0),
            prompt_tokens: AtomicU64::new(0),
            completion_tokens: AtomicU64::new(0),
        }
    }

    pub fn from_env() -> Option<Self> {
        let var = |key: &str| std::env::var(key).ok().filter(|value| !value.trim().is_empty());
        let key = var("NVIDIA_API_KEY")?;
        let url = var("NVIDIA_BASE_URL").unwrap_or_else(|| DEFAULT_URL.to_owned());
        let model = var("NVIDIA_MODEL").unwrap_or_else(|| DEFAULT_MODEL.to_owned());
        Some(Self::new(&url, &key, &model))
    }

    pub fn usage(&self) -> Value {
        json!({
            "model": self.model,
            "requests": self.requests.load(Ordering::Relaxed),
            "prompt_tokens": self.prompt_tokens.load(Ordering::Relaxed),
            "completion_tokens": self.completion_tokens.load(Ordering::Relaxed),
        })
    }

    pub async fn complete(&self, system: &str, user: &str, max_tokens: u32) -> Result<String, AiError> {
        if !self.minute.allow("all".into(), PER_MINUTE, Duration::from_secs(60)) {
            return Err(AiError::Busy);
        }
        let _slot = self.slots.acquire().await.map_err(|_| AiError::Busy)?;
        let body = json!({
            "model": self.model,
            "messages": [
                { "role": "system", "content": system },
                { "role": "user", "content": scrub(user) },
            ],
            "temperature": 0.2,
            "top_p": 0.9,
            "max_tokens": max_tokens,
            "stream": false,
            "chat_template_kwargs": { "enable_thinking": false },
        });
        let response = self
            .http
            .post(format!("{}/chat/completions", self.url))
            .bearer_auth(&self.key)
            .json(&body)
            .send()
            .await
            .map_err(|e| AiError::Http(e.without_url().to_string()))?;
        let status = response.status();
        let payload: Value = response.json().await.map_err(|e| AiError::Http(e.to_string()))?;
        if !status.is_success() {
            let message = payload["detail"]
                .as_str()
                .or_else(|| payload["error"]["message"].as_str())
                .unwrap_or_default();
            return Err(AiError::Http(format!("{status} {message}")));
        }
        self.requests.fetch_add(1, Ordering::Relaxed);
        let usage = &payload["usage"];
        self.prompt_tokens
            .fetch_add(usage["prompt_tokens"].as_u64().unwrap_or(0), Ordering::Relaxed);
        self.completion_tokens
            .fetch_add(usage["completion_tokens"].as_u64().unwrap_or(0), Ordering::Relaxed);
        let text = payload["choices"][0]["message"]["content"]
            .as_str()
            .map(strip_thinking)
            .unwrap_or_default();
        if text.is_empty() { Err(AiError::Empty) } else { Ok(text) }
    }

    pub async fn complete_json(&self, system: &str, user: &str, max_tokens: u32) -> Result<Value, AiError> {
        let text = self.complete(system, user, max_tokens).await?;
        json_in(&text).ok_or(AiError::Empty)
    }
}

fn strip_thinking(text: &str) -> String {
    let text = match text.rfind("</think>") {
        Some(end) => &text[end + "</think>".len()..],
        None => text,
    };
    text.trim().to_owned()
}

pub fn json_in(text: &str) -> Option<Value> {
    let start = text.find('{')?;
    let end = text.rfind('}')?;
    (start < end)
        .then(|| serde_json::from_str(&text[start..=end]).ok())
        .flatten()
}

pub fn scrub(text: &str) -> String {
    text.lines().map(scrub_line).collect::<Vec<_>>().join("\n")
}

fn scrub_line(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut digits = String::new();
    let flush = |digits: &mut String, out: &mut String| {
        let numbers: String = digits.chars().filter(char::is_ascii_digit).collect();
        let phone = (10..=11).contains(&numbers.len())
            && (digits.starts_with('+') || numbers.starts_with('7') || numbers.starts_with('8'));
        let iin = numbers.len() == 12 && digits.trim_end() == numbers;
        if phone || iin {
            let trailing: String = digits.chars().rev().take_while(|c| !c.is_ascii_digit()).collect();
            out.push_str(if iin { "[ИИН]" } else { "[телефон]" });
            out.extend(trailing.chars().rev());
        } else {
            out.push_str(digits);
        }
        digits.clear();
    };
    for c in text.chars() {
        let in_number = !digits.is_empty();
        if c.is_ascii_digit() || (c == '+' && !in_number) || (in_number && matches!(c, ' ' | '-' | '(' | ')')) {
            digits.push(c);
        } else {
            flush(&mut digits, &mut out);
            out.push(c);
        }
    }
    flush(&mut digits, &mut out);
    out.split(' ')
        .map(|word| {
            if word.contains('@') && word.contains('.') {
                "[почта]"
            } else {
                word
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn stems(text: &str) -> Vec<String> {
    text.to_lowercase()
        .replace('ё', "е")
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| word.chars().count() >= 3)
        .map(|word| word.chars().take(4).collect())
        .collect()
}

pub fn rank<'a, T>(query: &str, items: &'a [T], text: impl Fn(&T) -> String, top: usize) -> Vec<&'a T> {
    let wanted = stems(query);
    let mut scored: Vec<(usize, usize, &T)> = items
        .iter()
        .enumerate()
        .filter_map(|(index, item)| {
            let have = stems(&text(item));
            let score = wanted.iter().filter(|stem| have.contains(stem)).count();
            (score > 0).then_some((score, index, item))
        })
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    scored.into_iter().take(top).map(|(_, _, item)| item).collect()
}

pub fn protocol_text(data: &str) -> String {
    let text = if data.starts_with("a:") {
        let mut parts = Vec::new();
        let mut rest = data;
        while let Some(at) = rest.find("s:") {
            rest = &rest[at + 2..];
            let Some(colon) = rest.find(':') else { break };
            let Ok(length) = rest[..colon].parse::<usize>() else {
                continue;
            };
            let body = &rest[colon + 1..];
            if !body.starts_with('"') {
                continue;
            }
            let bytes = &body.as_bytes()[1..];
            if bytes.len() < length {
                break;
            }
            if let Ok(value) = std::str::from_utf8(&bytes[..length]) {
                let value = value.trim();
                if value.chars().any(char::is_alphabetic)
                    && !matches!(value, "text" | "textarea" | "select2" | "checkbox" | "mkb" | "numbers")
                {
                    parts.push(value.to_owned());
                }
            }
            rest = &body[1 + length.min(bytes.len())..];
        }
        parts.join(" ")
    } else {
        data.to_owned()
    };
    let mut plain = String::with_capacity(text.len());
    let mut in_tag = false;
    for c in text.chars() {
        match c {
            '<' => in_tag = true,
            '>' if in_tag => {
                in_tag = false;
                plain.push(' ');
            }
            _ if !in_tag => plain.push(c),
            _ => {}
        }
    }
    plain
        .replace("&nbsp;", " ")
        .replace("&hellip;", "…")
        .replace("&ndash;", "-")
        .replace("&mdash;", "-")
        .replace("&laquo;", "«")
        .replace("&raquo;", "»")
        .replace("&quot;", "\"")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn clip(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_owned()
    } else {
        let mut cut: String = text.chars().take(max).collect();
        cut.push('…');
        cut
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_phones_iin_and_mail() {
        assert_eq!(
            scrub("звоните +7 (701) 111-22-33, ИИН 910923350103, a@b.kz"),
            "звоните [телефон], ИИН [ИИН], [почта]"
        );
        assert_eq!(
            scrub("давление 120/80, 3 раза в день"),
            "давление 120/80, 3 раза в день"
        );
    }

    #[test]
    fn finds_json_in_chatty_answer() {
        assert_eq!(json_in("Вот: {\"a\": 1} готово"), Some(json!({ "a": 1 })));
        assert_eq!(json_in("нет"), None);
    }

    #[test]
    fn ranks_by_shared_stems() {
        let items = ["УЗИ почек", "Консультация терапевта", "УЗИ щитовидной железы"];
        let found = rank("узи почки, приём", &items, |s| s.to_string(), 2);
        assert_eq!(found, vec![&"УЗИ почек", &"УЗИ щитовидной железы"]);
    }

    #[test]
    fn reads_serialized_protocol() {
        let data = "a:1:{i:0;a:2:{i:0;s:12:\"Жалобы\";i:1;s:19:\"<p>кашель</p>\";}}";
        assert_eq!(protocol_text(data), "Жалобы кашель");
        assert_eq!(protocol_text("<b>Заключение</b>: норма"), "Заключение : норма");
    }

    #[test]
    fn drops_reasoning() {
        assert_eq!(strip_thinking("<think>хм</think>\n Ответ"), "Ответ");
    }
}
