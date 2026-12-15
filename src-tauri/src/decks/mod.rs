pub mod export;
pub mod rules;

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{
    catalog::Catalog,
    profiles::{UserError, UserResult},
    ydk,
};

pub const MAX_NAME: usize = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Section {
    Main,
    Extra,
    Side,
}

impl Section {
    const ALL: [Self; 3] = [Self::Main, Self::Extra, Self::Side];

    fn tag(self) -> &'static str {
        match self {
            Self::Main => "main",
            Self::Extra => "extra",
            Self::Side => "side",
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Sections {
    pub main: Vec<u32>,
    pub extra: Vec<u32>,
    pub side: Vec<u32>,
}

impl Sections {
    pub fn codes(&self) -> impl Iterator<Item = u32> + '_ {
        self.main
            .iter()
            .chain(&self.extra)
            .chain(&self.side)
            .copied()
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.main.len() + self.extra.len() + self.side.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    fn get(&self, section: Section) -> &Vec<u32> {
        match section {
            Section::Main => &self.main,
            Section::Extra => &self.extra,
            Section::Side => &self.side,
        }
    }

    fn get_mut(&mut self, section: Section) -> &mut Vec<u32> {
        match section {
            Section::Main => &mut self.main,
            Section::Extra => &mut self.extra,
            Section::Side => &mut self.side,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeckSummary {
    pub id: u32,
    pub name: String,
    pub cover_card_id: Option<u32>,
    pub main: u32,
    pub extra: u32,
    pub side: u32,
    pub updated_at: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Deck {
    pub id: u32,
    pub name: String,
    pub cover_card_id: Option<u32>,
    pub sections: Sections,
}

/// One card a drafted deck may use: how many copies were drafted and when the first was.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PoolEntry {
    pub card_id: u32,
    pub copies: u32,
    pub first_pick: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ReadDeck {
    pub sections: Sections,
    pub unknown: u32,
}

/// Reads a `.ydk` made anywhere: alternative artworks become their base card, codes the catalog
/// does not know are counted and left out, and every card goes to its proper section.
#[must_use]
pub fn read_ydk(catalog: &Catalog, text: &str) -> ReadDeck {
    let parsed = ydk::parse(text).deck;
    let mut unknown = 0;
    let mut known = |codes: Vec<u32>| -> Vec<u32> {
        codes
            .into_iter()
            .filter_map(|code| {
                let base = catalog.base(code);
                if base.is_none() {
                    unknown += 1;
                }
                base
            })
            .collect()
    };
    let sections = Sections {
        main: known(parsed.main),
        extra: known(parsed.extra),
        side: known(parsed.side),
    };
    ReadDeck {
        sections: rules::place(catalog, sections),
        unknown,
    }
}

/// Most recently changed first. The cover is the chosen card, or the first card of the Main Deck.
pub fn list(conn: &Connection, profile_id: u32) -> UserResult<Vec<DeckSummary>> {
    let mut stmt = conn.prepare(
        "SELECT d.id, d.name,
                COALESCE(d.cover_card_id,
                         (SELECT card_id FROM deck_cards WHERE deck_id = d.id AND section = 'main' ORDER BY position LIMIT 1)),
                (SELECT COUNT(*) FROM deck_cards WHERE deck_id = d.id AND section = 'main'),
                (SELECT COUNT(*) FROM deck_cards WHERE deck_id = d.id AND section = 'extra'),
                (SELECT COUNT(*) FROM deck_cards WHERE deck_id = d.id AND section = 'side'),
                d.updated_at
         FROM decks d WHERE d.profile_id = ?1 ORDER BY d.updated_at DESC, d.id DESC",
    )?;
    let decks = stmt
        .query_map([profile_id], |r| {
            Ok(DeckSummary {
                id: r.get(0)?,
                name: r.get(1)?,
                cover_card_id: r.get(2)?,
                main: r.get(3)?,
                extra: r.get(4)?,
                side: r.get(5)?,
                updated_at: r.get(6)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(decks)
}

pub fn get(conn: &Connection, profile_id: u32, deck_id: u32) -> UserResult<Deck> {
    let (name, cover_card_id) = conn
        .query_row(
            "SELECT name, cover_card_id FROM decks WHERE id = ?1 AND profile_id = ?2",
            params![deck_id, profile_id],
            |r| Ok((r.get::<_, String>(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or(UserError::NotFound("deck"))?;
    let mut sections = Sections::default();
    let mut stmt = conn.prepare(
        "SELECT section, card_id FROM deck_cards WHERE deck_id = ?1 ORDER BY section, position",
    )?;
    for row in stmt.query_map([deck_id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, u32>(1)?))
    })? {
        let (section, card) = row?;
        if let Some(section) = Section::ALL.into_iter().find(|s| s.tag() == section) {
            sections.get_mut(section).push(card);
        }
    }
    Ok(Deck {
        id: deck_id,
        name,
        cover_card_id,
        sections,
    })
}

pub fn create(
    tx: &Transaction,
    profile_id: u32,
    name: &str,
    sections: &Sections,
) -> UserResult<u32> {
    let name = valid_name(name)?;
    let now = crate::profiles::now();
    tx.execute(
        "INSERT INTO decks(profile_id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
        params![profile_id, name, now],
    )?;
    let id =
        u32::try_from(tx.last_insert_rowid()).map_err(|_| UserError::Invalid("deck id".into()))?;
    write_cards(tx, id, sections)?;
    Ok(id)
}

/// The deck a Draft made: its cards are the only ones it may ever use.
pub fn create_drafted(
    tx: &Transaction,
    profile_id: u32,
    name: &str,
    sections: &Sections,
    draft_id: u32,
    pool: &[PoolEntry],
) -> UserResult<u32> {
    let id = create(tx, profile_id, name, sections)?;
    tx.execute(
        "UPDATE decks SET draft_id = ?2 WHERE id = ?1",
        params![id, draft_id],
    )?;
    let mut insert = tx.prepare("INSERT INTO deck_pool VALUES (?1, ?2, ?3, ?4)")?;
    for entry in pool {
        insert.execute(params![id, entry.card_id, entry.copies, entry.first_pick])?;
    }
    Ok(id)
}

/// The cards a drafted deck may use, by code; empty for a deck from a collection.
pub fn pool(conn: &Connection, deck_id: u32) -> UserResult<Vec<PoolEntry>> {
    let mut stmt = conn.prepare(
        "SELECT card_id, copies, first_pick FROM deck_pool WHERE deck_id = ?1 ORDER BY first_pick",
    )?;
    let entries = stmt
        .query_map([deck_id], |r| {
            Ok(PoolEntry {
                card_id: r.get(0)?,
                copies: r.get(1)?,
                first_pick: r.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(entries)
}

/// A copy with the same cards, cover, and for a drafted deck the same Draft and cards to use.
pub fn duplicate(tx: &Transaction, profile_id: u32, deck_id: u32, name: &str) -> UserResult<u32> {
    let original = get(tx, profile_id, deck_id)?;
    let id = create(tx, profile_id, name, &original.sections)?;
    tx.execute(
        "UPDATE decks SET cover_card_id = ?2, draft_id = (SELECT draft_id FROM decks WHERE id = ?3)
         WHERE id = ?1",
        params![id, original.cover_card_id, deck_id],
    )?;
    tx.execute(
        "INSERT INTO deck_pool SELECT ?1, card_id, copies, first_pick FROM deck_pool WHERE deck_id = ?2",
        params![id, deck_id],
    )?;
    Ok(id)
}

pub fn rename(tx: &Transaction, profile_id: u32, deck_id: u32, name: &str) -> UserResult<()> {
    let name = valid_name(name)?;
    expect_one(tx.execute(
        "UPDATE decks SET name = ?3, updated_at = ?4 WHERE id = ?1 AND profile_id = ?2",
        params![deck_id, profile_id, name, crate::profiles::now()],
    )?)
}

pub fn delete(tx: &Transaction, profile_id: u32, deck_id: u32) -> UserResult<()> {
    expect_one(tx.execute(
        "DELETE FROM decks WHERE id = ?1 AND profile_id = ?2",
        params![deck_id, profile_id],
    )?)
}

pub fn save(
    tx: &Transaction,
    profile_id: u32,
    deck_id: u32,
    sections: &Sections,
) -> UserResult<()> {
    expect_one(tx.execute(
        "UPDATE decks SET updated_at = ?3 WHERE id = ?1 AND profile_id = ?2",
        params![deck_id, profile_id, crate::profiles::now()],
    )?)?;
    tx.execute("DELETE FROM deck_cards WHERE deck_id = ?1", [deck_id])?;
    write_cards(tx, deck_id, sections)
}

pub fn set_cover(
    tx: &Transaction,
    profile_id: u32,
    deck_id: u32,
    card_id: Option<u32>,
) -> UserResult<()> {
    expect_one(tx.execute(
        "UPDATE decks SET cover_card_id = ?3 WHERE id = ?1 AND profile_id = ?2",
        params![deck_id, profile_id, card_id],
    )?)
}

fn write_cards(tx: &Transaction, deck_id: u32, sections: &Sections) -> UserResult<()> {
    let mut insert = tx.prepare("INSERT INTO deck_cards VALUES (?1, ?2, ?3, ?4)")?;
    for section in Section::ALL {
        for (position, card) in sections.get(section).iter().enumerate() {
            let position = i64::try_from(position).unwrap_or(i64::MAX);
            insert.execute(params![deck_id, section.tag(), position, card])?;
        }
    }
    Ok(())
}

fn valid_name(name: &str) -> UserResult<&str> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(UserError::Invalid(format!(
            "deck name must be 1 to {MAX_NAME} characters"
        )));
    }
    Ok(name)
}

fn expect_one(changed: usize) -> UserResult<()> {
    if changed == 1 {
        Ok(())
    } else {
        Err(UserError::NotFound("deck"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::{banlist, profile, test_store};

    fn sections(main: &[u32], extra: &[u32], side: &[u32]) -> Sections {
        Sections {
            main: main.to_vec(),
            extra: extra.to_vec(),
            side: side.to_vec(),
        }
    }

    #[test]
    fn saves_lists_duplicates_and_deletes_decks() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", Some(banlist::EDISON)))
            .unwrap();
        let id = store
            .write(|tx| create(tx, p, " Drago Bianco ", &Sections::default()))
            .unwrap();
        store
            .write(|tx| save(tx, p, id, &sections(&[5, 1, 5], &[9], &[2])))
            .unwrap();

        let deck = store.read(|c| get(c, p, id)).unwrap();
        assert_eq!(deck.name, "Drago Bianco");
        assert_eq!(deck.sections, sections(&[5, 1, 5], &[9], &[2]));

        let copy = store
            .write(|tx| duplicate(tx, p, id, "Drago Bianco (copia)"))
            .unwrap();
        store.write(|tx| set_cover(tx, p, copy, Some(9))).unwrap();
        let listed = store.read(|c| list(c, p)).unwrap();
        assert_eq!(listed.len(), 2);
        let original = listed.iter().find(|d| d.id == id).unwrap();
        assert_eq!(
            (
                original.main,
                original.extra,
                original.side,
                original.cover_card_id
            ),
            (3, 1, 1, Some(5))
        );
        assert_eq!(
            listed.iter().find(|d| d.id == copy).unwrap().cover_card_id,
            Some(9)
        );

        store.write(|tx| delete(tx, p, id)).unwrap();
        assert!(matches!(
            store.read(|c| get(c, p, id)),
            Err(UserError::NotFound(_))
        ));
        let left: u32 = store
            .read(|c| {
                Ok(c.query_row(
                    "SELECT COUNT(*) FROM deck_cards WHERE deck_id = ?1",
                    [id],
                    |r| r.get(0),
                )?)
            })
            .unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn reads_a_ydk_made_elsewhere() {
        use crate::catalog::Card;
        let mut fusion = Card::sample(3, None);
        fusion.frame_type = "fusion".into();
        let catalog = Catalog::new(
            "v".into(),
            vec![Card::sample(1, None), fusion],
            std::collections::HashMap::from([(1001, 1)]),
        );
        let read = read_ydk(&catalog, "#main\n1\n1001\n3\n424242\n#extra\n!side\n1\n");
        assert_eq!(read.sections, sections(&[1, 1], &[3], &[1]));
        assert_eq!(read.unknown, 1);
    }

    #[test]
    fn decks_belong_to_their_profile() {
        let (_dir, store) = test_store();
        let a = store
            .write(|tx| profile::create(tx, "A", Some(banlist::EDISON)))
            .unwrap();
        let b = store
            .write(|tx| profile::create(tx, "B", Some(banlist::GOAT)))
            .unwrap();
        let deck = store
            .write(|tx| create(tx, a, "Deck", &Sections::default()))
            .unwrap();
        assert!(store.read(|c| get(c, b, deck)).is_err());
        assert!(store.write(|tx| rename(tx, b, deck, "x")).is_err());
        assert_eq!(store.read(|c| list(c, b)).unwrap(), Vec::new());
    }
}
