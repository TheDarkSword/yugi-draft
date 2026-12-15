use rand::{SeedableRng, rngs::StdRng};
use rusqlite::{Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{
    catalog::{Catalog, Rarity},
    decks::{self, Sections, rules::is_extra_deck},
    draft::{
        cubes::{self, CubeKey},
        engine::{self, PoolCard},
        rules::DraftRules,
        session,
    },
    profiles::{UserResult, banlist, import, profile, settings},
    ydk,
};

pub const SHOWCASE: &str = include_str!("../resources/tutorial/showcase.ydk");
const SANDBOX: &str = "tutorial_sandbox";
const DRAFT_SANDBOX: &str = "tutorial_draft_sandbox";
/// The practice Draft is the same every time, so the guide can talk about it.
const DEMO_SEED: u64 = 2002;
const PREVIOUS: &str = "tutorial_previous";
const DEMO_MIN_MAIN: usize = 10;
const DEMO_MAIN: &[u32] = &[
    89_631_139, 46_986_414, 70_781_052, 77_585_513, 91_152_256, 91_152_256, 40_640_057, 54_652_250,
    70_095_154, 70_095_154, 71_625_222, 88_819_587, 88_819_587, 97_017_120, 97_017_120, 83_011_277,
    83_011_277, 76_812_113, 76_812_113, 5_318_639, 19_613_556, 24_094_653, 4_206_964, 4_206_964,
    56_120_475, 56_120_475, 44_095_762,
];
const DEMO_EXTRA: &[u32] = &[41_462_083, 66_889_139];

/// How far the practice profile must be set up for a chapter that may be started on its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SandboxStage {
    Profile,
    Collection,
    Deck,
    /// A practice Draft profile, with one Draft already done on the Goat cube.
    Draft,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SandboxNames {
    pub profile: String,
    pub deck: String,
    pub draft_profile: String,
    pub draft_deck: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Sandbox {
    pub profile_id: u32,
    pub deck_id: Option<u32>,
    pub showcase: String,
}

#[must_use]
pub fn showcase_cards() -> Vec<u32> {
    ydk::parse(SHOWCASE).deck.codes().collect()
}

/// Creates the practice profile on first use and makes it the active one; the profile that was
/// active before is remembered for `close`.
pub fn open(
    tx: &Transaction,
    catalog: &Catalog,
    stage: SandboxStage,
    names: &SandboxNames,
) -> UserResult<(u32, Option<u32>)> {
    if stage == SandboxStage::Draft {
        return open_draft(tx, catalog, names);
    }
    let id = enter(tx, SANDBOX, |tx| {
        profile::create(tx, &names.profile, Some(banlist::EDISON))
    })?;
    if stage >= SandboxStage::Collection && !has_imports(tx, id)? {
        import_showcase(tx, catalog, id)?;
    }
    let deck = if stage == SandboxStage::Deck {
        Some(demo_deck(tx, id, &names.deck)?)
    } else {
        None
    };
    Ok((id, deck))
}

/// Makes the practice profile stored under `key` the active one, creating it on first use. The
/// user's own profile is remembered for `close`, unless a practice one is active already.
fn enter(
    tx: &Transaction,
    key: &str,
    create: impl FnOnce(&Transaction) -> UserResult<u32>,
) -> UserResult<u32> {
    if let Some(id) = stored_profile(tx, key)? {
        profile::activate(tx, id)?;
        return Ok(id);
    }
    let active = profile::active_id(tx)?;
    let mut practising = false;
    for other in [SANDBOX, DRAFT_SANDBOX] {
        practising |= active.is_some() && stored_profile(tx, other)? == active;
    }
    if !practising {
        settings::set(tx, PREVIOUS, active.map(|p| p.to_string()).as_deref())?;
    }
    let id = create(tx)?;
    settings::set(tx, key, Some(&id.to_string()))?;
    Ok(id)
}

/// The practice Draft profile, with one Draft done on the Goat cube and its deck; a Draft left
/// half done there is dropped, so the chapter starts from the choice of the cube.
fn open_draft(
    tx: &Transaction,
    catalog: &Catalog,
    names: &SandboxNames,
) -> UserResult<(u32, Option<u32>)> {
    let id = enter(tx, DRAFT_SANDBOX, |tx| {
        profile::create_draft(tx, &names.draft_profile)
    })?;
    if session::current(tx, id)?.is_some() {
        session::abandon(tx, id)?;
    }
    if let Some(deck) = decks::list(tx, id)?.first() {
        return Ok((id, Some(deck.id)));
    }
    let cube = cubes::get(tx, &CubeKey::Fixed("goat".into()))?;
    let mut ids: Vec<u32> = cube.cards.iter().filter_map(|&c| catalog.base(c)).collect();
    ids.sort_unstable();
    ids.dedup();
    let pool: Vec<PoolCard> = ids
        .into_iter()
        .filter_map(|card| catalog.card(card))
        .map(|card| PoolCard {
            id: card.id,
            rarity: card.md_rarity.unwrap_or(Rarity::N),
            extra: is_extra_deck(card),
        })
        .collect();
    let rules = DraftRules::default();
    if !engine::check(&pool, &rules).is_empty() {
        return Ok((id, None));
    }
    let mut rng = StdRng::seed_from_u64(DEMO_SEED);
    let mut state = session::start(tx, id, &cube.name, pool, rules, &mut rng)?;
    while let Some(offer) = state.offer {
        state = session::pick(tx, id, offer.cards[0], &mut rng)?;
    }
    Ok((id, Some(session::finish(tx, id, &names.draft_deck)?)))
}

/// Deletes the practice profiles and brings back the one that was active before.
pub fn close(tx: &Transaction) -> UserResult<bool> {
    let sandboxes = [
        stored_profile(tx, SANDBOX)?,
        stored_profile(tx, DRAFT_SANDBOX)?,
    ];
    let previous = stored_profile(tx, PREVIOUS)?;
    let remembered =
        settings::get(tx, SANDBOX)?.is_some() || settings::get(tx, DRAFT_SANDBOX)?.is_some();
    if sandboxes.iter().all(Option::is_none) && !remembered {
        return Ok(false);
    }
    for id in sandboxes.into_iter().flatten() {
        profile::delete(tx, id)?;
    }
    if let Some(previous) = previous {
        profile::activate(tx, previous)?;
    }
    for key in [SANDBOX, DRAFT_SANDBOX, PREVIOUS] {
        settings::set(tx, key, None)?;
    }
    Ok(true)
}

fn stored_profile(conn: &Connection, key: &str) -> UserResult<Option<u32>> {
    let Some(id) = settings::get(conn, key)?.and_then(|v| v.parse::<u32>().ok()) else {
        return Ok(None);
    };
    Ok(conn
        .query_row("SELECT id FROM profiles WHERE id = ?1", [id], |r| r.get(0))
        .optional()?)
}

fn has_imports(conn: &Connection, profile_id: u32) -> UserResult<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM imports WHERE profile_id = ?1)",
        [profile_id],
        |r| r.get(0),
    )?)
}

