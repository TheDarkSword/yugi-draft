use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{
    catalog::Rarity,
    decks::rules::{EXTRA_MAX, MAIN_MAX, MAIN_MIN, SIDE_MAX},
    profiles::{
        UserError, UserResult,
        profile::{self, ProfileKind},
    },
};

const WEIGHT_TOTAL: u32 = 100;
pub const OFFER_MIN: u32 = 1;
pub const OFFER_MAX: u32 = 5;
const OFFER_DEFAULT: u32 = 3;

fn default_offer_size() -> u32 {
    OFFER_DEFAULT
}

/// How likely each rarity is when a pick is drawn; they add up to 100.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RarityWeights {
    pub n: u32,
    pub r: u32,
    pub sr: u32,
    pub ur: u32,
}

impl RarityWeights {
    #[must_use]
    pub fn of(self, rarity: Rarity) -> u32 {
        match rarity {
            Rarity::N => self.n,
            Rarity::R => self.r,
            Rarity::SR => self.sr,
            Rarity::UR => self.ur,
        }
    }

    fn total(self) -> u32 {
        self.n + self.r + self.sr + self.ur
    }
}

/// A Draft profile's rules, as in `YGOPRODeck`'s Master Duel Arena.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DraftRules {
    pub weights: RarityWeights,
    /// At most this many Ultra Rare picks in a Draft; `None` for no limit.
    pub ur_limit: Option<u32>,
    pub main_picks: u32,
    pub extra_picks: u32,
    /// Each card can be drafted once instead of up to 3 times.
    pub highlander: bool,
    /// Cards offered for each pick; rules saved before it existed get the Arena's 3.
    #[serde(default = "default_offer_size")]
    pub offer_size: u32,
}

impl Default for DraftRules {
    /// The weights the Arena really uses, its 5 UR limit, its 40 + 15 picks of 3 cards each.
    fn default() -> Self {
        Self {
            weights: RarityWeights {
                n: 35,
                r: 45,
                sr: 15,
                ur: 5,
            },
            ur_limit: Some(5),
            main_picks: 40,
            extra_picks: 15,
            highlander: false,
            offer_size: OFFER_DEFAULT,
        }
    }
}

/// Why rules cannot be saved, with what the interface needs to explain it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum RulesProblem {
    WeightsTotal {
        total: u32,
    },
    /// With the UR limit on, N, R and SR cannot all weigh 0: nothing could be drawn after it.
    OnlyUltraRare,
    MainTooFew {
        picks: u32,
        min: u32,
    },
    OfferSize {
        size: u32,
        min: u32,
        max: u32,
    },
    /// The picks past 60 Main and 15 Extra go to the Side, which holds 15.
    SideFull {
        main_over: u32,
        extra_over: u32,
        room: u32,
    },
}

impl DraftRules {
    #[must_use]
    pub fn problems(&self) -> Vec<RulesProblem> {
        let mut problems = Vec::new();
        let total = self.weights.total();
        if total != WEIGHT_TOTAL {
            problems.push(RulesProblem::WeightsTotal { total });
        }
        let below = self.weights.n + self.weights.r + self.weights.sr;
        if self.ur_limit.is_some() && below == 0 {
            problems.push(RulesProblem::OnlyUltraRare);
        }
        let min = count(MAIN_MIN);
        if self.main_picks < min {
            problems.push(RulesProblem::MainTooFew {
                picks: self.main_picks,
                min,
            });
        }
        if !(OFFER_MIN..=OFFER_MAX).contains(&self.offer_size) {
            problems.push(RulesProblem::OfferSize {
                size: self.offer_size,
                min: OFFER_MIN,
                max: OFFER_MAX,
            });
        }
        let main_over = self.main_picks.saturating_sub(count(MAIN_MAX));
        let extra_over = self.extra_picks.saturating_sub(count(EXTRA_MAX));
        let room = count(SIDE_MAX);
        if main_over + extra_over > room {
            problems.push(RulesProblem::SideFull {
                main_over,
                extra_over,
                room,
            });
        }
        problems
    }

