use tauri::http::{Response, StatusCode, header};

use super::{ImageKind, ImageService};

/// Serves `card://localhost/<thumb|full>/<id>` from disk. A missing image is answered with 404
/// and moved to the front of the download queue, since the interface is showing it.
pub async fn respond(images: Option<&ImageService>, path: &str) -> Response<Vec<u8>> {
    let Some((kind, card_id)) = parse(path) else {
        return empty(StatusCode::BAD_REQUEST);
    };
    let Some(images) = images else {
        return empty(StatusCode::SERVICE_UNAVAILABLE);
    };
    let Ok(bytes) = tokio::fs::read(images.path(kind, card_id)).await else {
        images.request(card_id);
        return empty(StatusCode::NOT_FOUND);
    };
    Response::builder()
        .header(header::CONTENT_TYPE, "image/jpeg")
        .header(header::CACHE_CONTROL, "max-age=31536000, immutable")
        .body(bytes)
        .unwrap_or_else(|_| empty(StatusCode::INTERNAL_SERVER_ERROR))
}

fn parse(path: &str) -> Option<(ImageKind, u32)> {
    let path = path
        .trim_start_matches('/')
        .replace("%2F", "/")
        .replace("%2f", "/");
    let (kind, id) = path.split_once('/')?;
    let kind = match kind {
        "thumb" => ImageKind::Thumb,
        "full" => ImageKind::Full,
        _ => return None,
    };
    Some((kind, id.strip_suffix(".jpg").unwrap_or(id).parse().ok()?))
}

fn empty(status: StatusCode) -> Response<Vec<u8>> {
    let mut response = Response::new(Vec::new());
    *response.status_mut() = status;
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_plain_and_encoded_paths() {
        assert_eq!(
            parse("/thumb/89631139"),
            Some((ImageKind::Thumb, 89_631_139))
        );
        assert_eq!(
            parse("/full%2F46986414"),
            Some((ImageKind::Full, 46_986_414))
        );
        assert_eq!(parse("/thumb/12.jpg"), Some((ImageKind::Thumb, 12)));
        assert_eq!(parse("/other/1"), None);
        assert_eq!(parse("/thumb/abc"), None);
    }
}
