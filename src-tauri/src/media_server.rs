use serde::Serialize;
use std::collections::HashSet;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::Duration;

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_HEADER_LINES: usize = 64;
const MAX_CONCURRENT_CONNECTIONS: usize = 64;

const ALLOWED_ORIGINS: &[&str] = &[
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "http://localhost:1420",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaServerInfo {
    pub base_url: String,
    pub token: String,
}

#[derive(Default)]
struct AccessScope {
    allowed_dirs: HashSet<PathBuf>,
    allowed_files: HashSet<PathBuf>,
}

impl AccessScope {
    fn allow_dir(&mut self, dir: &Path) {
        if let Ok(canon) = std::fs::canonicalize(dir) {
            self.allowed_dirs.insert(canon);
        } else {
            self.allowed_dirs.insert(dir.to_path_buf());
        }
    }

    fn allow_file(&mut self, file: &Path) {
        if let Ok(canon) = std::fs::canonicalize(file) {
            self.allowed_files.insert(canon);
        } else {
            self.allowed_files.insert(file.to_path_buf());
        }
    }

    fn clear(&mut self) {
        self.allowed_dirs.clear();
        self.allowed_files.clear();
    }

    fn is_allowed(&self, canonical_target: &Path) -> bool {
        if self.allowed_files.contains(canonical_target) {
            return true;
        }
        self.allowed_dirs
            .iter()
            .any(|dir| canonical_target.starts_with(dir))
    }
}

struct ConnectionGuard {
    counter: Arc<AtomicUsize>,
}

impl Drop for ConnectionGuard {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::AcqRel);
    }
}

fn try_acquire_connection(counter: &Arc<AtomicUsize>, max: usize) -> Option<ConnectionGuard> {
    let mut current = counter.load(Ordering::Acquire);
    loop {
        if current >= max {
            return None;
        }
        match counter.compare_exchange_weak(
            current,
            current + 1,
            Ordering::AcqRel,
            Ordering::Acquire,
        ) {
            Ok(_) => {
                return Some(ConnectionGuard {
                    counter: Arc::clone(counter),
                });
            }
            Err(observed) => current = observed,
        }
    }
}

#[derive(Clone)]
pub struct MediaServer {
    port: u16,
    token: String,
    cover_cache_dir: PathBuf,
    scope: Arc<RwLock<AccessScope>>,
}

impl MediaServer {
    pub fn start(cover_cache_dir: &Path) -> Result<Self, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|e| format!("无法启动本地媒体流服务: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("无法获取媒体服务端口: {}", e))?
            .port();

        let token = generate_session_token()?;
        let cover_dir_owned = cover_cache_dir.to_path_buf();
        let scope = Arc::new(RwLock::new(AccessScope::default()));
        {
            let mut guard = scope.write().unwrap_or_else(|e| e.into_inner());
            guard.allow_dir(&cover_dir_owned);
        }

        let thread_token = token.clone();
        let thread_scope = Arc::clone(&scope);
        let active_connections = Arc::new(AtomicUsize::new(0));

        thread::Builder::new()
            .name("nanmu-media-server".to_string())
            .spawn(move || {
                for incoming in listener.incoming() {
                    let Ok(mut stream) = incoming else {
                        continue;
                    };
                    let Some(conn_guard) =
                        try_acquire_connection(&active_connections, MAX_CONCURRENT_CONNECTIONS)
                    else {
                        let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
                        let _ = write_simple_response(
                            &mut stream,
                            "503 Service Unavailable",
                            None,
                            "",
                            b"Too Many Connections",
                        );
                        continue;
                    };

                    let tok = thread_token.clone();
                    let sc = Arc::clone(&thread_scope);
                    if thread::Builder::new()
                        .name("nanmu-media-conn".to_string())
                        .spawn(move || {
                            let _guard = conn_guard;
                            let _ = handle_connection(stream, &tok, &sc);
                        })
                        .is_err()
                    {
                        // conn_guard drops here and decrements the counter
                    }
                }
            })
            .map_err(|e| format!("无法创建媒体服务线程: {}", e))?;

        Ok(Self {
            port,
            token,
            cover_cache_dir: cover_dir_owned,
            scope,
        })
    }

