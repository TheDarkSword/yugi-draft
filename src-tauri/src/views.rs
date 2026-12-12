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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CardDetail {
    pub id: u32,
    pub name_it: Option<String>,
    pub name_en: String,
    pub desc_it: Option<String>,
    pub desc_en: String,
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
    pub rarity: Option<Rarity>,
    /// Name of the card this one is always treated as, for copy limits and banlist.
    pub treated_as_it: Option<String>,
    pub treated_as_en: Option<String>,
    /// Known to `MDPro3`, so it can be exported in a deck.
    pub exportable: bool,
}

#[must_use]
pub fn card_detail(catalog: &Catalog, id: u32) -> Option<CardDetail> {
    let card = catalog.card(id)?;
    let treated_as = card.rule_code.and_then(|code| catalog.card(code));
    Some(CardDetail {
        id,
        name_it: card.name_it.clone(),
        name_en: card.name_en.clone(),
        desc_it: card.desc_it.clone(),
        desc_en: card.desc_en.clone(),
        type_line: card.type_line.clone(),
        frame_type: card.frame_type.clone(),
        race: card.race.clone(),
        attribute: card.attribute.clone(),
        archetype: card.archetype.clone(),
        level: card.level,
        atk: card.atk,
        def: card.def,
        scale: card.scale,
        link_val: card.link_val,
        link_markers: card.link_markers.clone(),
        rarity: card.md_rarity,
        treated_as_it: treated_as.and_then(|c| c.name_it.clone()),
        treated_as_en: treated_as.map(|c| c.name_en.clone()),
        exportable: card.in_cdb,
    })
}
