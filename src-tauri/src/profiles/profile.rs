use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{UserError, UserResult, banlist, now};

const ACTIVE_KEY: &str = "active_profile";
const MAX_NAME: usize = 60;

/// Forced keeps every card within its limit; Visual only shows the cards that go past it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum BanlistMode {
    #[default]
    Forced,
    Visual,
}

impl BanlistMode {
    fn tag(self) -> &'static str {
        match self {
            Self::Forced => "forced",
            Self::Visual => "visual",
        }
    }

    fn from_tag(tag: &str) -> Self {
        if tag == "visual" {
            Self::Visual
        } else {
            Self::Forced
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Profile {
    pub id: u32,
    pub name: String,
    /// The list the profile plays, which is also its format; `None` for no banlist at all.
    pub banlist: Option<banlist::BanlistInfo>,
    pub banlist_mode: BanlistMode,
    /// Forbidden cards count as Limited, as in the Traditional Format.
    pub traditional: bool,
    pub created_at: u32,
    pub last_used_at: u32,
    pub archived: bool,
    pub active: bool,
    pub episodes: u32,
    pub cards: u32,
    pub decks: u32,
}

pub fn list(conn: &Connection) -> UserResult<Vec<Profile>> {
    let active = active_id(conn)?;
    let mut stmt = conn.prepare(
        "SELECT p.id, p.name, p.banlist, p.banlist_mode, p.traditional, p.created_at, p.last_used_at,
                p.archived_at IS NOT NULL,
                (SELECT COALESCE(MAX(episode), 0) FROM imports WHERE profile_id = p.id),
                (SELECT COALESCE(SUM(qty), 0) FROM collection WHERE profile_id = p.id),
                (SELECT COUNT(*) FROM decks WHERE profile_id = p.id)
         FROM profiles p
         ORDER BY p.archived_at IS NOT NULL, p.last_used_at DESC",
    )?;
    let profiles = stmt
        .query_map([], |r| {
            let id: u32 = r.get(0)?;
            Ok(Profile {
                id,
                name: r.get(1)?,
                banlist: r
                    .get::<_, Option<String>>(2)?
                    .and_then(|date| banlist::find(&date))
                    .map(|list| list.info.clone()),
                banlist_mode: BanlistMode::from_tag(&r.get::<_, String>(3)?),
                traditional: r.get(4)?,
                created_at: r.get(5)?,
                last_used_at: r.get(6)?,
                archived: r.get(7)?,
                active: Some(id) == active,
                episodes: r.get(8)?,
                cards: r.get(9)?,
                decks: r.get(10)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(profiles)
}

pub fn get(conn: &Connection, id: u32) -> UserResult<Profile> {
    list(conn)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or(UserError::NotFound("profile"))
}

/// The profile chosen last; falls back to the most recently used one that is not archived.
pub fn active_id(conn: &Connection) -> UserResult<Option<u32>> {
    let stored: Option<u32> = conn
        .query_row(
            "SELECT p.id FROM settings s JOIN profiles p ON p.id = CAST(s.value AS INTEGER)
             WHERE s.key = ?1 AND p.archived_at IS NULL",
            [ACTIVE_KEY],
            |r| r.get(0),
        )
        .optional()?;
    if stored.is_some() {
        return Ok(stored);
    }
    Ok(conn
        .query_row(
            "SELECT id FROM profiles WHERE archived_at IS NULL ORDER BY last_used_at DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()?)
}

fn known(banlist: Option<&str>) -> UserResult<Option<&str>> {
    match banlist {
        Some(date) if banlist::find(date).is_none() => {
            Err(UserError::Invalid(format!("no banlist of {date}")))
        }
        _ => Ok(banlist),
    }
}

/// `banlist` is the date of a bundled list, copied as the profile's own.
pub fn create(tx: &Transaction, name: &str, banlist: Option<&str>) -> UserResult<u32> {
    let name = valid_name(name)?;
    let banlist = known(banlist)?;
    let now = now();
    tx.execute(
        "INSERT INTO profiles(name, banlist, created_at, last_used_at) VALUES (?1, ?2, ?3, ?3)",
        params![name, banlist, now],
    )?;
    let id = u32::try_from(tx.last_insert_rowid())
        .map_err(|_| UserError::Invalid("profile id".into()))?;
    banlist::copy(tx, id, banlist)?;
    activate(tx, id)?;
    Ok(id)
}

pub fn set_banlist(tx: &Transaction, id: u32, banlist: Option<&str>) -> UserResult<()> {
    let banlist = known(banlist)?;
    expect_one(tx.execute(
        "UPDATE profiles SET banlist = ?2 WHERE id = ?1",
        params![id, banlist],
    )?)
}

pub fn set_banlist_mode(tx: &Transaction, id: u32, mode: BanlistMode) -> UserResult<()> {
    expect_one(tx.execute(
        "UPDATE profiles SET banlist_mode = ?2 WHERE id = ?1",
        params![id, mode.tag()],
    )?)
}

pub fn set_traditional(tx: &Transaction, id: u32, traditional: bool) -> UserResult<()> {
    expect_one(tx.execute(
        "UPDATE profiles SET traditional = ?2 WHERE id = ?1",
        params![id, traditional],
    )?)
}

pub fn rename(tx: &Transaction, id: u32, name: &str) -> UserResult<()> {
    let name = valid_name(name)?;
    expect_one(tx.execute(
        "UPDATE profiles SET name = ?2 WHERE id = ?1",
        params![id, name],
    )?)
}

pub fn set_archived(tx: &Transaction, id: u32, archived: bool) -> UserResult<()> {
    let at = archived.then(now);
    expect_one(tx.execute(
        "UPDATE profiles SET archived_at = ?2 WHERE id = ?1",
        params![id, at],
    )?)
}

pub fn delete(tx: &Transaction, id: u32) -> UserResult<()> {
    expect_one(tx.execute("DELETE FROM profiles WHERE id = ?1", [id])?)
}

pub fn activate(tx: &Transaction, id: u32) -> UserResult<()> {
    expect_one(tx.execute(
        "UPDATE profiles SET last_used_at = ?2, archived_at = NULL WHERE id = ?1",
        params![id, now()],
    )?)?;
    tx.execute(
        "INSERT INTO settings VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![ACTIVE_KEY, id.to_string()],
    )?;
    Ok(())
}

fn valid_name(name: &str) -> UserResult<&str> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(UserError::Invalid(format!(
            "profile name must be 1 to {MAX_NAME} characters"
        )));
    }
    Ok(name)
}

fn expect_one(changed: usize) -> UserResult<()> {
    if changed == 1 {
        Ok(())
    } else {
        Err(UserError::NotFound("profile"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::test_store;

    #[test]
    fn creates_activates_and_lists_profiles() {
        let (_dir, store) = test_store();
        let first = store
            .write(|tx| create(tx, "  Progression Edison ", Some(banlist::EDISON)))
            .unwrap();
        let second = store
            .write(|tx| create(tx, "Goat con Fire", Some(banlist::GOAT)))
            .unwrap();

        let profiles = store.read(list).unwrap();
        assert_eq!(profiles.len(), 2);
        let edison = profiles.iter().find(|p| p.id == first).unwrap();
        assert_eq!(edison.name, "Progression Edison");
        assert!(!edison.active);
        assert!(profiles.iter().find(|p| p.id == second).unwrap().active);
        let banned: u32 = store
            .read(|c| {
                Ok(c.query_row(
                    "SELECT COUNT(*) FROM banlist_entries WHERE profile_id = ?1",
                    [first],
                    |r| r.get(0),
                )?)
            })
            .unwrap();
        assert_eq!(banned, 132);
    }

    #[test]
    fn archived_profiles_are_never_active_and_deletion_cascades() {
        let (_dir, store) = test_store();
        let a = store.write(|tx| create(tx, "A", None)).unwrap();
        let b = store
            .write(|tx| create(tx, "B", Some(banlist::EDISON)))
            .unwrap();
        store.write(|tx| set_archived(tx, b, true)).unwrap();
        assert_eq!(store.read(active_id).unwrap(), Some(a));

        store.write(|tx| delete(tx, b)).unwrap();
        let left: u32 = store
            .read(|c| Ok(c.query_row("SELECT COUNT(*) FROM banlist_entries", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(left, 0);
        assert!(matches!(
            store.write(|tx| rename(tx, b, "x")),
            Err(UserError::NotFound(_))
        ));
    }

    #[test]
    fn rejects_empty_or_long_names() {
        let (_dir, store) = test_store();
        assert!(
            store
                .write(|tx| create(tx, "   ", Some(banlist::EDISON)))
                .is_err()
        );
        assert!(
            store
                .write(|tx| create(tx, &"x".repeat(61), Some(banlist::EDISON)))
                .is_err()
        );
    }
}
