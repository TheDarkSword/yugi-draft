use std::{collections::HashMap, path::Path};

use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::{Active, active};
use crate::{
    catalog::{Card, Catalog, Rarity},
    decks::rules::is_extra_deck,
    draft::{
        csv,
        cubes::{self, Cube, CubeKey, FixedOrigin},
        rarity,
    },
    error::{AppError, AppResult},
    images::queue::Priority,
    profiles::{BackupReason, import::MAX_FILE_BYTES},
    sync::AppState,
    views::RarityCounts,
};

const CANDIDATES: usize = 20;

/// A card of a cube with the rarity it has in the active profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CubeCard {
    pub id: u32,
    pub name_it: Option<String>,
    pub name_en: String,
    pub frame_type: String,
    pub rarity: Rarity,
    /// Master Duel's rarity, when the profile gave the card another one or it has none.
    pub master_duel: Option<Rarity>,
    pub changed: bool,
    pub extra: bool,
    /// `MDPro3` knows the card, so a deck with it can be exported.
    pub exportable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CubeSummary {
    /// `fixed-goat` for a bundled cube, the number of one the user made.
    pub key: String,
    pub name: String,
    pub description: String,
    pub fixed: Option<FixedOrigin>,
    pub cover_card_id: Option<u32>,
    pub cards: u32,
    pub main: u32,
    pub extra: u32,
    pub rarity: RarityCounts,
    pub unexportable: u32,
    pub without_rarity: u32,
    pub updated_at: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CubeView {
    pub summary: CubeSummary,
    pub cards: Vec<CubeCard>,
}

/// What a CSV holds once read against the catalog.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CsvPreview {
    /// The file's name, offered as the cube's.
    pub name: String,
    pub cards: Vec<u32>,
    /// Lines whose code was unknown but whose name matched a card.
    pub by_name: u32,
    /// Lines matched by neither code nor name, as written in the file, each once.
    pub unknown: Vec<String>,
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// Tokens and Skill cards never go in a deck, so neither in a cube.
fn deckable(card: &Card) -> bool {
    card.frame_type != "token" && card.frame_type != "skill"
}

fn cube_card(card: &Card, rarities: &HashMap<u32, Rarity>) -> CubeCard {
    let changed = rarities.contains_key(&card.id);
    CubeCard {
        id: card.id,
        name_it: card.name_it.clone(),
        name_en: card.name_en.clone(),
        frame_type: card.frame_type.clone(),
        rarity: rarity::of(card, rarities),
        master_duel: card.md_rarity,
        changed,
        extra: is_extra_deck(card),
        exportable: card.in_cdb,
    }
}

/// The cube with its cards as base codes.
fn normalized(catalog: &Catalog, mut cube: Cube) -> Cube {
    cube.cards = known(catalog, &cube.cards);
    cube.cover_card_id = cube.cover_card_id.and_then(|id| catalog.base(id));
    cube
}

fn summary(catalog: &Catalog, cube: &Cube, rarities: &HashMap<u32, Rarity>) -> CubeSummary {
    let mut summary = CubeSummary {
        key: cube.key.to_string(),
        name: cube.name.clone(),
        description: cube.description.clone(),
        fixed: cube.fixed.clone(),
        cover_card_id: cube.cover_card_id,
        cards: count(cube.cards.len()),
        main: 0,
        extra: 0,
        rarity: RarityCounts::default(),
        unexportable: 0,
        without_rarity: 0,
        updated_at: cube.updated_at,
    };
    for card in cube.cards.iter().filter_map(|&id| catalog.card(id)) {
        if is_extra_deck(card) {
            summary.extra += 1;
        } else {
            summary.main += 1;
        }
        summary.rarity.add(Some(rarity::of(card, rarities)), 1);
        summary.unexportable += u32::from(!card.in_cdb);
        summary.without_rarity +=
            u32::from(card.md_rarity.is_none() && !rarities.contains_key(&card.id));
    }
    summary
}

fn rarities(user: &crate::profiles::UserStore, profile_id: u32) -> AppResult<HashMap<u32, Rarity>> {
    Ok(user.read(|conn| rarity::overrides(conn, profile_id))?)
}

/// Base codes of deckable cards the catalog knows, each once: an alternative artwork counts as
/// its card, the rest is left out.
pub(super) fn known(catalog: &Catalog, ids: &[u32]) -> Vec<u32> {
    let mut known: Vec<u32> = ids
        .iter()
        .filter_map(|&id| catalog.base(id))
        .filter(|&id| catalog.card(id).is_some_and(deckable))
        .collect();
    known.sort_unstable();
    known.dedup();
    known
}

#[tauri::command]
pub async fn cubes_list(state: State<'_, AppState>) -> AppResult<Vec<CubeSummary>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    let rarities = rarities(&user, profile_id)?;
    let cubes = user.read(cubes::list)?;
    Ok(cubes
        .into_iter()
        .map(|cube| summary(&catalog, &normalized(&catalog, cube), &rarities))
        .collect())
}

/// Its cards come first in the image queue, since they are about to be shown.
#[tauri::command]
pub async fn cube_open(state: State<'_, AppState>, key: String) -> AppResult<CubeView> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    let key = CubeKey::parse(&key)?;
    let rarities = rarities(&user, profile_id)?;
    let cube = normalized(&catalog, user.read(|conn| cubes::get(conn, &key))?);
    if let Some(images) = state.images() {
        images.prioritize(cube.cards.iter().copied(), Priority::Owned);
    }
    Ok(CubeView {
        summary: summary(&catalog, &cube, &rarities),
        cards: cube
            .cards
            .iter()
            .filter_map(|&id| catalog.card(id))
            .map(|card| cube_card(card, &rarities))
            .collect(),
    })
}

#[tauri::command]
pub async fn cube_create(
    state: State<'_, AppState>,
    name: String,
    description: String,
    cards: Vec<u32>,
) -> AppResult<String> {
    let Active { user, catalog, .. } = active(&state).await?;
    let cards = known(&catalog, &cards);
    let id = user.write(|tx| cubes::create(tx, &name, &description, None, &cards))?;
    Ok(CubeKey::Custom(id).to_string())
}

#[tauri::command]
pub async fn cube_clone(
    state: State<'_, AppState>,
    key: String,
    name: String,
) -> AppResult<String> {
    let Active { user, catalog, .. } = active(&state).await?;
    let key = CubeKey::parse(&key)?;
    let id = user.write(|tx| {
        let original = normalized(&catalog, cubes::get(tx, &key)?);
        cubes::create(
            tx,
            &name,
            &original.description,
            original.cover_card_id,
            &original.cards,
        )
    })?;
    Ok(CubeKey::Custom(id).to_string())
}

#[tauri::command]
pub async fn cube_update(
    state: State<'_, AppState>,
    key: String,
    name: String,
    description: String,
    cover_card_id: Option<u32>,
) -> AppResult<()> {
    let Active { user, .. } = active(&state).await?;
    let key = CubeKey::parse(&key)?;
    Ok(user.write(|tx| cubes::update(tx, &key, &name, &description, cover_card_id))?)
}

#[tauri::command]
pub async fn cube_add(state: State<'_, AppState>, key: String, ids: Vec<u32>) -> AppResult<()> {
    let Active { user, catalog, .. } = active(&state).await?;
    let key = CubeKey::parse(&key)?;
    let cards = known(&catalog, &ids);
    Ok(user.write(|tx| cubes::add_cards(tx, &key, &cards))?)
}

#[tauri::command]
pub async fn cube_remove(state: State<'_, AppState>, key: String, ids: Vec<u32>) -> AppResult<()> {
    let Active { user, .. } = active(&state).await?;
    let key = CubeKey::parse(&key)?;
    Ok(user.write(|tx| cubes::remove_cards(tx, &key, &ids))?)
}

#[tauri::command]
pub async fn cube_delete(state: State<'_, AppState>, key: String) -> AppResult<()> {
    let Active { user, .. } = active(&state).await?;
    let key = CubeKey::parse(&key)?;
    user.backup(BackupReason::DeleteCube)?;
    Ok(user.write(|tx| cubes::delete(tx, &key))?)
}

/// Cards by name to add to a cube, with the rarity they have in the active profile.
#[tauri::command]
pub async fn cube_candidates(
    state: State<'_, AppState>,
    query: String,
) -> AppResult<Vec<CubeCard>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = active(&state).await?;
    let rarities = rarities(&user, profile_id)?;
    Ok(catalog
        .find_by_name(&query, CANDIDATES * 2)
        .into_iter()
        .filter(|card| deckable(card))
        .take(CANDIDATES)
        .map(|card| cube_card(card, &rarities))
        .collect())
}

