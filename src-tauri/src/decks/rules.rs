use std::collections::{BTreeMap, HashMap};

use rusqlite::Connection;
use serde::Serialize;
use ts_rs::TS;

use super::{Section, Sections};
use crate::{
    catalog::{Card, Catalog, Rarity},
    decks,
    draft::rarity,
    profiles::{
        UserResult, banlist, collection,
        profile::{self, BanlistMode, ProfileKind},
    },
    search::Category,
};

pub const MAX_COPIES: u32 = 3;
pub const MAIN_MIN: usize = 40;
pub const MAIN_MAX: usize = 60;
pub const EXTRA_MAX: usize = 15;
pub const SIDE_MAX: usize = 15;

/// A card as the deck builder sees it for the active profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeckCard {
    pub id: u32,
    pub name_it: Option<String>,
    pub name_en: String,
    pub frame_type: String,
    pub rarity: Option<Rarity>,
    pub category: Category,
    /// Where the card's kind falls in the deck order; lower comes first.
    pub kind_order: u8,
    pub level: Option<u8>,
    pub atk: Option<i32>,
    pub attribute: Option<String>,
    /// Monster type, or Spell/Trap kind (`Quick-Play`, `Counter`, …).
    pub race: Option<String>,
    /// Copies of every card with the same code count together ("treated as" names).
    pub duel_code: u32,
    pub owned: u32,
    /// Copies the deck builder lets in: the lower of 3 and the banlist limit, or 3 when the
    /// banlist is only shown.
    pub max: u32,
    /// The banlist limit in force; `None` for unlimited.
    pub limit: Option<u8>,
    pub extra_deck: bool,
    pub exportable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum Issue {
    MainSize { count: u32 },
    ExtraSize { count: u32 },
    SideSize { count: u32 },
    NotOwned { card_id: u32, used: u32, owned: u32 },
    OverLimit { card_id: u32, used: u32, max: u32 },
    WrongSection { card_id: u32, section: Section },
    NotExportable { card_id: u32 },
    Unknown { card_id: u32 },
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeckCheck {
    pub valid: bool,
    pub issues: Vec<Issue>,
}

#[derive(Debug, Clone, Copy)]
struct Rule {
    duel_code: u32,
    owned: u32,
    max: u32,
    limit: Option<u8>,
    extra_deck: bool,
    exportable: bool,
}

/// What the active profile allows: owned copies and banlist limits.
pub struct Rules<'a> {
    catalog: &'a Catalog,
    owned: HashMap<u32, u32>,
    limits: HashMap<u32, u8>,
    mode: BanlistMode,
    rarities: HashMap<u32, Rarity>,
}

impl<'a> Rules<'a> {
    #[must_use]
    pub fn new(catalog: &'a Catalog, owned: HashMap<u32, u32>, limits: HashMap<u32, u8>) -> Self {
        Self {
            catalog,
            owned,
            limits,
            mode: BanlistMode::Forced,
            rarities: HashMap::new(),
        }
    }

    /// In Visual mode the deck builder takes up to 3 copies of anything; the check still reports
    /// the cards past their limit.
    #[must_use]
    pub fn with_mode(self, mode: BanlistMode) -> Self {
        Self { mode, ..self }
    }

    /// In a Draft profile the cards owned are the ones drafted for `deck`, with no banlist and
    /// the profile's own rarities.
    pub fn load(
        conn: &Connection,
        catalog: &'a Catalog,
        profile_id: u32,
        deck: Option<u32>,
    ) -> UserResult<Self> {
        if profile::kind_of(conn, profile_id)? == ProfileKind::Draft {
            let owned = match deck {
                Some(deck) => decks::pool(conn, deck)?
                    .into_iter()
                    .map(|entry| (entry.card_id, entry.copies))
                    .collect(),
                None => HashMap::new(),
            };
            return Ok(Self {
                rarities: rarity::overrides(conn, profile_id)?,
                ..Self::new(catalog, owned, HashMap::new())
            });
        }
        let owned = collection::owned(conn, profile_id)?
            .into_iter()
            .map(|(card, entry)| (card, entry.qty))
            .collect();
        let mode = profile::get(conn, profile_id)?.banlist_mode;
        Ok(Self::new(catalog, owned, banlist::in_force(conn, profile_id)?).with_mode(mode))
    }

