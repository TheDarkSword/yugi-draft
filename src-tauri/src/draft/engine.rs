use std::{collections::HashMap, hash::BuildHasher};

use rand::{Rng, RngExt, seq::index};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::rules::DraftRules;
use crate::catalog::Rarity;

const ROUNDS: u32 = 5;
const RARITIES: [Rarity; 4] = [Rarity::N, Rarity::R, Rarity::SR, Rarity::UR];

/// A card of the cube as the Draft sees it: its rarity in the profile and its deck.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PoolCard {
    pub id: u32,
    pub rarity: Rarity,
    pub extra: bool,
}

/// The cards offered for one pick: different ones, all of one rarity.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Offer {
    pub extra: bool,
    pub rarity: Rarity,
    pub cards: Vec<u32>,
}

fn size(n: u32) -> usize {
    usize::try_from(n).unwrap_or(usize::MAX)
}

/// Whether each pick is for the Extra Deck: five rounds of some Main picks then some Extra ones,
/// both spread evenly, so 40 and 15 make 8 + 3 five times, as in the Arena.
#[must_use]
pub fn plan(main: u32, extra: u32) -> Vec<bool> {
    let part = |total: u32, round: u32| total * (round + 1) / ROUNDS - total * round / ROUNDS;
    (0..ROUNDS)
        .flat_map(|round| {
            std::iter::repeat_n(false, size(part(main, round)))
                .chain(std::iter::repeat_n(true, size(part(extra, round))))
        })
        .collect()
}

fn capped(rules: &DraftRules, urs: u32) -> bool {
    rules.ur_limit.is_some_and(|limit| urs >= limit)
}

/// A rarity drawn with the weights; past the UR limit, among N, R and SR only.
fn roll(rules: &DraftRules, capped: bool, rng: &mut (impl Rng + ?Sized)) -> Option<Rarity> {
    let weight = |rarity| {
        if capped && rarity == Rarity::UR {
            0
        } else {
            rules.weights.of(rarity)
        }
    };
    let total: u32 = RARITIES.iter().map(|&r| weight(r)).sum();
    if total == 0 {
        return None;
    }
    let mut left = rng.random_range(0..total);
    RARITIES.into_iter().find(|&rarity| {
        let w = weight(rarity);
        if left < w {
            true
        } else {
            left -= w;
            false
        }
    })
}

/// The rarity drawn, then the ones below it from the closest, then the ones above.
fn fallbacks(rolled: Rarity) -> impl Iterator<Item = Rarity> {
    let at = RARITIES.iter().position(|&r| r == rolled).unwrap_or(0);
    std::iter::once(rolled)
        .chain(RARITIES[..at].iter().rev().copied())
        .chain(RARITIES[at + 1..].iter().copied())
}

/// The next pick: a rarity drawn with the weights and as many different cards of it as the rules
/// offer, fewer when fewer are left. With none left of that rarity it falls back to the ones below, then above
/// (Ultra Rare only under the limit). A card stays available until 3 copies are taken (1 in
/// Highlander); cards offered and not taken stay in. `None` when nothing at all is left.
pub fn offer<S: BuildHasher>(
    pool: &[PoolCard],
    rules: &DraftRules,
    taken: &HashMap<u32, u32, S>,
    urs: u32,
    extra: bool,
    rng: &mut (impl Rng + ?Sized),
) -> Option<Offer> {
    let capped = capped(rules, urs);
    let rolled = roll(rules, capped, rng)?;
    let copies = rules.copies();
    let wanted = size(rules.offer_size);
    fallbacks(rolled)
        .filter(|&rarity| !(capped && rarity == Rarity::UR))
        .find_map(|rarity| {
            let available: Vec<u32> = pool
                .iter()
                .filter(|card| card.extra == extra && card.rarity == rarity)
                .filter(|card| taken.get(&card.id).copied().unwrap_or(0) < copies)
                .map(|card| card.id)
                .collect();
            if available.is_empty() {
                return None;
            }
            let cards = index::sample(rng, available.len(), wanted.min(available.len()))
                .into_iter()
                .map(|i| available[i])
                .collect();
            Some(Offer {
                extra,
                rarity,
                cards,
            })
        })
}