/// Reads a cube list exported by `YGOPRODeck`. Unknown codes are matched by English name; what
/// matches nothing is listed.
#[tauri::command]
pub async fn cube_import_preview(
    state: State<'_, AppState>,
    path: String,
) -> AppResult<CsvPreview> {
    let Active { catalog, .. } = active(&state).await?;
    let bytes = tokio::fs::read(&path).await?;
    if bytes.len() > MAX_FILE_BYTES {
        return Err(AppError::InvalidData(
            "the file is too large to be a cube list".into(),
        ));
    }
    let rows = csv::parse(&String::from_utf8_lossy(&bytes));
    if rows.is_empty() {
        return Err(AppError::InvalidData("the file holds no cards".into()));
    }
    let mut cards = Vec::new();
    let mut by_name = 0;
    let mut unknown = Vec::new();
    for row in rows {
        let by_code = row
            .code
            .and_then(|code| catalog.base(code))
            .filter(|&id| catalog.card(id).is_some_and(deckable));
        if let Some(id) = by_code {
            cards.push(id);
        } else if let Some(card) = catalog
            .find_by_english_name(&row.name)
            .filter(|card| deckable(card))
        {
            cards.push(card.id);
            by_name += 1;
        } else {
            let line = if row.name.is_empty() {
                row.code.map_or_else(String::new, |c| c.to_string())
            } else {
                row.name
            };
            if !unknown.contains(&line) {
                unknown.push(line);
            }
        }
    }
    cards.sort_unstable();
    cards.dedup();
    let name = Path::new(&path)
        .file_stem()
        .map(|s| {
            s.to_string_lossy()
                .trim()
                .chars()
                .take(cubes::MAX_NAME)
                .collect()
        })
        .filter(|s: &String| !s.is_empty())
        .unwrap_or_else(|| "Cube".to_owned());
    Ok(CsvPreview {
        name,
        cards,
        by_name,
        unknown,
    })
}

/// "Save as": `path` comes from the system save dialog. The file imports on `YGOPRODeck` too.
#[tauri::command]
pub async fn cube_export(
    state: State<'_, AppState>,
    key: String,
    path: String,
) -> AppResult<String> {
    let Active { user, catalog, .. } = active(&state).await?;
    let key = CubeKey::parse(&key)?;
    let cube = normalized(&catalog, user.read(|conn| cubes::get(conn, &key))?);
    let text = csv::write(
        cube.cards
            .iter()
            .filter_map(|&id| catalog.card(id))
            .map(|card| (card.id, card.name_en.as_str(), card.type_line.as_str())),
    );
    let mut path = std::path::PathBuf::from(path);
    if path.extension().is_none() {
        path.set_extension("csv");
    }
    tokio::fs::write(&path, text).await?;
    Ok(path.to_string_lossy().into_owned())
}
