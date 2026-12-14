use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{UserError, UserResult, banlist, now};

const ACTIVE_KEY: &str = "active_profile";
const MAX_NAME: usize = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum FormatPreset {
    Edison,
    Goat,
    Unlimited,
}

impl FormatPreset {
    fn tag(self) -> &'static str {
        match self {
            Self::Edison => "edison",
            Self::Goat => "goat",
            Self::Unlimited => "unlimited",
        }
    }

    fn from_tag(tag: &str) -> Self {
        match tag {
            "edison" => Self::Edison,
            "goat" => Self::Goat,
            _ => Self::Unlimited,
        }
    }

    /// Name of the format in the catalog's `formats` list.
    #[must_use]
    pub fn catalog_format(self) -> Option<&'static str> {
        match self {
            Self::Edison => Some("Edison"),
            Self::Goat => Some("GOAT"),
            Self::Unlimited => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Profile {
    pub id: u32,
    pub name: String,
    pub preset: FormatPreset,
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
        "SELECT p.id, p.name, p.format_preset, p.created_at, p.last_used_at, p.archived_at IS NOT NULL,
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
                preset: FormatPreset::from_tag(&r.get::<_, String>(2)?),
                created_at: r.get(3)?,
                last_used_at: r.get(4)?,
                archived: r.get(5)?,
                active: Some(id) == active,
                episodes: r.get(6)?,
                cards: r.get(7)?,
                decks: r.get(8)?,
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

pub fn create(tx: &Transaction, name: &str, preset: FormatPreset) -> UserResult<u32> {
    let name = valid_name(name)?;
    let now = now();
    tx.execute(
        "INSERT INTO profiles(name, format_preset, created_at, last_used_at) VALUES (?1, ?2, ?3, ?3)",
        params![name, preset.tag(), now],
    )?;
    let id = u32::try_from(tx.last_insert_rowid())
        .map_err(|_| UserError::Invalid("profile id".into()))?;
    banlist::copy_preset(tx, id, preset)?;
    activate(tx, id)?;
    Ok(id)
}

pub fn set_preset(tx: &Transaction, id: u32, preset: FormatPreset) -> UserResult<()> {
    expect_one(tx.execute(
        "UPDATE profiles SET format_preset = ?2 WHERE id = ?1",
        params![id, preset.tag()],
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
            .write(|tx| create(tx, "  Progression Edison ", FormatPreset::Edison))
            .unwrap();
        let second = store
            .write(|tx| create(tx, "Goat con Fire", FormatPreset::Goat))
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
        let a = store
            .write(|tx| create(tx, "A", FormatPreset::Unlimited))
            .unwrap();
        let b = store
            .write(|tx| create(tx, "B", FormatPreset::Edison))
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
                .write(|tx| create(tx, "   ", FormatPreset::Edison))
                .is_err()
        );
        assert!(
            store
                .write(|tx| create(tx, &"x".repeat(61), FormatPreset::Edison))
                .is_err()
        );
    }
}