/// Why a cube cannot carry a Draft with these rules.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum PoolProblem {
    /// `available` counts copies (3 or 1 each) and the Ultra Rare ones only up to the limit.
    NotEnough {
        extra: bool,
        needed: u32,
        available: u32,
    },
    /// Enough of each deck, but not together once the Ultra Rare limit is shared between them.
    UltraRareLimit { needed: u32, available: u32 },
}

/// Checked before a Draft starts, so that every pick finds something to offer.
#[must_use]
pub fn check(pool: &[PoolCard], rules: &DraftRules) -> Vec<PoolProblem> {
    let copies = rules.copies();
    let supply = |extra: bool, ultra: bool| -> u32 {
        let cards = pool
            .iter()
            .filter(|c| c.extra == extra && (c.rarity == Rarity::UR) == ultra)
            .count();
        u32::try_from(cards)
            .unwrap_or(u32::MAX)
            .saturating_mul(copies)
    };
    let limit = |urs: u32| rules.ur_limit.map_or(urs, |limit| urs.min(limit));
    let mut problems = Vec::new();
    for (extra, needed) in [(false, rules.main_picks), (true, rules.extra_picks)] {
        let available = supply(extra, false) + limit(supply(extra, true));
        if needed > available {
            problems.push(PoolProblem::NotEnough {
                extra,
                needed,
                available,
            });
        }
    }
    let needed = rules.total_picks();
    let available = supply(false, false)
        + supply(true, false)
        + limit(supply(false, true) + supply(true, true));
    if problems.is_empty() && needed > available {
        problems.push(PoolProblem::UltraRareLimit { needed, available });
    }
    problems
}

#[cfg(test)]
mod tests {
    use rand::{SeedableRng, rngs::StdRng};

    use super::*;
    use crate::draft::rules::RarityWeights;

    fn pool(main: &[(u32, Rarity)], extra: &[(u32, Rarity)]) -> Vec<PoolCard> {
        let card = |extra| move |&(id, rarity): &(u32, Rarity)| PoolCard { id, rarity, extra };
        main.iter()
            .map(card(false))
            .chain(extra.iter().map(card(true)))
            .collect()
    }

    fn only(rarity: Rarity) -> DraftRules {
        let mut weights = RarityWeights {
            n: 0,
            r: 0,
            sr: 0,
            ur: 0,
        };
        match rarity {
            Rarity::N => weights.n = 100,
            Rarity::R => weights.r = 100,
            Rarity::SR => weights.sr = 100,
            Rarity::UR => weights.ur = 100,
        }
        DraftRules {
            weights,
            ur_limit: None,
            ..DraftRules::default()
        }
    }

    #[test]
    fn alternates_main_and_extra_picks_like_the_arena() {
        let order = plan(40, 15);
        assert_eq!(order.len(), 55);
        let round: Vec<bool> = [vec![false; 8], vec![true; 3]].concat();
        assert_eq!(order, round.repeat(5));
        let uneven = plan(41, 2);
        assert_eq!(uneven.iter().filter(|&&e| e).count(), 2);
        assert_eq!(uneven.len(), 43);
        assert!(plan(40, 0).iter().all(|&e| !e));
    }

    #[test]
    fn offers_three_different_cards_of_the_drawn_rarity_and_deck() {
        let cards = pool(
            &[
                (1, Rarity::R),
                (2, Rarity::R),
                (3, Rarity::R),
                (4, Rarity::R),
                (5, Rarity::N),
            ],
            &[(10, Rarity::R)],
        );
        let mut rng = StdRng::seed_from_u64(7);
        for _ in 0..50 {
            let offer = offer(
                &cards,
                &only(Rarity::R),
                &HashMap::new(),
                0,
                false,
                &mut rng,
            )
            .unwrap();
            assert_eq!(offer.rarity, Rarity::R);
            assert_eq!(offer.cards.len(), 3);
            let mut unique = offer.cards.clone();
            unique.sort_unstable();
            unique.dedup();
            assert_eq!(unique.len(), 3);
            assert!(offer.cards.iter().all(|c| (1..=4).contains(c)));
        }
        let extra = offer(&cards, &only(Rarity::R), &HashMap::new(), 0, true, &mut rng).unwrap();
        assert_eq!(extra.cards, [10]);
    }

