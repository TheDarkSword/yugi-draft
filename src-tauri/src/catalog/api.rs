use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct CardInfo<T> {
    pub data: Vec<T>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApiCard {
    pub id: u64,
    pub name: String,
    #[serde(rename = "type")]
    pub type_line: String,
    #[serde(rename = "frameType")]
    pub frame_type: String,
    pub desc: String,
    pub race: Option<String>,
    pub attribute: Option<String>,
    pub archetype: Option<String>,
    pub level: Option<u8>,
    pub atk: Option<i32>,
    pub def: Option<i32>,
    pub scale: Option<u8>,
    pub linkval: Option<u8>,
    #[serde(default)]
    pub linkmarkers: Vec<String>,
    #[serde(default)]
    pub card_sets: Vec<ApiCardSet>,
    #[serde(default)]
    pub card_images: Vec<ApiImage>,
    #[serde(default)]
    pub misc_info: Vec<ApiMisc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApiCardText {
    pub id: u64,
    pub name: String,
    pub desc: String,
    #[serde(default)]
    pub card_images: Vec<ApiImage>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApiCardSet {
    #[serde(rename = "set_name")]
    pub name: String,
    #[serde(rename = "set_code")]
    pub code: String,
    #[serde(rename = "set_rarity")]
    pub rarity: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct ApiImage {
    pub id: u64,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ApiMisc {
    pub md_rarity: Option<String>,
    #[serde(default)]
    pub formats: Vec<String>,
    pub tcg_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApiSet {
    pub set_name: String,
    pub set_code: String,
    pub num_of_cards: Option<u32>,
    pub tcg_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApiDbVersion {
    pub database_version: String,
}
