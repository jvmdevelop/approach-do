use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString, rand_core::OsRng},
};
use rand::{Rng, RngCore, distributions::Alphanumeric};
use sha2::{Digest, Sha256};

pub const SESSION_TTL: Duration = Duration::from_secs(30 * 24 * 3600);
const MAX_FAILURES: u32 = 5;
const LOCKOUT: Duration = Duration::from_secs(5 * 60);

pub fn hash_password(password: &str) -> String {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .expect("argon2 hash")
        .to_string()
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    PasswordHash::new(hash).is_ok_and(|parsed| Argon2::default().verify_password(password.as_bytes(), &parsed).is_ok())
}

pub fn dummy_verify(password: &str) {
    static DUMMY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    let hash = DUMMY.get_or_init(|| hash_password("dummy-password-for-timing"));
    let _ = verify_password(password, hash);
}

pub fn new_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

pub fn token_hash(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

pub fn generate_password() -> String {
    rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .filter(|c| !b"0O1lI".contains(c))
        .take(10)
        .map(char::from)
        .collect()
}

pub fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[derive(Default)]
pub struct Throttle {
    failures: Mutex<HashMap<String, (u32, Instant)>>,
}

impl Throttle {
    pub fn locked(&self, key: &str) -> bool {
        let mut failures = self.failures.lock().expect("throttle lock");
        match failures.get(key) {
            Some((count, since)) if *count >= MAX_FAILURES && since.elapsed() < LOCKOUT => true,
            Some((_, since)) if since.elapsed() >= LOCKOUT => {
                failures.remove(key);
                false
            }
            _ => false,
        }
    }

    pub fn fail(&self, key: &str) {
        let mut failures = self.failures.lock().expect("throttle lock");
        let entry = failures.entry(key.to_owned()).or_insert((0, Instant::now()));
        entry.0 += 1;
        entry.1 = Instant::now();
    }

    pub fn sweep(&self) {
        self.failures
            .lock()
            .expect("throttle lock")
            .retain(|_, (_, since)| since.elapsed() < LOCKOUT);
    }

    pub fn reset(&self, key: &str) {
        self.failures.lock().expect("throttle lock").remove(key);
    }
}

pub fn normalize_phone(value: &str) -> Option<String> {
    let digits: String = value.chars().filter(char::is_ascii_digit).collect();
    let digits = match digits.len() {
        10 => format!("7{digits}"),
        11 if digits.starts_with('8') => format!("7{}", &digits[1..]),
        _ => digits,
    };
    (digits.len() == 11 && digits.starts_with('7')).then_some(digits)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_and_verifies_passwords() {
        let hash = hash_password("s3cret");
        assert!(verify_password("s3cret", &hash));
        assert!(!verify_password("wrong", &hash));
        assert!(!verify_password("s3cret", "garbage"));
    }

    #[test]
    fn normalizes_kz_phones() {
        assert_eq!(normalize_phone("+7 701 111 22 33").as_deref(), Some("77011112233"));
        assert_eq!(normalize_phone("87011112233").as_deref(), Some("77011112233"));
        assert_eq!(normalize_phone("7011112233").as_deref(), Some("77011112233"));
        assert_eq!(normalize_phone("123"), None);
    }

    #[test]
    fn locks_after_repeated_failures() {
        let throttle = Throttle::default();
        for _ in 0..MAX_FAILURES {
            assert!(!throttle.locked("k"));
            throttle.fail("k");
        }
        assert!(throttle.locked("k"));
        throttle.reset("k");
        assert!(!throttle.locked("k"));
    }

    #[test]
    fn generated_passwords_are_unambiguous() {
        let password = generate_password();
        assert_eq!(password.len(), 10);
        assert!(!password.chars().any(|c| "0O1lI".contains(c)));
    }
}
