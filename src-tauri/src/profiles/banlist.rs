use std::{
    collections::{BTreeMap, HashMap},
    sync::LazyLock,
};

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{UserError, UserResult};
use crate::catalog::day;

const LISTS: &str = include_str!("../../resources/banlists/tcg.json");

pub const EDISON: &str = "2010-03-01";
pub const GOAT: &str = "2005-04-01";

#[derive(Deserialize)]
struct ListsFile {
    lists: Vec<ListFile>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListFile {
    date: String,
    format: Option<String>,
    format_date: Option<String>,
    forbidden: Vec<u32>,
    limited: Vec<u32>,
    semi_limited: Vec<u32>,
}

/// A TCG Forbidden & Limited List, which is also the format a profile plays.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BanlistInfo {
    /// When the list took effect (`YYYY-MM-DD`); it names the list.
    pub date: String,
    /// The name players gave the format, when it has one (Goat, Edison, …).
    pub format: Option<String>,
    /// The last TCG release day of the format's cards; `None` while the list is in force.
    pub cards_until: Option<String>,
    pub forbidden: u32,
    pub limited: u32,
    pub semi_limited: u32,
}

#[derive(Debug)]
pub struct Banlist {
    pub info: BanlistInfo,
    /// `(card, max copies)`, keyed like the profile's own list.
    pub entries: Vec<(u32, u8)>,
    released_before: Option<u32>,
}

impl Banlist {
    /// Whether a card first released on `released` (`YYYYMMDD`) belongs to the format.
    #[must_use]
    pub fn admits(&self, released: Option<u32>) -> bool {
        self.released_before
            .is_none_or(|end| released.is_some_and(|day| day < end))
    }
}

/// The day before `date`, both `YYYY-MM-DD`.
fn day_before(date: &str) -> String {
    let part = |range: std::ops::Range<usize>| date.get(range).and_then(|p| p.parse::<u32>().ok());
    let (Some(year), Some(month), Some(day)) = (part(0..4), part(5..7), part(8..10)) else {
        return date.to_owned();
    };
    let days_in = |month: u32| match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    let (year, month, day) = match (month, day) {
        (_, 2..) => (year, month, day - 1),
        (2.., _) => (year, month - 1, days_in(month - 1)),
        _ => (year - 1, 12, 31),
    };
    format!("{year:04}-{month:02}-{day:02}")
}

fn count(cards: &[u32]) -> u32 {
    u32::try_from(cards.len()).unwrap_or(u32::MAX)
}

/// The format's cards run to its cutoff on `FormatLibrary`, or else to the day before the next list.
fn parse(json: &str) -> Vec<Banlist> {
    let file: ListsFile = serde_json::from_str(json).expect("bundled banlists are valid JSON");
    let next: Vec<Option<String>> = file
        .lists
        .iter()
        .skip(1)
        .map(|list| Some(list.date.clone()))
        .chain([None])
        .collect();
    file.lists
        .into_iter()
        .zip(next)
        .map(|(list, next)| {
            let cards_until = list.format_date.or_else(|| next.as_deref().map(day_before));
            let entries = [
                (&list.forbidden, 0),
                (&list.limited, 1),
                (&list.semi_limited, 2),
            ]
            .into_iter()
            .flat_map(|(cards, limit)| cards.iter().map(move |&card| (card, limit)))
            .collect();
            Banlist {
                released_before: cards_until.as_deref().and_then(day).map(|end| end + 1),
                info: BanlistInfo {
                    format: list.format,
                    cards_until,
                    forbidden: count(&list.forbidden),
                    limited: count(&list.limited),
                    semi_limited: count(&list.semi_limited),
                    date: list.date,
                },
                entries,
            }
        })
        .collect()
}

static ALL: LazyLock<Vec<Banlist>> = LazyLock::new(|| parse(LISTS));

/// Every bundled list, oldest first.
#[must_use]
pub fn all() -> &'static [Banlist] {
    &ALL
}

#[must_use]
pub fn find(date: &str) -> Option<&'static Banlist> {
    ALL.iter().find(|list| list.info.date == date)
}

fn entries(banlist: Option<&str>) -> &'static [(u32, u8)] {
    banlist.and_then(find).map_or(&[], |list| &list.entries)
}