    #[test]
    fn offers_as_many_cards_as_the_rules_say() {
        let cards = pool(&(1..=8).map(|id| (id, Rarity::N)).collect::<Vec<_>>(), &[]);
        let mut rng = StdRng::seed_from_u64(3);
        for (offer_size, expected) in [(1, 1), (5, 5)] {
            let rules = DraftRules {
                offer_size,
                ..only(Rarity::N)
            };
            let offer = offer(&cards, &rules, &HashMap::new(), 0, false, &mut rng).unwrap();
            let mut unique = offer.cards.clone();
            unique.sort_unstable();
            unique.dedup();
            assert_eq!(unique.len(), expected);
        }
    }

    #[test]
    fn offers_fewer_then_falls_back_below_then_above() {
        let cards = pool(&[(1, Rarity::N), (2, Rarity::SR), (3, Rarity::UR)], &[]);
        let mut rng = StdRng::seed_from_u64(1);
        let rules = only(Rarity::SR);
        let first = offer(&cards, &rules, &HashMap::new(), 0, false, &mut rng).unwrap();
        assert_eq!((first.rarity, first.cards.clone()), (Rarity::SR, vec![2]));
        let taken = HashMap::from([(2, 3)]);
        let below = offer(&cards, &rules, &taken, 0, false, &mut rng).unwrap();
        assert_eq!((below.rarity, below.cards), (Rarity::N, vec![1]));
        let taken = HashMap::from([(1, 3), (2, 3)]);
        let above = offer(&cards, &rules, &taken, 0, false, &mut rng).unwrap();
        assert_eq!((above.rarity, above.cards), (Rarity::UR, vec![3]));
        let limited = DraftRules {
            ur_limit: Some(1),
            weights: RarityWeights {
                n: 0,
                r: 0,
                sr: 100,
                ur: 0,
            },
            ..rules
        };
        assert_eq!(offer(&cards, &limited, &taken, 1, false, &mut rng), None);
    }

    #[test]
    fn stops_offering_ultra_rares_at_the_limit_and_in_highlander_takes_one_copy() {
        let cards = pool(&[(1, Rarity::UR), (2, Rarity::N)], &[]);
        let mut rng = StdRng::seed_from_u64(3);
        let rules = DraftRules {
            ur_limit: Some(2),
            weights: RarityWeights {
                n: 50,
                r: 0,
                sr: 0,
                ur: 50,
            },
            ..DraftRules::default()
        };
        for _ in 0..30 {
            let offer = offer(&cards, &rules, &HashMap::new(), 2, false, &mut rng).unwrap();
            assert_eq!(offer.rarity, Rarity::N);
        }
        let highlander = DraftRules {
            highlander: true,
            ..only(Rarity::N)
        };
        let taken = HashMap::from([(2, 1)]);
        let next = offer(&cards, &highlander, &taken, 0, false, &mut rng).unwrap();
        assert_eq!(next.cards, [1]);
    }

    #[test]
    fn checks_the_cube_can_carry_the_draft() {
        let main: Vec<(u32, Rarity)> = (1..=14).map(|id| (id, Rarity::N)).collect();
        let extra = [(100, Rarity::UR), (101, Rarity::UR), (102, Rarity::N)];
        let cards = pool(&main, &extra);
        let rules = DraftRules::default();
        assert_eq!(
            check(&cards, &rules),
            [PoolProblem::NotEnough {
                extra: true,
                needed: 15,
                available: 8
            }]
        );
        let highlander = DraftRules {
            highlander: true,
            extra_picks: 0,
            ..rules
        };
        assert_eq!(
            check(&cards, &highlander),
            [PoolProblem::NotEnough {
                extra: false,
                needed: 40,
                available: 14
            }]
        );
        let fine = DraftRules {
            extra_picks: 8,
            ..rules
        };
        assert_eq!(check(&cards, &fine), []);
    }
}
