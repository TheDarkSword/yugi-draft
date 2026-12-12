use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use ts_rs::TS;

use super::{APP_NAME, ready};
use crate::{
    error::{AppError, AppResult},
    profiles::{UserStore, settings},
    search::Language,
    sync::AppState,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExportSettings {
    pub folder: String,
    pub is_default: bool,
}

/// `Documents/Yugi-Draft/Deck`, unless the user picked another folder.
pub(super) fn export_folder(app: &AppHandle, user: &UserStore) -> AppResult<PathBuf> {
    match user.read(|conn| settings::get(conn, settings::EXPORT_FOLDER))? {
        Some(folder) => Ok(PathBuf::from(folder)),
        None => default_folder(app),
    }
}

fn default_folder(app: &AppHandle) -> AppResult<PathBuf> {
    let paths = app.path();
    let documents = paths
        .document_dir()
        .or_else(|_| paths.home_dir().map(|home| home.join("Documents")))
        .map_err(|err| AppError::NotFound(format!("documents folder ({err})")))?;
    Ok(documents.join(APP_NAME).join("Deck"))
}

fn export_settings_of(app: &AppHandle, user: &UserStore) -> AppResult<ExportSettings> {
    let custom = user.read(|conn| settings::get(conn, settings::EXPORT_FOLDER))?;
    Ok(ExportSettings {
        is_default: custom.is_none(),
        folder: export_folder(app, user)?.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub async fn export_settings(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<ExportSettings> {
    let user = ready(state.user())?;
    export_settings_of(&app, &user)
}

/// `None` goes back to the default folder.
#[tauri::command]
pub async fn export_folder_set(
    app: AppHandle,
    state: State<'_, AppState>,
    folder: Option<String>,
) -> AppResult<ExportSettings> {
    let user = ready(state.user())?;
    if let Some(folder) = &folder {
        let path = Path::new(folder);
        if !path.is_absolute() {
            return Err(AppError::InvalidData(
                "the export folder must be an absolute path".into(),
            ));
        }
        tokio::fs::create_dir_all(path).await?;
    }
    user.write(|tx| settings::set(tx, settings::EXPORT_FOLDER, folder.as_deref()))?;
    export_settings_of(&app, &user)
}

/// Shows an exported file in the file manager, or opens the export folder when `path` is `None`.
#[tauri::command]
pub async fn reveal_export(
    app: AppHandle,
    state: State<'_, AppState>,
    path: Option<String>,
) -> AppResult<()> {
    let result = if let Some(path) = path {
        let path = PathBuf::from(path);
        let is_ydk = path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("ydk"));
        if !is_ydk || !path.is_file() {
            return Err(AppError::NotFound("exported file".into()));
        }
        tauri_plugin_opener::reveal_item_in_dir(path)
    } else {
        let user = ready(state.user())?;
        let folder = export_folder(&app, &user)?;
        tokio::fs::create_dir_all(&folder).await?;
        tauri_plugin_opener::open_path(folder, None::<&str>)
    };
    result.map_err(|err| AppError::Io(std::io::Error::other(err.to_string())))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Preferences {
    /// Texts, dates and numbers of the interface.
    pub ui: Language,
    /// Card names and effects, also for search and sorting by name.
    pub cards: Language,
    pub check_updates: bool,
}

fn language(value: Option<&str>) -> Language {
    match value {
        Some("en") => Language::En,
        _ => Language::It,
    }
}

fn tag(language: Language) -> &'static str {
    match language {
        Language::It => "it",
        Language::En => "en",
    }
}

#[tauri::command]
pub async fn preferences(state: State<'_, AppState>) -> AppResult<Preferences> {
    let user = ready(state.user())?;
    Ok(user.read(|conn| {
        Ok(Preferences {
            ui: language(settings::get(conn, settings::UI_LANGUAGE)?.as_deref()),
            cards: language(settings::get(conn, settings::CARD_LANGUAGE)?.as_deref()),
            check_updates: settings::get(conn, settings::CHECK_UPDATES)?.as_deref()
                != Some("false"),
        })
    })?)
}

#[tauri::command]
pub async fn preferences_set(
    state: State<'_, AppState>,
    preferences: Preferences,
) -> AppResult<()> {
    let user = ready(state.user())?;
    Ok(user.write(|tx| {
        settings::set(tx, settings::UI_LANGUAGE, Some(tag(preferences.ui)))?;
        settings::set(tx, settings::CARD_LANGUAGE, Some(tag(preferences.cards)))?;
        let check = if preferences.check_updates {
            "true"
        } else {
            "false"
        };
        settings::set(tx, settings::CHECK_UPDATES, Some(check))
    })?)
}