/// The profile's list as stored, keyed by the code copies count against (`Catalog::duel_code`).
pub fn limits(conn: &Connection, profile_id: u32) -> UserResult<HashMap<u32, u8>> {
    let mut stmt =
        conn.prepare("SELECT card_id, max_copies FROM banlist_entries WHERE profile_id = ?1")?;
    let limits = stmt
        .query_map([profile_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(limits)
}

/// The limits that apply: in Traditional, Forbidden cards count as Limited.
pub fn in_force(conn: &Connection, profile_id: u32) -> UserResult<HashMap<u32, u8>> {
    let traditional: bool = conn
        .query_row(
            "SELECT traditional FROM profiles WHERE id = ?1",
            [profile_id],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or(false);
    let mut limits = limits(conn, profile_id)?;
    if traditional {
        limits
            .values_mut()
            .filter(|l| **l == 0)
            .for_each(|l| *l = 1);
    }
    Ok(limits)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Compared {
    pub card: u32,
    pub now: Option<u8>,
    pub template: Option<u8>,
}

/// The profile's list next to the bundled one it copies, including the cards the profile made
/// unlimited.
pub fn compare(
    conn: &Connection,
    profile_id: u32,
    banlist: Option<&str>,
) -> UserResult<Vec<Compared>> {
    let mut rows: BTreeMap<u32, (Option<u8>, Option<u8>)> = BTreeMap::new();
    for &(card, limit) in entries(banlist) {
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

pub fn copy(tx: &Transaction, profile_id: u32, banlist: Option<&str>) -> UserResult<()> {
    let mut insert = tx.prepare("INSERT INTO banlist_entries VALUES (?1, ?2, ?3)")?;
    for (card, limit) in entries(banlist) {
        insert.execute(params![profile_id, card, limit])?;
    }
    Ok(())
}

/// Throws away the profile's changes and copies the bundled list again.
pub fn reset(tx: &Transaction, profile_id: u32, banlist: Option<&str>) -> UserResult<()> {
    tx.execute(
        "DELETE FROM banlist_entries WHERE profile_id = ?1",
        [profile_id],
    )?;
    copy(tx, profile_id, banlist)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::{profile, test_store};

    #[test]
    fn bundled_lists_match_the_official_ones() {
        let lists = all();
        assert_eq!(lists.len(), 83);
        assert!(lists.windows(2).all(|w| w[0].info.date < w[1].info.date));
        let counts = |date| {
            let info = &find(date).unwrap().info;
            (
                info.format.clone(),
                info.forbidden,
                info.limited,
                info.semi_limited,
            )
        };
        assert_eq!(counts(EDISON), (Some("Edison".into()), 43, 70, 19));
        assert_eq!(counts(GOAT), (Some("Goat".into()), 17, 41, 15));
        assert_eq!(counts("2002-05-07"), (Some("Yugi-Kaiba".into()), 0, 10, 2));
        assert_eq!(find(EDISON).unwrap().entries.len(), 132);
    }

    #[test]
    fn a_format_holds_the_cards_released_up_to_its_cutoff() {
        let edison = find(EDISON).unwrap();
        assert_eq!(edison.info.cards_until.as_deref(), Some("2010-04-24"));
        assert!(edison.admits(Some(day("2010-04-24").unwrap())));
        assert!(!edison.admits(Some(day("2010-04-25").unwrap())));
        assert!(!edison.admits(None));

        let unnamed = find("2004-08-25").unwrap();
        assert_eq!(unnamed.info.format, None);
        assert_eq!(unnamed.info.cards_until.as_deref(), Some("2004-09-30"));
        let latest = all().last().unwrap();
        assert_eq!(latest.info.cards_until, None);
        assert!(latest.admits(Some(day("2099-01-01").unwrap())) && latest.admits(None));
        assert_eq!(day_before("2008-03-01"), "2008-02-29");
        assert_eq!(day_before("2007-03-01"), "2007-02-28");
        assert_eq!(day_before("2014-01-01"), "2013-12-31");
    }

    #[test]
    fn edits_are_compared_with_the_bundled_list_and_can_be_undone() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", Some(EDISON)))
            .unwrap();
        let listed = entries(Some(EDISON));
        let &(banned, _) = listed.iter().find(|(_, l)| *l == 0).unwrap();
        let &(limited, _) = listed.iter().find(|(_, l)| *l == 1).unwrap();
        store.write(|tx| set_limit(tx, p, banned, Some(1))).unwrap();
        store.write(|tx| set_limit(tx, p, 42, Some(2))).unwrap();
        store.write(|tx| set_limit(tx, p, limited, None)).unwrap();
        assert!(store.write(|tx| set_limit(tx, p, 7, Some(3))).is_err());

        let rows = store.read(|c| compare(c, p, Some(EDISON))).unwrap();
        let row = |card| {
            let r = rows.iter().find(|r| r.card == card).unwrap();
            (r.card, r.now, r.template)
        };
        assert_eq!(row(banned), (banned, Some(1), Some(0)));
        assert_eq!(row(42), (42, Some(2), None));
        assert_eq!(row(limited), (limited, None, Some(1)));
        assert_eq!(rows.len(), listed.len() + 1);

        store.write(|tx| reset(tx, p, Some(EDISON))).unwrap();
        let rows = store.read(|c| compare(c, p, Some(EDISON))).unwrap();
        assert!(rows.iter().all(|r| r.now == r.template));
    }

    #[test]
    fn another_list_replaces_the_banlist_and_its_edits() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", Some(EDISON)))
            .unwrap();
        store.write(|tx| set_limit(tx, p, 42, Some(1))).unwrap();

        for banlist in [None, Some(GOAT), Some("2002-05-07"), Some(EDISON)] {
            store
                .write(|tx| {
                    profile::set_banlist(tx, p, banlist)?;
                    reset(tx, p, banlist)
                })
                .unwrap();
            let profile = store.read(|c| profile::get(c, p)).unwrap();
            assert_eq!(profile.banlist.map(|b| b.date).as_deref(), banlist);
            let rows = store.read(|c| compare(c, p, banlist)).unwrap();
            assert_eq!(rows.len(), entries(banlist).len());
            assert!(rows.iter().all(|r| r.now == r.template && r.card != 42));
        }
        assert!(
            store
                .write(|tx| profile::set_banlist(tx, p, Some("1999-01-01")))
                .is_err()
        );
    }

    #[test]
    fn traditional_counts_forbidden_cards_as_limited() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", Some(EDISON)))
            .unwrap();
        let &(banned, _) = entries(Some(EDISON)).iter().find(|(_, l)| *l == 0).unwrap();
        assert_eq!(store.read(|c| in_force(c, p)).unwrap()[&banned], 0);
        store
            .write(|tx| profile::set_traditional(tx, p, true))
            .unwrap();
        let traditional = store.read(|c| in_force(c, p)).unwrap();
        assert_eq!(traditional[&banned], 1);
        assert!(traditional.values().all(|&l| l > 0));
        assert_eq!(store.read(|c| limits(c, p)).unwrap()[&banned], 0);
    }
}
