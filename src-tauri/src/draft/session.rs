use std::collections::HashMap;

use rand::Rng;
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::Serialize;
use ts_rs::TS;

use super::{
    engine::{self, Offer, PoolCard},
    rules::DraftRules,
};
use crate::{
    catalog::Rarity,
    decks::{
        self, PoolEntry, Sections,
        rules::{EXTRA_MAX, MAIN_MAX},
    },
    profiles::{
        UserError, UserResult, now,
        profile::{self, ProfileKind},
    },
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Pick {
    pub card_id: u32,
    pub rarity: Rarity,
    pub extra: bool,
}

/// The Draft in progress, saved at every pick so it resumes where it was.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DraftState {
    pub id: u32,
    pub cube_name: String,
    pub rules: DraftRules,
    pub picks: Vec<Pick>,
    pub total: u32,
    pub ultra_rares: u32,
    /// The cards to choose from; `None` once every pick is made and the deck waits for its name.
    pub offer: Option<Offer>,
    pub started_at: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeckRef {
    pub id: u32,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DraftSummary {
    pub id: u32,
    pub cube_name: String,
    pub started_at: u32,
    pub finished_at: u32,
    pub picks: u32,
    /// The deck made from it and its copies.
    pub decks: Vec<DeckRef>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PickRecord {
    /// Counted from 0.
    pub pick: u32,
    pub extra: bool,
    pub rarity: Rarity,
    pub offered: Vec<u32>,
    pub card_id: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DraftReview {
    pub summary: DraftSummary,
    pub rules: DraftRules,
    pub picks: Vec<PickRecord>,
}

struct Stored {
    id: u32,
    cube_name: String,
    pool: Vec<PoolCard>,
    rules: DraftRules,
    offer: Option<Offer>,
    started_at: u32,
}

fn json<T: Serialize>(value: &T) -> UserResult<String> {
    serde_json::to_string(value).map_err(|e| UserError::Invalid(e.to_string()))
}

fn parse<T: serde::de::DeserializeOwned>(text: &str) -> UserResult<T> {
    serde_json::from_str(text).map_err(|e| UserError::Invalid(format!("saved Draft: {e}")))
}

fn stored(conn: &Connection, profile_id: u32) -> UserResult<Option<Stored>> {
    let row: Option<(u32, String, String, String, Option<String>, u32)> = conn
        .query_row(
            "SELECT id, cube_name, pool, rules, offer, started_at FROM drafts
             WHERE profile_id = ?1 AND finished_at IS NULL ORDER BY id DESC LIMIT 1",
            [profile_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                ))
            },
        )
        .optional()?;
    row.map(|(id, cube_name, pool, rules, offer, started_at)| {
        Ok(Stored {
            id,
            cube_name,
            pool: parse(&pool)?,
            rules: parse(&rules)?,
            offer: offer.as_deref().map(parse).transpose()?,
            started_at,
        })
    })
    .transpose()
}

fn records(conn: &Connection, draft_id: u32) -> UserResult<Vec<PickRecord>> {
    let mut stmt = conn.prepare(
        "SELECT pick, extra, rarity, offered, card_id FROM draft_picks WHERE draft_id = ?1
         ORDER BY pick",
    )?;
    let rows: Vec<(u32, bool, String, String, u32)> = stmt
        .query_map([draft_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })?
        .collect::<rusqlite::Result<_>>()?;
    rows.into_iter()
        .map(|(pick, extra, rarity, offered, card_id)| {
            Ok(PickRecord {
                pick,
                extra,
                rarity: Rarity::from_code(&rarity).unwrap_or(Rarity::N),
                offered: parse(&offered)?,
                card_id,
            })
        })
        .collect()
}

fn ultra_rares(records: &[PickRecord]) -> u32 {
    let count = records.iter().filter(|r| r.rarity == Rarity::UR).count();
    u32::try_from(count).unwrap_or(u32::MAX)
}

fn state(draft: Stored, records: &[PickRecord]) -> DraftState {
    DraftState {
        id: draft.id,
        cube_name: draft.cube_name,
        total: draft.rules.total_picks(),
        rules: draft.rules,
        picks: records
            .iter()
            .map(|r| Pick {
                card_id: r.card_id,
                rarity: r.rarity,
                extra: r.extra,
            })
            .collect(),
        ultra_rares: ultra_rares(records),
        offer: draft.offer,
        started_at: draft.started_at,
    }
}

/// The offer for the pick after `records`, or `None` when the Draft is complete.
fn next_offer(
    draft: &Stored,
    records: &[PickRecord],
    rng: &mut (impl Rng + ?Sized),
) -> UserResult<Option<Offer>> {
    let plan = engine::plan(draft.rules.main_picks, draft.rules.extra_picks);
    let Some(&extra) = plan.get(records.len()) else {
        return Ok(None);
    };
    let mut taken: HashMap<u32, u32> = HashMap::new();
    for record in records {
        *taken.entry(record.card_id).or_default() += 1;
    }
    engine::offer(
        &draft.pool,
        &draft.rules,
        &taken,
        ultra_rares(records),
        extra,
        rng,
    )
    .map(Some)
    .ok_or_else(|| UserError::Invalid("the cube has no card left to offer".into()))
}

pub fn current(conn: &Connection, profile_id: u32) -> UserResult<Option<DraftState>> {
    let Some(draft) = stored(conn, profile_id)? else {
        return Ok(None);
    };
    let records = records(conn, draft.id)?;
    Ok(Some(state(draft, &records)))
}

/// Starts a Draft on a copy of the cube's cards and the rules, so later changes to either do not
/// touch it. The pool must already have passed `engine::check`.
pub fn start(
    tx: &Transaction,
    profile_id: u32,
    cube_name: &str,
    pool: Vec<PoolCard>,
    rules: DraftRules,
    rng: &mut (impl Rng + ?Sized),
) -> UserResult<DraftState> {
    profile::expect_kind(tx, profile_id, ProfileKind::Draft)?;
    if stored(tx, profile_id)?.is_some() {
        return Err(UserError::Invalid("a Draft is already in progress".into()));
    }
    if !rules.problems().is_empty() || !engine::check(&pool, &rules).is_empty() {
        return Err(UserError::Invalid(
            "this cube cannot carry the Draft".into(),
        ));
    }
    tx.execute(
        "INSERT INTO drafts(profile_id, cube_name, pool, rules, started_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![profile_id, cube_name, json(&pool)?, json(&rules)?, now()],
    )?;
    let id =
        u32::try_from(tx.last_insert_rowid()).map_err(|_| UserError::Invalid("draft id".into()))?;
    let mut draft = Stored {
        id,
        cube_name: cube_name.to_owned(),
        pool,
        rules,
        offer: None,
        started_at: now(),
    };
    draft.offer = next_offer(&draft, &[], rng)?;
    tx.execute(
        "UPDATE drafts SET offer = ?2 WHERE id = ?1",
        params![id, json(&draft.offer)?],
    )?;
    Ok(state(draft, &[]))
}

/// Takes one of the offered cards and draws the next offer.
pub fn pick(
    tx: &Transaction,
    profile_id: u32,
    card_id: u32,
    rng: &mut (impl Rng + ?Sized),
) -> UserResult<DraftState> {
    let mut draft = stored(tx, profile_id)?.ok_or(UserError::NotFound("draft"))?;
    let offer = draft
        .offer
        .take()
        .filter(|offer| offer.cards.contains(&card_id))
        .ok_or_else(|| UserError::Invalid("that card is not on offer".into()))?;
    let mut records = records(tx, draft.id)?;
    tx.execute(
        "INSERT INTO draft_picks VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            draft.id,
            u32::try_from(records.len()).unwrap_or(u32::MAX),
            offer.extra,
            offer.rarity.code(),
            json(&offer.cards)?,
            card_id
        ],
    )?;
    records.push(PickRecord {
        pick: u32::try_from(records.len()).unwrap_or(u32::MAX),
        extra: offer.extra,
        rarity: offer.rarity,
        offered: offer.cards,
        card_id,
    });
    draft.offer = next_offer(&draft, &records, rng)?;
    tx.execute(
        "UPDATE drafts SET offer = ?2 WHERE id = ?1",
        params![draft.id, draft.offer.as_ref().map(json).transpose()?],
    )?;
    Ok(state(draft, &records))
}

pub fn abandon(tx: &Transaction, profile_id: u32) -> UserResult<()> {
    let draft = stored(tx, profile_id)?.ok_or(UserError::NotFound("draft"))?;
    tx.execute("DELETE FROM drafts WHERE id = ?1", [draft.id])?;
    Ok(())
}

/// Main and Extra fill in pick order; the picks past 60 and 15 go to the Side.
fn sections(records: &[PickRecord]) -> Sections {
    let mut sections = Sections::default();
    for record in records {
        let target = if record.extra {
            &mut sections.extra
        } else {
            &mut sections.main
        };
        let room = if record.extra { EXTRA_MAX } else { MAIN_MAX };
        if target.len() < room {
            target.push(record.card_id);
        } else {
            sections.side.push(record.card_id);
        }
    }
    sections
}

/// The deck of a complete Draft: every pick in it, and the picks as the cards it may use.
pub fn finish(tx: &Transaction, profile_id: u32, deck_name: &str) -> UserResult<u32> {
    let draft = stored(tx, profile_id)?.ok_or(UserError::NotFound("draft"))?;
    let records = records(tx, draft.id)?;
    if draft.offer.is_some()
        || records.len() != engine::plan(draft.rules.main_picks, draft.rules.extra_picks).len()
    {
        return Err(UserError::Invalid("the Draft is not complete".into()));
    }
    let mut pool: Vec<PoolEntry> = Vec::new();
    for (pick, record) in records.iter().enumerate() {
        match pool
            .iter_mut()
            .find(|entry| entry.card_id == record.card_id)
        {
            Some(entry) => entry.copies += 1,
            None => pool.push(PoolEntry {
                card_id: record.card_id,
                copies: 1,
                first_pick: u32::try_from(pick).unwrap_or(u32::MAX),
            }),
        }
    }
    let deck = decks::create_drafted(
        tx,
        profile_id,
        deck_name,
        &sections(&records),
        draft.id,
        &pool,
    )?;
    tx.execute(
        "UPDATE drafts SET finished_at = ?2, offer = NULL WHERE id = ?1",
        params![draft.id, now()],
    )?;
    Ok(deck)
}

fn summaries(
    conn: &Connection,
    profile_id: u32,
    only: Option<u32>,
) -> UserResult<Vec<DraftSummary>> {
    let mut stmt = conn.prepare(
        "SELECT id, cube_name, started_at, finished_at,
                (SELECT COUNT(*) FROM draft_picks WHERE draft_id = d.id)
         FROM drafts d
         WHERE profile_id = ?1 AND finished_at IS NOT NULL AND (?2 IS NULL OR id = ?2)
         ORDER BY finished_at DESC, id DESC",
    )?;
    let rows: Vec<(u32, String, u32, u32, u32)> = stmt
        .query_map(params![profile_id, only], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })?
        .collect::<rusqlite::Result<_>>()?;
    let mut decks = conn.prepare("SELECT id, name FROM decks WHERE draft_id = ?1 ORDER BY id")?;
    rows.into_iter()
        .map(|(id, cube_name, started_at, finished_at, picks)| {
            let decks = decks
                .query_map([id], |r| {
                    Ok(DeckRef {
                        id: r.get(0)?,
                        name: r.get(1)?,
                    })
                })?
                .collect::<rusqlite::Result<_>>()?;
            Ok(DraftSummary {
                id,
                cube_name,
                started_at,
                finished_at,
                picks,
                decks,
            })
        })
        .collect()
}

