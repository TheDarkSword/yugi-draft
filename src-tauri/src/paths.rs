use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct DataPaths {
    root: PathBuf,
}

impl DataPaths {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    #[must_use]
    pub fn root(&self) -> &Path {
        &self.root
    }

    #[must_use]
    pub fn catalog_db(&self) -> PathBuf {
        self.root.join("catalog.sqlite")
    }

    #[must_use]
    pub fn images_db(&self) -> PathBuf {
        self.root.join("images.sqlite")
    }

    #[must_use]
    pub fn user_db(&self) -> PathBuf {
        self.root.join("user.sqlite")
    }

    #[must_use]
    pub fn backups(&self) -> PathBuf {
        self.root.join("backups")
    }

    #[must_use]
    pub fn full_images(&self) -> PathBuf {
        self.root.join("images").join("full")
    }

    #[must_use]
    pub fn thumbnails(&self) -> PathBuf {
        self.root.join("images").join("thumb")
    }

    #[must_use]
    pub fn sources(&self) -> PathBuf {
        self.root.join("sources")
    }

    pub fn create_dirs(&self) -> std::io::Result<()> {
        for dir in [self.full_images(), self.thumbnails(), self.sources()] {
            std::fs::create_dir_all(dir)?;
        }
        Ok(())
    }
}
