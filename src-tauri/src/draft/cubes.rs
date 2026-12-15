use std::{fmt, sync::LazyLock};

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::profiles::{UserError, UserResult, now};

const FIXED: &str = include_str!("../../resources/cubes/fixed.json");
const FIXED_PREFIX: &str = "fixed-";
pub const MAX_NAME: usize = 60;
pub const MAX_DESCRIPTION: usize = 500;

#[derive(Deserialize)]
struct FixedFile {
    cubes: Vec<FixedCube>,
}

/// A cube bundled with the program, as `YGOPRODeck`'s Master Duel Arena offers it.
#[derive(Debug, Deserialize)]
struct FixedCube {
    id: String,
    name: String,
    title: String,
    format: String,
    source: String,
    cover: u32,
    cards: Vec<u32>,
}

static FIXED_CUBES: LazyLock<Vec<FixedCube>> = LazyLock::new(|| {
    serde_json::from_str::<FixedFile>(FIXED)
        .expect("bundled cubes are valid JSON")
        .cubes
});

/// `fixed-goat` for a bundled cube, the number of one the user made.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CubeKey {
    Fixed(String),
    Custom(u32),
}

impl CubeKey {
    pub fn parse(key: &str) -> UserResult<Self> {
        let parsed = match key.strip_prefix(FIXED_PREFIX) {
            Some(id) if FIXED_CUBES.iter().any(|cube| cube.id == id) => {
                Some(Self::Fixed(id.into()))
            }
            Some(_) => None,
            None => key.parse().ok().map(Self::Custom),
        };
        parsed.ok_or(UserError::NotFound("cube"))
    }

    fn custom(&self) -> UserResult<u32> {
        match self {
            Self::Custom(id) => Ok(*id),
            Self::Fixed(_) => Err(UserError::Invalid("bundled cubes cannot change".into())),
        }
    }
}

impl fmt::Display for CubeKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Fixed(id) => write!(f, "{FIXED_PREFIX}{id}"),
            Self::Custom(id) => write!(f, "{id}"),
        }
    }
}

/// Where a bundled cube comes from; its description is written by the interface.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FixedOrigin {
    /// Its name on `YGOPRODeck`.
    pub title: String,
    pub format: String,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cube {
    pub key: CubeKey,
    pub name: String,
    pub description: String,
    pub fixed: Option<FixedOrigin>,
    pub cover_card_id: Option<u32>,
    /// Base codes, each at most once: a card is in the cube or it is not.
    pub cards: Vec<u32>,
    pub updated_at: Option<u32>,
}

fn fixed(cube: &FixedCube) -> Cube {
    Cube {
        key: CubeKey::Fixed(cube.id.clone()),
        name: cube.name.clone(),
        description: String::new(),
        fixed: Some(FixedOrigin {
            title: cube.title.clone(),
            format: cube.format.clone(),
            source: cube.source.clone(),
        }),
        cover_card_id: Some(cube.cover),
        cards: cube.cards.clone(),
        updated_at: None,
    }
}

fn cards_of(conn: &Connection, id: u32) -> UserResult<Vec<u32>> {
    let mut stmt =
        conn.prepare("SELECT card_id FROM cube_cards WHERE cube_id = ?1 ORDER BY card_id")?;
    let cards = stmt
        .query_map([id], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(cards)
}

/// The bundled cubes first, then the user's by name.
pub fn list(conn: &Connection) -> UserResult<Vec<Cube>> {
    let mut cubes: Vec<Cube> = FIXED_CUBES.iter().map(fixed).collect();
    let mut stmt = conn.prepare(
        "SELECT id, name, description, cover_card_id, updated_at FROM cubes
         ORDER BY name COLLATE NOCASE, id",
    )?;
    let rows: Vec<(u32, String, String, Option<u32>, u32)> = stmt
        .query_map([], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })?
        .collect::<rusqlite::Result<_>>()?;
    for (id, name, description, cover_card_id, updated_at) in rows {
        cubes.push(Cube {
            key: CubeKey::Custom(id),
            name,
            description,
            fixed: None,
            cover_card_id,
            cards: cards_of(conn, id)?,
            updated_at: Some(updated_at),
        });
    }
    Ok(cubes)
}

