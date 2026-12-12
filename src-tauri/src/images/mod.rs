pub mod process;
pub mod protocol;
pub mod queue;
pub mod registry;

use std::{
    collections::{HashMap, HashSet, VecDeque},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Duration,
};

use serde::Serialize;
use tokio::time::Instant;
use tokio_util::sync::CancellationToken;
use ts_rs::TS;

use crate::{
    catalog::Catalog,
    net::{self, Http, NetError, ResumeInfo},
    paths::DataPaths,
};
use process::ImageError;
use queue::{DownloadQueue, Priority};
use registry::{Registry, Snapshot, StoredImage};

pub const IMAGE_BASE: &str = "https://images.ygoprodeck.com/images/cards/";
const WORKERS: usize = 10;
const MAX_INVALID_ATTEMPTS: u8 = 3;
const OFFLINE_PAUSE: Duration = Duration::from_secs(30);
const SPEED_WINDOW: Duration = Duration::from_secs(15);
const RECENT_IMAGES: usize = 12;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageKind {
    Full,
    Thumb,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ImageProgress {
    pub total: u32,
    pub ready: u32,
    pub unavailable: u32,
    /// Images already on disk when this session started.
    pub resumed_from: u32,
    #[ts(type = "number")]
    pub bytes_ready: u64,
    #[ts(type = "number")]
    pub bytes_per_second: u64,
    pub eta_seconds: Option<u32>,
    pub checking: bool,
    pub offline: bool,
    /// Cards whose image arrived last, newest first.
    pub recent: Vec<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VerifyReport {
    pub at: u32,
    pub checked: u32,
    /// Removed from disk; they come back with `repair` or at the next start.
    pub damaged: Vec<u32>,
    pub repaired: bool,
}

#[derive(Debug, thiserror::Error)]
enum DownloadError {
    #[error(transparent)]
    Net(#[from] NetError),
    #[error(transparent)]
    Image(#[from] ImageError),
    #[error("card without an image source")]
    Unknown,
}

#[derive(Default)]
struct State {
    sources: HashMap<u32, u32>,
    stored: HashMap<u32, StoredImage>,
    partials: HashMap<u32, ResumeInfo>,
    unavailable: HashMap<u32, String>,
    attempts: HashMap<u32, u8>,
    db_version: String,
    progress: ImageProgress,
    completions: VecDeque<(Instant, u64)>,
}

pub struct ImageService {
    paths: DataPaths,
    http: Arc<Http>,
    image_base: String,
    registry: Registry,
    queue: DownloadQueue,
    state: Mutex<State>,
    on_change: Box<dyn Fn() + Send + Sync>,
    cancel: CancellationToken,
}

impl ImageService {
    pub fn start(
        paths: DataPaths,
        http: Arc<Http>,
        image_base: impl Into<String>,
        on_change: impl Fn() + Send + Sync + 'static,
    ) -> Result<Arc<Self>, crate::db::MigrationError> {
        let (
            registry,
            Snapshot {
                images,
                partials,
                unavailable,
            },
        ) = Registry::open(&paths.images_db())?;
        let service = Arc::new(Self {
            paths,
            http,
            image_base: image_base.into(),
            registry,
            queue: DownloadQueue::default(),
            state: Mutex::new(State {
                stored: images,
                partials,
                unavailable,
                progress: ImageProgress {
                    checking: true,
                    ..ImageProgress::default()
                },
                ..State::default()
            }),
            on_change: Box::new(on_change),
            cancel: CancellationToken::new(),
        });
        for _ in 0..WORKERS {
            tokio::spawn(service.clone().worker());
        }
        Ok(service)
    }

    #[must_use]
    pub fn path(&self, kind: ImageKind, card_id: u32) -> PathBuf {
        match kind {
            ImageKind::Full => self.paths.full_images().join(format!("{card_id}.jpg")),
            ImageKind::Thumb => self.paths.thumbnails().join(format!("{card_id}.jpg")),
        }
    }

    /// Cards among `ids` with no stored image that are not known to be missing from the server.
    #[must_use]
    pub fn missing_among(&self, ids: &[u32], db_version: &str) -> usize {
        let state = self.lock();
        ids.iter()
            .filter(|id| {
                !state.stored.contains_key(id)
                    && state.unavailable.get(id).is_none_or(|v| v != db_version)
            })
            .count()
    }

    #[must_use]
    pub fn progress(&self) -> ImageProgress {
        self.lock().progress.clone()
    }

    /// Lines the downloads up with `catalog`: checks what is on disk, adopts verified files the
    /// registry missed, rebuilds missing thumbnails and queues the rest, oldest cards first.
    pub async fn sync_with(self: &Arc<Self>, catalog: &Catalog) {
        let mut cards: Vec<_> = catalog.cards().iter().collect();
        cards.sort_by(|a, b| {
            (a.tcg_date.is_none(), &a.tcg_date, a.id).cmp(&(
                b.tcg_date.is_none(),
                &b.tcg_date,
                b.id,
            ))
        });
        let wanted: Vec<u32> = cards.iter().map(|card| card.id).collect();
        let (stored, unavailable) = {
            let mut state = self.lock();
            state.sources = cards.iter().map(|card| (card.id, card.image_id)).collect();
            catalog.db_version().clone_into(&mut state.db_version);
            state.progress.checking = true;
            let unavailable: HashSet<u32> = state
                .unavailable
                .iter()
                .filter(|(_, version)| **version == state.db_version)
                .map(|(&id, _)| id)
                .collect();
            (state.stored.clone(), unavailable)
        };
        self.changed();

        let paths = self.paths.clone();
        let started = std::time::Instant::now();
        let plan =
            tokio::task::spawn_blocking(move || scan(&paths, &stored, &wanted, &unavailable))
                .await
                .unwrap_or_default();
        log::info!("image check done in {} ms", started.elapsed().as_millis());
        let adopted = self.adopt_all(plan.adopt.clone()).await;
        let service = self.clone();
        let thumbs = plan.thumbs.clone();
        tokio::task::spawn_blocking(move || {
            for id in thumbs {
                let (full, thumb) = (
                    service.path(ImageKind::Full, id),
                    service.path(ImageKind::Thumb, id),
                );
                if let Err(err) = process::rebuild_thumbnail(&full, &thumb) {
                    log::warn!("thumbnail of {id}: {err}");
                }
            }
        });

        let missing: Vec<u32> = plan
            .missing
            .iter()
            .chain(plan.adopt.iter().filter(|id| !adopted.contains(id)))
            .copied()
            .collect();
        {
            let mut state = self.lock();
            let ready = u32::try_from(plan.ready.len() + adopted.len()).unwrap_or(u32::MAX);
            let bytes_ready = plan
                .ready
                .iter()
                .chain(adopted.iter())
                .filter_map(|id| state.stored.get(id))
                .map(|image| image.size)
                .sum();
            state.progress = ImageProgress {
                total: u32::try_from(plan.total()).unwrap_or(u32::MAX),
                ready,
                unavailable: u32::try_from(plan.unavailable).unwrap_or(u32::MAX),
                resumed_from: ready,
                bytes_ready,
                ..ImageProgress::default()
            };
        }
        log::info!(
            "images: {} ready, {} adopted, {} to download, {} unavailable",
            plan.ready.len(),
            adopted.len(),
            missing.len(),
            plan.unavailable
        );
        self.queue.push_all(missing, Priority::Background);
        self.update_eta();
        self.changed();
    }

    pub fn request(&self, card_id: u32) {
        if self.lock().sources.contains_key(&card_id) {
            self.queue.push(card_id, Priority::Visible);
        }
    }

    pub fn prioritize(&self, card_ids: impl IntoIterator<Item = u32>, priority: Priority) {
        let missing: Vec<u32> = {
            let state = self.lock();
            card_ids
                .into_iter()
                .filter(|id| !state.stored.contains_key(id))
                .collect()
        };
        self.queue.push_all(missing, priority);
    }

    #[must_use]
    pub fn has(&self, card_id: u32) -> bool {
        self.lock().stored.contains_key(&card_id)
    }

    /// Recomputes the SHA-256 of every image; damaged ones are deleted, ready to be downloaded again.
    pub async fn verify_all(self: &Arc<Self>) -> VerifyReport {
        let stored = self.lock().stored.clone();
        let service = self.clone();
        let damaged = tokio::task::spawn_blocking(move || {
            parallel_filter(stored.into_iter().collect(), |(id, expected)| {
                process::hash_file(&service.path(ImageKind::Full, *id)).ok() != Some(*expected)
            })
        })
        .await
        .unwrap_or_default();
        let checked = u32::try_from(self.lock().stored.len()).unwrap_or(u32::MAX);
        for (id, _) in &damaged {
            let _ = std::fs::remove_file(self.path(ImageKind::Full, *id));
            self.registry.forget(*id);
            let mut state = self.lock();
            state.stored.remove(id);
            state.progress.ready = state.progress.ready.saturating_sub(1);
        }
        self.changed();
        VerifyReport {
            at: crate::profiles::now(),
            checked,
            damaged: damaged.into_iter().map(|(id, _)| id).collect(),
            repaired: false,
        }
    }

    /// Downloads the given images again, before everything else.
    pub fn repair(&self, card_ids: &[u32]) {
        self.prioritize(card_ids.iter().copied(), Priority::Owned);
    }

    pub fn shutdown(&self) {
        self.cancel.cancel();
        self.queue.close();
        self.registry.flush();
    }

    async fn adopt_all(&self, ids: Vec<u32>) -> HashSet<u32> {
        if ids.is_empty() {
            return HashSet::new();
        }
        let paths: Vec<_> = ids
            .iter()
            .map(|&id| {
                (
                    id,
                    self.path(ImageKind::Full, id),
                    self.path(ImageKind::Thumb, id),
                )
            })
            .collect();
        let adopted = tokio::task::spawn_blocking(move || {
            parallel_filter_map(paths, |(id, full, thumb)| {
                match process::adopt(&full, &thumb) {
                    Ok(stored) => Some((id, stored)),
                    Err(err) => {
                        log::warn!("image {id} on disk is not valid: {err}");
                        let _ = std::fs::remove_file(&full);
                        None
                    }
                }
            })
        })
        .await
        .unwrap_or_default();
        let mut state = self.lock();
        adopted
            .into_iter()
            .map(|(id, stored)| {
                self.registry.completed(id, stored);
                state.stored.insert(id, stored);
                id
            })
            .collect()
    }

    async fn worker(self: Arc<Self>) {
        loop {
            let card_id = tokio::select! {
                () = self.cancel.cancelled() => return,
                next = self.queue.pop() => match next {
                    Some(id) => id,
                    None => return,
                },
            };
            let result = tokio::select! {
                () = self.cancel.cancelled() => return,
                result = self.download(card_id) => result,
            };
            self.queue.finished(card_id);
            self.handle(card_id, result).await;
        }
    }

    async fn download(&self, card_id: u32) -> Result<StoredImage, DownloadError> {
        let (image_id, resume) = {
            let mut state = self.lock();
            let image_id = *state.sources.get(&card_id).ok_or(DownloadError::Unknown)?;
            (image_id, state.partials.remove(&card_id))
        };
        let url = format!("{}{image_id}.jpg", self.image_base);
        let full = self.path(ImageKind::Full, card_id);
        let thumb = self.path(ImageKind::Thumb, card_id);
        let part = full.with_extension("jpg.part");
        let resume = Mutex::new(resume);
        let resume = &resume;

        let fetched = net::with_retries(|| {
            let current = lock(resume).clone();
            let (url, part) = (&url, &part);
            async move {
                net::fetch_to_file(
                    &self.http,
                    url,
                    part,
                    current.as_ref(),
                    |info| {
                        self.registry.started(card_id, info.clone());
                        *lock(resume) = Some(info.clone());
                    },
                    |_, _| {},
                )
                .await
            }
        })
        .await?;
        if fetched.resumed_from > 0 {
            log::info!(
                "image {card_id} resumed from byte {} of {}",
                fetched.resumed_from,
                fetched.total
            );
        }

        let finalized = {
            let part = part.clone();
            tokio::task::spawn_blocking(move || process::finalize(&part, &full, &thumb))
                .await
                .map_err(|err| ImageError::Io(std::io::Error::other(err)))?
        };
        if finalized.is_err() {
            let _ = std::fs::remove_file(&part);
            self.registry.forget(card_id);
        }
        Ok(finalized?)
    }

    async fn handle(&self, card_id: u32, result: Result<StoredImage, DownloadError>) {
        match result {
            Ok(stored) => {
                self.registry.completed(card_id, stored);
                let mut state = self.lock();
                state.stored.insert(card_id, stored);
                state.attempts.remove(&card_id);
                state.progress.ready += 1;
                state.progress.bytes_ready += stored.size;
                state.progress.recent.insert(0, card_id);
                state.progress.recent.truncate(RECENT_IMAGES);
                state.progress.offline = false;
                state.completions.push_back((Instant::now(), stored.size));
            }
            Err(DownloadError::Net(err)) if err.is_not_found() => self.give_up(card_id),
            Err(DownloadError::Unknown) => {}
            Err(DownloadError::Image(err)) => {
                log::warn!("image {card_id}: {err}");
                let attempts = {
                    let mut state = self.lock();
                    let attempts = state.attempts.entry(card_id).or_default();
                    *attempts += 1;
                    *attempts
                };
                if attempts < MAX_INVALID_ATTEMPTS {
                    self.queue.push(card_id, Priority::Background);
                } else {
                    self.give_up(card_id);
                }
            }
            Err(DownloadError::Net(err)) => {
                log::warn!("image {card_id}: {err}; pausing");
                self.lock().progress.offline = true;
                self.changed();
                self.queue.push(card_id, Priority::Background);
                tokio::select! {
                    () = self.cancel.cancelled() => {}
                    () = tokio::time::sleep(OFFLINE_PAUSE) => {}
                }
            }
        }
        self.update_eta();
        self.changed();
    }

    fn give_up(&self, card_id: u32) {
        let mut state = self.lock();
        let version = state.db_version.clone();
        self.registry.unavailable(card_id, &version);
        state.unavailable.insert(card_id, version);
        state.progress.unavailable += 1;
    }

    fn update_eta(&self) {
        let mut state = self.lock();
        let now = Instant::now();
        while state
            .completions
            .front()
            .is_some_and(|(at, _)| now.duration_since(*at) > SPEED_WINDOW)
        {
            state.completions.pop_front();
        }
        let window = state
            .completions
            .front()
            .map_or(Duration::ZERO, |(first, _)| now.duration_since(*first))
            .max(Duration::from_secs(1));
        let window_ms = u64::try_from(window.as_millis()).unwrap_or(u64::MAX);
        let count = u64::try_from(state.completions.len()).unwrap_or(u64::MAX);
        let bytes: u64 = state.completions.iter().map(|(_, size)| size).sum();
        let remaining = state
            .progress
            .total
            .saturating_sub(state.progress.ready + state.progress.unavailable);
        state.progress.bytes_per_second = bytes.saturating_mul(1000) / window_ms;
        state.progress.eta_seconds = (count > 0 && remaining > 0).then(|| {
            let seconds = (u64::from(remaining) * window_ms).div_ceil(count * 1000);
            u32::try_from(seconds).unwrap_or(u32::MAX)
        });
    }

    fn changed(&self) {
        (self.on_change)();
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        lock(&self.state)
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Debug, Default)]
struct ScanPlan {
    ready: Vec<u32>,
    adopt: Vec<u32>,
    missing: Vec<u32>,
    thumbs: Vec<u32>,
    unavailable: usize,
}

impl ScanPlan {
    fn total(&self) -> usize {
        self.ready.len() + self.adopt.len() + self.missing.len() + self.unavailable
    }
}

/// Quick startup check: a registered image is good when its file exists with the same size.
fn scan(
    paths: &DataPaths,
    stored: &HashMap<u32, StoredImage>,
    wanted: &[u32],
    unavailable: &HashSet<u32>,
) -> ScanPlan {
    let on_disk = list_images(&paths.full_images());
    let thumbs = list_images(&paths.thumbnails());
    let mut plan = ScanPlan::default();
    for &id in wanted {
        match (stored.get(&id), on_disk.get(&id)) {
            (Some(entry), Some(&size)) if entry.size == size => {
                plan.ready.push(id);
                if !thumbs.contains_key(&id) {
                    plan.thumbs.push(id);
                }
            }
            (_, Some(_)) => plan.adopt.push(id),
            (_, None) if unavailable.contains(&id) => plan.unavailable += 1,
            (_, None) => plan.missing.push(id),
        }
    }
    plan
}

fn list_images(dir: &Path) -> HashMap<u32, u64> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return HashMap::new();
    };
    entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name();
            let id = name.to_str()?.strip_suffix(".jpg")?.parse().ok()?;
            Some((id, entry.metadata().ok()?.len()))
        })
        .collect()
}

