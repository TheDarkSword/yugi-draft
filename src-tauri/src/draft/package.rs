use std::collections::HashMap;

use rusqlite::{Connection, Transaction};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{
    cubes::{self, CubeKey},
    rarity,
    rules::{self, DraftRules},
};
use crate::{
    catalog::Rarity,
    profiles::{UserError, UserResult},
};

const FORMAT: &str = "yugi-draft-package";
const VERSION: u32 = 1;
/// A package is a small text file; anything much bigger is not one.
pub const MAX_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageCube {
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub cover: Option<u32>,
    pub cards: Vec<u32>,
}

/// What a Draft profile shares with a friend: cubes, its rarities and its rules.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Package {
    format: String,
    version: u32,
    #[serde(default)]
    pub cubes: Vec<PackageCube>,
    pub rarities: Option<HashMap<u32, Rarity>>,
    pub rules: Option<DraftRules>,
}

/// The user's own cubes in `keys` (bundled ones every copy of the program has), and the profile's
/// rarities and rules when asked.
pub fn build(
    conn: &Connection,
    profile_id: u32,
    keys: &[CubeKey],
    with_rarities: bool,
    with_rules: bool,
) -> UserResult<Package> {
    let cubes = keys
        .iter()
        .filter(|key| matches!(key, CubeKey::Custom(_)))
        .map(|key| {
            let cube = cubes::get(conn, key)?;
            Ok(PackageCube {
                name: cube.name,
                description: cube.description,
                cover: cube.cover_card_id,
                cards: cube.cards,
            })
        })
        .collect::<UserResult<_>>()?;
    Ok(Package {
        format: FORMAT.into(),
        version: VERSION,
        cubes,
        rarities: with_rarities
            .then(|| rarity::overrides(conn, profile_id))
            .transpose()?,
        rules: with_rules
            .then(|| rules::load(conn, profile_id))
            .transpose()?,
    })
}

pub fn to_text(package: &Package) -> UserResult<String> {
    serde_json::to_string_pretty(package).map_err(|e| UserError::Invalid(e.to_string()))
}

pub fn parse(text: &str) -> UserResult<Package> {
    let package: Package = serde_json::from_str(text.trim_start_matches('\u{feff}'))
        .map_err(|_| UserError::Invalid("not a Yugi-Draft package".into()))?;
    if package.format != FORMAT {
        return Err(UserError::Invalid("not a Yugi-Draft package".into()));
    }
    if package.version > VERSION {
        return Err(UserError::Invalid(
            "the package comes from a newer Yugi-Draft".into(),
        ));
    }
    Ok(package)
}

