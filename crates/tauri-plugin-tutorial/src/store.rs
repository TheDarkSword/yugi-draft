use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard, PoisonError},
};

use serde::{Deserialize, Serialize, Serializer};

const MAX_CHAPTERS: usize = 128;
const MAX_ID: usize = 64;
const MAX_VERSION: usize = 32;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Offer {
    #[default]
    Pending,
    Accepted,
    Declined,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Position {
    pub chapter: String,
    pub step: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TutorialState {
    pub offer: Offer,
    pub completed: Vec<String>,
    pub position: Option<Position>,
    /// The app version whose new steps were last offered; `None` until the first answer.
    pub seen: Option<String>,
}

impl TutorialState {
    fn validate(&self) -> Result<(), Error> {
        if self.completed.len() > MAX_CHAPTERS {
            return Err(Error::Invalid("too many chapters"));
        }
        let mut ids = self
            .completed
            .iter()
            .chain(self.position.as_ref().map(|p| &p.chapter));
        if ids.any(|id| id.is_empty() || id.len() > MAX_ID) {
            return Err(Error::Invalid("chapter id"));
        }
        if self
            .seen
            .as_ref()
            .is_some_and(|version| version.is_empty() || version.len() > MAX_VERSION)
        {
            return Err(Error::Invalid("version"));
        }
        Ok(())
    }
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error(transparent)]
    Io(#[from] io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error("invalid tutorial state: {0}")]
    Invalid(&'static str),
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// The tutorial progress, kept in memory and written to one small JSON file on every change.
#[derive(Debug)]
pub struct Store {
    path: PathBuf,
    state: Mutex<TutorialState>,
}

impl Store {
    /// A missing file means a new user; a damaged one is set aside and the tutorial starts over.
    #[must_use]
    pub fn open(path: PathBuf) -> Self {
        let state = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|error| {
                log::warn!("tutorial state unreadable, starting over: {error}");
                let _ = fs::rename(&path, path.with_extension("json.bad"));
                TutorialState::default()
            }),
            Err(error) => {
                if error.kind() != io::ErrorKind::NotFound {
                    log::warn!("tutorial state not readable: {error}");
                }
                TutorialState::default()
            }
        };
        Self {
            path,
            state: Mutex::new(state),
        }
    }

    #[must_use]
    pub fn get(&self) -> TutorialState {
        self.lock().clone()
    }

    pub fn set(&self, state: TutorialState) -> Result<(), Error> {
        state.validate()?;
        let mut current = self.lock();
        if *current != state {
            write_atomically(&self.path, &serde_json::to_vec_pretty(&state)?)?;
            *current = state;
        }
        Ok(())
    }

    pub fn reset(&self) -> Result<TutorialState, Error> {
        let mut current = self.lock();
        match fs::remove_file(&self.path) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
        *current = TutorialState::default();
        Ok(current.clone())
    }

    fn lock(&self) -> MutexGuard<'_, TutorialState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn write_atomically(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, bytes)?;
    fs::rename(&temporary, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join("tutorial.json");
        (dir, path)
    }

    fn progress() -> TutorialState {
        TutorialState {
            offer: Offer::Accepted,
            completed: vec!["welcome".into(), "profiles".into()],
            position: Some(Position {
                chapter: "import".into(),
                step: 3,
            }),
            seen: Some("1.0.2".into()),
        }
    }

    #[test]
    fn starts_empty_without_a_file() {
        let (_dir, path) = store();
        assert_eq!(Store::open(path).get(), TutorialState::default());
    }

    #[test]
    fn keeps_progress_across_restarts() {
        let (_dir, path) = store();
        Store::open(path.clone()).set(progress()).unwrap();
        assert_eq!(Store::open(path.clone()).get(), progress());
        assert!(!path.with_extension("json.tmp").exists());
    }

    #[test]
    fn saves_in_the_shape_the_frontend_reads() {
        let (_dir, path) = store();
        Store::open(path.clone()).set(progress()).unwrap();
        let json: serde_json::Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "offer": "accepted",
                "completed": ["welcome", "profiles"],
                "position": { "chapter": "import", "step": 3 },
                "seen": "1.0.2"
            })
        );
    }

    #[test]
    fn reads_files_written_by_older_and_newer_versions() {
        let (_dir, path) = store();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, r#"{"offer":"declined","futureField":true}"#).unwrap();
        let state = Store::open(path).get();
        assert_eq!(state.offer, Offer::Declined);
        assert_eq!(state.completed, Vec::<String>::new());
        assert_eq!(state.seen, None);
    }

    #[test]
    fn sets_a_damaged_file_aside() {
        let (_dir, path) = store();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "{not json").unwrap();
        assert_eq!(Store::open(path.clone()).get(), TutorialState::default());
        assert!(path.with_extension("json.bad").exists());
        assert!(!path.exists());
    }

    #[test]
    fn refuses_garbage() {
        let (_dir, path) = store();
        let store = Store::open(path.clone());
        let mut state = progress();
        state.completed.push(String::new());
        assert!(matches!(store.set(state), Err(Error::Invalid(_))));
        state = progress();
        state.completed = vec!["x".into(); MAX_CHAPTERS + 1];
        assert!(store.set(state).is_err());
        state = progress();
        state.seen = Some("1".repeat(MAX_VERSION + 1));
        assert!(store.set(state).is_err());
        assert!(!path.exists());
    }

    #[test]
    fn reset_forgets_everything() {
        let (_dir, path) = store();
        let store = Store::open(path.clone());
        store.set(progress()).unwrap();
        assert_eq!(store.reset().unwrap(), TutorialState::default());
        assert!(!path.exists());
        assert_eq!(Store::open(path).get(), TutorialState::default());
        assert!(store.reset().is_ok());
    }
}