fn parallel_filter<T: Send>(items: Vec<T>, keep: impl Fn(&T) -> bool + Sync) -> Vec<T> {
    parallel_filter_map(items, |item| keep(&item).then_some(item))
}

fn parallel_filter_map<T: Send, U: Send>(
    items: Vec<T>,
    map: impl Fn(T) -> Option<U> + Sync,
) -> Vec<U> {
    let threads = std::thread::available_parallelism().map_or(4, std::num::NonZero::get);
    let chunk = items.len().div_ceil(threads).max(1);
    let mut items = items;
    let mut chunks = Vec::new();
    while !items.is_empty() {
        let rest = items.split_off(chunk.min(items.len()));
        chunks.push(std::mem::replace(&mut items, rest));
    }
    let map = &map;
    std::thread::scope(|scope| {
        let handles: Vec<_> = chunks
            .into_iter()
            .map(|chunk| scope.spawn(move || chunk.into_iter().filter_map(map).collect::<Vec<_>>()))
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use axum::{Router, extract::State, http::header, response::IntoResponse, routing::get};

    use super::*;
    use crate::catalog::Card;

    async fn image_server() -> (String, Arc<AtomicUsize>) {
        let requests = Arc::new(AtomicUsize::new(0));
        let app = Router::new()
            .route(
                "/{name}",
                get(|State(count): State<Arc<AtomicUsize>>| async move {
                    count.fetch_add(1, Ordering::SeqCst);
                    (
                        [(header::CONTENT_TYPE, "image/jpeg")],
                        process::sample_jpeg(300, 437),
                    )
                        .into_response()
                }),
            )
            .with_state(requests.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}/", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (base, requests)
    }

    fn service(root: &Path, base: &str) -> Arc<ImageService> {
        let paths = DataPaths::new(root);
        paths.create_dirs().unwrap();
        let http = Arc::new(Http::new("yugi-draft-tests", 1000).unwrap());
        ImageService::start(paths, http, base, || {}).unwrap()
    }

    async fn wait_until(service: &ImageService, ready: u32) -> ImageProgress {
        for _ in 0..250 {
            let progress = service.progress();
            if progress.ready == ready && !progress.checking {
                return progress;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("timed out: {:?}", service.progress());
    }

    fn catalog(ids: &[u32]) -> Catalog {
        let cards = ids
            .iter()
            .map(|&id| Card::sample(id, Some("2002-03-08")))
            .collect();
        Catalog::new("v1".into(), cards, HashMap::new())
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn downloads_missing_images_and_records_them() {
        let (base, requests) = image_server().await;
        let dir = tempfile::tempdir().unwrap();
        let images = service(dir.path(), &base);

        images.sync_with(&catalog(&[1, 2, 3])).await;
        let progress = wait_until(&images, 3).await;
        images.shutdown();

        assert_eq!((progress.total, progress.resumed_from), (3, 0));
        assert_eq!(requests.load(Ordering::SeqCst), 3);
        for id in [1, 2, 3] {
            assert!(images.path(ImageKind::Full, id).is_file());
            assert!(images.path(ImageKind::Thumb, id).is_file());
        }
        let (_, snapshot) = Registry::open(&DataPaths::new(dir.path()).images_db()).unwrap();
        assert_eq!(snapshot.images.len(), 3);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn adopts_files_left_on_disk_by_a_crash_without_downloading_them() {
        let (base, requests) = image_server().await;
        let dir = tempfile::tempdir().unwrap();
        let paths = DataPaths::new(dir.path());
        paths.create_dirs().unwrap();
        std::fs::write(
            paths.full_images().join("1.jpg"),
            process::sample_jpeg(300, 437),
        )
        .unwrap();
        std::fs::write(paths.full_images().join("2.jpg"), b"broken").unwrap();
        let images = service(dir.path(), &base);

        images.sync_with(&catalog(&[1, 2])).await;
        let progress = wait_until(&images, 2).await;
        images.shutdown();

        assert_eq!(progress.resumed_from, 1);
        assert_eq!(requests.load(Ordering::SeqCst), 1);
        assert!(images.path(ImageKind::Thumb, 1).is_file());
    }
}
