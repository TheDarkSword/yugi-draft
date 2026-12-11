use std::{
    collections::{HashMap, HashSet},
    path::Path,
    sync::mpsc,
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use rusqlite::{Connection, params};

use crate::{db, net::ResumeInfo};

const MIGRATIONS: &[&str] = &["
CREATE TABLE images(
    card_id INTEGER PRIMARY KEY,
    size INTEGER NOT NULL,
    sha256 BLOB NOT NULL,
    checked_at INTEGER NOT NULL
);
CREATE TABLE partials(card_id INTEGER PRIMARY KEY, last_modified TEXT, total INTEGER);
CREATE TABLE unavailable(card_id INTEGER PRIMARY KEY, db_version TEXT NOT NULL);
"];
const BATCH_SIZE: usize = 64;
const BATCH_DELAY: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StoredImage {
    pub size: u64,
    pub sha256: [u8; 32],
}

#[derive(Debug, Default)]
pub struct Snapshot {
    pub images: HashMap<u32, StoredImage>,
    pub partials: HashMap<u32, ResumeInfo>,
    pub unavailable: HashMap<u32, String>,
}

impl Snapshot {
    #[must_use]
    pub fn unavailable_ids(&self, db_version: &str) -> HashSet<u32> {
        self.unavailable
            .iter()
            .filter(|(_, v)| *v == db_version)
            .map(|(&id, _)| id)
            .collect()
    }
}

enum Command {
    Started(u32, ResumeInfo),
    Completed(u32, StoredImage),
    Unavailable(u32, String),
    Forget(u32),
    Flush(mpsc::SyncSender<()>),
}

/// Download registry. Writes go to a dedicated thread that commits them in small batches;
/// whatever a crash loses is found again by the startup scan, which checks files on disk.
#[derive(Debug, Clone)]
pub struct Registry {
    commands: mpsc::Sender<Command>,
}

impl Registry {
    pub fn open(path: &Path) -> Result<(Self, Snapshot), db::MigrationError> {
        let mut conn = db::open(path)?;
        db::migrate(&mut conn, MIGRATIONS)?;
        let snapshot = read_snapshot(&conn)?;
        let (commands, receiver) = mpsc::channel();
        thread::Builder::new()
            .name("image-registry".into())
            .spawn(move || writer(&mut conn, &receiver))
            .expect("the registry thread can start");
        Ok((Self { commands }, snapshot))
    }

    pub fn started(&self, card_id: u32, info: ResumeInfo) {
        self.send(Command::Started(card_id, info));
    }

    pub fn completed(&self, card_id: u32, image: StoredImage) {
        self.send(Command::Completed(card_id, image));
    }

    pub fn unavailable(&self, card_id: u32, db_version: &str) {
        self.send(Command::Unavailable(card_id, db_version.to_owned()));
    }

    pub fn forget(&self, card_id: u32) {
        self.send(Command::Forget(card_id));
    }

    pub fn flush(&self) {
        let (done, wait) = mpsc::sync_channel(1);
        self.send(Command::Flush(done));
        let _ = wait.recv_timeout(Duration::from_secs(5));
    }

    fn send(&self, command: Command) {
        if self.commands.send(command).is_err() {
            log::error!("image registry thread is gone");
        }
    }
}

fn read_snapshot(conn: &Connection) -> rusqlite::Result<Snapshot> {
    let mut snapshot = Snapshot::default();
    let mut stmt = conn.prepare("SELECT card_id, size, sha256 FROM images")?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, u32>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, Vec<u8>>(2)?,
        ))
    })?;
    for row in rows {
        let (id, size, hash) = row?;
        if let (Ok(size), Ok(sha256)) = (u64::try_from(size), <[u8; 32]>::try_from(hash)) {
            snapshot.images.insert(id, StoredImage { size, sha256 });
        }
    }
    let mut stmt = conn.prepare("SELECT card_id, last_modified, total FROM partials")?;
    for row in stmt.query_map([], |r| {
        Ok((
            r.get::<_, u32>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, Option<i64>>(2)?,
        ))
    })? {
        let (id, last_modified, total) = row?;
        let total = total.and_then(|t| u64::try_from(t).ok());
        snapshot.partials.insert(
            id,
            ResumeInfo {
                last_modified,
                total,
            },
        );
    }
    let mut stmt = conn.prepare("SELECT card_id, db_version FROM unavailable")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, u32>(0)?, r.get::<_, String>(1)?)))? {
        let (id, version) = row?;
        snapshot.unavailable.insert(id, version);
    }
    Ok(snapshot)
}