/// The profile's finished Drafts, newest first.
pub fn history(conn: &Connection, profile_id: u32) -> UserResult<Vec<DraftSummary>> {
    summaries(conn, profile_id, None)
}

/// A finished Draft pick by pick: what was offered and what was taken.
pub fn review(conn: &Connection, profile_id: u32, draft_id: u32) -> UserResult<DraftReview> {
    let summary = summaries(conn, profile_id, Some(draft_id))?
        .into_iter()
        .next()
        .ok_or(UserError::NotFound("draft"))?;
    let rules: String =
        conn.query_row("SELECT rules FROM drafts WHERE id = ?1", [draft_id], |r| {
            r.get(0)
        })?;
    Ok(DraftReview {
        summary,
        rules: parse(&rules)?,
        picks: records(conn, draft_id)?,
    })
}

/// Removes a finished Draft from the history; its decks go too only when asked.
pub fn delete(
    tx: &Transaction,
    profile_id: u32,
    draft_id: u32,
    with_decks: bool,
) -> UserResult<()> {
    if with_decks {
        tx.execute(
            "DELETE FROM decks WHERE draft_id = ?1 AND profile_id = ?2",
            params![draft_id, profile_id],
        )?;
    }
    let deleted = tx.execute(
        "DELETE FROM drafts WHERE id = ?1 AND profile_id = ?2 AND finished_at IS NOT NULL",
        params![draft_id, profile_id],
    )?;
    if deleted == 1 {
        Ok(())
    } else {
        Err(UserError::NotFound("draft"))
    }
}

