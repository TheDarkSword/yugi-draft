use std::collections::HashMap;

use rusqlite::{Connection, Transaction, params};
use serde::Deserialize;

use super::{UserResult, profile::FormatPreset};

const EDISON: &str = include_str!("../../resources/banlists/edison.json");
const GOAT: &str = include_str!("../../resources/banlists/goat.json");

#[derive(Deserialize)]
struct Preset {
    cards: Vec<PresetCard>,
}

#[derive(Deserialize)]
struct PresetCard {
    code: u32,
    limit: u8,
}

/// `(card, max copies)` of a preset; Unlimited has none.
#[must_use]
pub fn preset_entries(preset: FormatPreset) -> Vec<(u32, u8)> {
    let json = match preset {
        FormatPreset::Edison => EDISON,
        FormatPreset::Goat => GOAT,
        FormatPreset::Unlimited => return Vec::new(),
    };
    let preset: Preset = serde_json::from_str(json).expect("bundled banlists are valid JSON");
    preset
        .cards
        .into_iter()
        .map(|card| (card.code, card.limit))
        .collect()
}

/// Limits keyed by the code copies count against (`Catalog::duel_code`).
pub fn limits(conn: &Connection, profile_id: u32) -> UserResult<HashMap<u32, u8>> {
    let mut stmt =
        conn.prepare("SELECT card_id, max_copies FROM banlist_entries WHERE profile_id = ?1")?;
    let limits = stmt
        .query_map([profile_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(limits)
}

pub fn copy_preset(tx: &Transaction, profile_id: u32, preset: FormatPreset) -> UserResult<()> {
    let mut insert = tx.prepare("INSERT INTO banlist_entries VALUES (?1, ?2, ?3)")?;
    for (card, limit) in preset_entries(preset) {
        insert.execute(params![profile_id, card, limit])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_presets_match_the_official_lists() {
        let count = |preset, limit| {
            preset_entries(preset)
                .iter()
                .filter(|(_, l)| *l == limit)
                .count()
        };
        assert_eq!(
            (
                count(FormatPreset::Edison, 0),
                count(FormatPreset::Edison, 1),
                count(FormatPreset::Edison, 2)
            ),
            (43, 70, 19)
        );
        assert_eq!(
            (
                count(FormatPreset::Goat, 0),
                count(FormatPreset::Goat, 1),
                count(FormatPreset::Goat, 2)
            ),
            (17, 41, 15)
        );
        assert_eq!(
            preset_entries(FormatPreset::Unlimited),
            Vec::<(u32, u8)>::new()
        );
    }
}
