mod api;
mod cdb;
mod merge;
pub mod sources;
pub mod store;

use std::{collections::HashMap, path::Path};

use crate::text;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub use api::{ApiCard, ApiCardText, ApiDbVersion, ApiSet, CardInfo};
pub use cdb::CdbRow;
pub use merge::{CardSet, Merged, SetInfo, Sources, merge};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[ts(export)]
pub enum Rarity {
    N,
    R,
    SR,
    UR,
}

impl Rarity {
    #[must_use]
    pub fn from_master_duel(name: &str) -> Option<Self> {
        match name {
            "Common" => Some(Self::N),
            "Rare" => Some(Self::R),
            "Super Rare" => Some(Self::SR),
            "Ultra Rare" => Some(Self::UR),
            _ => None,
        }
    }

    #[must_use]
    pub fn code(self) -> &'static str {
        match self {
            Self::N => "N",
            Self::R => "R",
            Self::SR => "SR",
            Self::UR => "UR",
        }
    }

    #[must_use]
    pub fn from_code(code: &str) -> Option<Self> {
        [Self::N, Self::R, Self::SR, Self::UR]
            .into_iter()
            .find(|r| r.code() == code)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Card {
    pub id: u32,
    pub name_en: String,
    pub name_it: Option<String>,
    pub desc_en: String,
    pub desc_it: Option<String>,
    pub type_line: String,
    pub frame_type: String,
    pub race: Option<String>,
    pub attribute: Option<String>,
    pub archetype: Option<String>,
    pub level: Option<u8>,
    pub atk: Option<i32>,
    pub def: Option<i32>,
    pub scale: Option<u8>,
    pub link_val: Option<u8>,
    pub link_markers: Vec<String>,
    pub md_rarity: Option<Rarity>,
    pub formats: Vec<String>,
    pub tcg_date: Option<String>,
    pub rule_code: Option<u32>,
    pub image_id: u32,
    pub in_cdb: bool,
}

/// A `YYYY-MM-DD` date as the number `YYYYMMDD`, which sorts the same way.
#[must_use]
pub fn day(date: &str) -> Option<u32> {
    let digits: String = date.chars().filter(char::is_ascii_digit).collect();
    if digits.len() == 8 {
        digits.parse().ok()
    } else {
        None
    }
}

const MONSTER_FRAMES: [&str; 6] = ["normal", "effect", "fusion", "ritual", "synchro", "xyz"];
const SPELL_KINDS: [&str; 6] = [
    "Normal",
    "Quick-Play",
    "Continuous",
    "Equip",
    "Field",
    "Ritual",
];
const TRAP_KINDS: [&str; 3] = ["Normal", "Continuous", "Counter"];

impl Card {
    /// Rank of the card's kind in the order of `MDPro3`: Normal, Effect, Fusion, Ritual,
    /// Synchro and Xyz Monsters, then Pendulum and Link Monsters, then Spells and Traps split
    /// by icon.
    #[must_use]
    pub fn kind_order(&self) -> u8 {
        let rank = |kinds: &[&str], kind: &str| {
            let found = kinds.iter().position(|&k| k == kind).unwrap_or(kinds.len());
            u8::try_from(found).unwrap_or(u8::MAX)
        };
        let race = self.race.as_deref().unwrap_or_default();
        match self.frame_type.as_str() {
            "spell" => 30 + rank(&SPELL_KINDS, race),
            "trap" => 40 + rank(&TRAP_KINDS, race),
            "link" => 20,
            frame => match frame.strip_suffix("_pendulum") {
                Some(base) => 10 + rank(&MONSTER_FRAMES, base),
                None => rank(&MONSTER_FRAMES, frame),
            },
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct Catalog {
    db_version: String,
    cards: Vec<Card>,
    index: HashMap<u32, usize>,
    aliases: HashMap<u32, u32>,
    search_names: Vec<String>,
    sets: Vec<SetInfo>,
    card_sets: HashMap<u32, Vec<usize>>,
}

impl Catalog {
    #[must_use]
    pub fn new(db_version: String, mut cards: Vec<Card>, aliases: HashMap<u32, u32>) -> Self {
        cards.sort_unstable_by_key(|card| card.id);
        let index = cards
            .iter()
            .enumerate()
            .map(|(i, card)| (card.id, i))
            .collect();
        let search_names = cards
            .iter()
            .map(|card| {
                let it = card.name_it.as_deref().map_or_default(text::normalize);
                format!("{it}\u{1f}{}", text::normalize(&card.name_en))
            })
            .collect();
        Self {
            db_version,
            cards,
            index,
            aliases,
            search_names,
            ..Self::default()
        }
    }

    /// `card_sets` pairs a card with the name of a set it was printed in.
    #[must_use]
    pub fn with_sets(mut self, sets: Vec<SetInfo>, card_sets: &[(u32, String)]) -> Self {
        let by_name: HashMap<&str, usize> = sets
            .iter()
            .enumerate()
            .map(|(i, set)| (set.name.as_str(), i))
            .collect();
        let mut index: HashMap<u32, Vec<usize>> = HashMap::new();
        for (card, set_name) in card_sets {
            if let Some(&set) = by_name.get(set_name.as_str()) {
                let entry = index.entry(*card).or_default();
                if !entry.contains(&set) {
                    entry.push(set);
                }
            }
        }
        self.card_sets = index;
        self.sets = sets;
        self
    }

    /// The card's first TCG release (`YYYYMMDD`): its own date, or else its earliest TCG set.
    #[must_use]
    pub fn released(&self, card: &Card) -> Option<u32> {
        card.tcg_date.as_deref().and_then(day).or_else(|| {
            self.sets_of(card.id)
                .filter_map(|set| set.tcg_date.as_deref().and_then(day))
                .min()
        })
    }

    pub fn sets_of(&self, card: u32) -> impl Iterator<Item = &SetInfo> {
        self.card_sets
            .get(&card)
            .into_iter()
            .flatten()
            .map(|&i| &self.sets[i])
    }

    /// The card with exactly this English name, ignoring case, accents and punctuation spacing.
    #[must_use]
    pub fn find_by_english_name(&self, name: &str) -> Option<&Card> {
        let wanted = text::normalize(name);
        if wanted.is_empty() {
            return None;
        }
        self.cards
            .iter()
            .find(|card| text::normalize(&card.name_en) == wanted)
    }

    /// Cards whose Italian or English name contains every word of `query`; names starting with
    /// the query come first, then shorter names.
    #[must_use]
    pub fn find_by_name(&self, query: &str, limit: usize) -> Vec<&Card> {
        let query = text::normalize(query);
        if query.is_empty() {
            return Vec::new();
        }
        let words: Vec<&str> = query.split(' ').collect();
        let mut found: Vec<(bool, usize, &Card)> = self
            .search_names
            .iter()
            .zip(&self.cards)
            .filter(|(name, _)| words.iter().all(|word| name.contains(word)))
            .map(|(name, card)| {
                let starts = name.starts_with(&query) || name.contains(&format!("\u{1f}{query}"));
                (!starts, name.len(), card)
            })
            .collect();
        found.sort_unstable_by_key(|&(later, len, card)| (later, len, card.id));
        found
            .into_iter()
            .take(limit)
            .map(|(_, _, card)| card)
            .collect()
    }

    #[must_use]
    pub fn db_version(&self) -> &str {
        &self.db_version
    }

    #[must_use]
    pub fn cards(&self) -> &[Card] {
        &self.cards
    }

    #[must_use]
    pub fn card(&self, id: u32) -> Option<&Card> {
        self.index.get(&id).map(|&i| &self.cards[i])
    }

    /// Base code of any code found in a `.ydk`, alternative artworks included.
    #[must_use]
    pub fn base(&self, code: u32) -> Option<u32> {
        if self.index.contains_key(&code) {
            Some(code)
        } else {
            self.aliases.get(&code).copied()
        }
    }

    /// Code that copy limits and banlists count against (the engine's `rule_code`).
    #[must_use]
    pub fn duel_code(&self, base: u32) -> u32 {
        self.card(base)
            .and_then(|card| card.rule_code)
            .unwrap_or(base)
    }
}

#[derive(Debug, thiserror::Error)]
pub enum BuildError {
    #[error(transparent)]
    Sources(#[from] sources::SourceError),
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Builds the catalog from the downloaded sources into a temporary file, then swaps it in with a
/// rename: an interruption leaves the previous catalog untouched. Blocking.
pub fn rebuild(
    store: &sources::SourceStore,
    db_version: &str,
    cdb_etag: Option<&str>,
    target: &Path,
) -> Result<Catalog, BuildError> {
    let merged = merge(&sources::load(store, db_version)?);
    for warning in &merged.warnings {
        log::warn!("catalog: {warning}");
    }
    let building = target.with_extension("sqlite.building");
    store::write(&building, &merged, cdb_etag)?;
    std::fs::rename(&building, target)?;
    store.remove_other_versions(db_version)?;
    Ok(store::load(target)?)
}

#[cfg(test)]
impl Card {
    pub fn sample(id: u32, tcg_date: Option<&str>) -> Self {
        Self {
            id,
            name_en: format!("Card {id}"),
            name_it: None,
            desc_en: String::new(),
            desc_it: None,
            type_line: "Normal Monster".into(),
            frame_type: "normal".into(),
            race: None,
            attribute: None,
            archetype: None,
            level: None,
            atk: None,
            def: None,
            scale: None,
            link_val: None,
            link_markers: vec![],
            md_rarity: None,
            formats: vec![],
            tcg_date: tcg_date.map(str::to_owned),
            rule_code: None,
            image_id: id,
            in_cdb: true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "needs YUGI_DRAFT_SOURCES pointing to downloaded sources"]
    fn builds_from_real_sources() {
        let root = std::env::var("YUGI_DRAFT_SOURCES").unwrap();
        let store = sources::SourceStore::new(&root);
        let version = std::env::var("YUGI_DRAFT_DB_VERSION").unwrap();
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("catalog.sqlite");

        let start = std::time::Instant::now();
        let merged = merge(&sources::load(&store, &version).unwrap());
        let merged_in = start.elapsed();
        store::write(&target, &merged, None).unwrap();
        let written_in = start.elapsed();
        let catalog = store::load(&target).unwrap();
        let loaded_in = start.elapsed();

        let edison = catalog
            .cards()
            .iter()
            .filter(|c| c.formats.iter().any(|f| f == "Edison"));
        let (edison_total, edison_no_it) = edison.fold((0, 0), |(t, n), c| {
            (t + 1, n + usize::from(c.name_it.is_none()))
        });
        println!(
            "cards {} · aliases {} · not in cdb {} · without Italian {} · Edison {edison_total} (no Italian {edison_no_it}) · warnings {}",
            catalog.cards().len(),
            merged.aliases.len(),
            catalog.cards().iter().filter(|c| !c.in_cdb).count(),
            catalog
                .cards()
                .iter()
                .filter(|c| c.name_it.is_none())
                .count(),
            merged.warnings.len(),
        );
        println!("merge {merged_in:?} · write {written_in:?} · load {loaded_in:?}");
        for warning in merged.warnings.iter().take(5) {
            println!("  {warning}");
        }
        assert_eq!(catalog.base(46_986_420), Some(46_986_414));
        assert_eq!(catalog.base(83_764_719), Some(83_764_718));
        assert_eq!(catalog.duel_code(80_316_585), 76_812_113);
        assert_eq!(catalog.base(5_405_695), None);
    }

    #[test]
    fn kinds_follow_the_mdpro3_order() {
        let kinds = [
            ("normal", None),
            ("effect", None),
            ("fusion", None),
            ("ritual", None),
            ("synchro", None),
            ("xyz", None),
            ("normal_pendulum", None),
            ("effect_pendulum", None),
            ("xyz_pendulum", None),
            ("link", None),
            ("spell", Some("Normal")),
            ("spell", Some("Quick-Play")),
            ("spell", Some("Continuous")),
            ("spell", Some("Equip")),
            ("spell", Some("Field")),
            ("spell", Some("Ritual")),
            ("trap", Some("Normal")),
            ("trap", Some("Continuous")),
            ("trap", Some("Counter")),
        ];
        let order: Vec<u8> = kinds
            .iter()
            .map(|&(frame, race)| {
                let mut card = Card::sample(1, None);
                card.frame_type = frame.into();
                card.race = race.map(str::to_owned);
                card.kind_order()
            })
            .collect();
        assert!(order.is_sorted_by(|a, b| a < b), "{order:?}");
    }
}
