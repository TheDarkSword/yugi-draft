use std::{
    fs::File,
    io::BufReader,
    path::{Path, PathBuf},
};

use reqwest::{
    StatusCode,
    header::{self, HeaderMap, HeaderValue},
};
use serde::{Serialize, de::DeserializeOwned};
use ts_rs::TS;

use super::{ApiCard, ApiCardText, ApiDbVersion, ApiSet, CardInfo, Sources, cdb};
use std::time::Duration;

use crate::net::{Http, NetError, fetch_to_file, retry_after_delays, with_retries, write_body};

const API_BASE: &str = "https://db.ygoprodeck.com/api/v7/";
const CDB_URL: &str =
    "https://raw.githubusercontent.com/mycard/ygopro-database/master/locales/it-IT/cards.cdb";
const MIN_CARDS_EN: usize = 10_000;
const MIN_CARDS_IT: usize = 5_000;
const MIN_SETS: usize = 500;
const MIN_CDB_ROWS: usize = 10_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SourceFile {
    CardsEn,
    CardsIt,
    Sets,
    Cdb,
}

impl SourceFile {
    const YGOPRODECK: [Self; 3] = [Self::CardsEn, Self::CardsIt, Self::Sets];

    fn file_name(self) -> &'static str {
        match self {
            Self::CardsEn => "cardinfo_en.json",
            Self::CardsIt => "cardinfo_it.json",
            Self::Sets => "cardsets.json",
            Self::Cdb => "cards.cdb",
        }
    }

    fn url(self) -> String {
        match self {
            Self::CardsEn => format!("{API_BASE}cardinfo.php?misc=yes"),
            Self::CardsIt => format!("{API_BASE}cardinfo.php?language=it"),
            Self::Sets => format!("{API_BASE}cardsets.php"),
            Self::Cdb => CDB_URL.to_owned(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SourceProgress {
    pub file: SourceFile,
    #[ts(type = "number")]
    pub received: u64,
    #[ts(type = "number | null")]
    pub total: Option<u64>,
    /// Already on disk from an earlier, interrupted run.
    pub reused: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum SourceError {
    #[error(transparent)]
    Net(#[from] NetError),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    #[error("invalid {file:?}: {reason}")]
    Invalid { file: SourceFile, reason: String },
}

/// Downloaded source files: `ygoprodeck/<db version>/*.json` and `mycard/cards.cdb` with its `ETag`.
#[derive(Debug, Clone)]
pub struct SourceStore {
    root: PathBuf,
}

impl SourceStore {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    fn version_dir(&self, db_version: &str) -> PathBuf {
        let safe: String = db_version
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '.')
            .collect();
        self.root.join("ygoprodeck").join(safe)
    }

    fn cdb_path(&self) -> PathBuf {
        self.root.join("mycard").join(SourceFile::Cdb.file_name())
    }

    fn cdb_etag_path(&self) -> PathBuf {
        self.root.join("mycard").join("cards.cdb.etag")
    }

    #[must_use]
    pub fn cdb_etag(&self) -> Option<String> {
        if !self.cdb_path().is_file() {
            return None;
        }
        std::fs::read_to_string(self.cdb_etag_path())
            .ok()
            .map(|s| s.trim().to_owned())
    }

    pub fn remove_other_versions(&self, keep: &str) -> std::io::Result<()> {
        let keep = self.version_dir(keep);
        let Ok(entries) = std::fs::read_dir(self.root.join("ygoprodeck")) else {
            return Ok(());
        };
        for entry in entries {
            let path = entry?.path();
            if path != keep {
                std::fs::remove_dir_all(path)?;
            }
        }
        Ok(())
    }
}

pub async fn remote_db_version(
    http: &Http,
    retry_delays: &[Duration],
) -> Result<String, SourceError> {
    let url = format!("{API_BASE}checkDBVer.php");
    let bytes = retry_after_delays(retry_delays, || http.get_bytes(&url)).await?;
    let versions: Vec<ApiDbVersion> =
        serde_json::from_slice(&bytes).map_err(|err| invalid_version(&err))?;
    versions
        .into_iter()
        .next()
        .map(|v| v.database_version)
        .filter(|v| !v.is_empty())
        .ok_or_else(|| invalid_version(&"empty answer"))
}

fn invalid_version(reason: &dyn std::fmt::Display) -> SourceError {
    SourceError::Invalid {
        file: SourceFile::CardsEn,
        reason: format!("database version: {reason}"),
    }
}

/// Downloads `cards.cdb` only when it changed (`If-None-Match`); returns the `ETag` now on disk.
pub async fn refresh_cdb(
    http: &Http,
    store: &SourceStore,
    progress: &(dyn Fn(SourceProgress) + Sync),
) -> Result<Option<String>, SourceError> {
    let path = store.cdb_path();
    std::fs::create_dir_all(path.parent().expect("cdb path has a parent"))?;
    let known = store.cdb_etag();
    let mut headers = HeaderMap::new();
    if let Some(value) = known
        .as_deref()
        .and_then(|etag| HeaderValue::from_str(etag).ok())
    {
        headers.insert(header::IF_NONE_MATCH, value);
    }
    let response = with_retries(|| http.get(CDB_URL, headers.clone())).await?;
    match response.status() {
        StatusCode::NOT_MODIFIED => {
            progress(SourceProgress {
                file: SourceFile::Cdb,
                received: 0,
                total: None,
                reused: true,
            });
            Ok(known)
        }
        status if status.is_success() => {
            let etag = response
                .headers()
                .get(header::ETAG)
                .and_then(|v| v.to_str().ok())
                .map(str::to_owned);
            let total = response.content_length();
            let part = path.with_extension("cdb.part");
            let mut report = |received, total| {
                progress(SourceProgress {
                    file: SourceFile::Cdb,
                    received,
                    total,
                    reused: false,
                });
            };
            write_body(response, &part, 0, total, &mut report).await?;
            std::fs::rename(&part, &path)?;
            match &etag {
                Some(etag) => std::fs::write(store.cdb_etag_path(), etag)?,
                None => remove_if_exists(&store.cdb_etag_path())?,
            }
            Ok(etag)
        }
        status => Err(NetError::Status(status).into()),
    }
}

/// Downloads the `YGOPRODeck` files of `db_version` that are not on disk yet. The API ignores
/// byte ranges, so an interrupted file starts again, but finished files are never downloaded twice.
pub async fn download_ygoprodeck(
    http: &Http,
    store: &SourceStore,
    db_version: &str,
    progress: &(dyn Fn(SourceProgress) + Sync),
) -> Result<(), SourceError> {
    let dir = store.version_dir(db_version);
    std::fs::create_dir_all(&dir)?;
    for file in SourceFile::YGOPRODECK {
        let path = dir.join(file.file_name());
        if path.is_file() {
            progress(SourceProgress {
                file,
                received: 0,
                total: None,
                reused: true,
            });
            continue;
        }
        let part = path.with_extension("json.part");
        let url = file.url();
        with_retries(|| {
            fetch_to_file(
                http,
                &url,
                &part,
                None,
                |_| {},
                |received, total| {
                    progress(SourceProgress {
                        file,
                        received,
                        total,
                        reused: false,
                    });
                },
            )
        })
        .await?;
        std::fs::rename(&part, &path)?;
    }
    Ok(())
}

/// Reads and validates the downloaded files. Blocking: parses about 40 MB of JSON.
pub fn load(store: &SourceStore, db_version: &str) -> Result<Sources, SourceError> {
    let dir = store.version_dir(db_version);
    let cards_en: CardInfo<ApiCard> = read_json(&dir, SourceFile::CardsEn)?;
    let cards_it: CardInfo<ApiCardText> = read_json(&dir, SourceFile::CardsIt)?;
    let sets: Vec<ApiSet> = read_json(&dir, SourceFile::Sets)?;
    let cdb = cdb::read(&store.cdb_path())?;

    check_count(SourceFile::CardsEn, cards_en.data.len(), MIN_CARDS_EN, &dir)?;
    check_count(SourceFile::CardsIt, cards_it.data.len(), MIN_CARDS_IT, &dir)?;
    check_count(SourceFile::Sets, sets.len(), MIN_SETS, &dir)?;
    if cdb.len() < MIN_CDB_ROWS {
        remove_if_exists(&store.cdb_path())?;
        return Err(SourceError::Invalid {
            file: SourceFile::Cdb,
            reason: format!("{} rows", cdb.len()),
        });
    }
    Ok(Sources {
        db_version: db_version.to_owned(),
        cards_en: cards_en.data,
        cards_it: cards_it.data,
        sets,
        cdb,
    })
}

fn read_json<T: DeserializeOwned>(dir: &Path, file: SourceFile) -> Result<T, SourceError> {
    let path = dir.join(file.file_name());
    let reader = BufReader::new(File::open(&path)?);
    serde_json::from_reader(reader).map_err(|err| {
        let _ = std::fs::remove_file(&path);
        SourceError::Invalid {
            file,
            reason: err.to_string(),
        }
    })
}

/// A suspiciously short file (an error page, a truncated answer) is deleted so it gets downloaded again.
fn check_count(
    file: SourceFile,
    found: usize,
    minimum: usize,
    dir: &Path,
) -> Result<(), SourceError> {
    if found >= minimum {
        return Ok(());
    }
    remove_if_exists(&dir.join(file.file_name()))?;
    Err(SourceError::Invalid {
        file,
        reason: format!("{found} entries, expected at least {minimum}"),
    })
}

fn remove_if_exists(path: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(path) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(err),
        _ => Ok(()),
    }
}
