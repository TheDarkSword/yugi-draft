use std::{
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, OnceLock, PoisonError, RwLock,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Notify;
use ts_rs::TS;

use crate::{
    catalog::{
        self, BuildError, Catalog,
        sources::{self, SourceError, SourceProgress, SourceStore},
        store::{self, CatalogMeta},
    },
    db,
    images::{IMAGE_BASE, ImageProgress, ImageService, queue::Priority},
    net::{self, Http, YGOPRODECK_REQUESTS_PER_SECOND},
    paths::DataPaths,
    profiles::{UserError, UserStore, banlist, collection, profile},
    search,
};

pub const STATUS_EVENT: &str = "sync-status";
const EMIT_INTERVAL: Duration = Duration::from_millis(200);
const FIRST_RUN_RETRY: Duration = Duration::from_secs(30);
const CATALOG_WAIT: Duration = Duration::from_secs(60);

/// Data the program cannot use: it stops at a clear message instead of half working.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum StartupError {
    /// Saved by a newer version of the program, for example after installing an older one.
    NewerData,
    Unreadable {
        message: String,
    },
}

impl StartupError {
    fn of(err: &dyn std::fmt::Display, newer: bool) -> Self {
        if newer {
            Self::NewerData
        } else {
            Self::Unreadable {
                message: err.to_string(),
            }
        }
    }
}

