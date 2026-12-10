use std::{sync::Arc, time::Duration};

use axum::{extract::FromRequestParts, http::request::Parts};
use serde::Serialize;
use serde_json::Value;

use crate::{
    auth::{self, Throttle},
    cache::Cache,
    config::{Clinic, Clinics},
    error::{AppError, AppResult},
    mydoc::{MyDocClient, Query},
    store::{Role, Store, User},
};

#[derive(Clone)]
pub struct AppState {
    pub clinics: Arc<Clinics>,
    pub store: Arc<Store>,
    pub cache: Arc<Cache>,
    pub throttle: Arc<Throttle>,
    pub source_id: Option<u64>,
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
            throttle: Arc::new(Throttle::default()),
            source_id,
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
        let key = format!(
            "{clinic}:{path}?{}",
            query
                .iter()
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join("&")
        );
        Ok(self
            .cache
            .get_or_load(key, ttl, || async move { client.get(path, &query).await })
            .await?)
    }

    pub async fn cached_all(&self, clinic: &str, path: &str, query: Query, ttl: Duration) -> AppResult<Value> {
        let client = self.client(clinic)?;
        let key = format!(
            "{clinic}:{path}?all&{}",
            query
                .iter()
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join("&")
        );
        Ok(self
            .cache
            .get_or_load(key, ttl, || async move { client.get_all(path, &query).await })
            .await?)
    }

    pub async fn fresh(&self, clinic: &str, path: &str, query: Query) -> AppResult<Value> {
        Ok(self.client(clinic)?.get(path, &query).await?)
    }

    pub fn invalidate(&self, clinic: &str, paths: &[&str]) {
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
                    ["прилож", "mobile", "app", "mydoc", "онлайн", "online"]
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