    pub fn info(&self) -> MediaServerInfo {
        MediaServerInfo {
            base_url: format!("http://127.0.0.1:{}", self.port),
            token: self.token.clone(),
        }
    }

    /// Replace the entire allowed access scope (always keeping cover_cache_dir accessible).
    pub fn set_scope<ID, PD, IF, PF>(&self, dirs: ID, files: IF)
    where
        ID: IntoIterator<Item = PD>,
        PD: AsRef<Path>,
        IF: IntoIterator<Item = PF>,
        PF: AsRef<Path>,
    {
        let mut guard = self.scope.write().unwrap_or_else(|e| e.into_inner());
        guard.clear();
        guard.allow_dir(&self.cover_cache_dir);
        for dir in dirs {
            guard.allow_dir(dir.as_ref());
        }
        for file in files {
            guard.allow_file(file.as_ref());
        }
    }

    /// Verify that an existing filesystem path resolves inside the active AccessScope.
    pub fn is_path_allowed(&self, path: &Path) -> bool {
        let Ok(canonical) = std::fs::canonicalize(path) else {
            return false;
        };
        let guard = self.scope.read().unwrap_or_else(|e| e.into_inner());
        guard.is_allowed(&canonical)
    }
}

/// Generate a 256-bit cryptographically secure random hex session token (64 hex chars).
fn generate_session_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).map_err(|e| format!("无法生成安全会话令牌: {}", e))?;
    let mut hex = String::with_capacity(64);
    for byte in bytes {
        hex.push_str(&format!("{:02x}", byte));
    }
    Ok(hex)
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn resolve_allowed_origin(origin: Option<&str>) -> Option<&'static str> {
    let raw = origin?.trim();
    ALLOWED_ORIGINS
        .iter()
        .copied()
        .find(|allowed| allowed.eq_ignore_ascii_case(raw))
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn parse_query_params(query: &str) -> (Option<String>, Option<String>) {
    let mut token = None;
    let mut path = None;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            match k {
                "token" => token = Some(percent_decode(v)),
                "path" => path = Some(percent_decode(v)),
                _ => {}
            }
        }
    }
    (token, path)
}

/// Strict allowlist of audio & raster cover image extensions served by `/media`.
pub fn mime_for_path(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "flac" => Some("audio/flac"),
        "mp3" => Some("audio/mpeg"),
        "wav" => Some("audio/wav"),
        "m4a" => Some("audio/mp4"),
        "aac" => Some("audio/aac"),
        "ogg" => Some("audio/ogg"),
        "opus" => Some("audio/opus"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        _ => None,
    }
}

/// Parse an HTTP `Range: bytes=...` header into an inclusive `(start, end)` pair.
fn parse_byte_range(header: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let trimmed = header.trim();
    let spec = trimmed.strip_prefix("bytes=")?;
    // Use the first range if multiple are listed
    let first = spec.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;

    if start_str.is_empty() {
        // Suffix range: bytes=-500
        let suffix: u64 = end_str.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }

    let start: u64 = start_str.trim().parse().ok()?;
    if start >= total_len {
        return None;
    }

    let end = if end_str.trim().is_empty() {
        total_len - 1
    } else {
        let parsed: u64 = end_str.trim().parse().ok()?;
        parsed.min(total_len - 1)
    };

    if end < start {
        return None;
    }

    Some((start, end))
}

enum HeaderReadError {
    Io(std::io::Error),
    TooLarge,
}

fn read_bounded_line<R: BufRead>(
    reader: &mut R,
    remaining_budget: &mut usize,
) -> Result<Option<String>, HeaderReadError> {
    let mut line_bytes = Vec::new();
    loop {
        let available = reader.fill_buf().map_err(HeaderReadError::Io)?;
        if available.is_empty() {
            if line_bytes.is_empty() {
                return Ok(None);
            }
            return Ok(Some(String::from_utf8_lossy(&line_bytes).into_owned()));
        }

        if let Some(pos) = available.iter().position(|&b| b == b'\n') {
            let take = pos + 1;
            if take > *remaining_budget {
                return Err(HeaderReadError::TooLarge);
            }
            line_bytes.extend_from_slice(&available[..take]);
            reader.consume(take);
            *remaining_budget -= take;
            return Ok(Some(String::from_utf8_lossy(&line_bytes).into_owned()));
        }

        let len = available.len();
        if len > *remaining_budget {
            return Err(HeaderReadError::TooLarge);
        }
        line_bytes.extend_from_slice(available);
        reader.consume(len);
        *remaining_budget -= len;
    }
}

