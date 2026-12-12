use std::path::{Path, PathBuf};

use rusqlite::Connection;

use super::{UserResult, now};

pub const KEEP: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackupReason {
    Startup,
    UndoImport,
    DeleteProfile,
    DeleteDeck,
    ResetBanlist,
    Manual,
}

impl BackupReason {
    fn tag(self) -> &'static str {
        match self {
            Self::Startup => "startup",
            Self::UndoImport => "undo-import",
            Self::DeleteProfile => "delete-profile",
            Self::DeleteDeck => "delete-deck",
            Self::ResetBanlist => "reset-banlist",
            Self::Manual => "manual",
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
        let left = std::fs::read_dir(dir.path()).unwrap().count();
        assert_eq!(left, KEEP);
        assert!(!dir.path().join("user-1-startup.sqlite").exists());
    }
}
