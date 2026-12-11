mod download;
mod limiter;

use std::{future::Future, time::Duration};

use reqwest::{
    StatusCode,
    header::{HeaderMap, RETRY_AFTER},
};

pub use download::{Fetched, ResumeInfo, fetch_to_file, write_body};
pub use limiter::RateLimiter;

/// `YGOPRODeck` blocks clients above 20 requests per second for an hour.
pub const YGOPRODECK_REQUESTS_PER_SECOND: u32 = 15;
const RATE_LIMIT_PAUSE: Duration = Duration::from_secs(60);
pub const QUICK_RETRY: &[Duration] = &[Duration::from_secs(2)];
pub const PATIENT_RETRY: &[Duration] = &[
    Duration::from_secs(1),
    Duration::from_secs(4),
    Duration::from_secs(15),
    Duration::from_secs(60),
];

#[derive(Debug, thiserror::Error)]
pub enum NetError {
    #[error("request failed: {0}")]
    Transport(#[from] reqwest::Error),
    #[error("server answered {0}")]
    Status(StatusCode),
    #[error("rate limited by the server")]
    RateLimited,
    #[error("download ended early: {received} of {expected} bytes")]
    Truncated { received: u64, expected: u64 },
    #[error("unexpected partial response")]
    BadRange,
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

impl NetError {
    #[must_use]
    pub fn is_transient(&self) -> bool {
        match self {
            Self::Transport(err) => !err.is_builder() && !err.is_redirect(),
            Self::Status(status) => {
                status.is_server_error() || *status == StatusCode::REQUEST_TIMEOUT
            }
            Self::RateLimited | Self::Truncated { .. } | Self::BadRange => true,
            Self::Io(_) => false,
        }
    }

    #[must_use]
    pub fn is_not_found(&self) -> bool {
        matches!(self, Self::Status(StatusCode::NOT_FOUND | StatusCode::GONE))
    }
}

#[derive(Debug)]
pub struct Http {
    client: reqwest::Client,
    limiter: RateLimiter,
}

impl Http {
    pub fn new(user_agent: &str, requests_per_second: u32) -> Result<Self, NetError> {
        #[expect(
            deprecated,
            reason = "same provider as tauri-plugin-updater; public card data needs no post-quantum key exchange"
        )]
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = reqwest::Client::builder()
            .user_agent(user_agent)
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(30))
            .build()?;
        Ok(Self {
            client,
            limiter: RateLimiter::per_second(requests_per_second),
        })
    }

    pub async fn get(&self, url: &str, headers: HeaderMap) -> Result<reqwest::Response, NetError> {
        self.limiter.acquire().await;
        let response = self.client.get(url).headers(headers).send().await?;
        if response.status() == StatusCode::TOO_MANY_REQUESTS {
            let pause = retry_after(response.headers()).unwrap_or(RATE_LIMIT_PAUSE);
            self.limiter.pause_for(pause).await;
            return Err(NetError::RateLimited);
        }
        Ok(response)
    }

    pub async fn get_bytes(&self, url: &str) -> Result<Vec<u8>, NetError> {
        let response = self.get(url, HeaderMap::new()).await?;
        if !response.status().is_success() {
            return Err(NetError::Status(response.status()));
        }
        Ok(response.bytes().await?.to_vec())
    }
}

fn retry_after(headers: &HeaderMap) -> Option<Duration> {
    let seconds = headers
        .get(RETRY_AFTER)?
        .to_str()
        .ok()?
        .trim()
        .parse()
        .ok()?;
    Some(Duration::from_secs(seconds))
}

pub async fn with_retries<T, F, Fut>(op: F) -> Result<T, NetError>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<T, NetError>>,
{
    retry_after_delays(PATIENT_RETRY, op).await
}

pub async fn retry_after_delays<T, F, Fut>(delays: &[Duration], mut op: F) -> Result<T, NetError>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<T, NetError>>,
{
    let mut delays = delays.iter();
    loop {
        match op().await {
            Err(err) if err.is_transient() => match delays.next() {
                Some(delay) => {
                    log::warn!("retrying in {}s after: {err}", delay.as_secs());
                    tokio::time::sleep(*delay).await;
                }
                None => return Err(err),
            },
            result => return result,
        }
    }
}
