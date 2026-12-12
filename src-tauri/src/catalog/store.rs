use std::{collections::HashMap, path::Path};

use rusqlite::{Connection, OpenFlags, OptionalExtension, params};

use super::{BuildError, Card, Catalog, Merged, Rarity, SetInfo};

pub const SCHEMA_VERSION: i64 = 1;

const SCHEMA: &str = "
CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE cards(
    id INTEGER PRIMARY KEY,
    name_en TEXT NOT NULL,
    name_it TEXT,
    desc_en TEXT NOT NULL,
    desc_it TEXT,
    type_line TEXT NOT NULL,
    frame_type TEXT NOT NULL,
    race TEXT,
    attribute TEXT,
    archetype TEXT,
    level INTEGER,
    atk INTEGER,
    def INTEGER,
    scale INTEGER,
    link_val INTEGER,
    link_markers TEXT NOT NULL,
    md_rarity TEXT,
    formats TEXT NOT NULL,
    tcg_date TEXT,
    rule_code INTEGER,
    image_id INTEGER NOT NULL,
    in_cdb INTEGER NOT NULL
);
CREATE TABLE card_aliases(code INTEGER PRIMARY KEY, base_id INTEGER NOT NULL REFERENCES cards(id));
CREATE TABLE sets(name TEXT PRIMARY KEY, code TEXT NOT NULL, tcg_date TEXT, card_count INTEGER) WITHOUT ROWID;
CREATE TABLE card_sets(
    card_id INTEGER NOT NULL REFERENCES cards(id),
    set_name TEXT NOT NULL,
    set_code TEXT NOT NULL,
    rarity TEXT
);
CREATE INDEX card_sets_by_card ON card_sets(card_id);
CREATE INDEX card_sets_by_set ON card_sets(set_name);
";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogMeta {
    pub db_version: String,
    pub cdb_etag: Option<String>,
}

/// Writes a complete catalog into a new file. Meant for a temporary path that replaces the
/// live catalog only once this returns.
pub fn write(path: &Path, merged: &Merged, cdb_etag: Option<&str>) -> Result<(), BuildError> {
    match std::fs::remove_file(path) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => return Err(err.into()),
        _ => {}
    }
    let mut conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "OFF")?;
    conn.pragma_update(None, "synchronous", "OFF")?;
    conn.execute_batch(SCHEMA)?;

    let tx = conn.transaction()?;
    {
        let mut card = tx.prepare(
            "INSERT INTO cards VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22)",
        )?;
        for c in &merged.cards {
            card.execute(params![
                c.id,
                c.name_en,
                c.name_it,
                c.desc_en,
                c.desc_it,
                c.type_line,
                c.frame_type,
                c.race,
                c.attribute,
                c.archetype,
                c.level,
                c.atk,
                c.def,
                c.scale,
                c.link_val,
                to_json(&c.link_markers),
                c.md_rarity.map(Rarity::code),
                to_json(&c.formats),
                c.tcg_date,
                c.rule_code,
                c.image_id,
                c.in_cdb,
            ])?;
        }
        let mut alias = tx.prepare("INSERT INTO card_aliases VALUES (?1, ?2)")?;
        for (code, base) in &merged.aliases {
            alias.execute(params![code, base])?;
        }
        let mut set = tx.prepare("INSERT OR IGNORE INTO sets VALUES (?1, ?2, ?3, ?4)")?;
        for s in &merged.sets {
            set.execute(params![s.name, s.code, s.tcg_date, s.card_count])?;
        }
        let mut card_set = tx.prepare("INSERT INTO card_sets VALUES (?1, ?2, ?3, ?4)")?;
        for cs in &merged.card_sets {
            card_set.execute(params![cs.card_id, cs.set_name, cs.set_code, cs.rarity])?;
        }
        let mut meta = tx.prepare("INSERT INTO meta VALUES (?1, ?2)")?;
        meta.execute(params!["db_version", merged.db_version])?;
        if let Some(etag) = cdb_etag {
            meta.execute(params!["cdb_etag", etag])?;
        }
    }
    tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    tx.commit()?;
    conn.close().map_err(|(_, err)| err)?;
    // Windows only flushes a file opened for writing.
    std::fs::OpenOptions::new()
        .write(true)
        .open(path)?
        .sync_all()?;
    Ok(())
}

/// `None` when the file is missing, unreadable or from another schema version: it gets rebuilt.
#[must_use]
pub fn read_meta(path: &Path) -> Option<CatalogMeta> {
    let conn = open_read_only(path).ok()?;
    let version: i64 = conn
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .ok()?;
    if version != SCHEMA_VERSION {
        return None;
    }
    let value = |key: &str| {
        conn.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| {
            r.get::<_, String>(0)
        })
        .optional()
        .ok()
        .flatten()
    };
    Some(CatalogMeta {
        db_version: value("db_version")?,
        cdb_etag: value("cdb_etag"),
    })
}

