use std::path::Path;

use futures_util::StreamExt;
use reqwest::{
    StatusCode,
    header::{self, HeaderMap, HeaderValue},
};
use tokio::{fs, io::AsyncWriteExt};

use super::{Http, NetError};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ResumeInfo {
    pub last_modified: Option<String>,
    pub total: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fetched {
    pub total: u64,
    pub resumed_from: u64,
}

/// Downloads `url` into `part`. When `resume` holds the `Last-Modified` of an earlier attempt, it
/// asks only for the missing bytes, sending it as `If-Range`: if the file changed on the server in
/// the meantime, the server answers with the whole file and the download restarts from zero.
/// `on_start` receives what a later call needs to resume, before any byte is written.
pub async fn fetch_to_file(
    http: &Http,
    url: &str,
    part: &Path,
    resume: Option<&ResumeInfo>,
    on_start: impl FnOnce(&ResumeInfo),
    mut on_progress: impl FnMut(u64, Option<u64>),
) -> Result<Fetched, NetError> {
    let existing = match fs::metadata(part).await {
        Ok(meta) => meta.len(),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => 0,
        Err(err) => return Err(err.into()),
    };
    let validator = resume
        .and_then(|r| r.last_modified.as_deref())
        .filter(|_| existing > 0)
        .and_then(|lm| HeaderValue::from_str(lm).ok());

    if let (Some(info), true) = (resume, validator.is_some())
        && info.total == Some(existing)
    {
        return Ok(Fetched {
            total: existing,
            resumed_from: existing,
        });
    }

    let mut headers = HeaderMap::new();
    if let Some(validator) = &validator {
        headers.insert(header::RANGE, range_from(existing));
        headers.insert(header::IF_RANGE, validator.clone());
    }
    let response = http.get(url, headers).await?;
    let last_modified = response
        .headers()
        .get(header::LAST_MODIFIED)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);

    let (offset, total) = match response.status() {
        StatusCode::PARTIAL_CONTENT if validator.is_some() => {
            let (start, total) = content_range(response.headers()).ok_or(NetError::BadRange)?;
            if start != existing {
                return Err(NetError::BadRange);
            }
            (existing, Some(total))
        }
        StatusCode::OK => (0, response.content_length()),
        StatusCode::RANGE_NOT_SATISFIABLE => {
            fs::remove_file(part).await?;
            return Err(NetError::BadRange);
        }
        status => return Err(NetError::Status(status)),
    };

    on_start(&ResumeInfo {
        last_modified,
        total,
    });
    let received = write_body(response, part, offset, total, &mut on_progress).await?;
    Ok(Fetched {
        total: received,
        resumed_from: offset,
    })
}

pub async fn write_body(
    response: reqwest::Response,
    path: &Path,
    offset: u64,
    total: Option<u64>,
    on_progress: &mut impl FnMut(u64, Option<u64>),
) -> Result<u64, NetError> {
    let mut file = if offset > 0 {
        fs::OpenOptions::new().append(true).open(path).await?
    } else {
        fs::File::create(path).await?
    };
    let mut received = offset;
    let mut body = response.bytes_stream();
    while let Some(chunk) = body.next().await {
        let chunk = chunk?;
        file.write_all(&chunk).await?;
        received += chunk.len() as u64;
        on_progress(received, total);
    }
    file.flush().await?;
    file.sync_all().await?;
    match total {
        Some(expected) if received != expected => Err(NetError::Truncated { received, expected }),
        _ => Ok(received),
    }
}

fn range_from(offset: u64) -> HeaderValue {
    HeaderValue::from_str(&format!("bytes={offset}-")).expect("digits are a valid header value")
}

fn content_range(headers: &HeaderMap) -> Option<(u64, u64)> {
    let value = headers.get(header::CONTENT_RANGE)?.to_str().ok()?;
    let (range, total) = value.strip_prefix("bytes ")?.split_once('/')?;
    let (start, _) = range.split_once('-')?;
    Some((start.parse().ok()?, total.parse().ok()?))
}

