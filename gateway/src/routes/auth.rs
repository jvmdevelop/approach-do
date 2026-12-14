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
        .route("/api/auth/showcase", get(showcase_list).post(showcase_login))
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
    demo::is_demo(clinic) || state.whatsapp.is_some() || state.showcase.iter().any(|(c, _, _)| c == clinic)
}

fn is_showcase(state: &AppState, clinic: &str, role: Role, login: &str) -> bool {
    state
        .showcase
        .iter()
        .any(|(c, r, l)| c == clinic && *r == role && l == login)
}

fn showcase_user(state: &AppState, role: Role) -> AppResult<Option<User>> {
    for (clinic, r, login) in state.showcase.iter() {
        if *r == role
            && state.clinics.get(clinic).is_some()
            && let Some(user) = state.store.find_user(clinic, role, login)?
        {
            return Ok(Some(user));
        }
    }
    Ok(None)
}

async fn showcase_list(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let mut list = Vec::new();
    for role in [Role::Patient, Role::Doctor, Role::Manager] {
        if let Some(user) = showcase_user(&state, role)? {
            list.push(json!({ "role": role.as_str(), "clinic": user.clinic, "name": user.name }));
        }
    }
    Ok(Json(json!(list)))
}

#[derive(Deserialize)]
struct ShowcaseBody {
    role: Role,
}

async fn showcase_login(State(state): State<AppState>, Json(body): Json<ShowcaseBody>) -> AppResult<Json<Value>> {
    let user = showcase_user(&state, body.role)?.ok_or(AppError::InvalidCredentials)?;
    Ok(Json(start_session(&state, &user)?))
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
    if demo::is_demo(&body.clinic) || is_showcase(&state, &body.clinic, body.role, &login) {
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