pub fn get(conn: &Connection, key: &CubeKey) -> UserResult<Cube> {
    match key {
        CubeKey::Fixed(id) => FIXED_CUBES
            .iter()
            .find(|cube| &cube.id == id)
            .map(fixed)
            .ok_or(UserError::NotFound("cube")),
        CubeKey::Custom(id) => {
            let (name, description, cover_card_id, updated_at) = conn
                .query_row(
                    "SELECT name, description, cover_card_id, updated_at FROM cubes WHERE id = ?1",
                    [id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                )
                .optional()?
                .ok_or(UserError::NotFound("cube"))?;
            Ok(Cube {
                key: key.clone(),
                name,
                description,
                fixed: None,
                cover_card_id,
                cards: cards_of(conn, *id)?,
                updated_at: Some(updated_at),
            })
        }
    }
}

fn valid_name(name: &str) -> UserResult<&str> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(UserError::Invalid(format!(
            "cube name must be 1 to {MAX_NAME} characters"
        )));
    }
    Ok(name)
}

fn valid_description(description: &str) -> UserResult<&str> {
    let description = description.trim();
    if description.chars().count() > MAX_DESCRIPTION {
        return Err(UserError::Invalid(format!(
            "cube description must be at most {MAX_DESCRIPTION} characters"
        )));
    }
    Ok(description)
}

/// `cards` are base codes; repeated ones count once.
pub fn create(
    tx: &Transaction,
    name: &str,
    description: &str,
    cover_card_id: Option<u32>,
    cards: &[u32],
) -> UserResult<u32> {
    let name = valid_name(name)?;
    let description = valid_description(description)?;
    let now = now();
    tx.execute(
        "INSERT INTO cubes(name, description, cover_card_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?4)",
        params![name, description, cover_card_id, now],
    )?;
    let id =
        u32::try_from(tx.last_insert_rowid()).map_err(|_| UserError::Invalid("cube id".into()))?;
    add_cards(tx, &CubeKey::Custom(id), cards)?;
    Ok(id)
}

pub fn update(
    tx: &Transaction,
    key: &CubeKey,
    name: &str,
    description: &str,
    cover_card_id: Option<u32>,
) -> UserResult<()> {
    let id = key.custom()?;
    let name = valid_name(name)?;
    let description = valid_description(description)?;
    expect_one(tx.execute(
        "UPDATE cubes SET name = ?2, description = ?3, cover_card_id = ?4, updated_at = ?5
         WHERE id = ?1",
        params![id, name, description, cover_card_id, now()],
    )?)
}

pub fn add_cards(tx: &Transaction, key: &CubeKey, cards: &[u32]) -> UserResult<()> {
    let id = key.custom()?;
    let mut insert = tx.prepare("INSERT OR IGNORE INTO cube_cards VALUES (?1, ?2)")?;
    for card in cards {
        insert.execute(params![id, card])?;
    }
    touch(tx, id)
}

pub fn remove_cards(tx: &Transaction, key: &CubeKey, cards: &[u32]) -> UserResult<()> {
    let id = key.custom()?;
    let mut delete = tx.prepare("DELETE FROM cube_cards WHERE cube_id = ?1 AND card_id = ?2")?;
    for card in cards {
        delete.execute(params![id, card])?;
    }
    touch(tx, id)
}

/// The cube's cards become exactly `cards`.
pub fn replace_cards(tx: &Transaction, key: &CubeKey, cards: &[u32]) -> UserResult<()> {
    let id = key.custom()?;
    tx.execute("DELETE FROM cube_cards WHERE cube_id = ?1", [id])?;
    add_cards(tx, key, cards)
}

pub fn delete(tx: &Transaction, key: &CubeKey) -> UserResult<()> {
    expect_one(tx.execute("DELETE FROM cubes WHERE id = ?1", [key.custom()?])?)
}

