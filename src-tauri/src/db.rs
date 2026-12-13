use std::{path::Path, time::Duration};

use rusqlite::Connection;

#[derive(Debug, thiserror::Error)]
pub enum MigrationError {
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    #[error("database schema {found} is newer than the supported {supported}")]
    TooNew { found: i64, supported: i64 },
}

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.busy_timeout(Duration::from_secs(5))?;
    Ok(conn)
}

/// Brings the file up to date whatever version it was left at: `user_version` counts the
/// migrations already applied, and every missing one runs in order, each on top of the previous
/// one, in a single transaction. A file from a version that skipped releases catches up on all of
/// them; a failure leaves it untouched. Released migrations are never edited, only appended.
pub fn migrate(conn: &mut Connection, migrations: &[&str]) -> Result<(), MigrationError> {
    let supported = i64::try_from(migrations.len()).expect("migration count fits in i64");
    let found: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if found > supported {
        return Err(MigrationError::TooNew { found, supported });
    }
    let tx = conn.transaction()?;
    for sql in migrations.iter().skip(usize::try_from(found).unwrap_or(0)) {
        tx.execute_batch(sql)?;
    }
    tx.pragma_update(None, "user_version", supported)?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIGRATIONS: &[&str] = &[
        "CREATE TABLE a(id INTEGER PRIMARY KEY);",
        "ALTER TABLE a ADD COLUMN name TEXT;",
    ];

    #[test]
    fn applies_only_pending_migrations() {
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn, &MIGRATIONS[..1]).unwrap();
        migrate(&mut conn, MIGRATIONS).unwrap();
        migrate(&mut conn, MIGRATIONS).unwrap();
        conn.execute("INSERT INTO a(name) VALUES ('x')", [])
            .unwrap();
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 2);
    }

    #[test]
    fn catches_up_on_every_skipped_version_in_order() {
        const RELEASES: &[&str] = &[
            "CREATE TABLE a(id INTEGER PRIMARY KEY);",
            "ALTER TABLE a ADD COLUMN name TEXT;",
            "UPDATE a SET name = 'kept'; ALTER TABLE a ADD COLUMN size INTEGER NOT NULL DEFAULT 0;",
        ];
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn, &RELEASES[..1]).unwrap();
        conn.execute("INSERT INTO a(id) VALUES (1)", []).unwrap();
        migrate(&mut conn, RELEASES).unwrap();
        let row: (String, i64) = conn
            .query_row("SELECT name, size FROM a", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(row, ("kept".to_owned(), 0));
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 3);
    }

    #[test]
    fn leaves_the_file_untouched_when_a_migration_fails() {
        const RELEASES: &[&str] = &[
            "CREATE TABLE a(id INTEGER PRIMARY KEY);",
            "ALTER TABLE a ADD COLUMN name TEXT;",
            "ALTER TABLE missing ADD COLUMN size INTEGER;",
        ];
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn, &RELEASES[..1]).unwrap();
        assert!(migrate(&mut conn, RELEASES).is_err());
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 1);
        assert!(conn.prepare("SELECT name FROM a").is_err());
    }

    #[test]
    fn refuses_a_newer_schema() {
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn, MIGRATIONS).unwrap();
        let err = migrate(&mut conn, &MIGRATIONS[..1]).unwrap_err();
        assert!(matches!(
            err,
            MigrationError::TooNew {
                found: 2,
                supported: 1
            }
        ));
    }
}
