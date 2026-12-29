use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::Serialize;
use ts_rs::TS;

use super::{
    UserError, UserResult, now,
    profile::{self, ProfileKind},
};
use crate::{catalog::Rarity, decks, draft::rarity};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Owned {
    pub qty: u32,
    pub first_import: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum HistoryEntry {
    Import {
        id: u32,
        episode: u32,
        set_name: Option<String>,
        set_code: Option<String>,
        note: Option<String>,
        cards: u32,
        distinct: u32,
        new_cards: u32,
        at: u32,
    },
    Manual {
        id: u32,
        card_id: u32,
        qty: i32,
        reason: Option<String>,
        at: u32,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeckImpact {
    pub id: u32,
    pub name: String,
    pub missing: u32,
}

/// Rebuilds the stored quantities from the movements. A card's first import is the import of its
/// earliest positive movement; manual additions leave it empty.
pub fn recompute(tx: &Transaction, profile_id: u32) -> UserResult<()> {
    tx.execute("DELETE FROM collection WHERE profile_id = ?1", [profile_id])?;
    tx.execute(
        "INSERT INTO collection(profile_id, card_id, qty, first_import_id)
         SELECT m.profile_id, m.card_id, SUM(m.qty),
                (SELECT f.import_id FROM movements f
                 WHERE f.profile_id = m.profile_id AND f.card_id = m.card_id AND f.qty > 0
                 ORDER BY f.id LIMIT 1)
         FROM movements m WHERE m.profile_id = ?1
         GROUP BY m.card_id HAVING SUM(m.qty) > 0",
        [profile_id],
    )?;
    Ok(())
}

pub fn owned(conn: &Connection, profile_id: u32) -> UserResult<HashMap<u32, Owned>> {
    let mut stmt =
        conn.prepare("SELECT card_id, qty, first_import_id FROM collection WHERE profile_id = ?1")?;
    let owned = stmt
        .query_map([profile_id], |r| {
            Ok((
                r.get(0)?,
                Owned {
                    qty: r.get(1)?,
                    first_import: r.get(2)?,
                },
            ))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(owned)
}

pub fn import_cards(
    conn: &Connection,
    profile_id: u32,
    import_id: u32,
) -> UserResult<Vec<(u32, u32)>> {
    let mut stmt = conn.prepare(
        "SELECT card_id, qty FROM movements WHERE profile_id = ?1 AND import_id = ?2 ORDER BY card_id",
    )?;
    let cards = stmt
        .query_map(params![profile_id, import_id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    if cards.is_empty() {
        return Err(UserError::NotFound("import"));
    }
    Ok(cards)
}

pub fn latest_import(conn: &Connection, profile_id: u32) -> UserResult<Option<u32>> {
    Ok(conn
        .query_row(
            "SELECT id FROM imports WHERE profile_id = ?1 ORDER BY episode DESC, id DESC LIMIT 1",
            [profile_id],
            |r| r.get(0),
        )
        .optional()?)
}

/// Newest first.
pub fn history(conn: &Connection, profile_id: u32) -> UserResult<Vec<HistoryEntry>> {
    let mut stmt = conn.prepare(
        "SELECT i.id, i.episode, i.set_name, i.set_code, i.note, i.card_count, i.imported_at,
                (SELECT COUNT(*) FROM movements WHERE import_id = i.id),
                (SELECT COUNT(*) FROM collection WHERE profile_id = i.profile_id AND first_import_id = i.id)
         FROM imports i WHERE i.profile_id = ?1",
    )?;
    let mut entries: Vec<HistoryEntry> = stmt
        .query_map([profile_id], |r| {
            Ok(HistoryEntry::Import {
                id: r.get(0)?,
                episode: r.get(1)?,
                set_name: r.get(2)?,
                set_code: r.get(3)?,
                note: r.get(4)?,
                cards: r.get(5)?,
                at: r.get(6)?,
                distinct: r.get(7)?,
                new_cards: r.get(8)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let mut stmt = conn.prepare(
        "SELECT id, card_id, qty, reason, created_at FROM movements
         WHERE profile_id = ?1 AND import_id IS NULL",
    )?;
    entries.extend(
        stmt.query_map([profile_id], |r| {
            Ok(HistoryEntry::Manual {
                id: r.get(0)?,
                card_id: r.get(1)?,
                qty: r.get(2)?,
                reason: r.get(3)?,
                at: r.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?,
    );
    entries.sort_by_key(|entry| {
        std::cmp::Reverse(match entry {
            HistoryEntry::Import { at, id, .. } | HistoryEntry::Manual { at, id, .. } => (*at, *id),
        })
    });
    Ok(entries)
}

/// Adds or removes copies by hand; the collection can never go below zero.
pub fn add_manual(
    tx: &Transaction,
    profile_id: u32,
    card_id: u32,
    qty: i32,
    reason: Option<&str>,
) -> UserResult<u32> {
    let current: i64 = tx
        .query_row(
            "SELECT qty FROM collection WHERE profile_id = ?1 AND card_id = ?2",
            params![profile_id, card_id],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or(0);
    if qty == 0 || current + i64::from(qty) < 0 {
        return Err(UserError::Invalid(format!(
            "cannot change {current} copies by {qty}"
        )));
    }
    let reason = reason.map(str::trim).filter(|r| !r.is_empty());
    tx.execute(
        "INSERT INTO movements(profile_id, card_id, qty, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![profile_id, card_id, qty, reason, now()],
    )?;
    let id = u32::try_from(tx.last_insert_rowid())
        .map_err(|_| UserError::Invalid("movement id".into()))?;
    recompute(tx, profile_id)?;
    Ok(id)
}

pub fn undo_manual(tx: &Transaction, profile_id: u32, movement_id: u32) -> UserResult<()> {
    let removed = tx.execute(
        "DELETE FROM movements WHERE id = ?1 AND profile_id = ?2 AND import_id IS NULL",
        params![movement_id, profile_id],
    )?;
    if removed == 0 {
        return Err(UserError::NotFound("manual change"));
    }
    recompute(tx, profile_id)
}

/// Decks that would miss copies if `import_id` were undone. Decks are never changed by an undo.
pub fn undo_impact(
    conn: &Connection,
    profile_id: u32,
    import_id: u32,
) -> UserResult<Vec<DeckImpact>> {
    let removed: HashMap<u32, u32> = import_cards(conn, profile_id, import_id)?
        .into_iter()
        .collect();
    let owned = owned(conn, profile_id)?;
    let mut stmt = conn.prepare(
        "SELECT d.id, d.name, c.card_id, COUNT(*) FROM decks d JOIN deck_cards c ON c.deck_id = d.id
         WHERE d.profile_id = ?1 GROUP BY d.id, c.card_id ORDER BY d.name",
    )?;
    let rows = stmt
        .query_map([profile_id], |r| {
            Ok((
                r.get::<_, u32>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, u32>(2)?,
                r.get::<_, u32>(3)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut impacts: Vec<DeckImpact> = Vec::new();
    for (deck, name, card, used) in rows {
        let Some(&taken) = removed.get(&card) else {
            continue;
        };
        let left = owned.get(&card).map_or(0, |o| o.qty).saturating_sub(taken);
        let missing = used.saturating_sub(left);
        if missing == 0 {
            continue;
        }
        match impacts.iter_mut().find(|i| i.id == deck) {
            Some(impact) => impact.missing += missing,
            None => impacts.push(DeckImpact {
                id: deck,
                name,
                missing,
            }),
        }
    }
    Ok(impacts)
}

/// What deleting the whole collection of a Progression profile takes away.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClearImpact {
    pub episodes: u32,
    pub manual: u32,
    /// Copies owned now.
    pub cards: u32,
    pub decks: Vec<String>,
}

pub fn clear_impact(conn: &Connection, profile_id: u32) -> UserResult<ClearImpact> {
    profile::expect_kind(conn, profile_id, ProfileKind::Progression)?;
    let count = |sql: &str| conn.query_row(sql, [profile_id], |r| r.get::<_, u32>(0));
    let mut stmt = conn.prepare("SELECT name FROM decks WHERE profile_id = ?1 ORDER BY name")?;
    let decks = stmt
        .query_map([profile_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<String>>>()?;
    Ok(ClearImpact {
        episodes: count("SELECT COUNT(*) FROM imports WHERE profile_id = ?1")?,
        manual: count(
            "SELECT COUNT(*) FROM movements WHERE profile_id = ?1 AND import_id IS NULL",
        )?,
        cards: count("SELECT COALESCE(SUM(qty), 0) FROM collection WHERE profile_id = ?1")?,
        decks,
    })
}

/// Empties a Progression profile: every import, manual change and deck goes, and the next import
/// is episode 1 again. The profile, its banlist and its settings stay.
pub fn clear(tx: &Transaction, profile_id: u32) -> UserResult<()> {
    profile::expect_kind(tx, profile_id, ProfileKind::Progression)?;
    for table in ["decks", "imports", "movements", "collection"] {
        tx.execute(
            &format!("DELETE FROM {table} WHERE profile_id = ?1"),
            [profile_id],
        )?;
    }
    Ok(())
}

pub fn undo_import(tx: &Transaction, profile_id: u32, import_id: u32) -> UserResult<()> {
    let removed = tx.execute(
        "DELETE FROM imports WHERE id = ?1 AND profile_id = ?2",
        params![import_id, profile_id],
    )?;
    if removed == 0 {
        return Err(UserError::NotFound("import"));
    }
    recompute(tx, profile_id)
}

#[cfg(test)]
pub(crate) fn add_import(
    tx: &Transaction,
    profile_id: u32,
    episode: u32,
    cards: &[(u32, u32)],
) -> u32 {
    tx.execute(
        "INSERT INTO imports(profile_id, episode, file_hash, card_count, imported_at) VALUES (?1, ?2, 'h', 0, ?3)",
        params![profile_id, episode, now()],
    )
    .unwrap();
    let id = u32::try_from(tx.last_insert_rowid()).unwrap();
    for (card, qty) in cards {
        tx.execute(
            "INSERT INTO movements(profile_id, import_id, card_id, qty, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![profile_id, id, card, qty, now()],
        )
        .unwrap();
    }
    recompute(tx, profile_id).unwrap();
    id
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::{banlist, profile, test_store};

    #[test]
    fn collection_is_the_sum_of_movements_and_remembers_first_imports() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", Some(banlist::EDISON)))
            .unwrap();
        let lob = store
            .write(|tx| Ok(add_import(tx, p, 1, &[(1, 3), (2, 1)])))
            .unwrap();
        let mrd = store
            .write(|tx| Ok(add_import(tx, p, 2, &[(2, 2), (3, 1)])))
            .unwrap();
        store
            .write(|tx| add_manual(tx, p, 4, 1, Some(" premio ")))
            .unwrap();

        let owned = store.read(|c| owned(c, p)).unwrap();
        assert_eq!(
            owned[&1],
            Owned {
                qty: 3,
                first_import: Some(lob)
            }
        );
        assert_eq!(
            owned[&2],
            Owned {
                qty: 3,
                first_import: Some(lob)
            }
        );
        assert_eq!(
            owned[&3],
            Owned {
                qty: 1,
                first_import: Some(mrd)
            }
        );
        assert_eq!(
            owned[&4],
            Owned {
                qty: 1,
                first_import: None
            }
        );

        let history = store.read(|c| history(c, p)).unwrap();
        assert!(
            matches!(history[0], HistoryEntry::Manual { card_id: 4, ref reason, .. } if reason.as_deref() == Some("premio"))
        );
        assert!(matches!(
            history[1],
            HistoryEntry::Import {
                episode: 2,
                new_cards: 1,
                distinct: 2,
                ..
            }
        ));
    }

    #[test]
    fn manual_changes_cannot_go_below_zero_and_can_be_undone() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", Some(banlist::EDISON)))
            .unwrap();
        store
            .write(|tx| Ok(add_import(tx, p, 1, &[(1, 2)])))
            .unwrap();
        assert!(store.write(|tx| add_manual(tx, p, 1, -3, None)).is_err());
        let minus = store.write(|tx| add_manual(tx, p, 1, -2, None)).unwrap();
        assert!(!store.read(|c| owned(c, p)).unwrap().contains_key(&1));
        store.write(|tx| undo_manual(tx, p, minus)).unwrap();
        assert_eq!(store.read(|c| owned(c, p)).unwrap()[&1].qty, 2);
    }

    #[test]
    fn undoing_an_import_reports_decks_left_short() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", Some(banlist::EDISON)))
            .unwrap();
        store
            .write(|tx| Ok(add_import(tx, p, 1, &[(1, 1)])))
            .unwrap();
        let second = store
            .write(|tx| Ok(add_import(tx, p, 2, &[(1, 2), (5, 1)])))
            .unwrap();
        store
            .write(|tx| {
                tx.execute("INSERT INTO decks(profile_id, name, created_at, updated_at) VALUES (?1, 'Drago', 0, 0)", [p])?;
                let deck = tx.last_insert_rowid();
                for (pos, card) in [1, 1, 1, 5].iter().enumerate() {
                    let pos = i64::try_from(pos).unwrap();
                    tx.execute("INSERT INTO deck_cards VALUES (?1, 'main', ?2, ?3)", params![deck, pos, card])?;
                }
                Ok(())
            })
            .unwrap();

        let impact = store.read(|c| undo_impact(c, p, second)).unwrap();
        assert_eq!(impact.len(), 1);
        assert_eq!((impact[0].name.as_str(), impact[0].missing), ("Drago", 3));

        store.write(|tx| undo_import(tx, p, second)).unwrap();
        let owned = store.read(|c| owned(c, p)).unwrap();
        assert_eq!(owned[&1].qty, 1);
        assert!(!owned.contains_key(&5));
    }

    #[test]
    fn clearing_the_collection_takes_episodes_manual_changes_and_decks() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", Some(banlist::EDISON)))
            .unwrap();
        let other = store
            .write(|tx| profile::create(tx, "Q", Some(banlist::EDISON)))
            .unwrap();
        store
            .write(|tx| {
                add_import(tx, p, 1, &[(1, 2), (5, 1)]);
                add_import(tx, p, 2, &[(7, 1)]);
                add_import(tx, other, 1, &[(1, 1)]);
                add_manual(tx, p, 9, 1, None)?;
                tx.execute("INSERT INTO decks(profile_id, name, created_at, updated_at) VALUES (?1, 'Drago', 0, 0)", [p])?;
                tx.execute("INSERT INTO deck_cards VALUES (?1, 'main', 0, 1)", [tx.last_insert_rowid()])?;
                tx.execute("INSERT INTO decks(profile_id, name, created_at, updated_at) VALUES (?1, 'Altro', 0, 0)", [other])?;
                Ok(())
            })
            .unwrap();

        let impact = store.read(|c| clear_impact(c, p)).unwrap();
        assert_eq!(
            impact,
            ClearImpact {
                episodes: 2,
                manual: 1,
                cards: 5,
                decks: vec!["Drago".into()],
            }
        );
        store.write(|tx| clear(tx, p)).unwrap();
        assert_eq!(store.read(|c| owned(c, p)).unwrap().len(), 0);
        assert_eq!(
            store.read(|c| clear_impact(c, p)).unwrap(),
            ClearImpact {
                episodes: 0,
                manual: 0,
                cards: 0,
                decks: Vec::new(),
            }
        );
        let cards: u32 = store
            .read(|c| Ok(c.query_row("SELECT COUNT(*) FROM deck_cards", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(cards, 0);
        let kept = store.read(|c| clear_impact(c, other)).unwrap();
        assert_eq!((kept.episodes, kept.cards, kept.decks.len()), (1, 1, 1));
    }

    #[test]
    fn only_progression_profiles_have_a_collection_to_clear() {
        let (_dir, store) = test_store();
        let draft = store.write(|tx| profile::create_draft(tx, "D")).unwrap();
        assert!(store.write(|tx| clear(tx, draft)).is_err());
        assert!(store.read(|c| clear_impact(c, draft)).is_err());
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SearchData {
    /// Owned copies and the id of the first movement that brought the card, for "obtained" order.
    pub owned: HashMap<u32, (u32, u32)>,
    pub new_cards: Vec<u32>,
    pub limits: HashMap<u32, u8>,
    pub import_cards: Vec<u32>,
    /// The rarities a Draft profile gave by hand.
    pub rarities: HashMap<u32, Rarity>,
}

/// New cards are the ones first obtained with the latest import. In a Draft profile the cards
/// owned are the ones drafted for `deck`, with no banlist.
pub fn search_data(
    conn: &Connection,
    profile_id: u32,
    imports: &[u32],
    deck: Option<u32>,
) -> UserResult<SearchData> {
    let mut data = SearchData::default();
    if profile::kind_of(conn, profile_id)? == ProfileKind::Draft {
        if let Some(deck) = deck {
            data.owned = decks::pool(conn, deck)?
                .into_iter()
                .map(|entry| (entry.card_id, (entry.copies, entry.first_pick)))
                .collect();
        }
        data.rarities = rarity::overrides(conn, profile_id)?;
        return Ok(data);
    }
    let mut stmt = conn.prepare(
        "SELECT c.card_id, c.qty, (SELECT MIN(m.id) FROM movements m
                                    WHERE m.profile_id = c.profile_id AND m.card_id = c.card_id AND m.qty > 0)
         FROM collection c WHERE c.profile_id = ?1",
    )?;
    for row in stmt.query_map([profile_id], |r| {
        Ok((r.get(0)?, r.get(1)?, r.get::<_, Option<u32>>(2)?))
    })? {
        let (card, qty, first) = row?;
        data.owned.insert(card, (qty, first.unwrap_or(u32::MAX)));
    }
    if let Some(latest) = latest_import(conn, profile_id)? {
        let mut stmt = conn.prepare(
            "SELECT card_id FROM collection WHERE profile_id = ?1 AND first_import_id = ?2",
        )?;
        data.new_cards = stmt
            .query_map(params![profile_id, latest], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
    }
    data.limits = super::banlist::in_force(conn, profile_id)?;
    let mut stmt = conn.prepare(
        "SELECT DISTINCT card_id FROM movements WHERE profile_id = ?1 AND import_id = ?2",
    )?;
    for import in imports {
        for card in stmt.query_map(params![profile_id, import], |r| r.get(0))? {
            data.import_cards.push(card?);
        }
    }
    Ok(data)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ImportOption {
    pub id: u32,
    pub episode: u32,
    pub set_code: Option<String>,
}

pub fn import_options(conn: &Connection, profile_id: u32) -> UserResult<Vec<ImportOption>> {
    let mut stmt = conn.prepare(
        "SELECT id, episode, set_code FROM imports WHERE profile_id = ?1 ORDER BY episode, id",
    )?;
    let options = stmt
        .query_map([profile_id], |r| {
            Ok(ImportOption {
                id: r.get(0)?,
                episode: r.get(1)?,
                set_code: r.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(options)
}

/// Episode and set of the import that first brought `card_id`; `None` inside when it came by hand.
pub fn first_obtained(
    conn: &Connection,
    profile_id: u32,
    card_id: u32,
) -> UserResult<Option<Option<ImportOption>>> {
    let row: Option<Option<u32>> = conn
        .query_row(
            "SELECT first_import_id FROM collection WHERE profile_id = ?1 AND card_id = ?2",
            params![profile_id, card_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(first) = row else { return Ok(None) };
    let Some(import) = first else {
        return Ok(Some(None));
    };
    let option = conn
        .query_row(
            "SELECT id, episode, set_code FROM imports WHERE id = ?1",
            [import],
            |r| {
                Ok(ImportOption {
                    id: r.get(0)?,
                    episode: r.get(1)?,
                    set_code: r.get(2)?,
                })
            },
        )
        .optional()?;
    Ok(Some(option))
}

#[cfg(test)]
mod search_data_tests {
    use super::*;
    use crate::profiles::{banlist, profile, test_store};

    #[test]
    fn gathers_what_the_search_needs() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", Some(banlist::EDISON)))
            .unwrap();
        let lob = store
            .write(|tx| Ok(add_import(tx, p, 1, &[(1, 3), (2, 1)])))
            .unwrap();
        let mrd = store
            .write(|tx| Ok(add_import(tx, p, 2, &[(2, 1), (3, 2)])))
            .unwrap();
        store.write(|tx| add_manual(tx, p, 4, 1, None)).unwrap();

        let data = store.read(|c| search_data(c, p, &[lob], None)).unwrap();

        assert_eq!(data.owned.len(), 4);
        assert_eq!(data.owned[&2].0, 2);
        assert!(data.owned[&1].1 < data.owned[&3].1);
        assert_eq!(data.new_cards, [3]);
        assert_eq!(data.limits.len(), 132);
        let mut from_lob = data.import_cards.clone();
        from_lob.sort_unstable();
        assert_eq!(from_lob, [1, 2]);
        assert_eq!(
            store
                .read(|c| first_obtained(c, p, 3))
                .unwrap()
                .unwrap()
                .map(|o| o.id),
            Some(mrd)
        );
        assert_eq!(store.read(|c| first_obtained(c, p, 4)).unwrap(), Some(None));
        assert_eq!(store.read(|c| first_obtained(c, p, 99)).unwrap(), None);
        assert_eq!(store.read(|c| import_options(c, p)).unwrap().len(), 2);
    }
}
