use std::{collections::HashMap, fmt::Write as _};

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ts_rs::TS;

use super::{UserError, UserResult, collection, now};
use crate::{
    catalog::Catalog,
    decks::Sections,
    views::{CardEntry, RarityCounts, card_entries},
    ydk,
};

pub(crate) const MAX_FILE_BYTES: usize = 1 << 20;
const SET_GUESSES: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SetGuess {
    pub name: String,
    pub code: String,
    pub tcg_date: Option<String>,
    pub covered: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PreviousImport {
    pub episode: u32,
    pub at: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ImportPreview {
    pub file_hash: String,
    pub copies: u32,
    pub main: u32,
    pub extra: u32,
    pub side: u32,
    pub unknown_codes: Vec<u32>,
    pub invalid_lines: u32,
    pub alternative_copies: u32,
    pub alternative_example: Option<u32>,
    pub sets: Vec<SetGuess>,
    pub suggested_episode: u32,
    pub already_imported: Option<PreviousImport>,
    pub cards: Vec<CardEntry>,
    pub new_cards: u32,
    pub collection_after: u32,
    pub rarity: RarityCounts,
    pub missing_images: u32,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ImportRequest {
    pub path: String,
    pub file_hash: String,
    pub set_name: Option<String>,
    pub episode: u32,
    pub note: Option<String>,
}

struct ReadBox {
    hash: String,
    deck: Sections,
    invalid_lines: u32,
    copies: HashMap<u32, u32>,
    unknown: Vec<u32>,
    alternative_copies: u32,
    alternative_example: Option<u32>,
}

fn read_box(catalog: &Catalog, bytes: &[u8]) -> UserResult<ReadBox> {
    if bytes.len() > MAX_FILE_BYTES {
        return Err(UserError::Invalid(
            "the file is too large to be a .ydk".into(),
        ));
    }
    let parsed = ydk::parse(&String::from_utf8_lossy(bytes));
    if parsed.deck.is_empty() {
        return Err(UserError::Invalid("the file contains no card codes".into()));
    }
    let mut read = ReadBox {
        hash: sha256_hex(bytes),
        invalid_lines: u32::try_from(parsed.invalid_lines.len()).unwrap_or(u32::MAX),
        copies: HashMap::new(),
        unknown: Vec::new(),
        alternative_copies: 0,
        alternative_example: None,
        deck: parsed.deck,
    };
    for code in read.deck.codes() {
        match catalog.base(code) {
            Some(base) => {
                *read.copies.entry(base).or_default() += 1;
                if base != code {
                    read.alternative_copies += 1;
                    read.alternative_example.get_or_insert(base);
                }
            }
            None if !read.unknown.contains(&code) => read.unknown.push(code),
            None => {}
        }
    }
    read.unknown.sort_unstable();
    Ok(read)
}

pub fn preview(
    conn: &Connection,
    catalog: &Catalog,
    profile_id: u32,
    bytes: &[u8],
    has_image: impl Fn(u32) -> bool,
) -> UserResult<ImportPreview> {
    let read = read_box(catalog, bytes)?;
    let owned = collection::owned(conn, profile_id)?;
    let count = |n: usize| u32::try_from(n).unwrap_or(u32::MAX);

    let mut rarity = RarityCounts::default();
    for (&card, &copies) in &read.copies {
        rarity.add(catalog.card(card).and_then(|c| c.md_rarity), copies);
    }
    let cards = card_entries(
        catalog,
        read.copies
            .iter()
            .map(|(&card, &copies)| (card, copies, !owned.contains_key(&card))),
    );
    let owned_total: u32 = owned.values().map(|o| o.qty).sum();
    let box_total: u32 = read.copies.values().sum();

    Ok(ImportPreview {
        copies: count(read.deck.len()),
        main: count(read.deck.main.len()),
        extra: count(read.deck.extra.len()),
        side: count(read.deck.side.len()),
        unknown_codes: read.unknown.clone(),
        invalid_lines: read.invalid_lines,
        alternative_copies: read.alternative_copies,
        alternative_example: read.alternative_example,
        sets: guess_sets(catalog, &read.copies),
        suggested_episode: last_episode(conn, profile_id)? + 1,
        already_imported: previous_import(conn, profile_id, &read.hash)?,
        new_cards: count(cards.iter().filter(|c| c.is_new).count()),
        collection_after: owned_total + box_total,
        missing_images: count(read.copies.keys().filter(|&&card| !has_image(card)).count()),
        rarity,
        cards,
        file_hash: read.hash,
    })
}

/// Records the box. The file is read again and must still match the preview the user confirmed.
pub fn confirm(
    tx: &Transaction,
    catalog: &Catalog,
    profile_id: u32,
    bytes: &[u8],
    request: &ImportRequest,
) -> UserResult<(u32, Vec<u32>)> {
    let read = read_box(catalog, bytes)?;
    if read.hash != request.file_hash {
        return Err(UserError::Invalid(
            "the file changed after the preview".into(),
        ));
    }
    let set_code = request
        .set_name
        .as_deref()
        .and_then(|name| {
            read.copies
                .keys()
                .flat_map(|&c| catalog.sets_of(c))
                .find(|s| s.name == name)
        })
        .map(|set| set.code.clone());
    let note = request
        .note
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty());
    let at = now();
    tx.execute(
        "INSERT INTO imports(profile_id, episode, set_name, set_code, note, file_hash, card_count, imported_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            profile_id,
            request.episode,
            request.set_name,
            set_code,
            note,
            read.hash,
            read.copies.values().sum::<u32>(),
            at
        ],
    )?;
    let import_id = u32::try_from(tx.last_insert_rowid())
        .map_err(|_| UserError::Invalid("import id".into()))?;
    let mut insert = tx.prepare(
        "INSERT INTO movements(profile_id, import_id, card_id, qty, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    for (&card, &copies) in &read.copies {
        insert.execute(params![profile_id, import_id, card, copies, at])?;
    }
    collection::recompute(tx, profile_id)?;
    Ok((import_id, read.copies.into_keys().collect()))
}

/// Sets ranked by how many of the box's copies they contain; ties go to the oldest set, so a
/// box of LOB is not taken for its 2023 reprint that shares the prefix.
fn guess_sets(catalog: &Catalog, copies: &HashMap<u32, u32>) -> Vec<SetGuess> {
    let mut covered: HashMap<&str, (u32, &crate::catalog::SetInfo)> = HashMap::new();
    for (&card, &n) in copies {
        for set in catalog.sets_of(card) {
            covered.entry(set.name.as_str()).or_insert((0, set)).0 += n;
        }
    }
    let mut ranked: Vec<_> = covered.into_values().collect();
    ranked.sort_by(|(a, sa), (b, sb)| {
        b.cmp(a)
            .then_with(|| sa.tcg_date.is_none().cmp(&sb.tcg_date.is_none()))
            .then_with(|| sa.tcg_date.cmp(&sb.tcg_date))
            .then_with(|| sa.name.cmp(&sb.name))
    });
    ranked
        .into_iter()
        .take(SET_GUESSES)
        .map(|(covered, set)| SetGuess {
            name: set.name.clone(),
            code: set.code.clone(),
            tcg_date: set.tcg_date.clone(),
            covered,
        })
        .collect()
}

fn last_episode(conn: &Connection, profile_id: u32) -> UserResult<u32> {
    Ok(conn.query_row(
        "SELECT COALESCE(MAX(episode), 0) FROM imports WHERE profile_id = ?1",
        [profile_id],
        |r| r.get(0),
    )?)
}

fn previous_import(
    conn: &Connection,
    profile_id: u32,
    hash: &str,
) -> UserResult<Option<PreviousImport>> {
    Ok(conn
        .query_row(
            "SELECT episode, imported_at FROM imports WHERE profile_id = ?1 AND file_hash = ?2
             ORDER BY id DESC LIMIT 1",
            params![profile_id, hash],
            |r| {
                Ok(PreviousImport {
                    episode: r.get(0)?,
                    at: r.get(1)?,
                })
            },
        )
        .optional()?)
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .fold(String::with_capacity(64), |mut hex, byte| {
            let _ = write!(hex, "{byte:02x}");
            hex
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        catalog::{Card, Rarity, SetInfo},
        profiles::{
            profile::{self, FormatPreset},
            test_store,
        },
    };

    fn catalog() -> Catalog {
        let mut cards: Vec<Card> = [(1, Rarity::UR), (2, Rarity::N), (3, Rarity::R)]
            .into_iter()
            .map(|(id, rarity)| Card {
                md_rarity: Some(rarity),
                ..Card::sample(id, None)
            })
            .collect();
        cards[1].name_en = "Beta".into();
        let set = |name: &str, code: &str, date: &str| SetInfo {
            name: name.into(),
            code: code.into(),
            tcg_date: Some(date.into()),
            card_count: None,
        };
        Catalog::new("v".into(), cards, HashMap::from([(11, 1)])).with_sets(
            vec![
                set("Legend", "LOB", "2002-03-08"),
                set("Legend 25th", "LOB", "2023-04-20"),
                set("Ruler", "MRL", "2002-09-16"),
            ],
            &[
                (1, "Legend".into()),
                (1, "Legend 25th".into()),
                (2, "Legend".into()),
                (2, "Legend 25th".into()),
                (2, "Ruler".into()),
            ],
        )
    }

    const BOX: &[u8] =
        b"#created by ygoprodeck.com\r\n#main\r\n1\r\n11\r\n2\r\n2\r\n999\r\n#extra\r\n3\r\n";

    #[test]
    fn previews_a_box() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", FormatPreset::Edison))
            .unwrap();
        store
            .write(|tx| Ok(collection::add_import(tx, p, 4, &[(2, 1)])))
            .unwrap();

        let preview = store
            .read(|c| preview(c, &catalog(), p, BOX, |card| card == 1))
            .unwrap();

        assert_eq!((preview.copies, preview.main, preview.extra), (6, 5, 1));
        assert_eq!(preview.unknown_codes, [999]);
        assert_eq!(
            (preview.alternative_copies, preview.alternative_example),
            (1, Some(1))
        );
        assert_eq!(preview.sets[0].name, "Legend");
        assert_eq!(preview.sets[0].covered, 4);
        assert_eq!(preview.suggested_episode, 5);
        assert_eq!(
            preview
                .cards
                .iter()
                .map(|c| (c.id, c.qty, c.is_new))
                .collect::<Vec<_>>(),
            [(1, 2, true), (3, 1, true), (2, 2, false)]
        );
        assert_eq!(
            (
                preview.new_cards,
                preview.collection_after,
                preview.missing_images
            ),
            (2, 6, 2)
        );
        assert_eq!(
            preview.rarity,
            RarityCounts {
                ur: 2,
                sr: 0,
                r: 1,
                n: 2
            }
        );
        assert_eq!(preview.already_imported, None);
    }

    #[test]
    fn confirms_a_box_and_recognizes_it_next_time() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", FormatPreset::Edison))
            .unwrap();
        let first = store
            .read(|c| preview(c, &catalog(), p, BOX, |_| true))
            .unwrap();
        let request = ImportRequest {
            path: String::new(),
            file_hash: first.file_hash.clone(),
            set_name: Some("Legend".into()),
            episode: 1,
            note: Some("  live con Fire ".into()),
        };

        let (import, cards) = store
            .write(|tx| confirm(tx, &catalog(), p, BOX, &request))
            .unwrap();

        assert_eq!(cards.len(), 3);
        let again = store
            .read(|c| preview(c, &catalog(), p, BOX, |_| true))
            .unwrap();
        assert_eq!(again.already_imported.map(|a| a.episode), Some(1));
        assert_eq!(again.new_cards, 0);
        let (code, note): (String, String) = store
            .read(|c| {
                Ok(c.query_row(
                    "SELECT set_code, note FROM imports WHERE id = ?1",
                    [import],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )?)
            })
            .unwrap();
        assert_eq!((code.as_str(), note.as_str()), ("LOB", "live con Fire"));
    }

    #[test]
    fn refuses_a_file_that_changed_since_the_preview() {
        let (_dir, store) = test_store();
        let p = store
            .write(|tx| profile::create(tx, "P", FormatPreset::Edison))
            .unwrap();
        let request = ImportRequest {
            path: String::new(),
            file_hash: "old".into(),
            set_name: None,
            episode: 1,
            note: None,
        };
        assert!(
            store
                .write(|tx| confirm(tx, &catalog(), p, BOX, &request))
                .is_err()
        );
        assert!(
            store
                .read(|c| preview(c, &catalog(), p, b"not a deck", |_| true))
                .is_err()
        );
    }
}

