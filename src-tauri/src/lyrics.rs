use lofty::{prelude::*, probe::Probe, tag::ItemKey};
use std::fs;
use std::path::{Path, PathBuf};

/// Find a sidecar `.lrc` file in the same directory as the audio track.
/// Performs a case-insensitive stem+extension match so both `.lrc` and `.LRC` work on Linux.
pub fn find_sidecar_lrc(track_path: &Path) -> Option<PathBuf> {
    let direct = track_path.with_extension("lrc");
    if direct.is_file() {
        return Some(direct);
    }

    let parent = track_path.parent()?;
    let stem = track_path.file_stem()?.to_string_lossy().to_lowercase();
    let entries = fs::read_dir(parent).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let is_lrc = p
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("lrc"))
            .unwrap_or(false);
        if !is_lrc {
            continue;
        }
        if let Some(candidate_stem) = p.file_stem() {
            if candidate_stem.to_string_lossy().to_lowercase() == stem {
                return Some(p);
            }
        }
    }
    None
}

/// Decode raw lyric bytes handling UTF-8 (with optional BOM), UTF-16 LE/BE, and lossy UTF-8 fallback.
pub fn decode_lyrics_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    String::from_utf8_lossy(bytes).into_owned()
}

/// Load lyrics for a track: prefer sidecar `.lrc`, fallback to embedded tag lyrics.
pub fn load_track_lyrics(track_path: &Path) -> Option<String> {
    if let Some(lrc_path) = find_sidecar_lrc(track_path) {
        if let Ok(bytes) = fs::read(&lrc_path) {
            let text = decode_lyrics_bytes(&bytes);
            if !text.trim().is_empty() {
                return Some(text);
            }
        }
    }

    if let Ok(tagged_file) = Probe::open(track_path).and_then(|p| p.read()) {
        if let Some(tag) = tagged_file
            .primary_tag()
            .or_else(|| tagged_file.first_tag())
        {
            if let Some(text) = tag.get_string(&ItemKey::Lyrics) {
                if !text.trim().is_empty() {
                    return Some(text.to_string());
                }
            }
        }
        for tag in tagged_file.tags() {
            if let Some(text) = tag.get_string(&ItemKey::Lyrics) {
                if !text.trim().is_empty() {
                    return Some(text.to_string());
                }
            }
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf8_with_bom() {
        let raw = [0xEF, 0xBB, 0xBF, b'[', b'0', b'0', b':', b'0', b'1', b']', b'H', b'i'];
        assert_eq!(decode_lyrics_bytes(&raw), "[00:01]Hi");
    }

    #[test]
    fn decodes_utf16_le() {
        let mut raw = vec![0xFF, 0xFE];
        for ch in "[00:01]金丝楠".encode_utf16() {
            raw.extend_from_slice(&ch.to_le_bytes());
        }
        assert_eq!(decode_lyrics_bytes(&raw), "[00:01]金丝楠");
    }

    #[test]
    fn decodes_utf16_be() {
        let mut raw = vec![0xFE, 0xFF];
        for ch in "[00:02]木韵".encode_utf16() {
            raw.extend_from_slice(&ch.to_be_bytes());
        }
        assert_eq!(decode_lyrics_bytes(&raw), "[00:02]木韵");
    }
}
