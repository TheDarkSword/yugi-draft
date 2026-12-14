use std::{
    collections::{BTreeMap, HashMap},
    sync::LazyLock,
};

use rusqlite::{Connection, Transaction, params};
use serde::Deserialize;

use super::{UserError, UserResult, profile::FormatPreset};

const EDISON: &str = include_str!("../../resources/banlists/edison.json");
const GOAT: &str = include_str!("../../resources/banlists/goat.json");

#[derive(Deserialize)]
struct PresetFile {
    effective: String,
    cards: Vec<PresetCard>,
}

#[derive(Deserialize)]
struct PresetCard {
    code: u32,
    limit: u8,
}

/// A bundled banlist: the date it took effect and `(card, max copies)`.
pub struct Template {
    pub effective: String,
    pub entries: Vec<(u32, u8)>,
}

fn parse(json: &str) -> Template {
    let file: PresetFile = serde_json::from_str(json).expect("bundled banlists are valid JSON");
    Template {
        effective: file.effective,
        entries: file.cards.into_iter().map(|c| (c.code, c.limit)).collect(),
    }
}

static EDISON_TEMPLATE: LazyLock<Template> = LazyLock::new(|| parse(EDISON));
static GOAT_TEMPLATE: LazyLock<Template> = LazyLock::new(|| parse(GOAT));

/// Unlimited has no template.
#[must_use]
pub fn template(preset: FormatPreset) -> Option<&'static Template> {
    match preset {
        FormatPreset::Edison => Some(&EDISON_TEMPLATE),
        FormatPreset::Goat => Some(&GOAT_TEMPLATE),
        FormatPreset::Unlimited => None,
    }
}

#[must_use]
pub fn preset_entries(preset: FormatPreset) -> &'static [(u32, u8)] {
    template(preset).map_or(&[], |t| &t.entries)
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Compared {
    pub card: u32,
    pub now: Option<u8>,
    pub template: Option<u8>,
}

/// The profile's list next to its template, including the template cards the profile made
/// unlimited.
pub fn compare(
    conn: &Connection,
    profile_id: u32,
    preset: FormatPreset,
) -> UserResult<Vec<Compared>> {
    let mut rows: BTreeMap<u32, (Option<u8>, Option<u8>)> = BTreeMap::new();
    for &(card, limit) in preset_entries(preset) {
        rows.entry(card).or_default().1 = Some(limit);
    }
    for (card, limit) in limits(conn, profile_id)? {
        rows.entry(card).or_default().0 = Some(limit);
    }
    Ok(rows
        .into_iter()
        .map(|(card, (now, template))| Compared {
            card,
            now,
            template,
        })
        .collect())
}

/// `None` makes the card unlimited.
pub fn set_limit(
    tx: &Transaction,
    profile_id: u32,
    card_id: u32,
    limit: Option<u8>,
) -> UserResult<()> {
    match limit {
        Some(limit @ 0..=2) => tx.execute(
            "INSERT INTO banlist_entries VALUES (?1, ?2, ?3)
             ON CONFLICT(profile_id, card_id) DO UPDATE SET max_copies = excluded.max_copies",
            params![profile_id, card_id, limit],
        )?,
        Some(other) => {
            return Err(UserError::Invalid(format!(
                "a banlist limit is 0, 1 or 2, not {other}"
            )));
        }
        None => tx.execute(
            "DELETE FROM banlist_entries WHERE profile_id = ?1 AND card_id = ?2",
            params![profile_id, card_id],
        )?,
    };
    Ok(())
}

pub fn copy_preset(tx: &Transaction, profile_id: u32, preset: FormatPreset) -> UserResult<()> {
    let mut insert = tx.prepare("INSERT INTO banlist_entries VALUES (?1, ?2, ?3)")?;
    for (card, limit) in preset_entries(preset) {
        insert.execute(params![profile_id, card, limit])?;
    }
    Ok(())
}

/// Throws away the profile's changes and copies the template again.
pub fn reset(tx: &Transaction, profile_id: u32, preset: FormatPreset) -> UserResult<()> {
    tx.execute(
        "DELETE FROM banlist_entries WHERE profile_id = ?1",
        [profile_id],
    )?;
    copy_preset(tx, profile_id, preset)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::{profile, test_store};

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
        assert_eq!(preset_entries(FormatPreset::Unlimited), &[]);
        assert_eq!(
            template(FormatPreset::Edison).unwrap().effective,
            "2010-03-01"
        );
    }

    #[test]
    fn edits_are_compared_with_the_template_and_can_be_undone() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", FormatPreset::Edison))
            .unwrap();
        let entries = preset_entries(FormatPreset::Edison);
        let &(banned, _) = entries.iter().find(|(_, l)| *l == 0).unwrap();
        let &(limited, _) = entries.iter().find(|(_, l)| *l == 1).unwrap();
        store.write(|tx| set_limit(tx, p, banned, Some(1))).unwrap();
        store.write(|tx| set_limit(tx, p, 42, Some(2))).unwrap();
        store.write(|tx| set_limit(tx, p, limited, None)).unwrap();
        assert!(store.write(|tx| set_limit(tx, p, 7, Some(3))).is_err());

        let rows = store.read(|c| compare(c, p, FormatPreset::Edison)).unwrap();
        let row = |card| {
            let r = rows.iter().find(|r| r.card == card).unwrap();
            (r.card, r.now, r.template)
        };
        assert_eq!(row(banned), (banned, Some(1), Some(0)));
        assert_eq!(row(42), (42, Some(2), None));
        assert_eq!(row(limited), (limited, None, Some(1)));
        assert_eq!(rows.len(), entries.len() + 1);

        store
            .write(|tx| reset(tx, p, FormatPreset::Edison))
            .unwrap();
        let rows = store.read(|c| compare(c, p, FormatPreset::Edison)).unwrap();
        assert!(rows.iter().all(|r| r.now == r.template));
    }

    #[test]
    fn a_new_template_replaces_the_banlist_and_its_edits() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", FormatPreset::Edison))
            .unwrap();
        store.write(|tx| set_limit(tx, p, 42, Some(1))).unwrap();

        for preset in [
            FormatPreset::Unlimited,
            FormatPreset::Goat,
            FormatPreset::Edison,
        ] {
            store
                .write(|tx| {
                    profile::set_preset(tx, p, preset)?;
                    reset(tx, p, preset)
                })
                .unwrap();
            assert_eq!(store.read(|c| profile::get(c, p)).unwrap().preset, preset);
            let rows = store.read(|c| compare(c, p, preset)).unwrap();
            assert_eq!(rows.len(), preset_entries(preset).len());
            assert!(rows.iter().all(|r| r.now == r.template && r.card != 42));
        }
    }
}