/// The user's cube with this name, ignoring case; bundled cubes never clash.
pub fn named(conn: &Connection, name: &str) -> UserResult<Option<u32>> {
    Ok(conn
        .query_row(
            "SELECT id FROM cubes WHERE name = ?1 COLLATE NOCASE ORDER BY id LIMIT 1",
            [name.trim()],
            |r| r.get(0),
        )
        .optional()?)
}

/// `Name (2)`, `Name (3)`, … the first that no cube of the user has.
pub fn free_name(conn: &Connection, name: &str) -> UserResult<String> {
    let name = name.trim();
    if named(conn, name)?.is_none() {
        return Ok(name.to_owned());
    }
    for n in 2.. {
        let suffix = format!(" ({n})");
        let room = MAX_NAME.saturating_sub(suffix.chars().count());
        let candidate = format!("{}{suffix}", name.chars().take(room).collect::<String>());
        if named(conn, &candidate)?.is_none() {
            return Ok(candidate);
        }
    }
    unreachable!("some number is always free")
}

fn touch(tx: &Transaction, id: u32) -> UserResult<()> {
    expect_one(tx.execute(
        "UPDATE cubes SET updated_at = ?2 WHERE id = ?1",
        params![id, now()],
    )?)
}

fn expect_one(changed: usize) -> UserResult<()> {
    if changed == 1 {
        Ok(())
    } else {
        Err(UserError::NotFound("cube"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::test_store;

    #[test]
    fn bundled_cubes_are_the_arena_ones_and_cannot_change() {
        let (_dir, store) = test_store();
        let cubes = store.read(list).unwrap();
        let fixed: Vec<(String, usize)> = cubes
            .iter()
            .map(|c| (c.key.to_string(), c.cards.len()))
            .collect();
        assert_eq!(
            fixed,
            [
                ("fixed-goat".to_owned(), 303),
                ("fixed-edison".to_owned(), 290)
            ]
        );
        let goat = CubeKey::parse("fixed-goat").unwrap();
        assert!(store.write(|tx| add_cards(tx, &goat, &[1])).is_err());
        assert!(store.write(|tx| delete(tx, &goat)).is_err());
        assert!(CubeKey::parse("fixed-nope").is_err());
        assert!(CubeKey::parse("abc").is_err());
    }

    #[test]
    fn clones_edits_and_deletes_a_cube() {
        let (_dir, store) = test_store();
        let goat = CubeKey::parse("fixed-goat").unwrap();
        let id = store
            .write(|tx| {
                let fixed = get(tx, &goat)?;
                create(tx, "Goat mio", "", fixed.cover_card_id, &fixed.cards)
            })
            .unwrap();
        let mine = CubeKey::Custom(id);
        let first = store.read(|c| get(c, &mine)).unwrap();
        assert_eq!(
            (first.cards.len(), first.cover_card_id),
            (303, Some(73_915_051))
        );

        let gone = first.cards[0];
        store
            .write(|tx| {
                remove_cards(tx, &mine, &[gone])?;
                add_cards(tx, &mine, &[89_631_139, 89_631_139])?;
                update(tx, &mine, " Goat 2 ", "Con i Draghi", Some(89_631_139))
            })
            .unwrap();
        let edited = store.read(|c| get(c, &mine)).unwrap();
        assert_eq!(edited.name, "Goat 2");
        assert_eq!(edited.description, "Con i Draghi");
        assert_eq!(edited.cards.len(), 303);
        assert!(!edited.cards.contains(&gone) && edited.cards.contains(&89_631_139));
        assert_eq!(
            store.read(|c| free_name(c, "goat 2")).unwrap(),
            "goat 2 (2)"
        );
        assert!(store.write(|tx| update(tx, &mine, " ", "", None)).is_err());

        store.write(|tx| delete(tx, &mine)).unwrap();
        assert!(store.read(|c| get(c, &mine)).is_err());
        let left: u32 = store
            .read(|c| Ok(c.query_row("SELECT COUNT(*) FROM cube_cards", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(left, 0);
    }
}
