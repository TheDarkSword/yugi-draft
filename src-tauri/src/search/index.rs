use std::{cmp::Ordering, collections::BTreeSet, time::Instant};

use super::{Ability, Category, Context, MonsterType, Query, SearchHit, SearchResult, SortKey};
use crate::{
    catalog::{Card, Catalog, Rarity},
    search::Language,
    text,
};

const MONSTER_TYPES: [(MonsterType, u16); 8] = [
    (MonsterType::Normal, 1),
    (MonsterType::Effect, 1 << 1),
    (MonsterType::Ritual, 1 << 2),
    (MonsterType::Fusion, 1 << 3),
    (MonsterType::Synchro, 1 << 4),
    (MonsterType::Xyz, 1 << 5),
    (MonsterType::Pendulum, 1 << 6),
    (MonsterType::Link, 1 << 7),
];
const ABILITIES: [(Ability, u16, &str); 6] = [
    (Ability::Tuner, 1 << 8, "Tuner"),
    (Ability::Flip, 1 << 9, "Flip"),
    (Ability::Gemini, 1 << 10, "Gemini"),
    (Ability::Spirit, 1 << 11, "Spirit"),
    (Ability::Toon, 1 << 12, "Toon"),
    (Ability::Union, 1 << 13, "Union"),
];

#[derive(Debug)]
struct Entry {
    id: u32,
    duel_code: u32,
    category: Category,
    kind: u8,
    flags: u16,
    attribute: Option<String>,
    race: Option<String>,
    level: Option<i32>,
    atk: Option<i32>,
    def: Option<i32>,
    rarity: Option<Rarity>,
    archetype: Option<String>,
    released: Option<u32>,
    name_it: String,
    name_en: String,
    effect: String,
}

/// Every deckable card, precomputed for filtering: tokens and Skill cards are left out.
#[derive(Debug, Default)]
pub struct Index {
    entries: Vec<Entry>,
}

impl Index {
    #[must_use]
    pub fn build(catalog: &Catalog) -> Self {
        let entries = catalog
            .cards()
            .iter()
            .filter_map(|card| {
                let category = category(card)?;
                let name_en = text::normalize(&card.name_en);
                let name_it = card
                    .name_it
                    .as_deref()
                    .map_or_else(|| name_en.clone(), text::normalize);
                let effect = text::normalize(&format!(
                    "{} {}",
                    card.desc_it.as_deref().unwrap_or_default(),
                    card.desc_en
                ));
                Some(Entry {
                    id: card.id,
                    duel_code: catalog.duel_code(card.id),
                    category,
                    kind: card.kind_order(),
                    flags: flags(card, category),
                    attribute: card.attribute.clone(),
                    race: card.race.clone(),
                    level: card.level.or(card.link_val).map(i32::from),
                    atk: card.atk,
                    def: card.def,
                    rarity: card.md_rarity,
                    archetype: card.archetype.clone(),
                    released: catalog.released(card),
                    name_it,
                    name_en,
                    effect,
                })
            })
            .collect();
        Self { entries }
    }

    #[must_use]
    pub fn archetypes(&self) -> Vec<String> {
        let set: BTreeSet<&str> = self
            .entries
            .iter()
            .filter_map(|e| e.archetype.as_deref())
            .collect();
        set.into_iter().map(str::to_owned).collect()
    }

    #[must_use]
    pub fn races(&self, category: Category) -> Vec<String> {
        let set: BTreeSet<&str> = self
            .entries
            .iter()
            .filter(|e| (e.category == Category::Monster) == (category == Category::Monster))
            .filter_map(|e| e.race.as_deref())
            .filter(|race| !race.is_empty())
            .collect();
        set.into_iter().map(str::to_owned).collect()
    }