/// The screen to open with, known before the catalog is read: the program when the local catalog
/// and all its images are there, otherwise the download screen.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Boot {
    Program,
    #[default]
    Preparation,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum Stage {
    Starting,
    Checking,
    Downloading {
        progress: SourceProgress,
    },
    Building,
    UpToDate,
    Offline,
    Failed {
        message: String,
        retry_in_seconds: u32,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SyncStatus {
    /// Cards in the catalog in use; `None` until the first catalog is ready.
    pub catalog_cards: Option<u32>,
    pub db_version: Option<String>,
    pub stage: Stage,
    pub images: ImageProgress,
    pub boot: Boot,
    pub startup_error: Option<StartupError>,
}

#[derive(Default)]
pub struct AppState {
    catalog: RwLock<Option<Arc<Catalog>>>,
    index: RwLock<Option<Arc<search::Index>>>,
    images: OnceLock<Arc<ImageService>>,
    user: OnceLock<Arc<UserStore>>,
    stage: Mutex<Option<Stage>>,
    dirty: AtomicBool,
    boot: OnceLock<Boot>,
    catalog_ready: Notify,
    startup_error: OnceLock<StartupError>,
}

impl AppState {
    #[must_use]
    pub fn catalog(&self) -> Option<Arc<Catalog>> {
        self.catalog
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// The catalog, waiting for it while it is still being read at startup.
    pub async fn wait_catalog(&self) -> Option<Arc<Catalog>> {
        let deadline = tokio::time::Instant::now() + CATALOG_WAIT;
        loop {
            let published = self.catalog_ready.notified();
            if let Some(catalog) = self.catalog() {
                return Some(catalog);
            }
            if tokio::time::timeout_at(deadline, published).await.is_err() {
                return None;
            }
        }
    }

    #[must_use]
    pub fn index(&self) -> Option<Arc<search::Index>> {
        self.index
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    #[must_use]
    pub fn images(&self) -> Option<Arc<ImageService>> {
        self.images.get().cloned()
    }

    #[must_use]
    pub fn user(&self) -> Option<Arc<UserStore>> {
        self.user.get().cloned()
    }

    /// Download order for the active profile: owned cards first, then the cards of its format.
    pub fn prioritize_profile_images(&self) {
        let (Some(images), Some(catalog), Some(user)) =
            (self.images(), self.catalog(), self.user())
        else {
            return;
        };
        let wanted = user.read(|conn| {
            let Some(id) = profile::active_id(conn)? else {
                return Ok(None);
            };
            let list = profile::get(conn, id)?.banlist;
            Ok(Some((
                collection::owned(conn, id)?.into_keys().collect::<Vec<_>>(),
                list,
            )))
        });
        let Ok(Some((owned, list))) = wanted else {
            return;
        };
        if let Some(list) = list.and_then(|info| banlist::find(&info.date)) {
            let in_format = catalog
                .cards()
                .iter()
                .filter(|c| list.admits(catalog.released(c)));
            images.prioritize(in_format.map(|c| c.id), Priority::Format);
        }
        images.prioritize(owned, Priority::Owned);
    }

    #[must_use]
    pub fn status(&self) -> SyncStatus {
        let catalog = self.catalog();
        SyncStatus {
            catalog_cards: catalog
                .as_ref()
                .map(|c| u32::try_from(c.cards().len()).unwrap_or(u32::MAX)),
            db_version: catalog.map(|c| c.db_version().to_owned()),
            stage: self
                .stage
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone()
                .unwrap_or(Stage::Starting),
            images: self.images().map_or_default(|images| images.progress()),
            boot: self.boot.get().copied().unwrap_or_default(),
            startup_error: self.startup_error.get().cloned(),
        }
    }

    fn set_stage(&self, stage: Stage) {
        *self.stage.lock().unwrap_or_else(PoisonError::into_inner) = Some(stage);
        self.mark_dirty();
    }

    /// Builds the search index off the async threads, then publishes catalog and index together.
    async fn set_catalog(&self, catalog: Arc<Catalog>) {
        let source = catalog.clone();
        let started = std::time::Instant::now();
        let index = tauri::async_runtime::spawn_blocking(move || search::Index::build(&source))
            .await
            .map(Arc::new)
            .ok();
        log::info!("search index built in {} ms", started.elapsed().as_millis());
        *self.index.write().unwrap_or_else(PoisonError::into_inner) = index;
        *self.catalog.write().unwrap_or_else(PoisonError::into_inner) = Some(catalog);
        self.catalog_ready.notify_waiters();
        self.mark_dirty();
    }

    fn mark_dirty(&self) {
        self.dirty.store(true, Ordering::Release);
    }
}

#[derive(Debug, thiserror::Error)]
enum UpdateError {
    #[error(transparent)]
    Source(#[from] SourceError),
    #[error(transparent)]
    Build(#[from] BuildError),
    #[error("catalog build stopped: {0}")]
    Join(#[from] tauri::Error),
}

pub fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let started = Instant::now();
    let paths = DataPaths::new(app.path().app_local_data_dir()?);
    paths.create_dirs()?;
    let version = app.package_info().version.to_string();
    let user_agent = format!("Yugi-Draft/{version} (+https://github.com/TheDarkSword/yugi-draft)");
    let http = Arc::new(Http::new(&user_agent, YGOPRODECK_REQUESTS_PER_SECOND)?);
    let state = app.state::<AppState>();
    match UserStore::open(&paths.user_db(), &paths.backups()) {
        Ok(user) => {
            match user.write(crate::tutorial::close) {
                Ok(true) => log::info!("tutorial practice profile removed"),
                Ok(false) => {}
                Err(err) => log::warn!("tutorial practice profile: {err}"),
            }
            let _ = state.user.set(Arc::new(user));
        }
        Err(err) => {
            log::error!("user database: {err}");
            let newer = matches!(err, UserError::Migration(db::MigrationError::TooNew { .. }));
            let _ = state.startup_error.set(StartupError::of(&err, newer));
            return Ok(());
        }
    }
    let notifier = app.clone();
    let images = tauri::async_runtime::block_on(async {
        ImageService::start(paths.clone(), http.clone(), IMAGE_BASE, move || {
            notifier.state::<AppState>().mark_dirty();
        })
    });
    let images = match images {
        Ok(images) => images,
        Err(err) => {
            log::error!("image registry: {err}");
            let newer = matches!(err, db::MigrationError::TooNew { .. });
            let _ = state.startup_error.set(StartupError::of(&err, newer));
            state.set_stage(Stage::Failed {
                message: err.to_string(),
                retry_in_seconds: 0,
            });
            return Ok(());
        }
    };
    let _ = state.images.set(images.clone());
    let boot = boot(&paths, &images);
    let _ = state.boot.set(boot);
    log::info!(
        "ready to open in {} ms ({boot:?})",
        started.elapsed().as_millis()
    );

    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::spawn(emit_status(app.clone()));
        let state = app.state::<AppState>();
        keep_catalog_current(&state, &paths, &http, &images).await;
    });
    Ok(())
}

fn boot(paths: &DataPaths, images: &ImageService) -> Boot {
    let catalog = paths.catalog_db();
    let Some(meta) = store::read_meta(&catalog) else {
        return Boot::Preparation;
    };
    match store::card_ids(&catalog) {
        Ok(ids) if images.missing_among(&ids, &meta.db_version) == 0 => Boot::Program,
        _ => Boot::Preparation,
    }
}

async fn emit_status(app: AppHandle) {
    let mut ticker = tokio::time::interval(EMIT_INTERVAL);
    loop {
        ticker.tick().await;
        let state = app.state::<AppState>();
        if state.dirty.swap(false, Ordering::AcqRel)
            && let Err(err) = app.emit(STATUS_EVENT, state.status())
        {
            log::warn!("status event: {err}");
        }
    }
}

/// Uses the local catalog right away, then checks for a newer database. On the very first run
/// there is nothing to fall back on, so it keeps retrying until the download succeeds.
async fn keep_catalog_current(
    state: &AppState,
    paths: &DataPaths,
    http: &Http,
    images: &Arc<ImageService>,
) {
    let catalog_path = paths.catalog_db();
    let mut local = store::read_meta(&catalog_path);
    if local.is_some() {
        match load(&catalog_path).await {
            Some(catalog) => {
                state.set_catalog(catalog.clone()).await;
                images.sync_with(&catalog).await;
                state.prioritize_profile_images();
            }
            None => local = None,
        }
    }
    let store = SourceStore::new(paths.sources());
    loop {
        let report = |stage: Stage| state.set_stage(stage);
        match update(http, &store, &catalog_path, local.as_ref(), &report).await {
            Ok(Some(catalog)) => {
                let catalog = Arc::new(catalog);
                log::info!(
                    "catalog {} ready: {} cards",
                    catalog.db_version(),
                    catalog.cards().len()
                );
                state.set_catalog(catalog.clone()).await;
                state.set_stage(Stage::UpToDate);
                images.sync_with(&catalog).await;
                state.prioritize_profile_images();
                return;
            }
            Ok(None) => {
                state.set_stage(Stage::UpToDate);
                return;
            }
            Err(err) if state.catalog().is_some() => {
                log::warn!("catalog check failed, working offline: {err}");
                state.set_stage(Stage::Offline);
                return;
            }
            Err(err) => {
                log::error!("first catalog download failed: {err}");
                state.set_stage(Stage::Failed {
                    message: err.to_string(),
                    retry_in_seconds: u32::try_from(FIRST_RUN_RETRY.as_secs()).unwrap_or(u32::MAX),
                });
                tokio::time::sleep(FIRST_RUN_RETRY).await;
            }
        }
    }
}

async fn load(path: &Path) -> Option<Arc<Catalog>> {
    let path = path.to_owned();
    let started = std::time::Instant::now();
    match tauri::async_runtime::spawn_blocking(move || store::load(&path)).await {
        Ok(Ok(catalog)) => {
            log::info!(
                "local catalog read in {} ms ({} cards)",
                started.elapsed().as_millis(),
                catalog.cards().len()
            );
            Some(Arc::new(catalog))
        }
        Ok(Err(err)) => {
            log::warn!("local catalog unreadable, rebuilding: {err}");
            None
        }
        Err(err) => {
            log::warn!("local catalog load stopped: {err}");
            None
        }
    }
}

async fn update(
    http: &Http,
    store: &SourceStore,
    catalog_path: &Path,
    local: Option<&CatalogMeta>,
    report: &(dyn Fn(Stage) + Sync),
) -> Result<Option<Catalog>, UpdateError> {
    report(Stage::Checking);
    let retry = if local.is_some() {
        net::QUICK_RETRY
    } else {
        net::PATIENT_RETRY
    };
    let db_version = sources::remote_db_version(http, retry).await?;
    let progress = |progress: SourceProgress| report(Stage::Downloading { progress });
    let cdb_etag = sources::refresh_cdb(http, store, &progress).await?;
    if local.is_some_and(|meta| meta.db_version == db_version && meta.cdb_etag == cdb_etag) {
        return Ok(None);
    }
    log::info!("updating catalog to database {db_version}");
    sources::download_ygoprodeck(http, store, &db_version, &progress).await?;
    report(Stage::Building);
    let (store, target): (SourceStore, PathBuf) = (store.clone(), catalog_path.to_owned());
    let catalog = tauri::async_runtime::spawn_blocking(move || {
        catalog::rebuild(&store, &db_version, cdb_etag.as_deref(), &target)
    })
    .await??;
    Ok(Some(catalog))
}
