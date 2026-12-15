mod index;

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{catalog::Rarity, profiles::banlist::Banlist};

pub use index::Index;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Category {
    Monster,
    Spell,
    Trap,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum MonsterType {
    Normal,
    Effect,
    Ritual,
    Fusion,
    Synchro,
    Xyz,
    Pendulum,
    Link,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Ability {
    Tuner,
    Flip,
    Gemini,
    Spirit,
    Toon,
    Union,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SortKey {
    #[default]
    Default,
    Name,
    Atk,
    Def,
    Level,
    Rarity,
    Obtained,
    Quantity,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Language {
    #[default]
    It,
    En,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Range {
    pub min: Option<i32>,
    pub max: Option<i32>,
}

impl Range {
    fn contains(self, value: Option<i32>) -> bool {
        if self.min.is_none() && self.max.is_none() {
            return true;
        }
        value.is_some_and(|v| {
            self.min.is_none_or(|min| v >= min) && self.max.is_none_or(|max| v <= max)
        })
    }
}

/// Values inside one group are alternatives; different groups must all match.
#[expect(
    clippy::struct_excessive_bools,
    reason = "independent switches of the search form"
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct Query {
    pub text: String,
    pub in_effect: bool,
    pub categories: Vec<Category>,
    pub monster_types: Vec<MonsterType>,
    pub abilities: Vec<Ability>,
    pub attributes: Vec<String>,
    pub races: Vec<String>,
    pub spell_trap_types: Vec<String>,
    pub level: Range,
    pub atk: Range,
    pub def: Range,
    pub rarities: Vec<Rarity>,
    /// Banlist status: 0, 1, 2, or 3 for cards not on the list.
    pub limits: Vec<u8>,
    pub archetypes: Vec<String>,
    pub imports: Vec<u32>,
    pub only_new: bool,
    pub owned: Range,
    pub whole_format: bool,
    pub sort: SortKey,
    pub descending: bool,
    pub language: Language,
    /// In a Draft profile, the deck whose drafted cards are the ones owned.
    pub deck: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SearchHit {
    pub id: u32,
    pub qty: u32,
    pub rarity: Option<Rarity>,
    pub limit: Option<u8>,
    pub is_new: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SearchResult {
    pub hits: Vec<SearchHit>,
    pub copies: u32,
    pub micros: u32,
}

/// What the search needs from the active profile.
#[derive(Debug, Clone, Default)]
pub struct Context {
    /// Owned copies and the order in which each card first arrived (lower = earlier).
    pub owned: HashMap<u32, (u32, u32)>,
    pub new_cards: HashSet<u32>,
    /// Banlist limits keyed by the code copies count against (`Catalog::duel_code`).
    pub limits: HashMap<u32, u8>,
    pub import_cards: HashSet<u32>,
    /// The profile's list, whose format bounds the cards of the whole format.
    pub banlist: Option<&'static Banlist>,
    /// Rarities a Draft profile gave by hand, in place of Master Duel's.
    pub rarities: HashMap<u32, Rarity>,
}

impl Context {
    #[must_use]
    pub fn rarity(&self, card: u32, master_duel: Option<Rarity>) -> Option<Rarity> {
        self.rarities.get(&card).copied().or(master_duel)
    }
}