    #[must_use]
    pub fn run(&self, query: &Query, context: &Context) -> SearchResult {
        let started = Instant::now();
        let words: Vec<String> = text::normalize(&query.text)
            .split(' ')
            .filter(|w| !w.is_empty())
            .map(str::to_owned)
            .collect();
        let mut found: Vec<(&Entry, SearchHit)> = self
            .entries
            .iter()
            .filter_map(|entry| {
                let owned = context.owned.get(&entry.id).map(|&(qty, _)| qty);
                let in_scope = owned.is_some()
                    || (query.whole_format
                        && context
                            .banlist
                            .is_none_or(|banlist| banlist.admits(entry.released)));
                let limit = context.limits.get(&entry.duel_code).copied();
                (in_scope && matches(entry, query, context, &words, owned.unwrap_or(0), limit))
                    .then(|| {
                        let hit = SearchHit {
                            id: entry.id,
                            qty: owned.unwrap_or(0),
                            rarity: context.rarity(entry.id, entry.rarity),
                            limit,
                            is_new: context.new_cards.contains(&entry.id),
                        };
                        (entry, hit)
                    })
            })
            .collect();
        found.sort_by(|(a, ha), (b, hb)| compare(query, context, a, ha, b, hb));
        let copies = found.iter().map(|(_, hit)| hit.qty).sum();
        SearchResult {
            hits: found.into_iter().map(|(_, hit)| hit).collect(),
            copies,
            micros: u32::try_from(started.elapsed().as_micros()).unwrap_or(u32::MAX),
        }
    }
}

fn category(card: &Card) -> Option<Category> {
    match card.frame_type.as_str() {
        "spell" => Some(Category::Spell),
        "trap" => Some(Category::Trap),
        "token" | "skill" => None,
        _ => Some(Category::Monster),
    }
}

fn flags(card: &Card, category: Category) -> u16 {
    if category != Category::Monster {
        return 0;
    }
    let base = card.frame_type.trim_end_matches("_pendulum");
    let words: Vec<&str> = card.type_line.split([' ', '-']).collect();
    let mut flags = 0;
    for (kind, bit) in MONSTER_TYPES {
        let present = match kind {
            MonsterType::Normal => base == "normal",
            MonsterType::Effect => words.contains(&"Effect"),
            MonsterType::Ritual => base == "ritual",
            MonsterType::Fusion => base == "fusion",
            MonsterType::Synchro => base == "synchro",
            MonsterType::Xyz => base == "xyz",
            MonsterType::Pendulum => card.frame_type.ends_with("_pendulum"),
            MonsterType::Link => base == "link",
        };
        if present {
            flags |= bit;
        }
    }
    for (_, bit, word) in ABILITIES {
        if words.contains(&word) {
            flags |= bit;
        }
    }
    flags
}

fn matches(
    entry: &Entry,
    query: &Query,
    context: &Context,
    words: &[String],
    owned: u32,
    limit: Option<u8>,
) -> bool {
    let monster = entry.category == Category::Monster;
    let any_bit = |bits: u16| bits == 0 || (monster && entry.flags & bits != 0);
    let in_list = |list: &[String], value: Option<&String>| {
        list.is_empty() || value.is_some_and(|v| list.contains(v))
    };

    words.iter().all(|word| {
        entry.name_it.contains(word.as_str())
            || entry.name_en.contains(word.as_str())
            || (query.in_effect && entry.effect.contains(word.as_str()))
    }) && (query.categories.is_empty() || query.categories.contains(&entry.category))
        && any_bit(
            MONSTER_TYPES
                .iter()
                .filter(|(t, _)| query.monster_types.contains(t))
                .fold(0, |a, (_, b)| a | b),
        )
        && any_bit(
            ABILITIES
                .iter()
                .filter(|(a, _, _)| query.abilities.contains(a))
                .fold(0, |acc, (_, b, _)| acc | b),
        )
        && in_list(&query.attributes, entry.attribute.as_ref())
        && (query.races.is_empty() || (monster && in_list(&query.races, entry.race.as_ref())))
        && (query.spell_trap_types.is_empty()
            || (!monster && in_list(&query.spell_trap_types, entry.race.as_ref())))
        && query.level.contains(entry.level)
        && query.atk.contains(entry.atk)
        && query.def.contains(entry.def)
        && (query.rarities.is_empty()
            || query
                .rarities
                .contains(&context.rarity(entry.id, entry.rarity).unwrap_or(Rarity::N)))
        && (query.limits.is_empty() || query.limits.contains(&limit.unwrap_or(3)))
        && in_list(&query.archetypes, entry.archetype.as_ref())
        && (query.imports.is_empty() || context.import_cards.contains(&entry.id))
        && (!query.only_new || context.new_cards.contains(&entry.id))
        && query
            .owned
            .contains(Some(i32::try_from(owned).unwrap_or(i32::MAX)))
}

