use std::{collections::HashMap, hash::BuildHasher};

use rusqlite::{Connection, Transaction, params};

use crate::{
    catalog::{Card, Rarity},
    profiles::{
        UserResult,
        profile::{self, ProfileKind},
    },
};

/// The rarities a Draft profile gave by hand, by base code; empty for any other profile.
pub fn overrides(conn: &Connection, profile_id: u32) -> UserResult<HashMap<u32, Rarity>> {
    let mut stmt =
        conn.prepare("SELECT card_id, rarity FROM rarity_overrides WHERE profile_id = ?1")?;
    let found = stmt
        .query_map([profile_id], |r| {
            Ok((r.get::<_, u32>(0)?, r.get::<_, String>(1)?))
        })?
        .filter_map(|row| {
            row.map(|(card, code)| Rarity::from_code(&code).map(|rarity| (card, rarity)))
                .transpose()
        })
        .collect::<rusqlite::Result<_>>()?;
    Ok(found)
}

/// The rarity a card has in a profile: the one given by hand, else Master Duel's, else N.
#[must_use]
pub fn of<S: BuildHasher>(card: &Card, overrides: &HashMap<u32, Rarity, S>) -> Rarity {
    overrides
        .get(&card.id)
        .copied()
        .or(card.md_rarity)
        .unwrap_or(Rarity::N)
}

/// `None` gives the card back its Master Duel rarity.
pub fn set(
    tx: &Transaction,
    profile_id: u32,
    card_id: u32,
    rarity: Option<Rarity>,
) -> UserResult<()> {
    profile::expect_kind(tx, profile_id, ProfileKind::Draft)?;
    match rarity {
        Some(rarity) => tx.execute(
            "INSERT INTO rarity_overrides VALUES (?1, ?2, ?3)
             ON CONFLICT(profile_id, card_id) DO UPDATE SET rarity = excluded.rarity",
            params![profile_id, card_id, rarity.code()],
        )?,
        None => tx.execute(
            "DELETE FROM rarity_overrides WHERE profile_id = ?1 AND card_id = ?2",
            params![profile_id, card_id],
        )?,
    };
    Ok(())
}

/// Brings `entries` into the profile: they replace its own changes, or join them and win where
/// both have a card.
pub fn apply<S: BuildHasher>(
    tx: &Transaction,
    profile_id: u32,
    entries: &HashMap<u32, Rarity, S>,
    replace: bool,
) -> UserResult<()> {
    profile::expect_kind(tx, profile_id, ProfileKind::Draft)?;
    if replace {
        tx.execute(
            "DELETE FROM rarity_overrides WHERE profile_id = ?1",
            [profile_id],
        )?;
    }
    for (&card, &rarity) in entries {
        set(tx, profile_id, card, Some(rarity))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::test_store;

    #[test]
    fn a_draft_profile_changes_rarities_and_copies_them_to_another() {
        let (_dir, store) = test_store();
        let first = store.write(|tx| profile::create_draft(tx, "A")).unwrap();
        let second = store.write(|tx| profile::create_draft(tx, "B")).unwrap();
        let progression = store.write(|tx| profile::create(tx, "P", None)).unwrap();
        store
            .write(|tx| {
                set(tx, first, 1, Some(Rarity::UR))?;
                set(tx, first, 2, Some(Rarity::SR))?;
                set(tx, second, 2, Some(Rarity::N))?;
                set(tx, second, 3, Some(Rarity::R))
            })
            .unwrap();
        assert!(
            store
                .write(|tx| set(tx, progression, 1, Some(Rarity::UR)))
                .is_err()
        );

        let copied = store.read(|c| overrides(c, first)).unwrap();
        store.write(|tx| apply(tx, second, &copied, false)).unwrap();
        let merged = store.read(|c| overrides(c, second)).unwrap();
        assert_eq!(
            merged,
            HashMap::from([(1, Rarity::UR), (2, Rarity::SR), (3, Rarity::R)])
        );
        store.write(|tx| apply(tx, second, &copied, true)).unwrap();
        assert_eq!(store.read(|c| overrides(c, second)).unwrap(), copied);
        store.write(|tx| set(tx, second, 1, None)).unwrap();
        assert_eq!(store.read(|c| overrides(c, second)).unwrap().len(), 1);

        let card = Card {
            md_rarity: None,
            ..Card::sample(9, None)
        };
        assert_eq!(of(&card, &HashMap::new()), Rarity::N);
        assert_eq!(of(&card, &HashMap::from([(9, Rarity::SR)])), Rarity::SR);
    }
}