    #[must_use]
    pub fn copies(&self) -> u32 {
        if self.highlander { 1 } else { 3 }
    }

    #[must_use]
    pub fn total_picks(&self) -> u32 {
        self.main_picks + self.extra_picks
    }
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

pub fn load(conn: &Connection, profile_id: u32) -> UserResult<DraftRules> {
    let stored: Option<String> = conn
        .query_row(
            "SELECT rules FROM draft_rules WHERE profile_id = ?1",
            [profile_id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(stored
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default())
}

pub fn save(tx: &Transaction, profile_id: u32, rules: &DraftRules) -> UserResult<()> {
    profile::expect_kind(tx, profile_id, ProfileKind::Draft)?;
    if !rules.problems().is_empty() {
        return Err(UserError::Invalid("the Draft rules are not valid".into()));
    }
    let json = serde_json::to_string(rules).map_err(|e| UserError::Invalid(e.to_string()))?;
    tx.execute(
        "INSERT INTO draft_rules VALUES (?1, ?2)
         ON CONFLICT(profile_id) DO UPDATE SET rules = excluded.rules",
        params![profile_id, json],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::test_store;

    #[test]
    fn the_arena_defaults_are_valid() {
        assert_eq!(DraftRules::default().problems(), []);
        assert_eq!(DraftRules::default().total_picks(), 55);
    }

    #[test]
    fn explains_every_wrong_value() {
        let rules = DraftRules {
            weights: RarityWeights {
                n: 0,
                r: 0,
                sr: 0,
                ur: 90,
            },
            main_picks: 30,
            offer_size: 6,
            ..DraftRules::default()
        };
        assert_eq!(
            rules.problems(),
            [
                RulesProblem::WeightsTotal { total: 90 },
                RulesProblem::OnlyUltraRare,
                RulesProblem::MainTooFew { picks: 30, min: 40 },
                RulesProblem::OfferSize {
                    size: 6,
                    min: 1,
                    max: 5
                },
            ]
        );
        let none = DraftRules {
            offer_size: 0,
            ..DraftRules::default()
        };
        assert_eq!(none.problems().len(), 1);
        let side = DraftRules {
            main_picks: 72,
            extra_picks: 20,
            ..DraftRules::default()
        };
        assert_eq!(
            side.problems(),
            [RulesProblem::SideFull {
                main_over: 12,
                extra_over: 5,
                room: 15
            }]
        );
        let fits = DraftRules {
            main_picks: 65,
            extra_picks: 25,
            ..DraftRules::default()
        };
        assert_eq!(fits.problems(), []);
    }

    #[test]
    fn rules_saved_before_the_offer_size_offer_three_cards() {
        let old = r#"{"weights":{"n":35,"r":45,"sr":15,"ur":5},"urLimit":5,"mainPicks":40,"extraPicks":15,"highlander":true}"#;
        let rules: DraftRules = serde_json::from_str(old).unwrap();
        assert_eq!(rules.offer_size, 3);
        assert!(rules.highlander);
    }

    #[test]
    fn rules_belong_to_a_draft_profile() {
        let (_dir, store) = test_store();
        let draft = store.write(|tx| profile::create_draft(tx, "D")).unwrap();
        let progression = store.write(|tx| profile::create(tx, "P", None)).unwrap();
        assert_eq!(
            store.read(|c| load(c, draft)).unwrap(),
            DraftRules::default()
        );
        let mine = DraftRules {
            highlander: true,
            ur_limit: None,
            ..DraftRules::default()
        };
        store.write(|tx| save(tx, draft, &mine)).unwrap();
        assert_eq!(store.read(|c| load(c, draft)).unwrap(), mine);
        assert!(store.write(|tx| save(tx, progression, &mine)).is_err());
        let wrong = DraftRules {
            main_picks: 10,
            ..mine
        };
        assert!(store.write(|tx| save(tx, draft, &wrong)).is_err());
    }
}