    #[must_use]
    pub fn card(&self, id: u32) -> Option<DeckCard> {
        let card = self.catalog.card(id)?;
        let rule = self.rule(id)?;
        Some(DeckCard {
            id,
            name_it: card.name_it.clone(),
            name_en: card.name_en.clone(),
            frame_type: card.frame_type.clone(),
            rarity: self.rarities.get(&id).copied().or(card.md_rarity),
            category: category(card)?,
            kind_order: card.kind_order(),
            level: card.level.or(card.link_val),
            atk: card.atk,
            attribute: card.attribute.clone(),
            race: card.race.clone(),
            duel_code: rule.duel_code,
            owned: rule.owned,
            max: match self.mode {
                BanlistMode::Forced => rule.max,
                BanlistMode::Visual => MAX_COPIES,
            },
            limit: rule.limit,
            extra_deck: rule.extra_deck,
            exportable: rule.exportable,
        })
    }

    /// The engine's checks (`CheckDeck`) plus ownership. Copies count across Main, Extra and Side.
    #[must_use]
    pub fn check(&self, sections: &Sections) -> DeckCheck {
        let mut issues = Vec::new();
        let count = |n: usize| u32::try_from(n).unwrap_or(u32::MAX);
        if !(MAIN_MIN..=MAIN_MAX).contains(&sections.main.len()) {
            issues.push(Issue::MainSize {
                count: count(sections.main.len()),
            });
        }
        if sections.extra.len() > EXTRA_MAX {
            issues.push(Issue::ExtraSize {
                count: count(sections.extra.len()),
            });
        }
        if sections.side.len() > SIDE_MAX {
            issues.push(Issue::SideSize {
                count: count(sections.side.len()),
            });
        }

        let mut per_card: BTreeMap<u32, u32> = BTreeMap::new();
        let mut misplaced: Vec<(u32, Section)> = Vec::new();
        for (section, cards) in [
            (Section::Main, &sections.main),
            (Section::Extra, &sections.extra),
            (Section::Side, &sections.side),
        ] {
            for &id in cards {
                *per_card.entry(id).or_default() += 1;
                let Some(rule) = self.rule(id) else { continue };
                let wrong = match section {
                    Section::Main => rule.extra_deck,
                    Section::Extra => !rule.extra_deck,
                    Section::Side => false,
                };
                if wrong && !misplaced.contains(&(id, section)) {
                    misplaced.push((id, section));
                }
            }
        }

        let mut per_group: BTreeMap<u32, (u32, u32)> = BTreeMap::new();
        for (&id, &used) in &per_card {
            let Some(rule) = self.rule(id) else {
                issues.push(Issue::Unknown { card_id: id });
                continue;
            };
            if used > rule.owned {
                issues.push(Issue::NotOwned {
                    card_id: id,
                    used,
                    owned: rule.owned,
                });
            }
            if !rule.exportable {
                issues.push(Issue::NotExportable { card_id: id });
            }
            per_group.entry(rule.duel_code).or_insert((0, rule.max)).0 += used;
        }
        for (code, (used, max)) in per_group {
            if used > max {
                issues.push(Issue::OverLimit {
                    card_id: code,
                    used,
                    max,
                });
            }
        }
        issues.extend(
            misplaced
                .into_iter()
                .map(|(card_id, section)| Issue::WrongSection { card_id, section }),
        );
        DeckCheck {
            valid: issues.is_empty(),
            issues,
        }
    }

    fn rule(&self, id: u32) -> Option<Rule> {
        let card = self.catalog.card(id)?;
        category(card)?;
        let duel_code = self.catalog.duel_code(id);
        let limit = self.limits.get(&duel_code).copied();
        Some(Rule {
            duel_code,
            owned: self.owned.get(&id).copied().unwrap_or(0),
            max: limit.map_or(MAX_COPIES, |l| u32::from(l).min(MAX_COPIES)),
            limit,
            extra_deck: is_extra_deck(card),
            exportable: card.in_cdb,
        })
    }
}