fn cors_headers(allowed_origin: Option<&'static str>) -> String {
    match allowed_origin {
        Some(origin) => format!(
            "Access-Control-Allow-Origin: {origin}\r\n\
             Vary: Origin\r\n\
             Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
             Access-Control-Allow-Headers: Range\r\n\
             Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n"
        ),
        None => "Vary: Origin\r\n".to_string(),
    }
}

fn write_simple_response(
    stream: &mut TcpStream,
    status: &str,
    allowed_origin: Option<&'static str>,
    extra_headers: &str,
    body: &[u8],
) -> std::io::Result<()> {
    let cors = cors_headers(allowed_origin);
    let header = format!(
        "HTTP/1.1 {status}\r\n\
         {cors}\
         {extra_headers}\
         Content-Length: {}\r\n\
         Connection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(header.as_bytes())?;
    if !body.is_empty() {
        stream.write_all(body)?;
    }
    stream.flush()
}

fn handle_connection(
    mut stream: TcpStream,
    expected_token: &str,
    scope: &Arc<RwLock<AccessScope>>,
) -> std::io::Result<()> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));

    let mut reader = BufReader::new(stream.try_clone()?);
    let mut header_budget = MAX_HEADER_BYTES;

    let request_line = match read_bounded_line(&mut reader, &mut header_budget) {
        Ok(Some(line)) => line,
        Ok(None) => return Ok(()),
        Err(HeaderReadError::TooLarge) => {
            return write_simple_response(
                &mut stream,
                "431 Request Header Fields Too Large",
                None,
                "",
                b"Header Too Large",
            );
        }
        Err(HeaderReadError::Io(e)) => return Err(e),
    };

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    let mut range_header: Option<String> = None;
    let mut origin_header: Option<String> = None;
    let mut header_count = 0usize;

    loop {
        let line = match read_bounded_line(&mut reader, &mut header_budget) {
            Ok(Some(l)) => l,
            Ok(None) => break,
            Err(HeaderReadError::TooLarge) => {
                return write_simple_response(
                    &mut stream,
                    "431 Request Header Fields Too Large",
                    None,
                    "",
                    b"Header Too Large",
                );
            }
            Err(HeaderReadError::Io(e)) => return Err(e),
        };
        if line == "\r\n" || line == "\n" {
            break;
        }
        header_count += 1;
        if header_count > MAX_HEADER_LINES {
            return write_simple_response(
                &mut stream,
                "431 Request Header Fields Too Large",
                None,
                "",
                b"Too Many Headers",
            );
        }
        if let Some((name, val)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("range") {
                range_header = Some(val.trim().to_string());
            } else if name.eq_ignore_ascii_case("origin") {
                origin_header = Some(val.trim().to_string());
            }
        }
    }

    let allowed_origin = resolve_allowed_origin(origin_header.as_deref());

    if method == "OPTIONS" {
        if origin_header.is_some() && allowed_origin.is_none() {
            return write_simple_response(
                &mut stream,
                "403 Forbidden",
                None,
                "",
                b"Origin Not Allowed",
            );
        }
        return write_simple_response(&mut stream, "204 No Content", allowed_origin, "", b"");
    }

    if method != "GET" && method != "HEAD" {
        return write_simple_response(
            &mut stream,
            "405 Method Not Allowed",
            allowed_origin,
            "",
            b"",
        );
    }

    let (route, query) = target.split_once('?').unwrap_or((target, ""));
    if route != "/media" {
        return write_simple_response(
            &mut stream,
            "404 Not Found",
            allowed_origin,
            "",
            b"Not Found",
        );
    }

    let (token, raw_path) = parse_query_params(query);
    let token_valid = token
        .as_deref()
        .map(|t| constant_time_eq(t.as_bytes(), expected_token.as_bytes()))
        .unwrap_or(false);
    if !token_valid {
        return write_simple_response(
            &mut stream,
            "403 Forbidden",
            allowed_origin,
            "",
            b"Forbidden",
        );
    }

    let Some(file_path_str) = raw_path else {
        return write_simple_response(
            &mut stream,
            "400 Bad Request",
            allowed_origin,
            "",
            b"Missing path",
        );
    };

    let Ok(canonical_path) = std::fs::canonicalize(&file_path_str) else {
        return write_simple_response(
            &mut stream,
            "404 Not Found",
            allowed_origin,
            "",
            b"File Not Found",
        );
    };

    let allowed = {
        let guard = scope.read().unwrap_or_else(|e| e.into_inner());
        guard.is_allowed(&canonical_path)
    };
    if !allowed {
        return write_simple_response(
            &mut stream,
            "403 Forbidden",
            allowed_origin,
            "",
            b"Path Not Allowed",
        );
    }

    let Ok(meta) = std::fs::metadata(&canonical_path) else {
        return write_simple_response(
            &mut stream,
            "404 Not Found",
            allowed_origin,
            "",
            b"Cannot Stat File",
        );
    };
    if !meta.is_file() {
        return write_simple_response(
            &mut stream,
            "403 Forbidden",
            allowed_origin,
            "",
            b"Not A File",
        );
    }

    let Some(mime) = mime_for_path(&canonical_path) else {
        return write_simple_response(
            &mut stream,
            "403 Forbidden",
            allowed_origin,
            "",
            b"File Type Not Allowed",
        );
    };

    let mut file = match File::open(&canonical_path) {
        Ok(f) => f,
        Err(_) => {
            return write_simple_response(
                &mut stream,
                "404 Not Found",
                allowed_origin,
                "",
                b"Cannot Open File",
            );
        }
    };
    let file_meta = file.metadata()?;
    if !file_meta.is_file() {
        return write_simple_response(
            &mut stream,
            "403 Forbidden",
            allowed_origin,
            "",
            b"Not A File",
        );
    }
    let total_len = file_meta.len();
    let cache_header = if mime.starts_with("image/") {
        "Cache-Control: public, max-age=86400\r\n"
    } else {
        "Cache-Control: no-cache\r\n"
    };

    let (status, start, end) = if let Some(ref rh) = range_header {
        match parse_byte_range(rh, total_len) {
            Some((s, e)) => ("206 Partial Content", s, e),
            None => {
                let extra = format!("Content-Range: bytes */{total_len}\r\n");
                return write_simple_response(
                    &mut stream,
                    "416 Range Not Satisfiable",
                    allowed_origin,
                    &extra,
                    b"",
                );
            }
        }
    } else {
        (
            "200 OK",
            0,
            if total_len > 0 { total_len - 1 } else { 0 },
        )
    };

    let content_len = if total_len == 0 { 0 } else { end - start + 1 };
    let content_range_line = if status.starts_with("206") {
        format!("Content-Range: bytes {start}-{end}/{total_len}\r\n")
    } else {
        String::new()
    };

    let cors = cors_headers(allowed_origin);
    let response_header = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {mime}\r\n\
         Accept-Ranges: bytes\r\n\
         {content_range_line}\
         Content-Length: {content_len}\r\n\
         {cache_header}\
         {cors}\
         Connection: close\r\n\r\n"
    );

    stream.write_all(response_header.as_bytes())?;

    if method == "HEAD" || content_len == 0 {
        return stream.flush();
    }

    file.seek(SeekFrom::Start(start))?;
    let mut remaining = content_len;
    let mut buf = [0u8; 65536];
    while remaining > 0 {
        let to_read = (remaining as usize).min(buf.len());
        let read_n = file.read(&mut buf[..to_read])?;
        if read_n == 0 {
            break;
        }
        if let Err(e) = stream.write_all(&buf[..read_n]) {
            if matches!(
                e.kind(),
                std::io::ErrorKind::BrokenPipe
                    | std::io::ErrorKind::ConnectionReset
                    | std::io::ErrorKind::ConnectionAborted
            ) {
                return Ok(());
            }
            return Err(e);
        }
        remaining -= read_n as u64;
    }

    let _ = stream.flush();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn send_raw_request(addr: &str, raw_req: &str) -> String {
        let mut conn = TcpStream::connect(addr).unwrap();
        conn.write_all(raw_req.as_bytes()).unwrap();
        let mut resp = String::new();
        conn.read_to_string(&mut resp).unwrap();
        resp
    }

    fn encode_path(path: &Path) -> String {
        path.to_string_lossy().replace('/', "%2F")
    }

    #[test]
    fn generates_256_bit_csprng_hex_tokens() {
        let t1 = generate_session_token().unwrap();
        let t2 = generate_session_token().unwrap();
        assert_eq!(t1.len(), 64);
        assert_eq!(t2.len(), 64);
        assert!(t1.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(t1, t2);
    }

    #[test]
    fn percent_decodes_utf8_and_spaces() {
        let encoded =
            "%2Fhome%2Forion%2FMusic%2F%E5%A4%A9%E8%8B%A5%E6%9C%89%E6%83%85%20-%20A-Lin.flac";
        assert_eq!(
            percent_decode(encoded),
            "/home/orion/Music/天若有情 - A-Lin.flac"
        );
    }

    #[test]
    fn parses_standard_open_and_suffix_byte_ranges() {
        assert_eq!(parse_byte_range("bytes=0-1", 1000), Some((0, 1)));
        assert_eq!(parse_byte_range("bytes=100-", 1000), Some((100, 999)));
        assert_eq!(parse_byte_range("bytes=-200", 1000), Some((800, 999)));
        assert_eq!(parse_byte_range("bytes=0-5000", 1000), Some((0, 999)));
        assert_eq!(parse_byte_range("bytes=1000-", 1000), None);
        assert_eq!(parse_byte_range("bytes=500-100", 1000), None);
    }

    #[test]
    fn enforces_extension_allowlist() {
        assert_eq!(mime_for_path(Path::new("song.FLAC")), Some("audio/flac"));
        assert_eq!(mime_for_path(Path::new("song.mp3")), Some("audio/mpeg"));
        assert_eq!(mime_for_path(Path::new("cover.webp")), Some("image/webp"));
        assert_eq!(mime_for_path(Path::new("notes.txt")), None);
        assert_eq!(mime_for_path(Path::new("exploit.svg")), None);
        assert_eq!(mime_for_path(Path::new("secret.env")), None);
        assert_eq!(mime_for_path(Path::new("id_rsa")), None);
    }

    #[test]
    fn serves_partial_content_and_enforces_security_controls() {
        let temp = std::env::temp_dir().join(format!(
            "nanmu_media_srv_test_{}_{}",
            std::process::id(),
            generate_session_token().unwrap()[..8].to_string()
        ));
        let _ = std::fs::remove_dir_all(&temp);
        let cache = temp.join("covers");
        let music = temp.join("music");
        let subdir = music.join("album");
        std::fs::create_dir_all(&cache).unwrap();
        std::fs::create_dir_all(&subdir).unwrap();

        let audio = music.join("test.flac");
        let cover = cache.join("cover.jpg");
        let disallowed_txt = music.join("secret.txt");
        let disallowed_svg = music.join("xss.svg");
        std::fs::write(&audio, b"0123456789abcdef").unwrap();
        std::fs::write(&cover, b"fakejpeg").unwrap();
        std::fs::write(&disallowed_txt, b"private data").unwrap();
        std::fs::write(&disallowed_svg, b"<svg/>").unwrap();

        let server = MediaServer::start(&cache).unwrap();
        server.set_scope([&music], Vec::<PathBuf>::new());
        let info = server.info();
        assert_eq!(info.token.len(), 64);
        let addr = info.base_url.strip_prefix("http://").unwrap();

        // 1. Valid Range request with allowed Tauri origin returns 206 + exact ACAO
        let audio_param = encode_path(&audio);
        let resp = send_raw_request(
            addr,
            &format!(
                "GET /media?token={}&path={} HTTP/1.1\r\nHost: localhost\r\nOrigin: http://tauri.localhost\r\nRange: bytes=4-9\r\n\r\n",
                info.token, audio_param
            ),
        );
        assert!(resp.starts_with("HTTP/1.1 206 Partial Content"));
        assert!(resp.contains("Content-Type: audio/flac"));
        assert!(resp.contains("Content-Range: bytes 4-9/16"));
        assert!(resp.contains("Access-Control-Allow-Origin: http://tauri.localhost\r\n"));
        assert!(!resp.contains("Access-Control-Allow-Origin: *"));
        assert!(resp.ends_with("456789"));

        // 2. Disallowed origin gets NO Access-Control-Allow-Origin, and OPTIONS returns 403
        let resp_bad_origin = send_raw_request(
            addr,
            &format!(
                "GET /media?token={}&path={} HTTP/1.1\r\nHost: localhost\r\nOrigin: https://evil.example\r\n\r\n",
                info.token, audio_param
            ),
        );
        assert!(resp_bad_origin.starts_with("HTTP/1.1 200 OK"));
        assert!(!resp_bad_origin.contains("Access-Control-Allow-Origin:"));

        let resp_bad_opt = send_raw_request(
            addr,
            "OPTIONS /media HTTP/1.1\r\nHost: localhost\r\nOrigin: https://evil.example\r\n\r\n",
        );
        assert!(resp_bad_opt.starts_with("HTTP/1.1 403 Forbidden"));

        // 3. Wrong token returns 403 Forbidden
        let resp_wrong_tok = send_raw_request(
            addr,
            &format!(
                "GET /media?token=wrong&path={} HTTP/1.1\r\nHost: localhost\r\n\r\n",
                audio_param
            ),
        );
        assert!(resp_wrong_tok.starts_with("HTTP/1.1 403 Forbidden"));

        // 4. Directory path inside allowed scope returns 403 Forbidden (not 200 EISDIR)
        let dir_param = encode_path(&subdir);
        let resp_dir = send_raw_request(
            addr,
            &format!(
                "GET /media?token={}&path={} HTTP/1.1\r\nHost: localhost\r\n\r\n",
                info.token, dir_param
            ),
        );
        assert!(resp_dir.starts_with("HTTP/1.1 403 Forbidden"));

        // 5. Non-media extension (.txt, .svg) inside allowed dir returns 403 Forbidden
        let resp_txt = send_raw_request(
            addr,
            &format!(
                "GET /media?token={}&path={} HTTP/1.1\r\nHost: localhost\r\n\r\n",
                info.token,
                encode_path(&disallowed_txt)
            ),
        );
        assert!(resp_txt.starts_with("HTTP/1.1 403 Forbidden"));

        let resp_svg = send_raw_request(
            addr,
            &format!(
                "GET /media?token={}&path={} HTTP/1.1\r\nHost: localhost\r\n\r\n",
                info.token,
                encode_path(&disallowed_svg)
            ),
        );
        assert!(resp_svg.starts_with("HTTP/1.1 403 Forbidden"));

        // 6. Rebuilding scope revokes removed music dir while keeping cover cache accessible
        server.set_scope(Vec::<PathBuf>::new(), Vec::<PathBuf>::new());
        assert!(!server.is_path_allowed(&audio));
        assert!(server.is_path_allowed(&cover));

        let resp_revoked = send_raw_request(
            addr,
            &format!(
                "GET /media?token={}&path={} HTTP/1.1\r\nHost: localhost\r\n\r\n",
                info.token, audio_param
            ),
        );
        assert!(resp_revoked.starts_with("HTTP/1.1 403 Forbidden"));

        let resp_cover = send_raw_request(
            addr,
            &format!(
                "GET /media?token={}&path={} HTTP/1.1\r\nHost: localhost\r\n\r\n",
                info.token,
                encode_path(&cover)
            ),
        );
        assert!(resp_cover.starts_with("HTTP/1.1 200 OK"));
        assert!(resp_cover.ends_with("fakejpeg"));

        // 7. Oversized header returns 431
        let huge_val = "a".repeat(MAX_HEADER_BYTES + 256);
        let resp_huge = send_raw_request(
            addr,
            &format!("GET /media HTTP/1.1\r\nHost: localhost\r\nX-Huge: {huge_val}\r\n\r\n"),
        );
        assert!(resp_huge.starts_with("HTTP/1.1 431"));

        let _ = std::fs::remove_dir_all(&temp);
    }
}
