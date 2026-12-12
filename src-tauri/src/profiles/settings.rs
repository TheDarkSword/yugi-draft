use rusqlite::{Connection, OptionalExtension, Transaction};

use super::UserResult;

pub const EXPORT_FOLDER: &str = "export_folder";
pub const UI_LANGUAGE: &str = "ui_language";
pub const CARD_LANGUAGE: &str = "card_language";
pub const CHECK_UPDATES: &str = "check_updates";
pub const LAST_VERIFY: &str = "last_verify";

pub fn get(conn: &Connection, key: &str) -> UserResult<Option<String>> {
    Ok(conn
        .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| {
            r.get(0)
        })
        .optional()?)
}

/// `None` removes the setting, so the default applies again.
pub fn set(tx: &Transaction, key: &str, value: Option<&str>) -> UserResult<()> {
    match value {
        Some(value) => tx.execute(
            "INSERT INTO settings(key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [key, value],
        )?,
        None => tx.execute("DELETE FROM settings WHERE key = ?1", [key])?,
    };
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::test_store;

    #[test]
    fn stores_replaces_and_removes_values() {
        let (_dir, store) = test_store();
        assert_eq!(store.read(|c| get(c, EXPORT_FOLDER)).unwrap(), None);
        store
            .write(|tx| set(tx, EXPORT_FOLDER, Some("/a")))
            .unwrap();
        store
            .write(|tx| set(tx, EXPORT_FOLDER, Some("/b")))
            .unwrap();
        assert_eq!(
            store.read(|c| get(c, EXPORT_FOLDER)).unwrap().as_deref(),
            Some("/b")
        );
        store.write(|tx| set(tx, EXPORT_FOLDER, None)).unwrap();
        assert_eq!(store.read(|c| get(c, EXPORT_FOLDER)).unwrap(), None);
    }
}
