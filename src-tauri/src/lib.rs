pub mod catalog;
pub mod commands;
pub mod db;
pub mod decks;
pub mod draft;
pub mod error;
pub mod images;
pub mod net;
pub mod paths;
pub mod profiles;
pub mod search;
pub mod sync;
pub mod text;
pub mod tutorial;
pub mod views;
pub mod ydk;

use std::{sync::OnceLock, time::Instant};

use tauri::{Manager, path::BaseDirectory};
use tauri_plugin_log::{RotationStrategy, log::LevelFilter};

static LAUNCHED: OnceLock<Instant> = OnceLock::new();
const SHOW_FALLBACK: std::time::Duration = std::time::Duration::from_secs(4);

fn logger<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_log::Builder::new()
        .level(LevelFilter::Info)
        .level_for("hyper_util", LevelFilter::Warn)
        .level_for("reqwest", LevelFilter::Warn)
        .rotation_strategy(RotationStrategy::KeepSome(5))
        .max_file_size(2_000_000)
        .build()
}

/// Starts the data services; the window shows itself once drawn, or after a few seconds anyway.
fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    sync::start(app.handle())?;
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SHOW_FALLBACK).await;
        if let Some(window) = handle.get_webview_window("main") {
            commands::show(&window);
        }
    });
    Ok(())
}

/// Every command the interface can call.
fn handler() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        commands::app_info,
        commands::app_ready,
        commands::reveal_data_folder,
        commands::sync_status,
        commands::data::verify_images,
        commands::data::last_verify,
        commands::data::repair_images,
        commands::data::data_info,
        commands::data::backups_list,
        commands::data::backup_create,
        commands::data::backup_restore,
        commands::profiles::profiles_list,
        commands::profiles::profile_create,
        commands::profiles::profile_rename,
        commands::profiles::profile_set_archived,
        commands::profiles::profile_delete,
        commands::profiles::profile_activate,
        commands::collection::collection_overview,
        commands::collection::collection_history,
        commands::collection::import_cards,
        commands::collection::import_preview,
        commands::collection::import_confirm,
        commands::collection::import_undo_impact,
        commands::collection::import_undo,
        commands::collection::collection_clear_impact,
        commands::collection::collection_clear,
        commands::collection::manual_change,
        commands::collection::manual_undo,
        commands::collection::cards_find,
        commands::collection::cards_lookup,
        commands::search::search,
        commands::search::search_facets,
        commands::search::card_detail,
        commands::banlist::banlist_view,
        commands::banlist::banlist_candidates,
        commands::banlist::banlist_set,
        commands::banlist::banlist_reset,
        commands::banlist::banlist_lists,
        commands::banlist::banlist_change,
        commands::banlist::banlist_set_mode,
        commands::banlist::banlist_set_traditional,
        commands::cubes::cubes_list,
        commands::cubes::cube_open,
        commands::cubes::cube_create,
        commands::cubes::cube_clone,
        commands::cubes::cube_update,
        commands::cubes::cube_add,
        commands::cubes::cube_remove,
        commands::cubes::cube_delete,
        commands::cubes::cube_candidates,
        commands::cubes::cube_import_preview,
        commands::cubes::cube_export,
        commands::draft::rarity_view,
        commands::draft::rarity_candidates,
        commands::draft::rarity_set,
        commands::draft::rarity_copy_from,
        commands::draft::draft_rules,
        commands::draft::draft_rules_check,
        commands::draft::draft_rules_save,
        commands::draft::draft_current,
        commands::draft::draft_check,
        commands::draft::draft_start,
        commands::draft::draft_pick,
        commands::draft::draft_abandon,
        commands::draft::draft_finish,
        commands::draft::drafts_history,
        commands::draft::draft_review,
        commands::draft::draft_delete,
        commands::draft::package_export,
        commands::draft::package_preview,
        commands::draft::package_import,
        commands::decks::decks_list,
        commands::decks::deck_open,
        commands::decks::deck_cards,
        commands::decks::deck_save,
        commands::decks::deck_create,
        commands::decks::deck_duplicate,
        commands::decks::deck_rename,
        commands::decks::deck_delete,
        commands::decks::deck_set_cover,
        commands::decks::deck_import,
        commands::decks::deck_export,
        commands::decks::deck_export_to,
        commands::settings::export_settings,
        commands::settings::export_folder_set,
        commands::settings::reveal_export,
        commands::settings::preferences,
        commands::settings::preferences_set,
        commands::tutorial::tutorial_sandbox,
        commands::tutorial::tutorial_sandbox_close
    ]
}

pub fn run() {
    LAUNCHED.get_or_init(Instant::now);
    let app = tauri::Builder::default()
        // Must stay the first plugin: a second instance must never open the same databases.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(logger())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_tutorial::Builder::new()
                .base_directory(BaseDirectory::AppLocalData)
                .build(),
        )
        .manage(sync::AppState::default())
        .register_asynchronous_uri_scheme_protocol("card", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let path = request.uri().path().to_owned();
            tauri::async_runtime::spawn(async move {
                let images = app.state::<sync::AppState>().images();
                responder.respond(images::protocol::respond(images.as_deref(), &path).await);
            });
        })
        .setup(setup)
        .invoke_handler(handler())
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
