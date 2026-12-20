use crate::models::{CacheStats, ScanResult, Track};
use lofty::{
    picture::{Picture, PictureType},
    prelude::*,
    probe::Probe,
    tag::ItemKey,
};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use walkdir::WalkDir;

const SUPPORTED_EXTENSIONS: &[&str] = &["mp3", "wav", "flac", "m4a", "aac", "ogg", "opus"];
const FOLDER_COVER_CANDIDATES: &[&str] = &[
    "cover.jpg",
    "cover.jpeg",
    "cover.png",
    "cover.webp",
    "folder.jpg",
    "folder.jpeg",
    "folder.png",
    "front.jpg",
    "front.png",
];

static COVER_TMP_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Default)]
struct DirAssets {
    folder_cover: Option<String>,
    lrc_stems: HashSet<String>,
}

fn hash_hex(bytes: &[u8], hex_len: usize) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(hex_len);
    for byte in digest {
        if out.len() >= hex_len {
            break;
        }
        out.push_str(&format!("{:02x}", byte));
    }
    out.truncate(hex_len);
    out
}

fn mime_to_ext(mime: Option<&str>) -> &'static str {
    match mime.unwrap_or("").to_lowercase().as_str() {
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/bmp" => "bmp",
        _ => "jpg",
    }
}

fn select_best_picture(pictures: &[Picture]) -> Option<&Picture> {
    pictures
        .iter()
        .find(|p| p.pic_type() == PictureType::CoverFront)
        .or_else(|| pictures.first())
}

/// Write cover image bytes to disk atomically (temp file + rename) to avoid corrupt partial files.
fn cache_cover_bytes(cover_cache_dir: &Path, data: &[u8], mime: Option<&str>) -> Option<String> {
    if data.is_empty() {
        return None;
    }
    let hash = hash_hex(data, 24);
    let ext = mime_to_ext(mime);
    let target = cover_cache_dir.join(format!("{}.{}", hash, ext));
    if !target.exists() {
        let seq = COVER_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let tmp_path = cover_cache_dir.join(format!(
            ".{}.{}.tmp.{}.{}",
            hash,
            ext,
            std::process::id(),
            seq
        ));
        if fs::write(&tmp_path, data).is_err() {
            let _ = fs::remove_file(&tmp_path);
            return None;
        }
        if fs::rename(&tmp_path, &target).is_err() {
            let _ = fs::remove_file(&tmp_path);
            if !target.exists() {
                return None;
            }
        }
    }
    Some(target.to_string_lossy().into_owned())
}

/// Read each directory AT MOST ONCE to collect both its best folder cover and all `.lrc` stems.
fn get_dir_assets<'a>(
    dir: &Path,
    cache: &'a mut HashMap<PathBuf, DirAssets>,
) -> &'a DirAssets {
    if !cache.contains_key(dir) {
        let mut assets = DirAssets::default();
        if let Ok(entries) = fs::read_dir(dir) {
            let mut cover_candidates: Vec<(usize, PathBuf)> = Vec::new();
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_file() {
                    continue;
                }
                if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                    if ext.eq_ignore_ascii_case("lrc") {
                        if let Some(stem) = p.file_stem() {
                            assets.lrc_stems.insert(stem.to_string_lossy().to_lowercase());
                        }
                        continue;
                    }
                }
                if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    let lower = name.to_lowercase();
                    if let Some(priority) =
                        FOLDER_COVER_CANDIDATES.iter().position(|c| *c == lower)
                    {
                        cover_candidates.push((priority, p));
                    }
                }
            }
            cover_candidates.sort_by_key(|(prio, _)| *prio);
            if let Some((_, best)) = cover_candidates.into_iter().next() {
                assets.folder_cover = Some(best.to_string_lossy().into_owned());
            }
        }
        cache.insert(dir.to_path_buf(), assets);
    }
    cache.get(dir).expect("dir assets just inserted")
}

fn is_supported_audio(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_lowercase();
    if SUPPORTED_EXTENSIONS.contains(&ext.as_str()) {
        Some(ext)
    } else {
        None
    }
}

fn is_hidden(entry: &walkdir::DirEntry) -> bool {
    if entry.depth() == 0 {
        return false;
    }
    entry
        .file_name()
        .to_str()
        .map(|s| s.starts_with('.'))
        .unwrap_or(false)
}