fn compare(
    query: &Query,
    context: &Context,
    a: &Entry,
    ha: &SearchHit,
    b: &Entry,
    hb: &SearchHit,
) -> Ordering {
    let by_name = sort_name(a, query.language)
        .cmp(sort_name(b, query.language))
        .then(a.id.cmp(&b.id));
    let direct = |ordering: Ordering| {
        if query.descending {
            ordering.reverse()
        } else {
            ordering
        }
    };
    // Missing values (a Spell's ATK, a card not owned) always sink to the end, in either direction.
    let optional = |x: Option<i64>, y: Option<i64>| match (x, y) {
        (Some(x), Some(y)) => direct(x.cmp(&y)),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    };
    let primary = match query.sort {
        SortKey::Default => direct(
            a.kind
                .cmp(&b.kind)
                .then(b.level.cmp(&a.level))
                .then(b.atk.cmp(&a.atk)),
        ),
        SortKey::Name => direct(by_name),
        SortKey::Atk => optional(a.atk.map(i64::from), b.atk.map(i64::from)),
        SortKey::Def => optional(a.def.map(i64::from), b.def.map(i64::from)),
        SortKey::Level => optional(a.level.map(i64::from), b.level.map(i64::from)),
        SortKey::Rarity => direct(
            rarity_rank(context.rarity(b.id, b.rarity))
                .cmp(&rarity_rank(context.rarity(a.id, a.rarity))),
        ),
        SortKey::Obtained => optional(
            context.owned.get(&a.id).map(|&(_, order)| i64::from(order)),
            context.owned.get(&b.id).map(|&(_, order)| i64::from(order)),
        ),
        SortKey::Quantity => direct(hb.qty.cmp(&ha.qty)),
    };
    primary.then(by_name)
}

fn sort_name(entry: &Entry, language: Language) -> &str {
    match language {
        Language::It => &entry.name_it,
        Language::En => &entry.name_en,
    }
}

fn rarity_rank(rarity: Option<Rarity>) -> u8 {
    match rarity {
        Some(Rarity::UR) => 3,
        Some(Rarity::SR) => 2,
        Some(Rarity::R) => 1,
        Some(Rarity::N) | None => 0,
    }
}

#[cfg(test)]
mod tests {
    use std::collections::{HashMap, HashSet};

    use super::*;
    use crate::{profiles::banlist, search::Range};

    fn monster(
        id: u32,
        name_it: &str,
        name_en: &str,
        type_line: &str,
        frame: &str,
        level: u8,
        atk: i32,
    ) -> Card {
        Card {
            name_it: Some(name_it.into()),
            name_en: name_en.into(),
            type_line: type_line.into(),
            frame_type: frame.into(),
            attribute: Some("DARK".into()),
            race: Some("Spellcaster".into()),
            level: Some(level),
            atk: Some(atk),
            def: Some(1000),
            md_rarity: Some(Rarity::R),
            ..Card::sample(id, Some("2009-01-01"))
        }
    }

    fn spell(id: u32, name: &str, race: &str, desc: &str) -> Card {
        Card {
            name_it: Some(name.into()),
            name_en: name.into(),
            type_line: "Spell Card".into(),
            frame_type: "spell".into(),
            race: Some(race.into()),
            desc_en: desc.into(),
            md_rarity: Some(Rarity::UR),
            ..Card::sample(id, Some("2009-01-01"))
        }
    }

