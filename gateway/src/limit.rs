use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use axum::http::HeaderMap;

#[derive(Default)]
pub struct RateLimit {
    windows: Mutex<HashMap<String, (Instant, u32)>>,
}

impl RateLimit {
    pub fn allow(&self, key: String, max: u32, window: Duration) -> bool {
        let mut windows = self.windows.lock().expect("limit lock");
        windows.retain(|_, (started, _)| started.elapsed() < window);
        let (_, count) = windows.entry(key).or_insert((Instant::now(), 0));
        *count = count.saturating_add(1);
        *count <= max
    }
}

pub fn client_ip(headers: &HeaderMap) -> &str {
    let header = |name: &str| headers.get(name).and_then(|value| value.to_str().ok());
    header("cf-connecting-ip")
        .or_else(|| header("x-forwarded-for").and_then(|list| list.rsplit(',').next()))
        .map(str::trim)
        .filter(|ip| !ip.is_empty() && ip.len() <= 64)
        .unwrap_or("unknown")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_each_key_until_the_window_ends() {
        let limit = RateLimit::default();
        let window = Duration::from_millis(40);
        assert!(limit.allow("a".into(), 1, window));
        assert!(!limit.allow("a".into(), 1, window));
        assert!(limit.allow("b".into(), 1, window));
        std::thread::sleep(window);
        assert!(limit.allow("a".into(), 1, window));
    }

    #[test]
    fn ignores_forged_forwarded_address() {
        let mut headers = HeaderMap::new();
        assert_eq!(client_ip(&headers), "unknown");
        headers.insert("x-forwarded-for", "1.1.1.1, 2.2.2.2".parse().unwrap());
        assert_eq!(client_ip(&headers), "2.2.2.2");
        headers.insert("cf-connecting-ip", "3.3.3.3".parse().unwrap());
        assert_eq!(client_ip(&headers), "3.3.3.3");
    }
}
