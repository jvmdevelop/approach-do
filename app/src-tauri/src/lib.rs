rust_i18n::i18n!("locales", fallback = "en");

mod locale;
mod my_doc;

use my_doc::{ApiError, ApiResponse, Clinic, ClinicRegistry, Mutation, Query, Resource};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Serialize)]
struct CommandError {
    message: String,
    details: Option<String>,
}

impl From<ApiError> for CommandError {
    fn from(error: ApiError) -> Self {
        Self {
            message: error.to_string(),
            details: error.api_message().map(str::to_owned),
        }
    }
}

type Registry<'a> = tauri::State<'a, ClinicRegistry>;
type CommandResult = Result<ApiResponse<Value>, CommandError>;

#[tauri::command]
fn my_doc_clinics(registry: Registry<'_>) -> Vec<Clinic> {
    registry.clinics().to_vec()
}

#[tauri::command]
async fn my_doc_list(
    registry: Registry<'_>,
    clinic: String,
    resource: Resource,
    query: Query,
) -> CommandResult {
    Ok(registry.client(&clinic)?.list(resource, query).await?)
}

#[tauri::command]
async fn my_doc_branch(registry: Registry<'_>, clinic: String, id: u64) -> CommandResult {
    Ok(registry.client(&clinic)?.branch(id).await?)
}

#[tauri::command]
async fn my_doc_review(registry: Registry<'_>, clinic: String, id: u64) -> CommandResult {
    Ok(registry.client(&clinic)?.review(id).await?)
}

#[tauri::command]
async fn my_doc_mutate(
    registry: Registry<'_>,
    clinic: String,
    action: Mutation,
    body: Value,
) -> CommandResult {
    Ok(registry.client(&clinic)?.mutate(action, body).await?)
}

#[tauri::command]
async fn my_doc_cancel_appointment(
    registry: Registry<'_>,
    clinic: String,
    id: u64,
    query: Query,
) -> CommandResult {
    Ok(registry
        .client(&clinic)?
        .cancel_appointment(id, query)
        .await?)
}

#[tauri::command]
async fn my_doc_reschedule_appointment(
    registry: Registry<'_>,
    clinic: String,
    id: u64,
    body: Value,
) -> CommandResult {
    Ok(registry
        .client(&clinic)?
        .reschedule_appointment(id, body)
        .await?)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    locale::configure_system_locale();

    tauri::Builder::default()
        .manage(
            ClinicRegistry::from_environment().expect("invalid MY_DOC_CLINICS / MY_DOC_API_TOKEN"),
        )
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            my_doc_clinics,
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
