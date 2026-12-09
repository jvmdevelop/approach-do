rust_i18n::i18n!("locales", fallback = "en");

mod current_user;
mod locale;
mod my_doc;

use current_user::{CurrentUser, CurrentUserService, SignInRequest};
use my_doc::{ApiResponse, Mutation, Query, Resource};
use serde_json::Value;

type CommandResult = Result<ApiResponse<Value>, String>;

fn command_result(result: Result<ApiResponse<Value>, my_doc::ApiError>) -> CommandResult {
    result.map_err(|error| error.to_string())
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {name}! You've been greeted from Rust!")
}

#[tauri::command]
async fn sign_in(
    service: tauri::State<'_, CurrentUserService>,
    request: SignInRequest,
) -> Result<CurrentUser, String> {
    service
        .sign_in(request)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn sign_out(service: tauri::State<'_, CurrentUserService>) -> Result<(), String> {
    service.sign_out().await.map_err(|error| error.to_string())
}

#[tauri::command]
async fn current_user(
    service: tauri::State<'_, CurrentUserService>,
) -> Result<Option<CurrentUser>, String> {
    Ok(service.current_user().await)
}

async fn active_api(service: &CurrentUserService) -> Result<&my_doc::MyDocClient, String> {
    service
        .api_for_active_user()
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn my_doc_list(
    service: tauri::State<'_, CurrentUserService>,
    resource: Resource,
    query: Query,
) -> CommandResult {
    let api = active_api(&service).await?;
    command_result(api.list(resource, query).await)
}

#[tauri::command]
async fn my_doc_branch(service: tauri::State<'_, CurrentUserService>, id: u64) -> CommandResult {
    let api = active_api(&service).await?;
    command_result(api.branch(id).await)
}

#[tauri::command]
async fn my_doc_review(service: tauri::State<'_, CurrentUserService>, id: u64) -> CommandResult {
    let api = active_api(&service).await?;
    command_result(api.review(id).await)
}

#[tauri::command]
async fn my_doc_mutate(
    service: tauri::State<'_, CurrentUserService>,
    action: Mutation,
    body: Value,
) -> CommandResult {
    let api = active_api(&service).await?;
    command_result(api.mutate(action, body).await)
}

#[tauri::command]
async fn my_doc_cancel_appointment(
    service: tauri::State<'_, CurrentUserService>,
    id: u64,
    body: Value,
) -> CommandResult {
    let api = active_api(&service).await?;
    command_result(api.cancel_appointment(id, body).await)
}

#[tauri::command]
async fn my_doc_reschedule_appointment(
    service: tauri::State<'_, CurrentUserService>,
    id: u64,
    body: Value,
) -> CommandResult {
    let api = active_api(&service).await?;
    command_result(api.reschedule_appointment(id, body).await)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    locale::configure_system_locale();

    tauri::Builder::default()
        .manage(CurrentUserService::default())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            sign_in,
            sign_out,
            current_user,
            my_doc_list,
            my_doc_branch,
            my_doc_review,
            my_doc_mutate,
            my_doc_cancel_appointment,
            my_doc_reschedule_appointment,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
