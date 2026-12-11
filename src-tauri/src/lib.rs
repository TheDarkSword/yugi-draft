pub mod commands;
pub mod error;
pub mod ydk;

use tauri::Manager;

/// # Panics
/// If Tauri fails to start, for example when the system `WebView` is missing.
pub fn run() {
    tauri::Builder::default()
        // Must stay the first plugin: a second instance must never open the same databases.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![commands::app_info])
        .run(tauri::generate_context!())
        .expect("failed to start Tauri");
}
