rust_i18n::i18n!("locales", fallback = "en");

mod my_doc;

use my_doc::{ApiResponse, Mutation, MyDocClient, Query, Resource};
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
async fn configure_my_doc_api(
    client: tauri::State<'_, MyDocClient>,
    token: String,
) -> Result<(), String> {
    client
        .configure_token(token)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn my_doc_list(
    client: tauri::State<'_, MyDocClient>,
    resource: Resource,
    query: Query,
) -> CommandResult {
    command_result(client.list(resource, query).await)
}

#[tauri::command]
async fn my_doc_branch(client: tauri::State<'_, MyDocClient>, id: u64) -> CommandResult {
    command_result(client.branch(id).await)
}

#[tauri::command]
async fn my_doc_review(client: tauri::State<'_, MyDocClient>, id: u64) -> CommandResult {
    command_result(client.review(id).await)
}

#[tauri::command]
async fn my_doc_mutate(
    client: tauri::State<'_, MyDocClient>,
    action: Mutation,
    body: Value,
) -> CommandResult {
    command_result(client.mutate(action, body).await)
}

#[tauri::command]
async fn my_doc_cancel_appointment(
    client: tauri::State<'_, MyDocClient>,
    id: u64,
    body: Value,
) -> CommandResult {
    command_result(client.cancel_appointment(id, body).await)
}

#[tauri::command]
async fn my_doc_reschedule_appointment(
    client: tauri::State<'_, MyDocClient>,
    id: u64,
    body: Value,
) -> CommandResult {
    command_result(client.reschedule_appointment(id, body).await)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    my_doc::configure_system_locale();

    tauri::Builder::default()
        .manage(MyDocClient::new())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            configure_my_doc_api,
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
