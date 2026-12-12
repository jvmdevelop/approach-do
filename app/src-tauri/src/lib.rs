mod documents;
mod gateway;
mod lock;
mod passwords;

use gateway::Gateway;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Gateway::from_environment())
        .plugin(passwords::init())
        .plugin(lock::init())
        .plugin(documents::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            gateway::gateway_configured,
            gateway::gateway_url,
            gateway::gateway_request,
            passwords::save_password,
            lock::vault_get,
            lock::vault_set,
            lock::vault_delete,
            lock::biometric_kind,
            lock::biometric_check,
            documents::print_html,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