fn import_showcase(tx: &Transaction, catalog: &Catalog, profile_id: u32) -> UserResult<()> {
    let bytes = SHOWCASE.as_bytes();
    let preview = import::preview(tx, catalog, profile_id, bytes, |_| true)?;
    let request = import::ImportRequest {
        path: String::new(),
        set_name: preview.sets.first().map(|s| s.name.clone()),
        episode: preview.suggested_episode,
        file_hash: preview.file_hash,
        note: None,
    };
    import::confirm(tx, catalog, profile_id, bytes, &request)?;
    Ok(())
}

/// A deck big enough for test hands and statistics: the user's own if they built one.
fn demo_deck(tx: &Transaction, profile_id: u32, name: &str) -> UserResult<u32> {
    let built = decks::list(tx, profile_id)?
        .into_iter()
        .map(|d| decks::get(tx, profile_id, d.id))
        .collect::<UserResult<Vec<_>>>()?
        .into_iter()
        .filter(|d| d.sections.main.len() >= DEMO_MIN_MAIN)
        .max_by_key(|d| d.id);
    if let Some(deck) = built {
        return Ok(deck.id);
    }
    let sections = Sections {
        main: DEMO_MAIN.to_vec(),
        extra: DEMO_EXTRA.to_vec(),
        side: Vec::new(),
    };
    decks::create(tx, profile_id, name, &sections)
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;
    use crate::{
        catalog::Card,
        profiles::{UserStore, collection, test_store},
    };

    fn catalog() -> Catalog {
        let parsed = ydk::parse(SHOWCASE).deck;
        let mut cards: Vec<Card> = parsed
            .main
            .iter()
            .map(|&id| Card::sample(id, None))
            .collect();
        cards.extend(parsed.extra.iter().map(|&id| Card {
            frame_type: "fusion".into(),
            ..Card::sample(id, None)
        }));
        cards.sort_by_key(|c| c.id);
        cards.dedup_by_key(|c| c.id);
        Catalog::new("v".into(), cards, HashMap::new())
    }

    fn names() -> SandboxNames {
        SandboxNames {
            profile: "Tutorial".into(),
            deck: "Deck di Vael".into(),
            draft_profile: "Draft di Vael".into(),
            draft_deck: "Goat Cube · Deck di Vael".into(),
        }
    }

    fn open_at(store: &UserStore, stage: SandboxStage) -> (u32, Option<u32>) {
        store
            .write(|tx| open(tx, &catalog(), stage, &names()))
            .unwrap()
    }

    #[test]
    fn showcase_box_is_a_valid_export() {
        let parsed = ydk::parse(SHOWCASE);
        assert_eq!(parsed.invalid_lines.len(), 0);
        assert_eq!(parsed.deck.main.len(), 54);
        assert_eq!(parsed.deck.extra.len(), 3);
    }

    #[test]
    fn demo_deck_uses_only_showcase_copies() {
        let mut owned: HashMap<u32, usize> = HashMap::new();
        for code in showcase_cards() {
            *owned.entry(code).or_default() += 1;
        }
        for code in DEMO_MAIN.iter().chain(DEMO_EXTRA) {
            let used = DEMO_MAIN
                .iter()
                .chain(DEMO_EXTRA)
                .filter(|c| *c == code)
                .count();
            assert!(used <= owned[code], "{code}");
        }
    }

    #[test]
    fn opens_once_and_restores_the_previous_profile() {
        let (_dir, store) = test_store();
        let real = store
            .write(|tx| profile::create(tx, "Progression", Some(banlist::EDISON)))
            .unwrap();
        let (sandbox, deck) = open_at(&store, SandboxStage::Profile);
        assert_ne!(sandbox, real);
        assert_eq!(deck, None);
        assert_eq!(store.read(profile::active_id).unwrap(), Some(sandbox));

        store.write(|tx| profile::activate(tx, real)).unwrap();
        assert_eq!(open_at(&store, SandboxStage::Profile).0, sandbox);
        assert_eq!(store.read(profile::active_id).unwrap(), Some(sandbox));

        assert!(store.write(close).unwrap());
        assert_eq!(store.read(profile::active_id).unwrap(), Some(real));
        assert_eq!(store.read(profile::list).unwrap().len(), 1);
        assert!(!store.write(close).unwrap());
    }

    #[test]
    fn prepares_collection_and_deck_only_once() {
        let (_dir, store) = test_store();
        let (sandbox, _) = open_at(&store, SandboxStage::Collection);
        open_at(&store, SandboxStage::Collection);
        let owned: u32 = store
            .read(|c| collection::owned(c, sandbox))
            .unwrap()
            .values()
            .map(|o| o.qty)
            .sum();
        assert_eq!(owned, 57);

        let (_, deck) = open_at(&store, SandboxStage::Deck);
        let deck = deck.unwrap();
        assert_eq!(open_at(&store, SandboxStage::Deck).1, Some(deck));
        let sections = store
            .read(|c| decks::get(c, sandbox, deck))
            .unwrap()
            .sections;
        assert_eq!(sections.main.len(), DEMO_MAIN.len());
        assert_eq!(sections.extra.len(), DEMO_EXTRA.len());
    }

    #[test]
    fn closing_on_first_launch_leaves_no_profile() {
        let (_dir, store) = test_store();
        open_at(&store, SandboxStage::Deck);
        assert!(store.write(close).unwrap());
        assert_eq!(store.read(profile::list).unwrap().len(), 0);
        assert_eq!(store.read(profile::active_id).unwrap(), None);
    }

    #[test]
    fn forgets_a_practice_profile_the_user_deleted() {
        let (_dir, store) = test_store();
        let (sandbox, _) = open_at(&store, SandboxStage::Profile);
        store.write(|tx| profile::delete(tx, sandbox)).unwrap();
        assert!(store.write(close).unwrap());
        assert!(!store.write(close).unwrap());
    }

    /// The Goat cube's cards, the Extra Deck ones as Fusions, so the practice Draft can be made.
    fn draft_catalog(store: &UserStore) -> Catalog {
        let goat = store
            .read(|c| cubes::get(c, &CubeKey::Fixed("goat".into())))
            .unwrap();
        let cards = goat
            .cards
            .iter()
            .enumerate()
            .map(|(i, &id)| Card {
                frame_type: if i % 10 == 0 { "fusion" } else { "effect" }.into(),
                ..Card::sample(id, None)
            })
            .collect();
        Catalog::new("v".into(), cards, HashMap::new())
    }

    #[test]
    fn the_draft_practice_has_one_draft_done_and_goes_away_with_the_other() {
        let (_dir, store) = test_store();
        let real = store
            .write(|tx| profile::create(tx, "Progression", Some(banlist::EDISON)))
            .unwrap();
        let (_, _) = open_at(&store, SandboxStage::Profile);
        let catalog = draft_catalog(&store);
        let open_draft = || {
            store
                .write(|tx| open(tx, &catalog, SandboxStage::Draft, &names()))
                .unwrap()
        };
        let (practice, deck) = open_draft();
        let deck = deck.unwrap();
        assert_eq!(store.read(profile::active_id).unwrap(), Some(practice));
        let made = store.read(|c| decks::get(c, practice, deck)).unwrap();
        assert_eq!(
            (
                made.name.as_str(),
                made.sections.main.len(),
                made.sections.extra.len()
            ),
            ("Goat Cube · Deck di Vael", 40, 15)
        );
        assert_eq!(open_draft(), (practice, Some(deck)));
        assert_eq!(
            store.read(|c| session::history(c, practice)).unwrap().len(),
            1
        );

        assert!(store.write(close).unwrap());
        assert_eq!(store.read(profile::active_id).unwrap(), Some(real));
        assert_eq!(store.read(profile::list).unwrap().len(), 1);
    }
}
