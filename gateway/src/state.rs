use std::{sync::Arc, time::Duration};

use axum::{extract::FromRequestParts, http::request::Parts};
use serde::Serialize;
use serde_json::Value;

use crate::{
    auth::{self, Throttle},
    cache::Cache,
    codes::{Codes, WhatsApp},
    config::{Clinic, Clinics},
    error::{AppError, AppResult},
    journal::Journals,
    limit::RateLimit,
    mis,
    mydoc::{self, MyDocClient, Query},
    store::{Role, Store, User},
};

const DIRECTORY_TTL: Duration = Duration::from_secs(10 * 60);
const DIRECTORY_STALE: Duration = Duration::from_secs(12 * 3600);
const WARM_UP_EVERY: u32 = 20;

#[derive(Clone)]
pub struct AppState {
    pub clinics: Arc<Clinics>,
    pub store: Arc<Store>,
    pub cache: Arc<Cache>,
    pub journals: Arc<Journals>,
    pub throttle: Arc<Throttle>,
    pub registrations: Arc<RateLimit>,
    pub messages: Arc<RateLimit>,
    pub codes: Arc<Codes>,
    pub whatsapp: Option<Arc<WhatsApp>>,
    pub source_id: Option<u64>,
    pub showcase: Arc<Vec<(String, crate::store::Role, String)>>,
    pub ai: Option<Arc<crate::ai::Ai>>,
}

pub fn query<const N: usize>(pairs: [(&str, String); N]) -> Query {
    pairs
        .into_iter()
        .filter(|(_, value)| !value.is_empty())
        .map(|(key, value)| (key.to_owned(), value))
        .collect()
}

impl AppState {
    pub fn new(clinics: Clinics, store: Store, source_id: Option<u64>) -> Self {
        Self {
            clinics: Arc::new(clinics),
            store: Arc::new(store),
            cache: Arc::new(Cache::default()),
            journals: Arc::new(Journals::default()),
            throttle: Arc::new(Throttle::default()),
            registrations: Arc::new(RateLimit::default()),
            messages: Arc::new(RateLimit::default()),
            codes: Arc::new(Codes::default()),
            whatsapp: None,
            source_id,
            showcase: Arc::new(Vec::new()),
            ai: None,
        }
    }

    pub fn client(&self, clinic: &str) -> AppResult<Arc<MyDocClient>> {
        self.clinics.client(clinic).ok_or(AppError::UnknownClinic)
    }

    pub fn clinic(&self, clinic: &str) -> AppResult<Clinic> {
        self.clinics.get(clinic).cloned().ok_or(AppError::UnknownClinic)
    }

    pub async fn cached(&self, clinic: &str, path: &str, query: Query, ttl: Duration) -> AppResult<Value> {
        let client = self.client(clinic)?;
        let key = cache_key(clinic, path, "", &query);
        Ok(self
            .cache
            .get_or_load(key, ttl, || async move { client.get(path, &query).await })
            .await?)
    }

    pub async fn cached_all(&self, clinic: &str, path: &str, query: Query, ttl: Duration) -> AppResult<Value> {
        let client = self.client(clinic)?;
        let key = cache_key(clinic, path, "all&", &query);
        Ok(self
            .cache
            .get_or_load(key, ttl, || async move { client.get_all(path, &query).await })
            .await?)
    }

    pub async fn directory(&self, clinic: &str, path: &'static str, query: Query) -> AppResult<Value> {
        let client = self.client(clinic)?;
        let key = cache_key(clinic, path, "all&", &query);
        let load = move || async move { client.get_all(path, &query).await };
        Ok(self
            .cache
            .get_or_refresh(key, DIRECTORY_TTL, DIRECTORY_STALE, load)
            .await?)
    }

    pub async fn maintain(self) {
        let mut minute = tokio::time::interval(Duration::from_secs(60));
        let sink = mis::protocol_sink();
        for tick in (0..u32::MAX).cycle() {
            minute.tick().await;
            self.cache.sweep();
            self.throttle.sweep();
            if let Some(sink) = &sink
                && let Err(error) = mis::send_protocols(&self, sink.as_ref()).await
            {
                tracing::warn!(%error, "protocols were not sent");
            }
            if tick % WARM_UP_EVERY == 0 {
                mydoc::in_background(self.warm_up()).await;
            }
        }
    }