    fn index() -> Index {
        let mut harpie_one = monster(
            4,
            "Lady Arpia 1",
            "Harpie Lady 1",
            "Effect Monster",
            "effect",
            4,
            1300,
        );
        harpie_one.rule_code = Some(5);
        let cards = vec![
            monster(
                1,
                "Mago Nero",
                "Dark Magician",
                "Normal Monster",
                "normal",
                7,
                2500,
            ),
            monster(
                2,
                "Città Fantasma",
                "Ghost Town",
                "Tuner Effect Monster",
                "effect",
                3,
                1200,
            ),
            monster(
                3,
                "Drago Bianco Synchro",
                "White Dragon",
                "Synchro Effect Monster",
                "synchro",
                8,
                3000,
            ),
            harpie_one,
            monster(
                5,
                "Lady Arpia",
                "Harpie Lady",
                "Normal Monster",
                "normal",
                4,
                1300,
            ),
            spell(
                6,
                "Mostro Resuscitato",
                "Normal",
                "Special Summon a monster from either graveyard.",
            ),
            spell(
                7,
                "Tifone Spaziale Mistico",
                "Quick-Play",
                "Destroy 1 Spell or Trap.",
            ),
            Card {
                frame_type: "token".into(),
                ..Card::sample(8, None)
            },
            Card {
                tcg_date: Some("2011-06-01".into()),
                ..monster(
                    9,
                    "Uscito Dopo",
                    "Released Later",
                    "Normal Monster",
                    "normal",
                    2,
                    500,
                )
            },
        ];
        Index::build(&Catalog::new("v".into(), cards, HashMap::new()))
    }

    fn owned_all() -> Context {
        Context {
            owned: (1..=9).map(|id| (id, (id % 3 + 1, id))).collect(),
            banlist: banlist::find(banlist::EDISON),
            ..Context::default()
        }
    }

    fn ids(index: &Index, query: &Query, context: &Context) -> Vec<u32> {
        index
            .run(query, context)
            .hits
            .iter()
            .map(|h| h.id)
            .collect()
    }

    #[test]
    fn default_order_groups_by_kind_then_level_and_skips_tokens() {
        let result = index().run(&Query::default(), &owned_all());
        let order: Vec<u32> = result.hits.iter().map(|h| h.id).collect();
        assert_eq!(order, [1, 5, 9, 4, 2, 3, 6, 7]);
    }

    #[test]
    fn text_matches_both_languages_without_accents_and_optionally_effects() {
        let index = index();
        let ctx = owned_all();
        let q = |text: &str, in_effect| Query {
            text: text.into(),
            in_effect,
            ..Query::default()
        };
        assert_eq!(ids(&index, &q("citta", false), &ctx), [2]);
        assert_eq!(ids(&index, &q("dark magi", false), &ctx), [1]);
        assert_eq!(ids(&index, &q("graveyard", false), &ctx), Vec::<u32>::new());
        assert_eq!(ids(&index, &q("graveyard", true), &ctx), [6]);
    }

    #[test]
    fn filters_combine_groups_with_and_and_values_with_or() {
        let index = index();
        let ctx = owned_all();
        let tuners = Query {
            abilities: vec![Ability::Tuner],
            ..Query::default()
        };
        assert_eq!(ids(&index, &tuners, &ctx), [2]);
        let normal_or_synchro = Query {
            monster_types: vec![MonsterType::Normal, MonsterType::Synchro],
            atk: Range {
                min: Some(2000),
                max: None,
            },
            ..Query::default()
        };
        assert_eq!(ids(&index, &normal_or_synchro, &ctx), [1, 3]);
        let quick = Query {
            spell_trap_types: vec!["Quick-Play".into()],
            ..Query::default()
        };
        assert_eq!(ids(&index, &quick, &ctx), [7]);
    }

    #[test]
    fn banlist_status_follows_the_treated_as_name() {
        let index = index();
        let ctx = Context {
            limits: HashMap::from([(5, 1)]),
            ..owned_all()
        };
        let limited = Query {
            limits: vec![1],
            ..Query::default()
        };
        assert_eq!(ids(&index, &limited, &ctx), [5, 4]);
        let hit = index
            .run(&Query::default(), &ctx)
            .hits
            .into_iter()
            .find(|h| h.id == 4)
            .unwrap();
        assert_eq!(hit.limit, Some(1));
    }