fn writer(conn: &mut Connection, receiver: &mpsc::Receiver<Command>) {
    let mut batch = Vec::with_capacity(BATCH_SIZE);
    loop {
        let command = if batch.is_empty() {
            receiver
                .recv()
                .map_err(|_| mpsc::RecvTimeoutError::Disconnected)
        } else {
            receiver.recv_timeout(BATCH_DELAY)
        };
        match command {
            Ok(Command::Flush(done)) => {
                commit(conn, &mut batch);
                let _ = done.send(());
            }
            Ok(command) => {
                // Resuming a half-downloaded file needs its `Started` row, so that one is committed
                // at once; completions can wait, the startup scan recovers them from disk.
                let urgent = matches!(command, Command::Started(..));
                batch.push(command);
                if urgent || batch.len() >= BATCH_SIZE {
                    commit(conn, &mut batch);
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => commit(conn, &mut batch),
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                commit(conn, &mut batch);
                return;
            }
        }
    }
}

fn commit(conn: &mut Connection, batch: &mut Vec<Command>) {
    if batch.is_empty() {
        return;
    }
    if let Err(err) = apply(conn, batch) {
        log::error!("image registry write failed: {err}");
    }
    batch.clear();
}

fn apply(conn: &mut Connection, batch: &[Command]) -> rusqlite::Result<()> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let now = i64::try_from(now).unwrap_or(i64::MAX);
    let tx = conn.transaction()?;
    for command in batch {
        match command {
            Command::Started(id, info) => {
                let total = info.total.and_then(|t| i64::try_from(t).ok());
                tx.execute(
                    "INSERT OR REPLACE INTO partials VALUES (?1, ?2, ?3)",
                    params![id, info.last_modified, total],
                )?;
            }
            Command::Completed(id, image) => {
                tx.execute("DELETE FROM partials WHERE card_id = ?1", [id])?;
                tx.execute("DELETE FROM unavailable WHERE card_id = ?1", [id])?;
                tx.execute(
                    "INSERT OR REPLACE INTO images VALUES (?1, ?2, ?3, ?4)",
                    params![
                        id,
                        i64::try_from(image.size).unwrap_or(i64::MAX),
                        image.sha256,
                        now
                    ],
                )?;
            }
            Command::Unavailable(id, version) => {
                tx.execute("DELETE FROM partials WHERE card_id = ?1", [id])?;
                tx.execute(
                    "INSERT OR REPLACE INTO unavailable VALUES (?1, ?2)",
                    params![id, version],
                )?;
            }
            Command::Forget(id) => {
                tx.execute("DELETE FROM partials WHERE card_id = ?1", [id])?;
                tx.execute("DELETE FROM images WHERE card_id = ?1", [id])?;
            }
            Command::Flush(_) => {}
        }
    }
    tx.commit()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persists_batches_and_reads_them_back() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("images.sqlite");
        let image = StoredImage {
            size: 1234,
            sha256: [7; 32],
        };
        let info = ResumeInfo {
            last_modified: Some("lm".into()),
            total: Some(99),
        };
        {
            let (registry, snapshot) = Registry::open(&path).unwrap();
            assert!(snapshot.images.is_empty());
            registry.started(1, info.clone());
            registry.started(2, info.clone());
            registry.completed(2, image);
            registry.unavailable(3, "148.25");
            registry.flush();
        }
        let (_, snapshot) = Registry::open(&path).unwrap();
        assert_eq!(snapshot.images, HashMap::from([(2, image)]));
        assert_eq!(snapshot.partials, HashMap::from([(1, info)]));
        assert_eq!(snapshot.unavailable_ids("148.25"), HashSet::from([3]));
        assert!(snapshot.unavailable_ids("149.0").is_empty());
    }
}
