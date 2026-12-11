use std::collections::{HashMap, hash_map::Entry};

use super::{ApiCard, ApiCardText, ApiSet, Card, CdbRow, Rarity};

const TYPE_TOKEN: u32 = 0x4000;
/// The engine treats an alias closer than this as an alternative artwork (`is_alternative`).
const ARTWORK_OFFSET: u32 = 20;
/// Cards the engine keeps separate even though their alias is close (`gframe/data_manager.cpp`).
const RULE_CODE_EXCEPTIONS: [u32; 1] = [5_405_695];

#[derive(Debug, Default)]
pub struct Sources {
    pub db_version: String,
    pub cards_en: Vec<ApiCard>,
    pub cards_it: Vec<ApiCardText>,
    pub sets: Vec<ApiSet>,
    pub cdb: Vec<CdbRow>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SetInfo {
    pub name: String,
    pub code: String,
    pub tcg_date: Option<String>,
    pub card_count: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CardSet {
    pub card_id: u32,
    pub set_name: String,
    pub set_code: String,
    pub rarity: Option<String>,
}

#[derive(Debug, Default)]
pub struct Merged {
    pub db_version: String,
    pub cards: Vec<Card>,
    pub aliases: HashMap<u32, u32>,
    pub sets: Vec<SetInfo>,
    pub card_sets: Vec<CardSet>,
    pub warnings: Vec<String>,
}

struct CdbIndex<'a> {
    base: HashMap<u32, u32>,
    rule_code: HashMap<u32, u32>,
    text: HashMap<u32, &'a CdbRow>,
}

impl<'a> CdbIndex<'a> {
    fn new(rows: &'a [CdbRow]) -> Self {
        let mut index = Self {
            base: HashMap::with_capacity(rows.len()),
            rule_code: HashMap::new(),
            text: HashMap::with_capacity(rows.len()),
        };
        for row in rows {
            let alternative = row.alias != 0
                && (row.kind & TYPE_TOKEN != 0 || row.id.abs_diff(row.alias) < ARTWORK_OFFSET)
                && !RULE_CODE_EXCEPTIONS.contains(&row.id);
            index
                .base
                .insert(row.id, if alternative { row.alias } else { row.id });
            if row.alias != 0 && !alternative {
                index.rule_code.insert(row.id, row.alias);
            }
            index.text.insert(row.id, row);
        }
        index
    }
}

#[must_use]
pub fn merge(sources: &Sources) -> Merged {
    let cdb = CdbIndex::new(&sources.cdb);
    let italian = index_italian(&sources.cards_it);
    let mut merged = Merged {
        db_version: sources.db_version.clone(),
        ..Merged::default()
    };
    let mut taken: HashMap<u32, usize> = HashMap::with_capacity(sources.cards_en.len());

    for api in &sources.cards_en {
        let Some(family) = family_codes(api) else {
            merged
                .warnings
                .push(format!("{}: code out of range", api.name));
            continue;
        };
        let Some(base) = pick_base(&family, &cdb, &mut merged.warnings, &api.name) else {
            continue;
        };
        match taken.entry(base) {
            Entry::Occupied(_) => {
                merged
                    .warnings
                    .push(format!("{}: base {base} already used", api.name));
                continue;
            }
            Entry::Vacant(slot) => {
                slot.insert(merged.cards.len());
            }
        }
        for &code in &family {
            if code != base && cdb.base.get(&code).is_none_or(|&b| b == base) {
                merged.aliases.entry(code).or_insert(base);
            }
        }
        for set in &api.card_sets {
            merged.card_sets.push(CardSet {
                card_id: base,
                set_name: set.name.clone(),
                set_code: set.code.clone(),
                rarity: set.rarity.clone(),
            });
        }
        let text_it = family.iter().find_map(|code| italian.get(code)).copied();
        merged
            .cards
            .push(build_card(api, base, &family, &cdb, text_it));
    }

    for (&code, &base) in &cdb.base {
        if code != base && taken.contains_key(&base) {
            merged.aliases.entry(code).or_insert(base);
        }
    }
    merged.sets = sources
        .sets
        .iter()
        .map(|set| SetInfo {
            name: set.set_name.clone(),
            code: set.set_code.clone(),
            tcg_date: set.tcg_date.clone(),
            card_count: set.num_of_cards,
        })
        .collect();
    merged
}

fn index_italian(cards: &[ApiCardText]) -> HashMap<u32, &ApiCardText> {
    let mut index = HashMap::with_capacity(cards.len());
    for card in cards {
        let codes = std::iter::once(card.id).chain(card.card_images.iter().map(|image| image.id));
        for code in codes.filter_map(|code| u32::try_from(code).ok()) {
            index.entry(code).or_insert(card);
        }
    }
    index
}

fn family_codes(api: &ApiCard) -> Option<Vec<u32>> {
    let mut family = vec![u32::try_from(api.id).ok()?];
    for image in &api.card_images {
        let code = u32::try_from(image.id).ok()?;
        if !family.contains(&code) {
            family.push(code);
        }
    }
    Some(family)
}

fn pick_base(
    family: &[u32],
    cdb: &CdbIndex,
    warnings: &mut Vec<String>,
    name: &str,
) -> Option<u32> {
    let mut bases: Vec<u32> = family
        .iter()
        .filter_map(|code| cdb.base.get(code).copied())
        .collect();
    bases.sort_unstable();
    bases.dedup();
    match bases.as_slice() {
        [] => family.first().copied(),
        [base] => Some(*base),
        [first, ..] => {
            warnings.push(format!("{name}: several base codes {bases:?}"));
            Some(cdb.base.get(&family[0]).copied().unwrap_or(*first))
        }
    }
}

fn build_card(
    api: &ApiCard,
    base: u32,
    family: &[u32],
    cdb: &CdbIndex,
    italian: Option<&ApiCardText>,
) -> Card {
    let cdb_row = cdb.text.get(&base);
    let cdb_name = cdb_row.and_then(|row| non_empty(row.name.as_deref()));
    let cdb_desc = cdb_row.and_then(|row| non_empty(row.desc.as_deref()));
    let misc = api.misc_info.first().cloned().unwrap_or_default();
    Card {
        id: base,
        name_en: api.name.clone(),
        name_it: cdb_name.or_else(|| italian.and_then(|t| non_empty(Some(&t.name)))),
        desc_en: api.desc.clone(),
        desc_it: cdb_desc.or_else(|| italian.and_then(|t| non_empty(Some(&t.desc)))),
        type_line: api.type_line.clone(),
        frame_type: api.frame_type.clone(),
        race: api.race.clone(),
        attribute: api.attribute.clone(),
        archetype: api.archetype.clone(),
        level: api.level,
        atk: api.atk,
        def: api.def,
        scale: api.scale,
        link_val: api.linkval,
        link_markers: api.linkmarkers.clone(),
        md_rarity: misc.md_rarity.as_deref().and_then(Rarity::from_master_duel),
        formats: misc.formats,
        tcg_date: misc.tcg_date,
        rule_code: cdb.rule_code.get(&base).copied(),
        image_id: if family.contains(&base) {
            base
        } else {
            family[0]
        },
        in_cdb: cdb_row.is_some(),
    }
}

fn non_empty(text: Option<&str>) -> Option<String> {
    let text = text?.trim();
    (!text.is_empty()).then(|| text.replace("\r\n", "\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::api::{ApiImage, ApiMisc};

    fn api(id: u64, name: &str, images: &[u64]) -> ApiCard {
        ApiCard {
            id,
            name: name.into(),
            type_line: "Effect Monster".into(),
            frame_type: "effect".into(),
            desc: format!("{name} text"),
            race: Some("Spellcaster".into()),
            attribute: Some("DARK".into()),
            archetype: None,
            level: Some(4),
            atk: Some(1000),
            def: Some(1000),
            scale: None,
            linkval: None,
            linkmarkers: vec![],
            card_sets: vec![],
            card_images: images.iter().map(|&id| ApiImage { id }).collect(),
            misc_info: vec![ApiMisc {
                md_rarity: Some("Super Rare".into()),
                formats: vec!["Edison".into()],
                tcg_date: Some("2002-03-08".into()),
            }],
        }
    }

    fn cdb(id: u32, alias: u32, name: &str) -> CdbRow {
        CdbRow {
            id,
            alias,
            kind: 0x21,
            name: Some(name.into()),
            desc: Some(format!("{name} testo")),
        }
    }

    fn merged(cards_en: Vec<ApiCard>, cdb_rows: Vec<CdbRow>) -> Merged {
        merge(&Sources {
            cards_en,
            cdb: cdb_rows,
            ..Sources::default()
        })
    }

    #[test]
    fn maps_alternative_artworks_to_the_base_code() {
        let m = merged(
            vec![api(46_986_420, "Dark Magician", &[46_986_414, 46_986_420])],
            vec![
                cdb(46_986_414, 0, "Mago Nero"),
                cdb(46_986_420, 46_986_414, "Mago Nero"),
            ],
        );
        assert_eq!(m.cards.len(), 1);
        assert_eq!(m.cards[0].id, 46_986_414);
        assert_eq!(m.cards[0].image_id, 46_986_414);
        assert_eq!(m.aliases.get(&46_986_420), Some(&46_986_414));
    }

    #[test]
    fn keeps_treated_as_cards_separate_with_a_rule_code() {
        let m = merged(
            vec![
                api(76_812_113, "Harpie Lady", &[76_812_113]),
                api(80_316_585, "Cyber Harpie Lady", &[80_316_585]),
            ],
            vec![
                cdb(76_812_113, 0, "Lady Arpia"),
                cdb(80_316_585, 76_812_113, "Cyber Lady Arpia"),
            ],
        );
        let cyber = m.cards.iter().find(|c| c.id == 80_316_585).unwrap();
        assert_eq!(cyber.rule_code, Some(76_812_113));
        assert!(m.aliases.is_empty());
    }

    #[test]
    fn follows_the_engine_exception_for_black_luster_soldier() {
        let m = merged(
            vec![
                api(5_405_694, "Black Luster Soldier", &[5_405_694]),
                api(5_405_695, "Black Luster Soldier", &[5_405_695]),
            ],
            vec![
                cdb(5_405_694, 0, "Soldato Nero Glorioso"),
                cdb(5_405_695, 5_405_694, "Soldato Nero Glorioso"),
            ],
        );
        assert_eq!(m.cards.len(), 2);
        let normal = m.cards.iter().find(|c| c.id == 5_405_695).unwrap();
        assert_eq!(normal.rule_code, Some(5_405_694));
    }

    #[test]
    fn prefers_cdb_italian_text_then_the_api() {
        let it = |id, name: &str| ApiCardText {
            id,
            name: name.into(),
            desc: "testo API".into(),
            card_images: vec![],
        };
        let m = merge(&Sources {
            cards_en: vec![
                api(1, "In Cdb", &[1]),
                api(2, "Api Only", &[2]),
                api(3, "English Only", &[3]),
            ],
            cards_it: vec![it(1, "Nome API"), it(2, "Solo API")],
            cdb: vec![cdb(1, 0, "Nome Cdb")],
            ..Sources::default()
        });
        let name = |id| m.cards.iter().find(|c| c.id == id).unwrap().name_it.clone();
        assert_eq!(name(1).as_deref(), Some("Nome Cdb"));
        assert_eq!(name(2).as_deref(), Some("Solo API"));
        assert_eq!(name(3), None);
        assert!(
            m.cards
                .iter()
                .find(|c| c.id == 2)
                .is_some_and(|c| !c.in_cdb)
        );
    }

    #[test]
    fn reads_master_duel_rarity_and_formats() {
        let m = merged(vec![api(1, "Card", &[1])], vec![]);
        assert_eq!(m.cards[0].md_rarity, Some(Rarity::SR));
        assert_eq!(m.cards[0].formats, ["Edison"]);
    }
}
