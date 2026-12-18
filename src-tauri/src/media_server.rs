use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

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

    fn is_allowed(&self, canonical_target: &Path) -> bool {
        if self.allowed_files.contains(canonical_target) {
            return true;
        }
        self.allowed_dirs
            .iter()
            .any(|dir| canonical_target.starts_with(dir))
    }
}

#[derive(Clone)]
pub struct MediaServer {
    port: u16,
    token: String,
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

        let token = generate_session_token(port);
        let scope = Arc::new(RwLock::new(AccessScope::default()));
        {
            let mut guard = scope.write().unwrap_or_else(|e| e.into_inner());
            guard.allow_dir(cover_cache_dir);
        }

        let thread_token = token.clone();
        let thread_scope = Arc::clone(&scope);

        thread::Builder::new()
            .name("nanmu-media-server".to_string())
            .spawn(move || {
                for incoming in listener.incoming() {
                    let Ok(stream) = incoming else {
                        continue;
                    };
                    let tok = thread_token.clone();
                    let sc = Arc::clone(&thread_scope);
                    thread::spawn(move || {
                        let _ = handle_connection(stream, &tok, &sc);
                    });
                }
            })
            .map_err(|e| format!("无法创建媒体服务线程: {}", e))?;

        Ok(Self { port, token, scope })
    }

    pub fn info(&self) -> MediaServerInfo {
        MediaServerInfo {
            base_url: format!("http://127.0.0.1:{}", self.port),
            token: self.token.clone(),
        }
    }

    pub fn allow_dirs<I, P>(&self, dirs: I)
    where
        I: IntoIterator<Item = P>,
        P: AsRef<Path>,
    {
        let mut guard = self.scope.write().unwrap_or_else(|e| e.into_inner());
        for dir in dirs {
            guard.allow_dir(dir.as_ref());
        }
    }

    pub fn allow_files<I, P>(&self, files: I)
    where
        I: IntoIterator<Item = P>,
        P: AsRef<Path>,
    {
        let mut guard = self.scope.write().unwrap_or_else(|e| e.into_inner());
        for file in files {
            guard.allow_file(file.as_ref());
        }
    }
}

fn generate_session_token(port: u16) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let stack_addr = (&nanos as *const u128) as usize;
    let mut hasher = Sha256::new();
    hasher.update(nanos.to_le_bytes());
    hasher.update(pid.to_le_bytes());
    hasher.update(port.to_le_bytes());
    hasher.update(stack_addr.to_le_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(32);
    for byte in digest.iter().take(16) {
        hex.push_str(&format!("{:02x}", byte));
    }
    hex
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

fn mime_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "flac" => "audio/flac",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "ogg" => "audio/ogg",
        "opus" => "audio/opus",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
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

fn write_simple_response(
    stream: &mut TcpStream,
    status: &str,
    extra_headers: &str,
    body: &[u8],
) -> std::io::Result<()> {
    let header = format!(
        "HTTP/1.1 {status}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
         Access-Control-Allow-Headers: Range\r\n\
         Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n\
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
    let mut request_line = String::new();
    if reader.read_line(&mut request_line)? == 0 {
        return Ok(());
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    let mut range_header: Option<String> = None;
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line)?;
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((name, val)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("range") {
                range_header = Some(val.trim().to_string());
            }
        }
    }

    if method == "OPTIONS" {
        return write_simple_response(&mut stream, "204 No Content", "", b"");
    }

    if method != "GET" && method != "HEAD" {
        return write_simple_response(&mut stream, "405 Method Not Allowed", "", b"");
    }

    let (route, query) = target.split_once('?').unwrap_or((target, ""));
    if route != "/media" {
        return write_simple_response(&mut stream, "404 Not Found", "", b"Not Found");
    }

    let (token, raw_path) = parse_query_params(query);
    if token.as_deref() != Some(expected_token) {
        return write_simple_response(&mut stream, "403 Forbidden", "", b"Forbidden");
    }

    let Some(file_path_str) = raw_path else {
        return write_simple_response(&mut stream, "400 Bad Request", "", b"Missing path");
    };

    let Ok(canonical_path) = std::fs::canonicalize(&file_path_str) else {
        return write_simple_response(&mut stream, "404 Not Found", "", b"File Not Found");
    };

    let allowed = {
        let guard = scope.read().unwrap_or_else(|e| e.into_inner());
        guard.is_allowed(&canonical_path)
    };
    if !allowed {
        return write_simple_response(&mut stream, "403 Forbidden", "", b"Path Not Allowed");
    }

    let mut file = match File::open(&canonical_path) {
        Ok(f) => f,
        Err(_) => {
            return write_simple_response(&mut stream, "404 Not Found", "", b"Cannot Open File");
        }
    };
    let total_len = file.metadata()?.len();
    let mime = mime_for_path(&canonical_path);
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

    let response_header = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {mime}\r\n\
         Accept-Ranges: bytes\r\n\
         {content_range_line}\
         Content-Length: {content_len}\r\n\
         {cache_header}\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n\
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

    #[test]
    fn percent_decodes_utf8_and_spaces() {
        let encoded = "%2Fhome%2Forion%2FMusic%2F%E5%A4%A9%E8%8B%A5%E6%9C%89%E6%83%85%20-%20A-Lin.flac";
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
    fn serves_partial_content_and_enforces_token_and_scope() {
        let temp = std::env::temp_dir().join(format!("nanmu_media_srv_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        let cache = temp.join("covers");
        let music = temp.join("music");
        std::fs::create_dir_all(&cache).unwrap();
        std::fs::create_dir_all(&music).unwrap();

        let audio = music.join("test.flac");
        std::fs::write(&audio, b"0123456789abcdef").unwrap();

        let server = MediaServer::start(&cache).unwrap();
        server.allow_dirs([&music]);
        let info = server.info();

        // 1. Valid Range request returns 206 Partial Content
        let addr = info.base_url.strip_prefix("http://").unwrap();
        let mut conn = TcpStream::connect(addr).unwrap();
        let path_param = audio.to_string_lossy().replace('/', "%2F");
        let req = format!(
            "GET /media?token={}&path={} HTTP/1.1\r\nHost: localhost\r\nRange: bytes=4-9\r\n\r\n",
            info.token, path_param
        );
        conn.write_all(req.as_bytes()).unwrap();
        let mut resp = String::new();
        conn.read_to_string(&mut resp).unwrap();
        assert!(resp.starts_with("HTTP/1.1 206 Partial Content"));
        assert!(resp.contains("Content-Type: audio/flac"));
        assert!(resp.contains("Content-Range: bytes 4-9/16"));
        assert!(resp.ends_with("456789"));

        // 2. Wrong token returns 403 Forbidden
        let mut conn2 = TcpStream::connect(addr).unwrap();
        let req2 = format!(
            "GET /media?token=wrong&path={} HTTP/1.1\r\nHost: localhost\r\n\r\n",
            path_param
        );
        conn2.write_all(req2.as_bytes()).unwrap();
        let mut resp2 = String::new();
        conn2.read_to_string(&mut resp2).unwrap();
        assert!(resp2.starts_with("HTTP/1.1 403 Forbidden"));

        let _ = std::fs::remove_dir_all(&temp);
    }
}
