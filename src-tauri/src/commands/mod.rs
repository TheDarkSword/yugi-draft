pub mod collection;
pub mod profiles;
pub mod search;

use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use crate::{
    error::{AppError, AppResult},
    images::VerifyReport,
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

#[tauri::command]
#[must_use]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command state over by value"
)]
pub fn sync_status(state: State<'_, AppState>) -> SyncStatus {
    state.status()
}

#[tauri::command]
pub async fn verify_images(state: State<'_, AppState>) -> AppResult<VerifyReport> {
    let images = ready(state.images())?;
    Ok(images.verify_all().await)
}

fn ready<T>(value: Option<T>) -> AppResult<T> {
    value.ok_or(AppError::NotReady)
}
