use std::collections::HashMap;

use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::{Active, active, catalog, ready};
use crate::{
    draft::rarity,
    error::{AppError, AppResult},
    images::queue::Priority,
    profiles::{
        BackupReason,
        collection::{self, ClearImpact, DeckImpact, HistoryEntry},
        import::{self, ImportPreview, ImportRequest},
        profile::{self, Profile},
    },
    sync::AppState,
    views::{CardEntry, RarityCounts, card_entries},
};

const FIND_LIMIT: usize = 20;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CollectionOverview {
    pub profile: Profile,
    pub total: u32,
    pub distinct: u32,
    pub imports: u32,
    pub rarity: RarityCounts,
    pub latest_import: Option<u32>,
}

#[tauri::command]
pub async fn collection_overview(state: State<'_, AppState>) -> AppResult<CollectionOverview> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    Ok(user.read(|conn| {
        let owned = collection::owned(conn, profile_id)?;
        let mut rarity = RarityCounts::default();
        for (&card, entry) in &owned {
            rarity.add(catalog.card(card).and_then(|c| c.md_rarity), entry.qty);
        }
        let imports: u32 = conn.query_row(
            "SELECT COUNT(*) FROM imports WHERE profile_id = ?1",
            [profile_id],
            |r| r.get(0),
        )?;
        Ok(CollectionOverview {
            profile: profile::get(conn, profile_id)?,
            total: owned.values().map(|o| o.qty).sum(),
            distinct: u32::try_from(owned.len()).unwrap_or(u32::MAX),
            imports,
            rarity,
            latest_import: collection::latest_import(conn, profile_id)?,
        })
    })?)
}

#[tauri::command]
pub async fn collection_history(state: State<'_, AppState>) -> AppResult<Vec<HistoryEntry>> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    Ok(user.read(|conn| collection::history(conn, profile_id))?)
}

/// The cards of an import; `isNew` marks the ones the profile got for the first time with it.
#[tauri::command]
pub async fn import_cards(state: State<'_, AppState>, import_id: u32) -> AppResult<Vec<CardEntry>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    Ok(user.read(|conn| {
        let owned = collection::owned(conn, profile_id)?;
        let cards = collection::import_cards(conn, profile_id, import_id)?;
        Ok(card_entries(
            &catalog,
            cards.into_iter().map(|(card, qty)| {
                (
                    card,
                    qty,
                    owned
                        .get(&card)
                        .is_some_and(|o| o.first_import == Some(import_id)),
                )
            }),
        ))
    })?)
}

#[tauri::command]
pub async fn import_preview(state: State<'_, AppState>, path: String) -> AppResult<ImportPreview> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    let bytes = tokio::fs::read(&path).await?;
    let images = state.images();
    let has_image = |card| images.as_ref().is_some_and(|i| i.has(card));
    Ok(user.read(|conn| import::preview(conn, &catalog, profile_id, &bytes, has_image))?)
}

#[tauri::command]
pub async fn import_confirm(state: State<'_, AppState>, request: ImportRequest) -> AppResult<u32> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    let bytes = tokio::fs::read(&request.path).await?;
    let (import_id, cards) =
        user.write(|tx| import::confirm(tx, &catalog, profile_id, &bytes, &request))?;
    if let Some(images) = state.images() {
        images.prioritize(cards, Priority::Owned);
    }
    Ok(import_id)
}

#[tauri::command]
pub async fn import_undo_impact(
    state: State<'_, AppState>,
    import_id: u32,
) -> AppResult<Vec<DeckImpact>> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    Ok(user.read(|conn| collection::undo_impact(conn, profile_id, import_id))?)
}

#[tauri::command]
pub async fn import_undo(state: State<'_, AppState>, import_id: u32) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    user.backup(BackupReason::UndoImport)?;
    Ok(user.write(|tx| collection::undo_import(tx, profile_id, import_id))?)
}

#[tauri::command]
pub async fn collection_clear_impact(state: State<'_, AppState>) -> AppResult<ClearImpact> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    Ok(user.read(|conn| collection::clear_impact(conn, profile_id))?)
}

#[tauri::command]
pub async fn collection_clear(state: State<'_, AppState>) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    user.read(|conn| collection::clear_impact(conn, profile_id))?;
    user.backup(BackupReason::DeleteCollection)?;
    Ok(user.write(|tx| collection::clear(tx, profile_id))?)
}

#[tauri::command]
pub async fn manual_change(
    state: State<'_, AppState>,
    card_id: u32,
    qty: i32,
    reason: Option<String>,
) -> AppResult<()> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    if catalog.card(card_id).is_none() {
        return Err(AppError::NotFound("card".into()));
    }
    user.write(|tx| collection::add_manual(tx, profile_id, card_id, qty, reason.as_deref()))?;
    Ok(())
}

#[tauri::command]
pub async fn manual_undo(state: State<'_, AppState>, movement_id: u32) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    Ok(user.write(|tx| collection::undo_manual(tx, profile_id, movement_id))?)
}

/// Quick lookup by name for the manual change form; `qty` is how many the profile owns.
#[tauri::command]
pub async fn cards_find(state: State<'_, AppState>, query: String) -> AppResult<Vec<CardEntry>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    let owned = user.read(|conn| collection::owned(conn, profile_id))?;
    let found = catalog.find_by_name(&query, FIND_LIMIT);
    let mut entries = card_entries(
        &catalog,
        found
            .iter()
            .map(|card| (card.id, owned.get(&card.id).map_or(0, |o| o.qty), false)),
    );
    let order: Vec<u32> = found.iter().map(|card| card.id).collect();
    entries.sort_by_key(|entry| order.iter().position(|&id| id == entry.id));
    Ok(entries)
}

#[tauri::command]
/// With the rarities the active Draft profile gave by hand, if any.
pub async fn cards_lookup(state: State<'_, AppState>, ids: Vec<u32>) -> AppResult<Vec<CardEntry>> {
    let catalog = catalog(&state).await?;
    let user = ready(state.user())?;
    let rarities = user.read(|conn| match profile::active_id(conn)? {
        Some(id) => rarity::overrides(conn, id),
        None => Ok(HashMap::new()),
    })?;
    let mut entries = card_entries(&catalog, ids.into_iter().map(|id| (id, 0, false)));
    for entry in &mut entries {
        entry.rarity = rarities.get(&entry.id).copied().or(entry.rarity);
    }
    Ok(entries)
}
