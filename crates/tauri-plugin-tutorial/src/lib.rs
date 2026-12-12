mod commands;
mod store;

use tauri::{
    Manager, Runtime,
    path::BaseDirectory,
    plugin::{self, TauriPlugin},
};

pub use store::{Error, Offer, Position, Store, TutorialState};

pub struct Builder {
    file_name: String,
    base: BaseDirectory,
}

impl Default for Builder {
    fn default() -> Self {
        Self {
            file_name: "tutorial.json".into(),
            base: BaseDirectory::AppData,
        }
    }
}

impl Builder {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub fn file_name(mut self, name: impl Into<String>) -> Self {
        self.file_name = name.into();
        self
    }

    #[must_use]
    pub fn base_directory(mut self, base: BaseDirectory) -> Self {
        self.base = base;
        self
    }

    #[must_use]
    pub fn build<R: Runtime>(self) -> TauriPlugin<R> {
        plugin::Builder::new("tutorial")
            .invoke_handler(tauri::generate_handler![
                commands::load,
                commands::save,
                commands::reset
            ])
            .setup(move |app, _api| {
                let path = app.path().resolve(&self.file_name, self.base)?;
                app.manage(Store::open(path));
                Ok(())
            })
            .build()
    }
}

#[must_use]
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new().build()
}

pub trait TutorialExt<R: Runtime> {
    fn tutorial(&self) -> &Store;
}

impl<R: Runtime, T: Manager<R>> TutorialExt<R> for T {
    fn tutorial(&self) -> &Store {
        self.state::<Store>().inner()
    }
}
