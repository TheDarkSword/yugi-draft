use std::path::Path;

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use ts_rs::TS;

use super::ready;
use crate::{
    error::{AppError, AppResult},
    images::VerifyReport,
    paths::DataPaths,
    profiles::{BackupFile, BackupReason, UserStore, settings},
    sync::AppState,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DataInfo {
    pub folder: String,
    #[ts(type = "number")]
    pub images: u64,
    #[ts(type = "number")]
    pub thumbnails: u64,
    #[ts(type = "number")]
    pub catalog: u64,
    #[ts(type = "number")]
    pub user: u64,
}

fn folder_size(dir: &Path) -> u64 {
    std::fs::read_dir(dir).map_or(0, |entries| {
        entries
            .filter_map(Result::ok)
            .filter_map(|entry| entry.metadata().ok())
            .filter(std::fs::Metadata::is_file)
            .map(|metadata| metadata.len())
            .sum()
    })
}

fn file_size(path: &Path) -> u64 {
    std::fs::metadata(path).map_or(0, |m| m.len())
}

#[tauri::command]
pub async fn data_info(app: AppHandle) -> AppResult<DataInfo> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|err| AppError::NotFound(format!("data folder ({err})")))?;
    let paths = DataPaths::new(root);
    let info = tauri::async_runtime::spawn_blocking(move || {
        let user = paths.user_db();
        let wal = user.with_extension("sqlite-wal");
        DataInfo {
            folder: paths.root().to_string_lossy().into_owned(),
            images: folder_size(&paths.full_images()),
            thumbnails: folder_size(&paths.thumbnails()),
            catalog: file_size(&paths.catalog_db()),
            user: file_size(&user) + file_size(&wal),
        }
    })
    .await
    .map_err(|err| AppError::Io(std::io::Error::other(err.to_string())))?;
    Ok(info)
}

fn save_report(user: &UserStore, report: &VerifyReport) -> AppResult<()> {
    let json =
        serde_json::to_string(report).map_err(|err| AppError::InvalidData(err.to_string()))?;
    Ok(user.write(|tx| settings::set(tx, settings::LAST_VERIFY, Some(&json)))?)
}

/// Recomputes every image's SHA-256 and remembers the result; damaged files wait for `repair_images`.
#[tauri::command]
pub async fn verify_images(state: State<'_, AppState>) -> AppResult<VerifyReport> {
    let images = ready(state.images())?;
    let user = ready(state.user())?;
    let report = images.verify_all().await;
    save_report(&user, &report)?;
    Ok(report)
}

#[tauri::command]
pub async fn last_verify(state: State<'_, AppState>) -> AppResult<Option<VerifyReport>> {
    let user = ready(state.user())?;
    let stored = user.read(|conn| settings::get(conn, settings::LAST_VERIFY))?;
    Ok(stored.and_then(|json| serde_json::from_str(&json).ok()))
}

#[tauri::command]
pub async fn repair_images(state: State<'_, AppState>) -> AppResult<Option<VerifyReport>> {
    let images = ready(state.images())?;
    let user = ready(state.user())?;
    let Some(mut report) = last_verify(state).await? else {
        return Ok(None);
    };
    images.repair(&report.damaged);
    report.repaired = true;
    save_report(&user, &report)?;
    Ok(Some(report))
}

#[tauri::command]
pub async fn backups_list(state: State<'_, AppState>) -> AppResult<Vec<BackupFile>> {
    Ok(ready(state.user())?.backups()?)
}

#[tauri::command]
pub async fn backup_create(state: State<'_, AppState>) -> AppResult<()> {
    ready(state.user())?.backup(BackupReason::Manual)?;
    Ok(())
}

/// The current state is saved first, so the restore can be undone from the same list.
#[tauri::command]
pub async fn backup_restore(state: State<'_, AppState>, name: String) -> AppResult<()> {
    Ok(ready(state.user())?.restore(&name)?)
}
