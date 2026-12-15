use std::{collections::HashMap, path::PathBuf};

use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::{Active, active, cubes::known};
use crate::{
    catalog::{Catalog, Rarity},
    decks::rules::is_extra_deck,
    draft::{
        cubes::{self, CubeKey},
        engine::{self, PoolCard, PoolProblem},
        package::{self, ImportChoices, PackagePreview},
        rarity,
        rules::{self, DraftRules, RulesProblem},
        session::{self, DraftReview, DraftState, DraftSummary},
    },
    error::{AppError, AppResult},
    images::queue::Priority,
    profiles::{
        BackupReason, UserStore,
        profile::{self, ProfileKind},
    },
    sync::AppState,
};

const CANDIDATES: usize = 20;

/// A card whose rarity the profile changed, or could change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RarityRow {
    pub card_id: u32,
    pub name_it: Option<String>,
    pub name_en: String,
    pub master_duel: Option<Rarity>,
    /// The rarity given by hand; `None` when the card keeps Master Duel's.
    pub rarity: Option<Rarity>,
}

fn row(catalog: &Catalog, card_id: u32, rarity: Option<Rarity>) -> Option<RarityRow> {
    let card = catalog.card(card_id)?;
    Some(RarityRow {
        card_id,
        name_it: card.name_it.clone(),
        name_en: card.name_en.clone(),
        master_duel: card.md_rarity,
        rarity,
    })
}

/// The active profile, which must be a Draft one.
async fn draft_profile(state: &AppState) -> AppResult<Active> {
    let active = active(state).await?;
    active
        .user
        .read(|conn| profile::expect_kind(conn, active.profile_id, ProfileKind::Draft))?;
    Ok(active)
}

#[tauri::command]
pub async fn rarity_view(state: State<'_, AppState>) -> AppResult<Vec<RarityRow>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = draft_profile(&state).await?;
    let overrides = user.read(|conn| rarity::overrides(conn, profile_id))?;
    Ok(overrides
        .into_iter()
        .filter_map(|(card, rarity)| row(&catalog, card, Some(rarity)))
        .collect())
}

#[tauri::command]
pub async fn rarity_candidates(
    state: State<'_, AppState>,
    query: String,
) -> AppResult<Vec<RarityRow>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = draft_profile(&state).await?;
    let overrides = user.read(|conn| rarity::overrides(conn, profile_id))?;
    Ok(catalog
        .find_by_name(&query, CANDIDATES * 2)
        .into_iter()
        .filter(|card| card.frame_type != "token" && card.frame_type != "skill")
        .take(CANDIDATES)
        .filter_map(|card| row(&catalog, card.id, overrides.get(&card.id).copied()))
        .collect())
}

#[tauri::command]
pub async fn rarity_set(
    state: State<'_, AppState>,
    card_id: u32,
    rarity: Option<Rarity>,
) -> AppResult<()> {
    let Active {
        user,
        catalog,
        profile_id,
    } = draft_profile(&state).await?;
    let card = catalog
        .base(card_id)
        .ok_or_else(|| AppError::NotFound("card".into()))?;
    Ok(user.write(|tx| rarity::set(tx, profile_id, card, rarity))?)
}

/// Copies another Draft profile's rarities here: replacing these (after a backup) or joining them.
#[tauri::command]
pub async fn rarity_copy_from(
    state: State<'_, AppState>,
    from: u32,
    replace: bool,
) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    if replace {
        user.backup(BackupReason::CopyRarities)?;
    }
    Ok(user.write(|tx| {
        profile::expect_kind(tx, from, ProfileKind::Draft)?;
        let source = rarity::overrides(tx, from)?;
        rarity::apply(tx, profile_id, &source, replace)
    })?)
}

#[tauri::command]
pub async fn draft_rules(state: State<'_, AppState>) -> AppResult<DraftRules> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    Ok(user.read(|conn| rules::load(conn, profile_id))?)
}

/// What is wrong with rules being edited, to explain it before they are saved.
#[tauri::command]
#[must_use]
pub fn draft_rules_check(rules: DraftRules) -> Vec<RulesProblem> {
    rules.problems()
}

#[tauri::command]
pub async fn draft_rules_save(state: State<'_, AppState>, rules: DraftRules) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    Ok(user.write(|tx| rules::save(tx, profile_id, &rules))?)
}

/// The cube's cards as a Draft sees them, with the profile's rarities as they are now.
fn pool(
    user: &UserStore,
    catalog: &Catalog,
    profile_id: u32,
    key: &CubeKey,
) -> AppResult<(String, Vec<PoolCard>)> {
    let (cube, overrides) =
        user.read(|conn| Ok((cubes::get(conn, key)?, rarity::overrides(conn, profile_id)?)))?;
    let cards = known(catalog, &cube.cards)
        .into_iter()
        .filter_map(|id| catalog.card(id))
        .map(|card| PoolCard {
            id: card.id,
            rarity: rarity::of(card, &overrides),
            extra: is_extra_deck(card),
        })
        .collect();
    Ok((cube.name, cards))
}

#[tauri::command]
pub async fn draft_current(state: State<'_, AppState>) -> AppResult<Option<DraftState>> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    Ok(user.read(|conn| session::current(conn, profile_id))?)
}

