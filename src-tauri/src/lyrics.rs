use encoding_rs::GB18030;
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

/// Decode raw lyric bytes handling UTF-8 (with optional BOM), UTF-16 LE/BE,
/// strict UTF-8, GBK/GB18030 fallback, and lossy UTF-8 fallback.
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
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_string();
    }

    // Fallback to GB18030 (strict superset of GBK and GB2312) for legacy CJK .lrc files
    let (gb_decoded, _, gb_had_errors) = GB18030.decode(bytes);
    if !gb_had_errors {
        return gb_decoded.into_owned();
    }

    let utf8_lossy = String::from_utf8_lossy(bytes);
    let gb_repl = gb_decoded.chars().filter(|&c| c == '\u{FFFD}').count();
    let utf8_repl = utf8_lossy.chars().filter(|&c| c == '\u{FFFD}').count();
    if gb_repl <= utf8_repl {
        gb_decoded.into_owned()
    } else {
        utf8_lossy.into_owned()
    }
}

/// Load lyrics for a track: prefer sidecar `.lrc`, fallback to embedded tag lyrics.
pub fn load_track_lyrics(track_path: &Path) -> Option<String> {
    if let Some(lrc_path) = find_sidecar_lrc(track_path) {
        // Prevent a symlinked .lrc inside a music folder from reading arbitrary files outside
        let safe_sidecar = match (
            track_path.parent().and_then(|p| fs::canonicalize(p).ok()),
            fs::canonicalize(&lrc_path).ok(),
        ) {
            (Some(track_dir), Some(canon_lrc)) => canon_lrc.starts_with(&track_dir),
            _ => false,
        };
        if safe_sidecar {
            if let Ok(bytes) = fs::read(&lrc_path) {
                let text = decode_lyrics_bytes(&bytes);
                if !text.trim().is_empty() {
                    return Some(text);
                }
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
        let raw = [
            0xEF, 0xBB, 0xBF, b'[', b'0', b'0', b':', b'0', b'1', b']', b'H', b'i',
        ];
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

    #[test]
    fn decodes_gbk_and_gb18030_lyrics_fallback() {
        // Explicit GBK/GB2312 bytes: "[00:03.20]中文歌词"
        let mut gbk_raw = b"[00:03.20]".to_vec();
        gbk_raw.extend_from_slice(&[0xD6, 0xD0, 0xCE, 0xC4, 0xB8, 0xE8, 0xB4, 0xCA]);
        assert_eq!(decode_lyrics_bytes(&gbk_raw), "[00:03.20]中文歌词");

        // Full GB18030 round-trip with CJK punctuation and rare characters
        let sample = "[00:05.00]金丝楠木韵，细雨叩青瓦\n[00:10.00]一抹金丝浮光";
        let (encoded, _, had_err) = GB18030.encode(sample);
        assert!(!had_err);
        assert_eq!(decode_lyrics_bytes(&encoded), sample);
    }
}