/// A cube of the package as the import dialog shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CubePreview {
    /// Its place in the package, which the import choices follow.
    pub index: u32,
    pub name: String,
    pub cards: u32,
    /// The user already has a cube with this name.
    pub clash: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RarityPreview {
    pub cards: u32,
    /// Cards the profile already gave another rarity.
    pub clashes: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PackagePreview {
    pub cubes: Vec<CubePreview>,
    pub rarities: Option<RarityPreview>,
    pub rules: Option<DraftRules>,
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

pub fn preview(
    conn: &Connection,
    profile_id: u32,
    package: &Package,
) -> UserResult<PackagePreview> {
    let cubes = package
        .cubes
        .iter()
        .enumerate()
        .map(|(index, cube)| {
            Ok(CubePreview {
                index: count(index),
                name: cube.name.clone(),
                cards: count(cube.cards.len()),
                clash: cubes::named(conn, &cube.name)?.is_some(),
            })
        })
        .collect::<UserResult<_>>()?;
    let rarities = match &package.rarities {
        Some(incoming) => {
            let own = rarity::overrides(conn, profile_id)?;
            let clashes = incoming
                .iter()
                .filter(|(card, rarity)| own.get(card).is_some_and(|mine| mine != *rarity))
                .count();
            Some(RarityPreview {
                cards: count(incoming.len()),
                clashes: count(clashes),
            })
        }
        None => None,
    };
    Ok(PackagePreview {
        cubes,
        rarities,
        rules: package.rules,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum CubeChoice {
    Skip,
    /// Imported with a free name, as `Name (2)`, when the name is taken.
    Copy,
    /// Replaces the user's cube with the same name.
    Replace,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum RarityChoice {
    Skip,
    Replace,
    Merge,
}

/// What to take from a package: one choice per cube, in the package's order.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ImportChoices {
    pub cubes: Vec<CubeChoice>,
    pub rarities: RarityChoice,
    pub rules: bool,
}

/// Brings the chosen parts in. Card codes must already be the catalog's base codes.
pub fn import(
    tx: &Transaction,
    profile_id: u32,
    package: &Package,
    choices: &ImportChoices,
) -> UserResult<()> {
    for (cube, choice) in package.cubes.iter().zip(&choices.cubes) {
        match (choice, cubes::named(tx, &cube.name)?) {
            (CubeChoice::Skip, _) => {}
            (CubeChoice::Replace, Some(id)) => {
                let key = CubeKey::Custom(id);
                cubes::update(tx, &key, &cube.name, &cube.description, cube.cover)?;
                cubes::replace_cards(tx, &key, &cube.cards)?;
            }
            (CubeChoice::Copy | CubeChoice::Replace, _) => {
                let name = cubes::free_name(tx, &cube.name)?;
                cubes::create(tx, &name, &cube.description, cube.cover, &cube.cards)?;
            }
        }
    }
    if let Some(incoming) = &package.rarities {
        match choices.rarities {
            RarityChoice::Skip => {}
            RarityChoice::Replace => rarity::apply(tx, profile_id, incoming, true)?,
            RarityChoice::Merge => rarity::apply(tx, profile_id, incoming, false)?,
        }
    }
    if let (true, Some(rules)) = (choices.rules, &package.rules) {
        rules::save(tx, profile_id, rules)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::{profile, test_store};

    #[test]
    fn a_friend_imports_cubes_rarities_and_rules() {
        let (_dir, store) = test_store();
        let fierik = store
            .write(|tx| profile::create_draft(tx, "Fierik"))
            .unwrap();
        let cube = store
            .write(|tx| cubes::create(tx, "Il mio cubo", "Per la sfida", Some(2), &[1, 2, 3]))
            .unwrap();
        let rules = DraftRules {
            highlander: true,
            ..DraftRules::default()
        };
        store
            .write(|tx| {
                rarity::set(tx, fierik, 1, Some(Rarity::UR))?;
                rules::save(tx, fierik, &rules)
            })
            .unwrap();
        let keys = [CubeKey::Custom(cube), CubeKey::parse("fixed-goat").unwrap()];
        let package = store.read(|c| build(c, fierik, &keys, true, true)).unwrap();
        assert_eq!(package.cubes.len(), 1);
        let text = to_text(&package).unwrap();
        let read = parse(&text).unwrap();
        assert_eq!(read, package);

        let friend = store
            .write(|tx| profile::create_draft(tx, "Sfidante"))
            .unwrap();
        store
            .write(|tx| rarity::set(tx, friend, 1, Some(Rarity::N)))
            .unwrap();
        let preview = store.read(|c| preview(c, friend, &read)).unwrap();
        assert_eq!(
            preview.cubes,
            [CubePreview {
                index: 0,
                name: "Il mio cubo".into(),
                cards: 3,
                clash: true
            }]
        );
        assert_eq!(
            preview.rarities,
            Some(RarityPreview {
                cards: 1,
                clashes: 1
            })
        );
        let choices = ImportChoices {
            cubes: vec![CubeChoice::Copy],
            rarities: RarityChoice::Merge,
            rules: true,
        };
        store
            .write(|tx| import(tx, friend, &read, &choices))
            .unwrap();
        let names: Vec<String> = store
            .read(cubes::list)
            .unwrap()
            .into_iter()
            .filter(|c| c.fixed.is_none())
            .map(|c| c.name)
            .collect();
        assert_eq!(names, ["Il mio cubo", "Il mio cubo (2)"]);
        assert_eq!(
            store.read(|c| rarity::overrides(c, friend)).unwrap()[&1],
            Rarity::UR
        );
        assert_eq!(store.read(|c| rules::load(c, friend)).unwrap(), rules);

        let replace = ImportChoices {
            cubes: vec![CubeChoice::Replace],
            rarities: RarityChoice::Skip,
            rules: false,
        };
        store
            .write(|tx| {
                cubes::replace_cards(tx, &CubeKey::Custom(cube), &[9])?;
                import(tx, friend, &read, &replace)
            })
            .unwrap();
        let restored = store
            .read(|c| cubes::get(c, &CubeKey::Custom(cube)))
            .unwrap();
        assert_eq!(restored.cards, [1, 2, 3]);
        assert!(parse("{\"format\":\"altro\",\"version\":1}").is_err());
        assert!(parse("non json").is_err());
    }
}
