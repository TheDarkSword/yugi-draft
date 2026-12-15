use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::{catalog, index, ready};
use crate::{
    error::{AppError, AppResult},
    profiles::{
        banlist,
        collection::{self, ImportOption},
        profile,
    },
    search::{Category, Context, Query, SearchResult},
    sync::AppState,
    views::{self, CardDetail},
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SearchFacets {
    pub monster_races: Vec<String>,
    pub spell_trap_types: Vec<String>,
    pub archetypes: Vec<String>,
    pub imports: Vec<ImportOption>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct OwnedCard {
    pub detail: CardDetail,
    pub owned: u32,
    pub limit: Option<u8>,
    /// The import that brought the first copy.
    pub obtained: Option<ImportOption>,
    /// Owned, and the first copy was added by hand.
    pub by_hand: bool,
}

#[tauri::command]
pub async fn search(state: State<'_, AppState>, query: Query) -> AppResult<SearchResult> {
    let index = index(&state).await?;
    let user = ready(state.user())?;
    let (data, list) = user.read(|conn| {
        let id =
            profile::active_id(conn)?.ok_or(crate::profiles::UserError::NotFound("profile"))?;
        Ok((
            collection::search_data(conn, id, &query.imports, query.deck)?,
            profile::get(conn, id)?.banlist,
        ))
    })?;
    let context = Context {
        owned: data.owned,
        new_cards: data.new_cards.into_iter().collect(),
        limits: data.limits,
        import_cards: data.import_cards.into_iter().collect(),
        rarities: data.rarities,
        banlist: list.and_then(|info| banlist::find(&info.date)),
    };
    let result = index.run(&query, &context);
    log::debug!("search: {} hits in {} µs", result.hits.len(), result.micros);
    Ok(result)
}

#[tauri::command]
pub async fn search_facets(state: State<'_, AppState>) -> AppResult<SearchFacets> {
    let index = index(&state).await?;
    let user = ready(state.user())?;
    let imports = user.read(|conn| match profile::active_id(conn)? {
        Some(id) => collection::import_options(conn, id),
        None => Ok(Vec::new()),
    })?;
    Ok(SearchFacets {
        monster_races: index.races(Category::Monster),
        spell_trap_types: index.races(Category::Spell),
        archetypes: index.archetypes(),
        imports,
    })
}

#[tauri::command]
/// `deck`: in a Draft profile, the deck whose drafted cards are the ones owned.
pub async fn card_detail(
    state: State<'_, AppState>,
    id: u32,
    deck: Option<u32>,
) -> AppResult<OwnedCard> {
    let catalog = catalog(&state).await?;
    let user = ready(state.user())?;
    let mut detail =
        views::card_detail(&catalog, id).ok_or_else(|| AppError::NotFound("card".into()))?;
    let duel_code = catalog.duel_code(id);
    Ok(user.read(|conn| {
        let Some(profile_id) = profile::active_id(conn)? else {
            return Ok(OwnedCard {
                detail,
                owned: 0,
                limit: None,
                obtained: None,
                by_hand: false,
            });
        };
        let data = collection::search_data(conn, profile_id, &[], deck)?;
        detail.rarity = data.rarities.get(&id).copied().or(detail.rarity);
        let first = collection::first_obtained(conn, profile_id, id)?;
        Ok(OwnedCard {
            owned: data.owned.get(&id).map_or(0, |&(qty, _)| qty),
            limit: data.limits.get(&duel_code).copied(),
            by_hand: matches!(first, Some(None)),
            obtained: first.flatten(),
            detail,
        })
    })?)
}
