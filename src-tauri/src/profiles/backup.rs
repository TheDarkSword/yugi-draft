use std::{
    path::{Path, PathBuf},
    time::SystemTime,
};

use rusqlite::Connection;

use serde::Serialize;
use ts_rs::TS;

use super::{UserResult, now};

pub const KEEP: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackupReason {
    Startup,
    UndoImport,
    DeleteCollection,
    DeleteProfile,
    DeleteDeck,
    ResetBanlist,
    ChangeBanlist,
    DeleteCube,
    DeleteDraft,
    CopyRarities,
    ImportPackage,
    Manual,
    BeforeRestore,
}

impl BackupReason {
    fn tag(self) -> &'static str {
        match self {
            Self::Startup => "startup",
            Self::UndoImport => "undo-import",
            Self::DeleteCollection => "delete-collection",
            Self::DeleteProfile => "delete-profile",
            Self::DeleteDeck => "delete-deck",
            Self::ResetBanlist => "reset-banlist",
            Self::ChangeBanlist => "change-banlist",
            Self::DeleteCube => "delete-cube",
            Self::DeleteDraft => "delete-draft",
            Self::CopyRarities => "copy-rarities",
            Self::ImportPackage => "import-package",
            Self::Manual => "manual",
            Self::BeforeRestore => "before-restore",
        }
    }
}

/// `VACUUM INTO` writes a consistent, compact copy even while the database is in use.
pub fn create(conn: &Connection, dir: &Path, reason: BackupReason) -> UserResult<PathBuf> {
    let stamp = now();
    let mut path = dir.join(format!("user-{stamp}-{}.sqlite", reason.tag()));
    let mut attempt = 1;
    while path.exists() {
        attempt += 1;
        path = dir.join(format!("user-{stamp}-{}-{attempt}.sqlite", reason.tag()));
    }
    conn.execute("VACUUM INTO ?1", [path.to_string_lossy()])?;
    prune(dir)?;
    Ok(path)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BackupFile {
    pub name: String,
    pub at: u32,
    /// Why it was made: `startup`, `undo-import`, `manual`, …
    pub reason: String,
    #[ts(type = "number")]
    pub bytes: u64,
}

/// Newest first.
pub fn list(dir: &Path) -> std::io::Result<Vec<BackupFile>> {
    let mut backups: Vec<(SystemTime, BackupFile)> = std::fs::read_dir(dir)?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let rest = name.strip_prefix("user-")?.strip_suffix(".sqlite")?;
            let (stamp, reason) = rest.split_once('-')?;
            let reason = reason.trim_end_matches(|c: char| c.is_ascii_digit() || c == '-');
            let metadata = entry.metadata().ok()?;
            let file = BackupFile {
                at: stamp.parse().ok()?,
                reason: reason.to_owned(),
                bytes: metadata.len(),
                name,
            };
            Some((metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH), file))
        })
        .collect();
    backups.sort_unstable_by(|a, b| b.1.at.cmp(&a.1.at).then_with(|| b.0.cmp(&a.0)));
    Ok(backups.into_iter().map(|(_, file)| file).collect())
}

fn prune(dir: &Path) -> std::io::Result<()> {
    let mut backups: Vec<(u64, PathBuf)> = std::fs::read_dir(dir)?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let stamp = name
                .strip_prefix("user-")?
                .split('-')
                .next()?
                .parse()
                .ok()?;
            Some((stamp, entry.path()))
        })
        .collect();
    backups.sort_unstable_by(|a, b| b.cmp(a));
    for (_, path) in backups.into_iter().skip(KEEP) {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_the_newest_backups() {
        let dir = tempfile::tempdir().unwrap();
        for stamp in 1..=12 {
            std::fs::write(
                dir.path().join(format!("user-{stamp}-startup.sqlite")),
                b"x",
            )
            .unwrap();
        }
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE t(a); INSERT INTO t VALUES (42);")
            .unwrap();

        let made = create(&conn, dir.path(), BackupReason::Manual).unwrap();

        let copy = Connection::open(&made).unwrap();
        assert_eq!(
            copy.query_row("SELECT a FROM t", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            42
        );
        let listed = list(dir.path()).unwrap();
        assert_eq!(listed[0].reason, "manual");
        assert_eq!(listed.len(), KEEP);
        let left = std::fs::read_dir(dir.path()).unwrap().count();
        assert_eq!(left, KEEP);
        assert!(!dir.path().join("user-1-startup.sqlite").exists());
    }
}
