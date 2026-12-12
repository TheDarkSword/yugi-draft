use rusqlite::{Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{
    catalog::Catalog,
    decks::{self, Sections},
    profiles::{
        UserResult, import,
        profile::{self, FormatPreset},
        settings,
    },
    ydk,
};

pub const SHOWCASE: &str = include_str!("../resources/tutorial/showcase.ydk");
const SANDBOX: &str = "tutorial_sandbox";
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
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SandboxNames {
    pub profile: String,
    pub deck: String,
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
    let id = if let Some(id) = stored_profile(tx, SANDBOX)? {
        profile::activate(tx, id)?;
        id
    } else {
        let previous = profile::active_id(tx)?;
        let id = profile::create(tx, &names.profile, FormatPreset::Edison)?;
        settings::set(tx, SANDBOX, Some(&id.to_string()))?;
        settings::set(tx, PREVIOUS, previous.map(|p| p.to_string()).as_deref())?;
        id
    };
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

/// Deletes the practice profile and brings back the one that was active before.
pub fn close(tx: &Transaction) -> UserResult<bool> {
    let sandbox = stored_profile(tx, SANDBOX)?;
    let previous = stored_profile(tx, PREVIOUS)?;
    if sandbox.is_none() && settings::get(tx, SANDBOX)?.is_none() {
        return Ok(false);
    }
    if let Some(id) = sandbox {
        profile::delete(tx, id)?;
    }
    if let Some(previous) = previous {
        profile::activate(tx, previous)?;
    }
    settings::set(tx, SANDBOX, None)?;
    settings::set(tx, PREVIOUS, None)?;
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
            .write(|tx| profile::create(tx, "Progression", FormatPreset::Edison))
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
}
