use axum::{
    Json, Router,
    extract::State,
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    auth::{self, SESSION_TTL},
    demo,
    error::{AppError, AppResult},
    state::{AppState, CurrentUser, SessionUser},
    store::{Role, User},
};

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/auth/login", post(login))
        .route("/api/auth/code", post(request_code))
        .route("/api/auth/code/verify", post(verify_code))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/me", get(me))
}

pub(super) fn throttle_key(clinic: &str, role: Role, login: &str) -> String {
    format!("{clinic}:{}:{login}", role.as_str())
}

#[derive(Deserialize)]
struct LoginBody {
    clinic: String,
    role: Role,
    login: String,
    password: String,
}

fn normalize_login(role: Role, login: &str) -> AppResult<String> {
    match role {
        Role::Patient => auth::normalize_phone(login).ok_or(AppError::BadRequest("invalid_phone")),
        Role::Doctor | Role::Manager => {
            let login = login.trim().to_lowercase();
            if login.is_empty() || login.len() > 64 {
                Err(AppError::BadRequest("invalid_login"))
            } else {
                Ok(login)
            }
        }
    }
}

pub(super) fn start_session(state: &AppState, user: &User) -> AppResult<Value> {
    let token = auth::new_token();
    state.store.create_session(
        &auth::token_hash(&token),
        user.id,
        auth::unix_now() + SESSION_TTL.as_secs() as i64,
    )?;
    Ok(json!({ "token": token, "user": SessionUser::from(user, state.clinic(&user.clinic)?) }))
}

async fn login(State(state): State<AppState>, Json(body): Json<LoginBody>) -> AppResult<Json<Value>> {
    state.clinic(&body.clinic)?;
    let login = normalize_login(body.role, &body.login)?;
    let key = throttle_key(&body.clinic, body.role, &login);
    if state.throttle.locked(&key) {
        return Err(AppError::Locked);
    }
    let user = state.store.find_user(&body.clinic, body.role, &login)?;
    let password = body.password;
    let valid = match &user {
        Some(user) => {
            let hash = user.password_hash.clone();
            tokio::task::spawn_blocking(move || auth::verify_password(&password, &hash))
                .await
                .unwrap_or(false)
        }
        None => {
            let _ = tokio::task::spawn_blocking(move || auth::dummy_verify(&password)).await;
            false
        }
    };
    let Some(user) = user.filter(|_| valid) else {
        state.throttle.fail(&key);
        return Err(AppError::InvalidCredentials);
    };
    state.throttle.reset(&key);
    Ok(Json(start_session(&state, &user)?))
}

pub(super) fn code_login(state: &AppState, clinic: &str) -> bool {
    demo::is_demo(clinic) || state.whatsapp.is_some()
}

#[derive(Deserialize)]
struct CodeRequest {
    clinic: String,
    role: Role,
    login: String,
}

#[derive(Deserialize)]
struct CodeAnswer {
    clinic: String,
    role: Role,
    login: String,
    code: String,
}

async fn request_code(State(state): State<AppState>, Json(body): Json<CodeRequest>) -> AppResult<Json<Value>> {
    state.clinic(&body.clinic)?;
    if !code_login(&state, &body.clinic) {
        return Err(AppError::Conflict("code_unavailable"));
    }
    let login = normalize_login(body.role, &body.login)?;
    let key = throttle_key(&body.clinic, body.role, &login);
    let Some(user) = state.store.find_user(&body.clinic, body.role, &login)? else {
        return Ok(Json(json!({ "sent": true })));
    };
    let code = state.codes.issue(&key, auth::unix_now())?;
    if demo::is_demo(&body.clinic) {
        return Ok(Json(json!({ "sent": true, "demo_code": code })));
    }
    let phone = auth::normalize_phone(&user.login).ok_or(AppError::Conflict("no_phone"))?;
    let text = format!("MyDoc: код для входа {code}. Действует 5 минут. Никому его не сообщайте.");
    let sent = match &state.whatsapp {
        Some(whatsapp) => whatsapp.send(&phone, &text).await,
        None => false,
    };
    if !sent {
        return Err(AppError::Conflict("delivery_failed"));
    }
    Ok(Json(json!({ "sent": true })))
}

async fn verify_code(State(state): State<AppState>, Json(body): Json<CodeAnswer>) -> AppResult<Json<Value>> {
    state.clinic(&body.clinic)?;
    let login = normalize_login(body.role, &body.login)?;
    let key = throttle_key(&body.clinic, body.role, &login);
    state.codes.check(&key, &body.code, auth::unix_now())?;
    let user = state
        .store
        .find_user(&body.clinic, body.role, &login)?
        .ok_or(AppError::InvalidCredentials)?;
    state.throttle.reset(&key);
    Ok(Json(start_session(&state, &user)?))
}

async fn logout(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    state.store.delete_session(&current.token_hash)?;
    Ok(Json(json!({ "ok": true })))
}

async fn me(State(state): State<AppState>, current: CurrentUser) -> AppResult<Json<Value>> {
    Ok(Json(json!(SessionUser::from(
        &current.user,
        state.clinic(&current.user.clinic)?
    ))))
}

pub(super) async fn new_password() -> AppResult<(String, String)> {
    tokio::task::spawn_blocking(|| {
        let password = auth::generate_password();
        let hash = auth::hash_password(&password);
        (password, hash)
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))
}
