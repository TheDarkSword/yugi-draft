pub mod banlist;
pub mod collection;
pub mod cubes;
pub mod data;
pub mod decks;
pub mod draft;
pub mod profiles;
pub mod search;
pub mod settings;
pub mod tutorial;

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use crate::{
    catalog::Catalog,
    error::{AppError, AppResult},
    profiles::{UserStore, profile},
    search::Index,
    sync::{AppState, SyncStatus},
};

pub const APP_NAME: &str = "Yugi-Draft";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
}

#[tauri::command]
#[must_use]
pub fn app_info() -> AppInfo {
    AppInfo {
        name: APP_NAME.to_owned(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
    }
}

/// The window opens hidden and shows itself once the first screen is drawn, so it never flashes.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands the window over by value"
)]
pub fn app_ready(window: tauri::WebviewWindow) {
    show(&window);
}

pub fn show(window: &tauri::WebviewWindow) {
    if !window.is_visible().unwrap_or(true) {
        let _ = window.show();
        let _ = window.set_focus();
        if let Some(launched) = crate::LAUNCHED.get() {
            log::info!(
                "window shown {} ms after launch",
                launched.elapsed().as_millis()
            );
        }
    }
}

/// Opens the folder with the user's data and its automatic backups.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands the app handle over by value"
)]
pub fn reveal_data_folder(app: tauri::AppHandle) -> AppResult<()> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|err| AppError::NotFound(format!("data folder ({err})")))?;
    tauri_plugin_opener::open_path(dir, None::<&str>)
        .map_err(|err| AppError::Io(std::io::Error::other(err.to_string())))
}

#[tauri::command]
#[must_use]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command state over by value"
)]
pub fn sync_status(state: State<'_, AppState>) -> SyncStatus {
    state.status()
}

fn ready<T>(value: Option<T>) -> AppResult<T> {
    value.ok_or(AppError::NotReady)
}

struct Active {
    user: Arc<UserStore>,
    catalog: Arc<Catalog>,
    profile_id: u32,
}

/// Waits for the catalog while it is still being read at startup.
async fn catalog(state: &AppState) -> AppResult<Arc<Catalog>> {
    state.wait_catalog().await.ok_or(AppError::NotReady)
}

async fn index(state: &AppState) -> AppResult<Arc<Index>> {
    catalog(state).await?;
    ready(state.index())
}

async fn active(state: &AppState) -> AppResult<Active> {
    let user = ready(state.user())?;
    let catalog = catalog(state).await?;
    let profile_id = user
        .read(profile::active_id)?
        .ok_or_else(|| AppError::NotFound("profile".into()))?;
    Ok(Active {
        user,
        catalog,
        profile_id,
    })
}
