use serde::Serialize;
use ts_rs::TS;

use crate::catalog::{Catalog, Rarity};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CardEntry {
    pub id: u32,
    pub name_it: Option<String>,
    pub name_en: String,
    pub rarity: Option<Rarity>,
    pub frame_type: String,
    pub qty: u32,
    pub is_new: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RarityCounts {
    pub ur: u32,
    pub sr: u32,
    pub r: u32,
    pub n: u32,
}

impl RarityCounts {
    pub fn add(&mut self, rarity: Option<Rarity>, copies: u32) {
        match rarity.unwrap_or(Rarity::N) {
            Rarity::UR => self.ur += copies,
            Rarity::SR => self.sr += copies,
            Rarity::R => self.r += copies,
            Rarity::N => self.n += copies,
        }
    }
}

/// Entries for the given `(card, copies, is new)`, rarest first, then by English name.
#[must_use]
pub fn card_entries(
    catalog: &Catalog,
    cards: impl IntoIterator<Item = (u32, u32, bool)>,
) -> Vec<CardEntry> {
    let mut entries: Vec<CardEntry> = cards
        .into_iter()
        .filter_map(|(id, qty, is_new)| {
            let card = catalog.card(id)?;
            Some(CardEntry {
                id,
                name_it: card.name_it.clone(),
                name_en: card.name_en.clone(),
                rarity: card.md_rarity,
                frame_type: card.frame_type.clone(),
                qty,
                is_new,
            })
        })
        .collect();
    entries.sort_by(|a, b| {
        rank(b.rarity)
            .cmp(&rank(a.rarity))
            .then_with(|| a.name_en.cmp(&b.name_en))
    });
    entries
}

fn rank(rarity: Option<Rarity>) -> u8 {
    match rarity {
        Some(Rarity::UR) => 4,
        Some(Rarity::SR) => 3,
        Some(Rarity::R) => 2,
        Some(Rarity::N) => 1,
        None => 0,
    }
}
