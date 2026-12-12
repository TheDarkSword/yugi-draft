mod backup;
pub mod banlist;
pub mod collection;
pub mod import;
pub mod profile;
pub mod settings;

use std::{
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
    time::{SystemTime, UNIX_EPOCH},
};

use rusqlite::Connection;

use crate::db;

pub use backup::BackupReason;

const MIGRATIONS: &[&str] = &["
CREATE TABLE profiles(
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    format_preset TEXT NOT NULL CHECK (format_preset IN ('edison', 'goat', 'unlimited')),
    created_at INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL,
    archived_at INTEGER
);
CREATE TABLE imports(
    id INTEGER PRIMARY KEY,
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    episode INTEGER NOT NULL,
    set_name TEXT,
    set_code TEXT,
    note TEXT,
    file_hash TEXT NOT NULL,
    card_count INTEGER NOT NULL,
    imported_at INTEGER NOT NULL
);
CREATE INDEX imports_by_profile ON imports(profile_id);
CREATE TABLE movements(
    id INTEGER PRIMARY KEY,
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    import_id INTEGER REFERENCES imports(id) ON DELETE CASCADE,
    card_id INTEGER NOT NULL,
    qty INTEGER NOT NULL CHECK (qty <> 0),
    reason TEXT,
    created_at INTEGER NOT NULL
);
CREATE INDEX movements_by_card ON movements(profile_id, card_id);
CREATE INDEX movements_by_import ON movements(import_id);
CREATE TABLE collection(
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    card_id INTEGER NOT NULL,
    qty INTEGER NOT NULL CHECK (qty > 0),
    first_import_id INTEGER REFERENCES imports(id) ON DELETE SET NULL,
    PRIMARY KEY (profile_id, card_id)
) WITHOUT ROWID;
CREATE TABLE decks(
    id INTEGER PRIMARY KEY,
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    cover_card_id INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE deck_cards(
    deck_id INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
    section TEXT NOT NULL CHECK (section IN ('main', 'extra', 'side')),
    position INTEGER NOT NULL,
    card_id INTEGER NOT NULL,
    PRIMARY KEY (deck_id, section, position)
) WITHOUT ROWID;
CREATE TABLE banlist_entries(
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    card_id INTEGER NOT NULL,
    max_copies INTEGER NOT NULL CHECK (max_copies BETWEEN 0 AND 2),
    PRIMARY KEY (profile_id, card_id)
) WITHOUT ROWID;
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
"];

#[derive(Debug, thiserror::Error)]
pub enum UserError {
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    #[error(transparent)]
    Migration(#[from] db::MigrationError),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error("{0} not found")]
    NotFound(&'static str),
    #[error("{0}")]
    Invalid(String),
}

pub type UserResult<T> = Result<T, UserError>;

/// The user's database: profiles, collections, decks. Every change runs in one transaction.
#[derive(Debug)]
pub struct UserStore {
    conn: Mutex<Connection>,
    backups: PathBuf,
}

impl UserStore {
    /// Backs the existing file up before opening it, so a failed migration never costs data.
    pub fn open(path: &Path, backups: &Path) -> UserResult<Self> {
        std::fs::create_dir_all(backups)?;
        if path.is_file() {
            let existing = Connection::open(path)?;
            backup::create(&existing, backups, BackupReason::Startup)?;
        }
        let mut conn = db::open(path)?;
        db::migrate(&mut conn, MIGRATIONS)?;
        Ok(Self {
            conn: Mutex::new(conn),
            backups: backups.to_owned(),
        })
    }

    pub fn read<T>(&self, f: impl FnOnce(&Connection) -> UserResult<T>) -> UserResult<T> {
        f(&self.lock())
    }

    pub fn write<T>(
        &self,
        f: impl FnOnce(&rusqlite::Transaction) -> UserResult<T>,
    ) -> UserResult<T> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        let value = f(&tx)?;
        tx.commit()?;
        Ok(value)
    }

    pub fn backup(&self, reason: BackupReason) -> UserResult<PathBuf> {
        backup::create(&self.lock(), &self.backups, reason)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub(crate) fn now() -> u32 {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    u32::try_from(seconds).unwrap_or(u32::MAX)
}

#[cfg(test)]
pub(crate) fn test_store() -> (tempfile::TempDir, UserStore) {
    let dir = tempfile::tempdir().unwrap();
    let store =
        UserStore::open(&dir.path().join("user.sqlite"), &dir.path().join("backups")).unwrap();
    (dir, store)
}