#[cfg(test)]
pub(crate) mod test_server {
    use std::sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    };

    use axum::{
        Router,
        body::{Body, Bytes},
        extract::State,
        http::{HeaderMap, StatusCode, header},
        response::Response,
        routing::get,
    };
    use futures_util::StreamExt;

    #[derive(Debug, Default)]
    pub struct Served {
        pub body: Mutex<Vec<u8>>,
        pub last_modified: Mutex<String>,
        pub cut_next_after: Mutex<Option<usize>>,
        pub requests: AtomicUsize,
        pub last_range: Mutex<Option<String>>,
    }

    impl Served {
        pub fn requests(&self) -> usize {
            self.requests.load(Ordering::SeqCst)
        }
    }

    pub async fn start(body: Vec<u8>) -> (String, Arc<Served>) {
        let served = Arc::new(Served {
            body: Mutex::new(body),
            last_modified: Mutex::new("Wed, 01 Jan 2025 00:00:00 GMT".into()),
            ..Served::default()
        });
        let app = Router::new()
            .route("/file", get(handler))
            .with_state(served.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/file", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (url, served)
    }

    async fn handler(State(served): State<Arc<Served>>, headers: HeaderMap) -> Response {
        served.requests.fetch_add(1, Ordering::SeqCst);
        let body = served.body.lock().unwrap().clone();
        let last_modified = served.last_modified.lock().unwrap().clone();
        let range = headers
            .get(header::RANGE)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        *served.last_range.lock().unwrap() = range.clone();
        let same_file = headers
            .get(header::IF_RANGE)
            .is_none_or(|v| v.to_str().ok() == Some(last_modified.as_str()));
        let start = range
            .and_then(|r| {
                r.strip_prefix("bytes=")?
                    .strip_suffix('-')?
                    .parse::<usize>()
                    .ok()
            })
            .filter(|_| same_file);

        let total = body.len();
        let offset = start.unwrap_or(0);
        let rest = body[offset..].to_vec();
        let length = rest.len();
        let payload = match served.cut_next_after.lock().unwrap().take() {
            Some(cut) => {
                let first = Bytes::from(rest[..cut].to_vec());
                Body::from_stream(futures_util::stream::iter([Ok(first), Err(())]).then(
                    |chunk| async move {
                        if chunk.is_err() {
                            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                        }
                        chunk.map_err(|()| std::io::Error::other("connection dropped"))
                    },
                ))
            }
            None => Body::from(rest),
        };
        let mut response = Response::builder()
            .header(header::CONTENT_LENGTH, length)
            .header(header::LAST_MODIFIED, last_modified)
            .header(header::ACCEPT_RANGES, "bytes");
        response = match start {
            Some(start) => response.status(StatusCode::PARTIAL_CONTENT).header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{}/{total}", total - 1),
            ),
            None => response.status(StatusCode::OK),
        };
        response.body(payload).unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::{test_server::start, *};

    fn body(len: usize) -> Vec<u8> {
        (0..len).map(|i| u8::try_from(i % 251).unwrap()).collect()
    }

    fn http() -> Http {
        Http::new("yugi-draft-tests", 1000).unwrap()
    }

    #[tokio::test]
    async fn downloads_a_whole_file() {
        let (url, served) = start(body(5000)).await;
        let dir = tempfile::tempdir().unwrap();
        let part = dir.path().join("f.part");
        let mut started = None;

        let fetched = fetch_to_file(
            &http(),
            &url,
            &part,
            None,
            |info| started = Some(info.clone()),
            |_, _| {},
        )
        .await
        .unwrap();

        assert_eq!(
            fetched,
            Fetched {
                total: 5000,
                resumed_from: 0
            }
        );
        assert_eq!(std::fs::read(&part).unwrap(), body(5000));
        let started = started.unwrap();
        assert_eq!(started.total, Some(5000));
        assert!(started.last_modified.is_some());
        assert_eq!(served.requests(), 1);
    }

    #[tokio::test]
    async fn resumes_from_the_byte_where_it_stopped() {
        let (url, served) = start(body(5000)).await;
        let dir = tempfile::tempdir().unwrap();
        let part = dir.path().join("f.part");
        *served.cut_next_after.lock().unwrap() = Some(1200);
        let mut resume = None;

        let err = fetch_to_file(
            &http(),
            &url,
            &part,
            None,
            |i| resume = Some(i.clone()),
            |_, _| {},
        )
        .await
        .unwrap_err();
        assert!(err.is_transient(), "{err}");
        assert_eq!(std::fs::metadata(&part).unwrap().len(), 1200);

        let fetched = fetch_to_file(&http(), &url, &part, resume.as_ref(), |_| {}, |_, _| {})
            .await
            .unwrap();

        assert_eq!(
            fetched,
            Fetched {
                total: 5000,
                resumed_from: 1200
            }
        );
        assert_eq!(
            served.last_range.lock().unwrap().as_deref(),
            Some("bytes=1200-")
        );
        assert_eq!(std::fs::read(&part).unwrap(), body(5000));
    }

    #[tokio::test]
    async fn restarts_when_the_file_changed_on_the_server() {
        let (url, served) = start(body(5000)).await;
        let dir = tempfile::tempdir().unwrap();
        let part = dir.path().join("f.part");
        std::fs::write(&part, &body(5000)[..1200]).unwrap();
        let stale = ResumeInfo {
            last_modified: Some("Mon, 01 Jan 2024 00:00:00 GMT".into()),
            total: Some(5000),
        };
        let new_body: Vec<u8> = body(3000).into_iter().rev().collect();
        served.body.lock().unwrap().clone_from(&new_body);

        let fetched = fetch_to_file(&http(), &url, &part, Some(&stale), |_| {}, |_, _| {})
            .await
            .unwrap();

        assert_eq!(
            fetched,
            Fetched {
                total: 3000,
                resumed_from: 0
            }
        );
        assert_eq!(std::fs::read(&part).unwrap(), new_body);
    }

    #[tokio::test]
    async fn skips_the_request_when_the_part_is_already_complete() {
        let (url, served) = start(body(5000)).await;
        let dir = tempfile::tempdir().unwrap();
        let part = dir.path().join("f.part");
        std::fs::write(&part, body(5000)).unwrap();
        let info = ResumeInfo {
            last_modified: Some("Wed, 01 Jan 2025 00:00:00 GMT".into()),
            total: Some(5000),
        };

        let fetched = fetch_to_file(&http(), &url, &part, Some(&info), |_| {}, |_, _| {})
            .await
            .unwrap();

        assert_eq!(fetched.total, 5000);
        assert_eq!(served.requests(), 0);
    }
}
