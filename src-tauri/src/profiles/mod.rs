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

pub use backup::{BackupFile, BackupReason};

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
", "
ALTER TABLE profiles ADD COLUMN banlist TEXT;
ALTER TABLE profiles ADD COLUMN banlist_mode TEXT NOT NULL DEFAULT 'forced'
    CHECK (banlist_mode IN ('forced', 'visual'));
ALTER TABLE profiles ADD COLUMN traditional INTEGER NOT NULL DEFAULT 0 CHECK (traditional IN (0, 1));
UPDATE profiles SET banlist = CASE format_preset
    WHEN 'edison' THEN '2010-03-01'
    WHEN 'goat' THEN '2005-04-01'
END;
ALTER TABLE profiles DROP COLUMN format_preset;
", "
ALTER TABLE profiles ADD COLUMN kind TEXT NOT NULL DEFAULT 'progression'
    CHECK (kind IN ('progression', 'draft'));
CREATE TABLE cubes(
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    cover_card_id INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE cube_cards(
    cube_id INTEGER NOT NULL REFERENCES cubes(id) ON DELETE CASCADE,
    card_id INTEGER NOT NULL,
    PRIMARY KEY (cube_id, card_id)
) WITHOUT ROWID;
CREATE TABLE rarity_overrides(
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    card_id INTEGER NOT NULL,
    rarity TEXT NOT NULL CHECK (rarity IN ('N', 'R', 'SR', 'UR')),
    PRIMARY KEY (profile_id, card_id)
) WITHOUT ROWID;
CREATE TABLE draft_rules(
    profile_id INTEGER PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    rules TEXT NOT NULL
);
CREATE TABLE drafts(
    id INTEGER PRIMARY KEY,
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    cube_name TEXT NOT NULL,
    pool TEXT NOT NULL,
    rules TEXT NOT NULL,
    offer TEXT,
    started_at INTEGER NOT NULL,
    finished_at INTEGER
);
CREATE INDEX drafts_by_profile ON drafts(profile_id);
CREATE TABLE draft_picks(
    draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
    pick INTEGER NOT NULL,
    extra INTEGER NOT NULL CHECK (extra IN (0, 1)),
    rarity TEXT NOT NULL CHECK (rarity IN ('N', 'R', 'SR', 'UR')),
    offered TEXT NOT NULL,
    card_id INTEGER NOT NULL,
    PRIMARY KEY (draft_id, pick)
) WITHOUT ROWID;
ALTER TABLE decks ADD COLUMN draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL;
CREATE TABLE deck_pool(
    deck_id INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
    card_id INTEGER NOT NULL,
    copies INTEGER NOT NULL CHECK (copies > 0),
    first_pick INTEGER NOT NULL,
    PRIMARY KEY (deck_id, card_id)
) WITHOUT ROWID;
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

    pub fn backups(&self) -> UserResult<Vec<BackupFile>> {
        Ok(backup::list(&self.backups)?)
    }

    /// Saves the current state first, so a restore can be undone too. Older backups are brought up
    /// to the current schema.
    pub fn restore(&self, name: &str) -> UserResult<()> {
        let chosen = self
            .backups()?
            .into_iter()
            .find(|b| b.name == name)
            .ok_or(UserError::NotFound("backup"))?;
        let path = self.backups.join(chosen.name);
        self.backup(BackupReason::BeforeRestore)?;
        let mut conn = self.lock();
        conn.restore(
            rusqlite::MAIN_DB,
            &path,
            None::<fn(rusqlite::backup::Progress)>,
        )?;
        db::migrate(&mut conn, MIGRATIONS)?;
        Ok(())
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

#[cfg(test)]
mod tests {
    use super::*;

    /// Every future migration must keep data saved by version 1 of the schema.
    #[test]
    fn opens_data_saved_by_the_first_schema() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("user.sqlite");
        {
            let mut conn = db::open(&path).unwrap();
            db::migrate(&mut conn, &MIGRATIONS[..1]).unwrap();
            conn.execute_batch(
                "INSERT INTO profiles VALUES (1, 'Progression Edison', 'edison', 1, 1, NULL);
                 INSERT INTO profiles VALUES (2, 'Goat', 'goat', 1, 1, NULL);
                 INSERT INTO profiles VALUES (3, 'Libero', 'unlimited', 1, 1, NULL);
                 INSERT INTO imports VALUES (1, 1, 1, 'Legend of Blue Eyes', 'LOB', NULL, 'h', 2, 1);
                 INSERT INTO movements VALUES (1, 1, 1, 89631139, 2, NULL, 1);
                 INSERT INTO collection VALUES (1, 89631139, 2, 1);
                 INSERT INTO decks VALUES (1, 1, 'Drago Bianco', NULL, 1, 1);
                 INSERT INTO deck_cards VALUES (1, 'main', 0, 89631139);
                 INSERT INTO settings VALUES ('export_folder', '/x');",
            )
            .unwrap();
        }
        let store = UserStore::open(&path, &dir.path().join("backups")).unwrap();
        let version: i64 = store
            .read(|c| Ok(c.pragma_query_value(None, "user_version", |r| r.get(0))?))
            .unwrap();
        assert_eq!(version, i64::try_from(MIGRATIONS.len()).unwrap());
        let mut profiles = store.read(profile::list).unwrap();
        profiles.sort_by_key(|p| p.id);
        assert_eq!(profiles[0].name, "Progression Edison");
        assert_eq!((profiles[0].cards, profiles[0].decks), (2, 1));
        let lists: Vec<_> = profiles
            .iter()
            .map(|p| p.banlist.as_ref().map(|b| b.date.as_str()))
            .collect();
        assert_eq!(lists, [Some(banlist::EDISON), Some(banlist::GOAT), None]);
        assert!(
            profiles
                .iter()
                .all(|p| p.banlist_mode == profile::BanlistMode::Forced && !p.traditional)
        );
        assert_eq!(
            store
                .read(|c| settings::get(c, settings::EXPORT_FOLDER))
                .unwrap()
                .as_deref(),
            Some("/x")
        );
        assert!(
            dir.path()
                .join("backups")
                .read_dir()
                .unwrap()
                .next()
                .is_some()
        );
    }

    #[test]
    fn restores_a_backup_after_saving_the_current_state() {
        let (_dir, store) = test_store();
        store
            .write(|tx| profile::create(tx, "Prima", Some(banlist::EDISON)))
            .unwrap();
        store.backup(BackupReason::Manual).unwrap();
        let manual = store.backups().unwrap()[0].name.clone();
        store
            .write(|tx| profile::create(tx, "Dopo", Some(banlist::GOAT)))
            .unwrap();

        store.restore(&manual).unwrap();
        let names: Vec<String> = store
            .read(profile::list)
            .unwrap()
            .into_iter()
            .map(|p| p.name)
            .collect();
        assert_eq!(names, ["Prima"]);
        assert_eq!(store.backups().unwrap()[0].reason, "before-restore");
        assert!(matches!(
            store.restore("../user.sqlite"),
            Err(UserError::NotFound(_))
        ));
    }

    #[test]
    fn refuses_data_from_a_newer_version() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("user.sqlite");
        {
            let mut conn = db::open(&path).unwrap();
            db::migrate(&mut conn, MIGRATIONS).unwrap();
            conn.pragma_update(None, "user_version", 999).unwrap();
        }
        let err = UserStore::open(&path, &dir.path().join("backups")).unwrap_err();
        assert!(matches!(
            err,
            UserError::Migration(db::MigrationError::TooNew { found: 999, .. })
        ));
    }
}