/// Why the profile's rules cannot be drafted on this cube; empty when they can.
#[tauri::command]
pub async fn draft_check(state: State<'_, AppState>, key: String) -> AppResult<Vec<PoolProblem>> {
    let Active {
        user,
        catalog,
        profile_id,
    } = draft_profile(&state).await?;
    let key = CubeKey::parse(&key)?;
    let (_, cards) = pool(&user, &catalog, profile_id, &key)?;
    let rules = user.read(|conn| rules::load(conn, profile_id))?;
    Ok(engine::check(&cards, &rules))
}

#[tauri::command]
pub async fn draft_start(state: State<'_, AppState>, key: String) -> AppResult<DraftState> {
    let Active {
        user,
        catalog,
        profile_id,
    } = draft_profile(&state).await?;
    let key = CubeKey::parse(&key)?;
    let (name, cards) = pool(&user, &catalog, profile_id, &key)?;
    if let Some(images) = state.images() {
        images.prioritize(cards.iter().map(|card| card.id), Priority::Owned);
    }
    Ok(user.write(|tx| {
        let rules = rules::load(tx, profile_id)?;
        session::start(tx, profile_id, &name, cards, rules, &mut rand::rng())
    })?)
}

#[tauri::command]
pub async fn draft_pick(state: State<'_, AppState>, card_id: u32) -> AppResult<DraftState> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    Ok(user.write(|tx| session::pick(tx, profile_id, card_id, &mut rand::rng()))?)
}

#[tauri::command]
pub async fn draft_abandon(state: State<'_, AppState>) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    Ok(user.write(|tx| session::abandon(tx, profile_id))?)
}

/// Makes the deck of a complete Draft and gives its id.
#[tauri::command]
pub async fn draft_finish(state: State<'_, AppState>, name: String) -> AppResult<u32> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    Ok(user.write(|tx| session::finish(tx, profile_id, &name))?)
}

#[tauri::command]
pub async fn drafts_history(state: State<'_, AppState>) -> AppResult<Vec<DraftSummary>> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    Ok(user.read(|conn| session::history(conn, profile_id))?)
}

#[tauri::command]
pub async fn draft_review(state: State<'_, AppState>, draft_id: u32) -> AppResult<DraftReview> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    Ok(user.read(|conn| session::review(conn, profile_id, draft_id))?)
}

#[tauri::command]
pub async fn draft_delete(
    state: State<'_, AppState>,
    draft_id: u32,
    with_decks: bool,
) -> AppResult<()> {
    let Active {
        user, profile_id, ..
    } = draft_profile(&state).await?;
    user.backup(BackupReason::DeleteDraft)?;
    Ok(user.write(|tx| session::delete(tx, profile_id, draft_id, with_decks))?)
}

/// `path` comes from the system save dialog; bundled cubes in `cubes` are left out.
#[tauri::command]
pub async fn package_export(
    state: State<'_, AppState>,
    path: String,
    cubes: Vec<String>,
    rarities: bool,
    rules: bool,
) -> AppResult<String> {
    let Active {
        user,
        catalog,
        profile_id,
    } = draft_profile(&state).await?;
    let keys = cubes
        .iter()
        .map(|key| CubeKey::parse(key))
        .collect::<Result<Vec<_>, _>>()?;
    let mut package = user.read(|conn| package::build(conn, profile_id, &keys, rarities, rules))?;
    for cube in &mut package.cubes {
        cube.cards = known(&catalog, &cube.cards);
    }
    let mut path = PathBuf::from(path);
    if path.extension().is_none() {
        path.set_extension("yugidraft");
    }
    tokio::fs::write(&path, package::to_text(&package)?).await?;
    Ok(path.to_string_lossy().into_owned())
}

/// The package's cubes keep only the cards this catalog knows, by their base code.
async fn read_package(catalog: &Catalog, path: &str) -> AppResult<package::Package> {
    let size = tokio::fs::metadata(path).await?.len();
    if size > package::MAX_BYTES {
        return Err(AppError::InvalidData(
            "the file is too large to be a package".into(),
        ));
    }
    let text = tokio::fs::read_to_string(path).await?;
    let mut package = package::parse(&text)?;
    for cube in &mut package.cubes {
        let mut cards: Vec<u32> = cube
            .cards
            .iter()
            .filter_map(|&id| catalog.base(id))
            .collect();
        cards.sort_unstable();
        cards.dedup();
        cube.cards = cards;
    }
    if let Some(rarities) = &mut package.rarities {
        *rarities = rarities
            .iter()
            .filter_map(|(&id, &rarity)| catalog.base(id).map(|base| (base, rarity)))
            .collect::<HashMap<_, _>>();
    }
    Ok(package)
}

#[tauri::command]
pub async fn package_preview(
    state: State<'_, AppState>,
    path: String,
) -> AppResult<PackagePreview> {
    let Active {
        user,
        catalog,
        profile_id,
    } = draft_profile(&state).await?;
    let package = read_package(&catalog, &path).await?;
    Ok(user.read(|conn| package::preview(conn, profile_id, &package))?)
}

#[tauri::command]
pub async fn package_import(
    state: State<'_, AppState>,
    path: String,
    choices: ImportChoices,
) -> AppResult<()> {
    let Active {
        user,
        catalog,
        profile_id,
    } = draft_profile(&state).await?;
    let package = read_package(&catalog, &path).await?;
    user.backup(BackupReason::ImportPackage)?;
    Ok(user.write(|tx| package::import(tx, profile_id, &package, &choices))?)
}