#[cfg(test)]
mod tests {
    use rand::{SeedableRng, rngs::StdRng};

    use super::*;
    use crate::profiles::test_store;

    fn small_pool() -> Vec<PoolCard> {
        let rarity = |id: u32| [Rarity::N, Rarity::R, Rarity::SR, Rarity::UR][(id % 4) as usize];
        (1..=30)
            .map(|id| PoolCard {
                id,
                rarity: rarity(id),
                extra: false,
            })
            .chain((100..110).map(|id| PoolCard {
                id,
                rarity: rarity(id),
                extra: true,
            }))
            .collect()
    }

    fn short_rules() -> DraftRules {
        DraftRules {
            main_picks: 42,
            extra_picks: 6,
            ..DraftRules::default()
        }
    }

    #[test]
    fn a_whole_draft_resumes_finishes_into_a_deck_and_stays_in_the_history() {
        let (_dir, store) = test_store();
        let mut rng = StdRng::seed_from_u64(11);
        let profile = store.write(|tx| profile::create_draft(tx, "D")).unwrap();
        let first = store
            .write(|tx| start(tx, profile, "Mini", small_pool(), short_rules(), &mut rng))
            .unwrap();
        assert_eq!((first.total, first.picks.len()), (48, 0));
        let offered = first.offer.clone().unwrap();
        assert!(!offered.extra && !offered.cards.is_empty());
        assert_eq!(store.read(|c| current(c, profile)).unwrap(), Some(first));
        assert!(
            store
                .write(|tx| start(tx, profile, "Altro", small_pool(), short_rules(), &mut rng))
                .is_err()
        );
        assert!(store.write(|tx| pick(tx, profile, 9999, &mut rng)).is_err());

        let mut state = store.read(|c| current(c, profile)).unwrap().unwrap();
        while let Some(offer) = state.offer.clone() {
            state = store
                .write(|tx| pick(tx, profile, offer.cards[0], &mut rng))
                .unwrap();
        }
        assert_eq!(state.picks.len(), 48);
        assert!(state.ultra_rares <= 5);
        let plan = engine::plan(42, 6);
        assert!(
            state
                .picks
                .iter()
                .zip(&plan)
                .all(|(p, &extra)| p.extra == extra)
        );
        let mut copies: HashMap<u32, u32> = HashMap::new();
        for pick in &state.picks {
            *copies.entry(pick.card_id).or_default() += 1;
        }
        assert!(copies.values().all(|&n| n <= 3));

        let deck = store
            .write(|tx| finish(tx, profile, "Mini · Nuovo Deck"))
            .unwrap();
        assert_eq!(store.read(|c| current(c, profile)).unwrap(), None);
        let made = store.read(|c| decks::get(c, profile, deck)).unwrap();
        assert_eq!(
            (made.sections.main.len(), made.sections.extra.len()),
            (42, 6)
        );
        assert_eq!(made.sections.side, Vec::<u32>::new());
        let pool = store.read(|c| decks::pool(c, deck)).unwrap();
        assert_eq!(pool.iter().map(|e| e.copies).sum::<u32>(), 48);

        let copy = store
            .write(|tx| decks::duplicate(tx, profile, deck, "Copia"))
            .unwrap();
        assert_eq!(store.read(|c| decks::pool(c, copy)).unwrap(), pool);
        let history = store.read(|c| history(c, profile)).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].decks.len(), 2);
        let review = store.read(|c| review(c, profile, history[0].id)).unwrap();
        assert_eq!(review.picks.len(), 48);
        assert!(review.picks.iter().all(|p| p.offered.contains(&p.card_id)));

        store
            .write(|tx| delete(tx, profile, history[0].id, false))
            .unwrap();
        assert_eq!(store.read(|c| decks::list(c, profile)).unwrap().len(), 2);
        assert_eq!(store.read(|c| decks::pool(c, deck)).unwrap(), pool);
    }

    #[test]
    fn extra_picks_past_the_limits_go_to_the_side_and_drafts_can_be_dropped() {
        let records: Vec<PickRecord> = (0..64)
            .map(|i| PickRecord {
                pick: i,
                extra: i >= 62,
                rarity: Rarity::N,
                offered: vec![i],
                card_id: i,
            })
            .collect();
        let made = sections(&records);
        assert_eq!(
            (made.main.len(), made.extra.len(), made.side),
            (60, 2, vec![60, 61])
        );

        let (_dir, store) = test_store();
        let mut rng = StdRng::seed_from_u64(5);
        let profile = store.write(|tx| profile::create_draft(tx, "D")).unwrap();
        let progression = store.write(|tx| profile::create(tx, "P", None)).unwrap();
        assert!(
            store
                .write(|tx| start(
                    tx,
                    progression,
                    "Mini",
                    small_pool(),
                    short_rules(),
                    &mut rng
                ))
                .is_err()
        );
        store
            .write(|tx| start(tx, profile, "Mini", small_pool(), short_rules(), &mut rng))
            .unwrap();
        assert!(
            store
                .write(|tx| finish(tx, profile, "Troppo presto"))
                .is_err()
        );
        store.write(|tx| abandon(tx, profile)).unwrap();
        assert_eq!(store.read(|c| current(c, profile)).unwrap(), None);
        let tiny: Vec<PoolCard> = small_pool().into_iter().take(5).collect();
        assert!(
            store
                .write(|tx| start(tx, profile, "Mini", tiny, short_rules(), &mut rng))
                .is_err()
        );
    }
}