    #[test]
    fn whole_format_adds_unowned_cards_of_the_format_only() {
        let index = index();
        let ctx = Context {
            owned: HashMap::from([(1, (3, 1))]),
            banlist: banlist::find(banlist::EDISON),
            ..Context::default()
        };
        assert_eq!(ids(&index, &Query::default(), &ctx), [1]);
        let all = Query {
            whole_format: true,
            ..Query::default()
        };
        let found = ids(&index, &all, &ctx);
        assert_eq!(found.len(), 7);
        assert!(!found.contains(&9));
        let unlimited = Context {
            banlist: None,
            ..ctx
        };
        assert_eq!(ids(&index, &all, &unlimited).len(), 8);
    }

    #[test]
    fn owned_new_and_import_filters() {
        let index = index();
        let ctx = Context {
            new_cards: HashSet::from([2, 6]),
            import_cards: HashSet::from([1, 2]),
            ..owned_all()
        };
        assert_eq!(
            ids(
                &index,
                &Query {
                    only_new: true,
                    ..Query::default()
                },
                &ctx
            ),
            [2, 6]
        );
        assert_eq!(
            ids(
                &index,
                &Query {
                    imports: vec![1],
                    ..Query::default()
                },
                &ctx
            ),
            [1, 2]
        );
        let playsets = Query {
            owned: Range {
                min: Some(3),
                max: None,
            },
            ..Query::default()
        };
        assert_eq!(ids(&index, &playsets, &ctx), [5, 2]);
    }

    #[test]
    fn sorts_by_attack_keeping_spells_last_in_both_directions() {
        let index = index();
        let ctx = owned_all();
        let by_atk = Query {
            sort: SortKey::Atk,
            descending: true,
            ..Query::default()
        };
        assert_eq!(ids(&index, &by_atk, &ctx), [3, 1, 5, 4, 2, 9, 6, 7]);
        let ascending = Query {
            sort: SortKey::Atk,
            ..Query::default()
        };
        let found = ids(&index, &ascending, &ctx);
        assert_eq!(found[0], 9);
        assert_eq!(&found[6..], [6, 7]);
    }
}

#[cfg(test)]
mod timing {
    use super::*;
    use crate::{
        catalog::store,
        search::{Context, Range},
    };

    #[test]
    #[ignore = "needs YUGI_DRAFT_CATALOG; run with --release"]
    fn searches_the_real_catalog_quickly() {
        let catalog = store::load(std::path::Path::new(
            &std::env::var("YUGI_DRAFT_CATALOG").unwrap(),
        ))
        .unwrap();
        let started = Instant::now();
        let index = Index::build(&catalog);
        println!(
            "index of {} cards built in {:?}",
            index.entries.len(),
            started.elapsed()
        );
        let everything = Context::default();
        let queries = [
            (
                "whole catalog, default order",
                Query {
                    whole_format: true,
                    ..Query::default()
                },
            ),
            (
                "name 'drago'",
                Query {
                    whole_format: true,
                    text: "drago".into(),
                    ..Query::default()
                },
            ),
            (
                "effect 'distruggi'",
                Query {
                    whole_format: true,
                    text: "distruggi".into(),
                    in_effect: true,
                    ..Query::default()
                },
            ),
            (
                "dark spellcasters 1500+ by ATK",
                Query {
                    whole_format: true,
                    attributes: vec!["DARK".into()],
                    races: vec!["Spellcaster".into()],
                    atk: Range {
                        min: Some(1500),
                        max: None,
                    },
                    sort: SortKey::Atk,
                    descending: true,
                    ..Query::default()
                },
            ),
        ];
        for (label, query) in &queries {
            let result = index.run(query, &everything);
            println!(
                "{label}: {} hits in {} µs",
                result.hits.len(),
                result.micros
            );
            assert!(result.micros < 50_000, "{label} took {} µs", result.micros);
        }
    }
}