/// Recursively scan multiple directories for supported audio files,
/// caching embedded cover images on disk to avoid massive Base64 IPC payloads.
pub fn scan_directories(
    dir_paths: &[String],
    cover_cache_dir: &Path,
) -> Result<ScanResult, String> {
    fs::create_dir_all(cover_cache_dir).map_err(|e| format!("无法创建封面缓存目录: {}", e))?;

    let mut tracks = Vec::new();
    let mut scanned_dirs = Vec::new();
    let mut missing_dirs = Vec::new();
    let mut seen_paths: HashSet<String> = HashSet::new();
    let mut dir_assets_cache: HashMap<PathBuf, DirAssets> = HashMap::new();

    for raw_dir in dir_paths {
        let dir_path = Path::new(raw_dir);
        if !dir_path.exists() || !dir_path.is_dir() {
            missing_dirs.push(raw_dir.clone());
            continue;
        }
        scanned_dirs.push(raw_dir.clone());

        let walker = WalkDir::new(dir_path)
            .follow_links(true)
            .into_iter()
            .filter_entry(|e| !is_hidden(e));

        for entry in walker.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(ext) = is_supported_audio(path) else {
                continue;
            };

            let canonical_key = fs::canonicalize(path)
                .unwrap_or_else(|_| path.to_path_buf())
                .to_string_lossy()
                .into_owned();
            if !seen_paths.insert(canonical_key.clone()) {
                continue;
            }

            let mut title = path
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "未知曲目".to_string());
            let mut artist = String::from("未知歌手");
            let mut album = String::from("未知专辑");
            let mut duration = 0u64;
            let mut cover_path: Option<String> = None;
            let mut has_embedded_lyrics = false;
            let mut sample_rate: Option<u32> = None;
            let mut bit_depth: Option<u8> = None;
            let mut bitrate: Option<u32> = None;
            let mut channels: Option<u8> = None;
            let file_size = fs::metadata(path).ok().map(|m| m.len());

            if let Ok(tagged_file) = Probe::open(path).and_then(|p| p.read()) {
                let props = tagged_file.properties();
                duration = props.duration().as_secs();
                sample_rate = props.sample_rate();
                bit_depth = props.bit_depth();
                bitrate = props.audio_bitrate().or_else(|| props.overall_bitrate());
                channels = props.channels();

                if let Some(tag) = tagged_file
                    .primary_tag()
                    .or_else(|| tagged_file.first_tag())
                {
                    if let Some(t) = tag.title() {
                        let trimmed = t.trim();
                        if !trimmed.is_empty() {
                            title = trimmed.to_string();
                        }
                    }
                    if let Some(a) = tag.artist() {
                        let trimmed = a.trim();
                        if !trimmed.is_empty() {
                            artist = trimmed.to_string();
                        }
                    }
                    if let Some(al) = tag.album() {
                        let trimmed = al.trim();
                        if !trimmed.is_empty() {
                            album = trimmed.to_string();
                        }
                    }
                    if let Some(picture) = select_best_picture(tag.pictures()) {
                        let mime = picture.mime_type().map(|m| m.to_string());
                        cover_path =
                            cache_cover_bytes(cover_cache_dir, picture.data(), mime.as_deref());
                    }
                }

                has_embedded_lyrics = tagged_file.tags().iter().any(|tag| {
                    tag.get_string(&ItemKey::Lyrics)
                        .map(|s| !s.trim().is_empty())
                        .unwrap_or(false)
                });
            }

            let mut has_sidecar_lrc = false;
            if let Some(parent) = path.parent() {
                let dir_assets = get_dir_assets(parent, &mut dir_assets_cache);
                if cover_path.is_none() {
                    cover_path = dir_assets.folder_cover.clone();
                }
                if !has_embedded_lyrics {
                    if let Some(stem) = path.file_stem() {
                        let lower_stem = stem.to_string_lossy().to_lowercase();
                        has_sidecar_lrc = dir_assets.lrc_stems.contains(&lower_stem);
                    }
                }
            }

            let has_lyrics = has_embedded_lyrics || has_sidecar_lrc;
            let path_str = path.to_string_lossy().into_owned();
            let id = hash_hex(canonical_key.as_bytes(), 16);

            tracks.push(Track {
                id,
                name: title,
                path: path_str,
                artist,
                album,
                duration,
                cover_path,
                has_lyrics,
                format: ext.to_uppercase(),
                sample_rate,
                bit_depth,
                bitrate,
                channels,
                file_size,
            });
        }
    }

    tracks.sort_by(|a, b| {
        a.artist
            .to_lowercase()
            .cmp(&b.artist.to_lowercase())
            .then_with(|| a.album.to_lowercase().cmp(&b.album.to_lowercase()))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(ScanResult {
        tracks,
        scanned_dirs,
        missing_dirs,
    })
}

pub fn get_cache_stats(cover_cache_dir: &Path) -> CacheStats {
    let mut file_count = 0usize;
    let mut total_bytes = 0u64;
    if let Ok(entries) = fs::read_dir(cover_cache_dir) {
        for entry in entries.flatten() {
            if entry
                .file_name()
                .to_str()
                .map(|n| n.starts_with('.'))
                .unwrap_or(false)
            {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    file_count += 1;
                    total_bytes += meta.len();
                }
            }
        }
    }
    CacheStats {
        file_count,
        total_bytes,
    }
}