    async fn warm_up(&self) {
        for clinic in self.clinics.list() {
            if let Err(error) = self.load_directories(&clinic.id).await {
                tracing::warn!(clinic = clinic.id, ?error, "warm up failed");
            }
        }
    }

    async fn load_directories(&self, clinic: &str) -> AppResult<()> {
        let page = || query([("limit", "100".into())]);
        let branches = self.directory(clinic, "branches", page()).await?;
        for path in ["users", "userpositions", "positions", "servicecategories"] {
            self.directory(clinic, path, page()).await?;
        }
        for id in branches
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|b| b["id"].as_u64())
        {
            self.directory(
                clinic,
                "services",
                query([("branch_id", id.to_string()), ("limit", "100".into())]),
            )
            .await?;
            if let Err(error) = self
                .directory(clinic, "compilereviews", query([("branch_id", id.to_string())]))
                .await
            {
                tracing::debug!(clinic, branch = id, ?error, "staff summary unavailable");
            }
        }
        self.journals.get(self, clinic).await?;
        Ok(())
    }

    pub async fn fresh(&self, clinic: &str, path: &str, query: Query) -> AppResult<Value> {
        Ok(self.client(clinic)?.get(path, &query).await?)
    }

    pub fn invalidate(&self, clinic: &str, paths: &[&str]) {
        if paths.contains(&"journal") {
            self.journals.touch(clinic);
        }
        for path in paths {
            self.cache.invalidate_prefix(&format!("{clinic}:{path}?"));
        }
    }

    pub async fn appointment_defaults(&self, clinic: &str) -> AppResult<(u64, u64)> {
        const LONG: Duration = Duration::from_secs(3600);
        let countries = self
            .cached(
                clinic,
                "countries",
                query([("code", "KZ".into()), ("limit", "1".into())]),
                LONG,
            )
            .await?;
        let country = countries
            .get(0)
            .and_then(|c| c["id"].as_u64())
            .ok_or(AppError::Internal("country KZ missing".into()))?;
        let source = match self.source_id {
            Some(id) => id,
            None => {
                let sources = self
                    .cached(clinic, "patientsources", query([("limit", "100".into())]), LONG)
                    .await?;
                let list = sources.as_array().cloned().unwrap_or_default();
                let hint = |name: &str| {
                    let name = name.to_lowercase();
                    ["прилож", "mobile", "app", "mydoc", "онлайн", "online", "интернет"]
                        .iter()
                        .any(|h| name.contains(h))
                };
                list.iter()
                    .find(|s| s["name"].as_str().is_some_and(hint))
                    .or_else(|| list.first())
                    .and_then(|s| s["id"].as_u64())
                    .ok_or(AppError::Internal("patient source missing".into()))?
            }
        };
        Ok((country, source))
    }
}

fn cache_key(clinic: &str, path: &str, kind: &str, query: &Query) -> String {
    let query: Vec<String> = query.iter().map(|(k, v)| format!("{k}={v}")).collect();
    format!("{clinic}:{path}?{kind}{}", query.join("&"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUser {
    pub role: Role,
    pub clinic: Clinic,
    pub person_id: u64,
    pub name: String,
    pub branch_id: Option<u64>,
}

impl SessionUser {
    pub fn from(user: &User, clinic: Clinic) -> Self {
        Self {
            role: user.role,
            clinic,
            person_id: user.person_id,
            name: user.name.clone(),
            branch_id: user.branch_id,
        }
    }
}

pub struct CurrentUser {
    pub user: User,
    pub token_hash: String,
}

impl CurrentUser {
    pub fn require(&self, role: Role) -> AppResult<&User> {
        if self.user.role == role {
            Ok(&self.user)
        } else {
            Err(AppError::Forbidden)
        }
    }
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .filter(|token| token.len() == 64)
            .ok_or(AppError::Unauthorized)?;
        let token_hash = auth::token_hash(token);
        let user = state
            .store
            .session_user(&token_hash, auth::unix_now())?
            .ok_or(AppError::Unauthorized)?;
        Ok(Self { user, token_hash })
    }
}