/// Fusion, Synchro, Xyz and Link monsters, Pendulum ones included, live in the Extra Deck.
#[must_use]
pub fn is_extra_deck(card: &Card) -> bool {
    matches!(
        card.frame_type.trim_end_matches("_pendulum"),
        "fusion" | "synchro" | "xyz" | "link"
    )
}

/// Tokens and Skills never go in a deck.
fn category(card: &Card) -> Option<Category> {
    match card.frame_type.as_str() {
        "spell" => Some(Category::Spell),
        "trap" => Some(Category::Trap),
        "token" | "skill" => None,
        _ => Some(Category::Monster),
    }
}

/// Puts every card where the engine expects it, for decks read from a `.ydk` made elsewhere.
#[must_use]
pub fn place(catalog: &Catalog, sections: Sections) -> Sections {
    let mut placed = Sections {
        side: sections.side,
        ..Sections::default()
    };
    for id in sections.main.into_iter().chain(sections.extra) {
        match catalog.card(id).map(is_extra_deck) {
            Some(true) => placed.extra.push(id),
            _ => placed.main.push(id),
        }
    }
    placed
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(id: u32, frame: &str) -> Card {
        Card {
            frame_type: frame.into(),
            ..Card::sample(id, None)
        }
    }

    fn catalog() -> Catalog {
        let mut harpie_one = card(2, "effect");
        harpie_one.rule_code = Some(1);
        let mut unexportable = card(9, "normal");
        unexportable.in_cdb = false;
        let mut cards = vec![
            card(1, "normal"),
            harpie_one,
            card(3, "fusion"),
            card(4, "spell"),
            card(5, "trap"),
            card(6, "token"),
            unexportable,
        ];
        cards.extend((100..140).map(|id| card(id, "normal")));
        Catalog::new("v".into(), cards, HashMap::new())
    }

    fn sections(main: &[u32], extra: &[u32], side: &[u32]) -> Sections {
        Sections {
            main: main.to_vec(),
            extra: extra.to_vec(),
            side: side.to_vec(),
        }
    }

    fn owning_everything(catalog: &Catalog, limits: HashMap<u32, u8>) -> Rules<'_> {
        Rules::new(catalog, (1..200).map(|id| (id, 3)).collect(), limits)
    }

    #[test]
    fn rituals_and_main_deck_pendulums_stay_out_of_the_extra_deck() {
        for frame in [
            "normal_pendulum",
            "effect_pendulum",
            "ritual",
            "ritual_pendulum",
        ] {
            assert!(!is_extra_deck(&card(1, frame)), "{frame}");
        }
        for frame in [
            "fusion_pendulum",
            "synchro_pendulum",
            "xyz_pendulum",
            "link",
        ] {
            assert!(is_extra_deck(&card(1, frame)), "{frame}");
        }
    }

    #[test]
    fn a_legal_forty_card_deck_is_valid() {
        let catalog = catalog();
        let rules = owning_everything(&catalog, HashMap::new());
        let mut main: Vec<u32> = (100..137).collect();
        main.extend([1, 4, 5]);
        let check = rules.check(&sections(&main, &[3], &[1]));
        assert!(check.valid, "{:?}", check.issues);
        assert_eq!(rules.card(3).unwrap().category, Category::Monster);
        assert!(rules.card(3).unwrap().extra_deck);
        assert!(rules.card(6).is_none());
    }

    #[test]
    fn treated_as_cards_share_the_limit_and_the_banlist() {
        let catalog = catalog();
        let rules = owning_everything(&catalog, HashMap::from([(1, 2)]));
        let mut main: Vec<u32> = (100..140).collect();
        main.extend([1, 2]);
        let check = rules.check(&sections(&main, &[], &[2]));
        assert_eq!(
            check.issues,
            [Issue::OverLimit {
                card_id: 1,
                used: 3,
                max: 2
            }]
        );
        let harpie = rules.card(2).unwrap();
        assert_eq!(
            (harpie.duel_code, harpie.max, harpie.limit),
            (1, 2, Some(2))
        );
    }

    #[test]
    fn a_drafted_deck_owns_its_picks_with_the_profile_rarities_and_no_banlist() {
        let catalog = catalog();
        let (_dir, store) = crate::profiles::test_store();
        let profile = store
            .write(|tx| profile::create_draft(tx, "Draft"))
            .unwrap();
        let pool = [
            decks::PoolEntry {
                card_id: 1,
                copies: 2,
                first_pick: 0,
            },
            decks::PoolEntry {
                card_id: 3,
                copies: 1,
                first_pick: 1,
            },
        ];
        let deck = store
            .write(|tx| {
                tx.execute(
                    "INSERT INTO drafts(id, profile_id, cube_name, pool, rules, started_at)
                     VALUES (1, ?1, 'Cubo', '[]', '{}', 0)",
                    [profile],
                )?;
                rarity::set(tx, profile, 1, Some(Rarity::UR))?;
                decks::create_drafted(tx, profile, "Draft", &Sections::default(), 1, &pool)
            })
            .unwrap();
        let rules = store
            .read(|c| Rules::load(c, &catalog, profile, Some(deck)))
            .unwrap();
        let drafted = rules.card(1).unwrap();
        assert_eq!(
            (drafted.owned, drafted.max, drafted.limit, drafted.rarity),
            (2, 3, None, Some(Rarity::UR))
        );
        assert_eq!(rules.card(4).unwrap().owned, 0);
        let check = rules.check(&sections(&[1, 1, 1], &[3], &[]));
        assert!(check.issues.contains(&Issue::NotOwned {
            card_id: 1,
            used: 3,
            owned: 2
        }));
    }

    #[test]
    fn visual_mode_lets_cards_past_the_limit_in_but_still_reports_them() {
        let catalog = catalog();
        let rules = owning_everything(&catalog, HashMap::from([(4, 0), (1, 1)]))
            .with_mode(BanlistMode::Visual);
        let banned = rules.card(4).unwrap();
        assert_eq!((banned.max, banned.limit), (MAX_COPIES, Some(0)));
        let mut main: Vec<u32> = (100..138).collect();
        main.extend([4, 1]);
        let check = rules.check(&sections(&main, &[], &[1]));
        assert_eq!(
            check.issues,
            [
                Issue::OverLimit {
                    card_id: 1,
                    used: 2,
                    max: 1
                },
                Issue::OverLimit {
                    card_id: 4,
                    used: 1,
                    max: 0
                }
            ]
        );
    }

    #[test]
    fn reports_size_ownership_placement_and_export_problems() {
        let catalog = catalog();
        let rules = Rules::new(&catalog, HashMap::from([(1, 1), (9, 1)]), HashMap::new());
        let check = rules.check(&sections(&[1, 1, 3, 9, 77], &[4], &[]));
        assert!(!check.valid);
        assert_eq!(
            check.issues,
            [
                Issue::MainSize { count: 5 },
                Issue::NotOwned {
                    card_id: 1,
                    used: 2,
                    owned: 1
                },
                Issue::NotOwned {
                    card_id: 3,
                    used: 1,
                    owned: 0
                },
                Issue::NotOwned {
                    card_id: 4,
                    used: 1,
                    owned: 0
                },
                Issue::NotExportable { card_id: 9 },
                Issue::Unknown { card_id: 77 },
                Issue::WrongSection {
                    card_id: 3,
                    section: Section::Main
                },
                Issue::WrongSection {
                    card_id: 4,
                    section: Section::Extra
                },
            ]
        );
    }

    #[test]
    fn places_extra_deck_monsters_where_they_belong() {
        let catalog = catalog();
        let placed = place(&catalog, sections(&[1, 3], &[4], &[5]));
        assert_eq!(placed, sections(&[1, 4], &[3], &[5]));
    }
}
