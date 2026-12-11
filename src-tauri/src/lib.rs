pub mod catalog;
pub mod commands;
pub mod db;
pub mod error;
pub mod images;
pub mod net;
pub mod paths;
pub mod sync;
pub mod ydk;

use tauri::Manager;
use tauri_plugin_log::{RotationStrategy, log::LevelFilter};

pub fn run() {
    let app = tauri::Builder::default()
        // Must stay the first plugin: a second instance must never open the same databases.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(LevelFilter::Info)
                .level_for("hyper_util", LevelFilter::Warn)
                .level_for("reqwest", LevelFilter::Warn)
                .rotation_strategy(RotationStrategy::KeepSome(5))
                .max_file_size(2_000_000)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(sync::AppState::default())
        .register_asynchronous_uri_scheme_protocol("card", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let path = request.uri().path().to_owned();
            tauri::async_runtime::spawn(async move {
                let images = app.state::<sync::AppState>().images();
                responder.respond(images::protocol::respond(images.as_deref(), &path).await);
            });
        })
        .setup(|app| sync::start(app.handle()))
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::sync_status,
            commands::verify_images
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Tauri");

    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event
            && let Some(images) = app.state::<sync::AppState>().images()
        {
            images.shutdown();
        }
    });
}