pub fn clear_cache_dir(cover_cache_dir: &Path) -> Result<usize, String> {
    if !cover_cache_dir.exists() {
        return Ok(0);
    }
    let mut removed = 0usize;
    let entries = fs::read_dir(cover_cache_dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() && fs::remove_file(&p).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use lofty::picture::MimeType;

    #[test]
    fn hash_hex_is_deterministic_and_exact_length() {
        let a = hash_hex(b"golden-nanmu", 16);
        let b = hash_hex(b"golden-nanmu", 16);
        assert_eq!(a, b);
        assert_eq!(a.len(), 16);
    }

    #[test]
    fn maps_cover_mime_types() {
        assert_eq!(mime_to_ext(Some("image/png")), "png");
        assert_eq!(mime_to_ext(Some("image/webp")), "webp");
        assert_eq!(mime_to_ext(Some("image/jpeg")), "jpg");
        assert_eq!(mime_to_ext(None), "jpg");
    }

    #[test]
    fn prefers_cover_front_picture_over_other_types() {
        let back = Picture::new_unchecked(
            PictureType::CoverBack,
            Some(MimeType::Jpeg),
            None,
            b"back-img".to_vec(),
        );
        let front = Picture::new_unchecked(
            PictureType::CoverFront,
            Some(MimeType::Png),
            None,
            b"front-img".to_vec(),
        );
        let pics = vec![back.clone(), front];
        let best = select_best_picture(&pics).unwrap();
        assert_eq!(best.pic_type(), PictureType::CoverFront);
        assert_eq!(best.data(), b"front-img");

        // Fallback to first picture when CoverFront is absent
        let fallback_only = vec![back];
        let best_fallback = select_best_picture(&fallback_only).unwrap();
        assert_eq!(best_fallback.pic_type(), PictureType::CoverBack);
    }

    #[test]
    fn writes_cover_cache_atomically_without_leaving_temp_files() {
        let temp = std::env::temp_dir().join(format!(
            "nanmu_atomic_cover_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&temp);
        fs::create_dir_all(&temp).unwrap();

        let first = cache_cover_bytes(&temp, b"fake-png-data", Some("image/png")).unwrap();
        let second = cache_cover_bytes(&temp, b"fake-png-data", Some("image/png")).unwrap();
        assert_eq!(first, second);
        assert_eq!(fs::read(&first).unwrap(), b"fake-png-data");

        let entries: Vec<String> = fs::read_dir(&temp)
            .unwrap()
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        assert_eq!(entries.len(), 1);
        assert!(!entries[0].contains(".tmp."));

        let _ = fs::remove_dir_all(&temp);
    }

    #[test]
    fn scans_nested_directories_caches_lrc_case_insensitively_and_deduplicates() {
        let temp = std::env::temp_dir().join(format!("nanmu_scan_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp);
        let nested = temp.join("ArtistA").join("Album1");
        let cache_dir = temp.join("cache");
        fs::create_dir_all(&nested).unwrap();

        let song = nested.join("01 - Mountain Stream.flac");
        let lrc = nested.join("01 - mountain stream.LRC");
        let song_no_lrc = nested.join("02 - Silent Wind.mp3");
        let cover = nested.join("cover.jpg");
        fs::write(&song, b"not-a-real-flac").unwrap();
        fs::write(&lrc, b"[00:01.00]Mountain stream").unwrap();
        fs::write(&song_no_lrc, b"not-a-real-mp3").unwrap();
        fs::write(&cover, b"fake-jpg").unwrap();

        let dirs = vec![
            temp.to_string_lossy().into_owned(),
            nested.to_string_lossy().into_owned(),
        ];
        let result = scan_directories(&dirs, &cache_dir).unwrap();
        assert_eq!(result.tracks.len(), 2);

        let track1 = result
            .tracks
            .iter()
            .find(|t| t.name == "01 - Mountain Stream")
            .unwrap();
        let track2 = result
            .tracks
            .iter()
            .find(|t| t.name == "02 - Silent Wind")
            .unwrap();

        assert_eq!(track1.format, "FLAC");
        assert_eq!(track1.file_size, Some(15));
        assert!(track1.has_lyrics);
        assert!(track1.cover_path.is_some());

        assert_eq!(track2.format, "MP3");
        assert!(!track2.has_lyrics);
        assert!(track2.cover_path.is_some());

        let _ = fs::remove_dir_all(&temp);
    }
}