pub fn card_ids(path: &Path) -> rusqlite::Result<Vec<u32>> {
    let conn = open_read_only(path)?;
    let mut stmt = conn.prepare("SELECT id FROM cards")?;
    stmt.query_map([], |r| r.get(0))?.collect()
}

pub fn load(path: &Path) -> rusqlite::Result<Catalog> {
    let conn = open_read_only(path)?;
    let db_version: String =
        conn.query_row("SELECT value FROM meta WHERE key = 'db_version'", [], |r| {
            r.get(0)
        })?;
    let mut stmt = conn.prepare("SELECT * FROM cards")?;
    let cards = stmt
        .query_map([], |r| {
            Ok(Card {
                id: r.get(0)?,
                name_en: r.get(1)?,
                name_it: r.get(2)?,
                desc_en: r.get(3)?,
                desc_it: r.get(4)?,
                type_line: r.get(5)?,
                frame_type: r.get(6)?,
                race: r.get(7)?,
                attribute: r.get(8)?,
                archetype: r.get(9)?,
                level: r.get(10)?,
                atk: r.get(11)?,
                def: r.get(12)?,
                scale: r.get(13)?,
                link_val: r.get(14)?,
                link_markers: from_json(&r.get::<_, String>(15)?),
                md_rarity: r
                    .get::<_, Option<String>>(16)?
                    .as_deref()
                    .and_then(Rarity::from_code),
                formats: from_json(&r.get::<_, String>(17)?),
                tcg_date: r.get(18)?,
                rule_code: r.get(19)?,
                image_id: r.get(20)?,
                in_cdb: r.get(21)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let aliases = conn
        .prepare("SELECT code, base_id FROM card_aliases")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<HashMap<u32, u32>>>()?;
    let sets = conn
        .prepare("SELECT name, code, tcg_date, card_count FROM sets")?
        .query_map([], |r| {
            Ok(SetInfo {
                name: r.get(0)?,
                code: r.get(1)?,
                tcg_date: r.get(2)?,
                card_count: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let card_sets = conn
        .prepare("SELECT DISTINCT card_id, set_name FROM card_sets")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(Catalog::new(db_version, cards, aliases).with_sets(sets, &card_sets))
}

fn open_read_only(path: &Path) -> rusqlite::Result<Connection> {
    Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
}

fn to_json(values: &[String]) -> String {
    serde_json::to_string(values).expect("a list of strings always serializes")
}

fn from_json(text: &str) -> Vec<String> {
    serde_json::from_str(text).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::{CardSet, SetInfo};

    fn card(id: u32) -> Card {
        Card {
            id,
            name_en: format!("Card {id}"),
            name_it: Some(format!("Carta {id}")),
            desc_en: "text".into(),
            desc_it: None,
            type_line: "Effect Monster".into(),
            frame_type: "effect".into(),
            race: Some("Warrior".into()),
            attribute: Some("EARTH".into()),
            archetype: None,
            level: Some(4),
            atk: Some(-1),
            def: None,
            scale: None,
            link_val: None,
            link_markers: vec!["Top".into()],
            md_rarity: Some(Rarity::UR),
            formats: vec!["Edison".into(), "TCG".into()],
            tcg_date: Some("2002-03-08".into()),
            rule_code: (id == 2).then_some(1),
            image_id: id,
            in_cdb: true,
        }
    }

    #[test]
    fn round_trips_through_sqlite() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog.sqlite");
        let merged = Merged {
            db_version: "148.25".into(),
            cards: vec![card(2), card(1)],
            aliases: HashMap::from([(3, 1)]),
            sets: vec![SetInfo {
                name: "Legend".into(),
                code: "LOB".into(),
                tcg_date: None,
                card_count: Some(126),
            }],
            card_sets: vec![CardSet {
                card_id: 1,
                set_name: "Legend".into(),
                set_code: "LOB-001".into(),
                rarity: None,
            }],
            warnings: vec![],
        };

        write(&path, &merged, Some("\"etag\"")).unwrap();

        assert_eq!(
            read_meta(&path),
            Some(CatalogMeta {
                db_version: "148.25".into(),
                cdb_etag: Some("\"etag\"".into())
            })
        );
        let catalog = load(&path).unwrap();
        assert_eq!(catalog.cards(), [card(1), card(2)]);
        assert_eq!(catalog.base(3), Some(1));
        assert_eq!(catalog.duel_code(2), 1);
        assert_eq!(catalog.db_version(), "148.25");
    }

    #[test]
    fn a_missing_or_foreign_file_has_no_meta() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog.sqlite");
        assert_eq!(read_meta(&path), None);
        Connection::open(&path)
            .unwrap()
            .execute_batch("CREATE TABLE x(a);")
            .unwrap();
        assert_eq!(read_meta(&path), None);
    }
}
