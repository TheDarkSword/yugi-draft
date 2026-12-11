use std::{
    fs,
    io::{BufReader, Read},
    path::Path,
};

use image::{DynamicImage, ImageFormat, codecs::jpeg::JpegEncoder};
use sha2::{Digest, Sha256};

use super::registry::StoredImage;

pub const THUMB_WIDTH: u32 = 268;
pub const THUMB_HEIGHT: u32 = 391;
const THUMB_QUALITY: u8 = 85;
const MIN_SIDE: u32 = 64;

#[derive(Debug, thiserror::Error)]
pub enum ImageError {
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error("not a complete JPEG")]
    NotJpeg,
    #[error(transparent)]
    Decode(#[from] image::ImageError),
}

/// Verifies a downloaded `.part` file and writes its thumbnail; only then renames it to `full`,
/// so a file with the final name is always a verified image.
pub fn finalize(part: &Path, full: &Path, thumb: &Path) -> Result<StoredImage, ImageError> {
    let bytes = fs::read(part)?;
    let stored = verify_and_thumbnail(&bytes, thumb)?;
    fs::rename(part, full)?;
    Ok(stored)
}

/// For a file found on disk but missing from the registry, e.g. after a crash.
pub fn adopt(full: &Path, thumb: &Path) -> Result<StoredImage, ImageError> {
    let bytes = fs::read(full)?;
    verify_and_thumbnail(&bytes, thumb)
}

pub fn rebuild_thumbnail(full: &Path, thumb: &Path) -> Result<(), ImageError> {
    let image = image::load_from_memory_with_format(&fs::read(full)?, ImageFormat::Jpeg)?;
    write_thumbnail(&image, thumb)
}

pub fn hash_file(path: &Path) -> std::io::Result<StoredImage> {
    let mut reader = BufReader::with_capacity(64 * 1024, fs::File::open(path)?);
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 64 * 1024];
    let mut size = 0;
    loop {
        let read = reader.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        size += read as u64;
    }
    Ok(StoredImage {
        size,
        sha256: hasher.finalize().into(),
    })
}

fn verify_and_thumbnail(bytes: &[u8], thumb: &Path) -> Result<StoredImage, ImageError> {
    if !is_complete_jpeg(bytes) {
        return Err(ImageError::NotJpeg);
    }
    let image = image::load_from_memory_with_format(bytes, ImageFormat::Jpeg)?;
    if image.width() < MIN_SIDE || image.height() < MIN_SIDE {
        return Err(ImageError::NotJpeg);
    }
    write_thumbnail(&image, thumb)?;
    Ok(StoredImage {
        size: bytes.len() as u64,
        sha256: Sha256::digest(bytes).into(),
    })
}

fn write_thumbnail(image: &DynamicImage, thumb: &Path) -> Result<(), ImageError> {
    let small = image.thumbnail(THUMB_WIDTH, THUMB_HEIGHT).to_rgb8();
    let mut encoded = Vec::with_capacity(32 * 1024);
    JpegEncoder::new_with_quality(&mut encoded, THUMB_QUALITY).encode_image(&small)?;
    let part = thumb.with_extension("jpg.part");
    fs::write(&part, &encoded)?;
    fs::rename(&part, thumb)?;
    Ok(())
}

/// Decoders can accept a truncated file; the end-of-image marker proves the file is complete.
fn is_complete_jpeg(bytes: &[u8]) -> bool {
    let tail = &bytes[bytes.len().saturating_sub(32)..];
    bytes.starts_with(&[0xFF, 0xD8]) && tail.windows(2).any(|w| w == [0xFF, 0xD9])
}

#[cfg(test)]
pub(crate) fn sample_jpeg(width: u32, height: u32) -> Vec<u8> {
    let image = image::RgbImage::from_fn(width, height, |x, y| {
        image::Rgb([
            u8::try_from(x % 256).unwrap(),
            u8::try_from(y % 256).unwrap(),
            90,
        ])
    });
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, 90)
        .encode_image(&image)
        .unwrap();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finalizes_a_valid_jpeg_with_its_thumbnail() {
        let dir = tempfile::tempdir().unwrap();
        let (part, full, thumb) = (
            dir.path().join("1.jpg.part"),
            dir.path().join("1.jpg"),
            dir.path().join("t1.jpg"),
        );
        let bytes = sample_jpeg(813, 1185);
        fs::write(&part, &bytes).unwrap();

        let stored = finalize(&part, &full, &thumb).unwrap();

        assert!(!part.exists());
        assert_eq!(fs::read(&full).unwrap(), bytes);
        assert_eq!(stored, hash_file(&full).unwrap());
        let thumbnail = image::open(&thumb).unwrap();
        assert!(thumbnail.width() <= THUMB_WIDTH && thumbnail.height() <= THUMB_HEIGHT);
        assert!(thumbnail.width() >= THUMB_WIDTH - 2);
    }

    #[test]
    fn rejects_truncated_or_foreign_files() {
        let dir = tempfile::tempdir().unwrap();
        let (part, full, thumb) = (
            dir.path().join("1.jpg.part"),
            dir.path().join("1.jpg"),
            dir.path().join("t1.jpg"),
        );
        let bytes = sample_jpeg(400, 580);

        fs::write(&part, &bytes[..bytes.len() / 2]).unwrap();
        assert!(matches!(
            finalize(&part, &full, &thumb),
            Err(ImageError::NotJpeg)
        ));
        fs::write(&part, b"<html>error page</html>").unwrap();
        assert!(matches!(
            finalize(&part, &full, &thumb),
            Err(ImageError::NotJpeg)
        ));
        assert!(!full.exists());
    }
}