#[cfg(test)]
mod real_data {
    use super::*;
    use crate::{
        catalog::store,
        profiles::{
            collection,
            profile::{self, FormatPreset},
            test_store,
        },
    };

    #[test]
    #[ignore = "needs YUGI_DRAFT_CATALOG and YUGI_DRAFT_SAMPLES"]
    fn imports_real_boxes() {
        let catalog = store::load(std::path::Path::new(
            &std::env::var("YUGI_DRAFT_CATALOG").unwrap(),
        ))
        .unwrap();
        let samples = std::path::PathBuf::from(std::env::var("YUGI_DRAFT_SAMPLES").unwrap());
        let (_dir, user) = test_store();
        let p = user
            .write(|tx| profile::create(tx, "Progression Edison", FormatPreset::Edison))
            .unwrap();

        let mut imports = Vec::new();
        for (episode, file) in [(1, "LOB.ydk"), (2, "TDGS.ydk")] {
            let bytes = std::fs::read(samples.join(file)).unwrap();
            let preview = user
                .read(|c| preview(c, &catalog, p, &bytes, |_| true))
                .unwrap();
            let best = &preview.sets[0];
            println!(
                "{file}: {} copies, {} new, set {} ({}) {}/{}, episode {}, unknown {:?}, rarity {:?}",
                preview.copies,
                preview.new_cards,
                best.name,
                best.code,
                best.covered,
                preview.copies,
                preview.suggested_episode,
                preview.unknown_codes,
                preview.rarity
            );
            assert_eq!(preview.suggested_episode, episode);
            let request = ImportRequest {
                path: String::new(),
                file_hash: preview.file_hash,
                set_name: Some(best.name.clone()),
                episode,
                note: None,
            };
            imports.push(
                user.write(|tx| confirm(tx, &catalog, p, &bytes, &request))
                    .unwrap()
                    .0,
            );
        }
        let owned = user.read(|c| collection::owned(c, p)).unwrap();
        println!(
            "collection: {} copies, {} distinct",
            owned.values().map(|o| o.qty).sum::<u32>(),
            owned.len()
        );
        user.write(|tx| collection::undo_import(tx, p, imports[1]))
            .unwrap();
        let after = user.read(|c| collection::owned(c, p)).unwrap();
        println!(
            "after undoing TDGS: {} copies",
            after.values().map(|o| o.qty).sum::<u32>()
        );
        assert_eq!(after.values().map(|o| o.qty).sum::<u32>(), 216);
    }
}
