use std::path::Path;

use serde::Serialize;
use tauri::{AppHandle, State};
use ts_rs::TS;

use super::{Active, active, settings::export_folder};
use crate::{
    decks::{
        self, Deck, DeckSummary, MAX_NAME, Sections,
        export::{self, Outcome},
        rules::{DeckCard, DeckCheck, Rules},
    },
    error::{AppError, AppResult},
    profiles::{
        BackupReason,
        import::MAX_FILE_BYTES,
        profile::{self, ProfileKind},
    },
    sync::AppState,
};

const MAX_SAVED_CARDS: usize = 500;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeckListItem {
    #[serde(flatten)]
    pub summary: DeckSummary,
    pub valid: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeckView {
    pub deck: Deck,
    pub cards: Vec<DeckCard>,
    pub check: DeckCheck,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeckImported {
    pub id: u32,
    /// Codes the catalog does not know, left out of the deck.
    pub unknown: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum ExportResult {
    Written { path: String },
    Exists { path: String },
}

fn view(rules: &Rules, deck: Deck) -> DeckView {
    let mut ids: Vec<u32> = deck.sections.codes().collect();
    ids.sort_unstable();
    ids.dedup();
    DeckView {
        cards: ids.into_iter().filter_map(|id| rules.card(id)).collect(),
        check: rules.check(&deck.sections),
        deck,
    }
}

#[tauri::command]
pub async fn decks_list(state: State<'_, AppState>) -> AppResult<Vec<DeckListItem>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    Ok(user.read(|conn| {
        decks::list(conn, profile_id)?
            .into_iter()
            .map(|summary| {
                let rules = Rules::load(conn, &catalog, profile_id, Some(summary.id))?;
                let deck = decks::get(conn, profile_id, summary.id)?;
                Ok(DeckListItem {
                    valid: rules.check(&deck.sections).valid,
                    summary,
                })
            })
            .collect()
    })?)
}

#[tauri::command]
pub async fn deck_open(state: State<'_, AppState>, deck_id: u32) -> AppResult<DeckView> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    Ok(user.read(|conn| {
        let rules = Rules::load(conn, &catalog, profile_id, Some(deck_id))?;
        Ok(view(&rules, decks::get(conn, profile_id, deck_id)?))
    })?)
}

#[tauri::command]
/// `deck`: in a Draft profile, the deck whose drafted cards are the ones owned.
pub async fn deck_cards(
    state: State<'_, AppState>,
    ids: Vec<u32>,
    deck: Option<u32>,
) -> AppResult<Vec<DeckCard>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    let rules = user.read(|conn| Rules::load(conn, &catalog, profile_id, deck))?;
    Ok(ids.into_iter().filter_map(|id| rules.card(id)).collect())
}

#[tauri::command]
pub async fn deck_save(
    state: State<'_, AppState>,
    deck_id: u32,
    sections: Sections,
) -> AppResult<DeckCheck> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    if sections.len() > MAX_SAVED_CARDS {
        return Err(AppError::InvalidData("too many cards in the deck".into()));
    }
    Ok(user.write(|tx| {
        decks::save(tx, profile_id, deck_id, &sections)?;
        Ok(Rules::load(tx, &catalog, profile_id, Some(deck_id))?.check(&sections))
    })?)
}

#[tauri::command]
pub async fn deck_create(state: State<'_, AppState>, name: String) -> AppResult<u32> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    Ok(user.write(|tx| {
        profile::expect_kind(tx, profile_id, ProfileKind::Progression)?;
        decks::create(tx, profile_id, &name, &Sections::default())
    })?)
}

#[tauri::command]
pub async fn deck_duplicate(
    state: State<'_, AppState>,
    deck_id: u32,
    name: String,
) -> AppResult<u32> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    Ok(user.write(|tx| decks::duplicate(tx, profile_id, deck_id, &name))?)
}

#[tauri::command]
pub async fn deck_rename(state: State<'_, AppState>, deck_id: u32, name: String) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    Ok(user.write(|tx| decks::rename(tx, profile_id, deck_id, &name))?)
}

#[tauri::command]
pub async fn deck_delete(state: State<'_, AppState>, deck_id: u32) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    user.backup(BackupReason::DeleteDeck)?;
    Ok(user.write(|tx| decks::delete(tx, profile_id, deck_id))?)
}

#[tauri::command]
pub async fn deck_set_cover(
    state: State<'_, AppState>,
    deck_id: u32,
    card_id: Option<u32>,
) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    Ok(user.write(|tx| decks::set_cover(tx, profile_id, deck_id, card_id))?)
}

/// A new deck named after the file. Cards the profile does not own stay in, marked as missing.
#[tauri::command]
pub async fn deck_import(state: State<'_, AppState>, path: String) -> AppResult<DeckImported> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    let bytes = tokio::fs::read(&path).await?;
    if bytes.len() > MAX_FILE_BYTES {
        return Err(AppError::InvalidData(
            "the file is too large to be a .ydk".into(),
        ));
    }
    let read = decks::read_ydk(&catalog, &String::from_utf8_lossy(&bytes));
    if read.sections.is_empty() {
        return Err(AppError::InvalidData(
            "the file contains no known card codes".into(),
        ));
    }
    let stem = Path::new(&path)
        .file_stem()
        .map(|s| s.to_string_lossy().trim().chars().take(MAX_NAME).collect())
        .filter(|s: &String| !s.is_empty())
        .unwrap_or_else(|| "Deck".to_owned());
    let id = user.write(|tx| {
        profile::expect_kind(tx, profile_id, ProfileKind::Progression)?;
        decks::create(tx, profile_id, &stem, &read.sections)
    })?;
    Ok(DeckImported {
        id,
        unknown: read.unknown,
    })
}

#[tauri::command]
pub async fn deck_export(
    app: AppHandle,
    state: State<'_, AppState>,
    deck_id: u32,
    overwrite: bool,
) -> AppResult<ExportResult> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    let deck = user.read(|conn| decks::get(conn, profile_id, deck_id))?;
    let folder = export_folder(&app, &user)?;
    let outcome = export::to_folder(&folder, &deck.name, &deck.sections, overwrite)?;
    Ok(match outcome {
        Outcome::Written(path) => ExportResult::Written {
            path: path.to_string_lossy().into_owned(),
        },
        Outcome::Exists(path) => ExportResult::Exists {
            path: path.to_string_lossy().into_owned(),
        },
    })
}

/// "Save as": `path` comes from the system save dialog.
#[tauri::command]
pub async fn deck_export_to(
    state: State<'_, AppState>,
    deck_id: u32,
    path: String,
) -> AppResult<String> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    let deck = user.read(|conn| decks::get(conn, profile_id, deck_id))?;
    let written = export::to_path(Path::new(&path), &deck.sections)?;
    Ok(written.to_string_lossy().into_owned())
}
