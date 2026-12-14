use std::collections::HashSet;

use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::{Active, active};
use crate::{
    catalog::{Catalog, Rarity},
    error::{AppError, AppResult},
    profiles::{
        BackupReason,
        banlist::{self, template},
        profile::{self, FormatPreset},
    },
    sync::AppState,
};

const CANDIDATES: usize = 20;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BanlistRow {
    /// The code limits count against: "treated as" cards share it.
    pub card_id: u32,
    pub name_it: Option<String>,
    pub name_en: String,
    pub rarity: Option<Rarity>,
    /// `None` is unlimited.
    pub limit: Option<u8>,
    /// The limit in the template the profile started from.
    pub template: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BanlistView {
    pub profile_name: String,
    pub preset: FormatPreset,
    /// When the template took effect (`YYYY-MM-DD`); `None` for Unlimited.
    pub effective: Option<String>,
    pub rows: Vec<BanlistRow>,
}

fn row(catalog: &Catalog, card_id: u32, limit: Option<u8>, template: Option<u8>) -> BanlistRow {
    let card = catalog.card(card_id);
    BanlistRow {
        card_id,
        name_it: card.and_then(|c| c.name_it.clone()),
        name_en: card.map_or_else(|| format!("#{card_id}"), |c| c.name_en.clone()),
        rarity: card.and_then(|c| c.md_rarity),
        limit,
        template,
    }
}

#[tauri::command]
pub async fn banlist_view(state: State<'_, AppState>) -> AppResult<BanlistView> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    Ok(user.read(|conn| {
        let profile = profile::get(conn, profile_id)?;
        let rows = banlist::compare(conn, profile_id, profile.preset)?
            .into_iter()
            .map(|r| row(&catalog, r.card, r.now, r.template))
            .collect();
        Ok(BanlistView {
            profile_name: profile.name,
            effective: template(profile.preset).map(|t| t.effective.clone()),
            preset: profile.preset,
            rows,
        })
    })?)
}

/// Cards by name that could be added to the list, one per "treated as" name.
#[tauri::command]
pub async fn banlist_candidates(
    state: State<'_, AppState>,
    query: String,
) -> AppResult<Vec<BanlistRow>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    let (limits, preset) = user.read(|conn| {
        Ok((
            banlist::limits(conn, profile_id)?,
            profile::get(conn, profile_id)?.preset,
        ))
    })?;
    let was = |code: u32| {
        banlist::preset_entries(preset)
            .iter()
            .find(|(card, _)| *card == code)
            .map(|&(_, limit)| limit)
    };
    let mut seen = HashSet::new();
    Ok(catalog
        .find_by_name(&query, CANDIDATES * 2)
        .into_iter()
        .filter(|card| card.frame_type != "token" && card.frame_type != "skill")
        .map(|card| catalog.duel_code(card.id))
        .filter(|code| seen.insert(*code))
        .take(CANDIDATES)
        .map(|code| row(&catalog, code, limits.get(&code).copied(), was(code)))
        .collect())
}

#[tauri::command]
pub async fn banlist_set(
    state: State<'_, AppState>,
    card_id: u32,
    limit: Option<u8>,
) -> AppResult<()> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    if catalog.card(card_id).is_none() {
        return Err(AppError::NotFound("card".into()));
    }
    let code = catalog.duel_code(card_id);
    Ok(user.write(|tx| banlist::set_limit(tx, profile_id, code, limit))?)
}

/// The profile takes another template: its banlist becomes that one, after a backup.
#[tauri::command]
pub async fn banlist_change_preset(
    state: State<'_, AppState>,
    preset: FormatPreset,
) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    user.backup(BackupReason::ChangeBanlist)?;
    Ok(user.write(|tx| {
        profile::set_preset(tx, profile_id, preset)?;
        banlist::reset(tx, profile_id, preset)
    })?)
}

#[tauri::command]
pub async fn banlist_reset(state: State<'_, AppState>) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = active(&state).await?;
    user.backup(BackupReason::ResetBanlist)?;
    Ok(user.write(|tx| {
        let preset = profile::get(tx, profile_id)?.preset;
        banlist::reset(tx, profile_id, preset)
    })?)
}
