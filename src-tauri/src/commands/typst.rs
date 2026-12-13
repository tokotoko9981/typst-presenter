use crate::commands::{ensure_main_window, format_display_path, strip_windows_verbatim_prefix};
use crate::commands::files::{
    is_windows_unc_path, is_windows_unc_path_str, reject_windows_unc_path,
    validate_non_symlink_regular_file, AllowedPathsState,
};
use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Emitter, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
const TYPST_EXE_NAME: &str = "typst.exe";
#[cfg(not(windows))]
const TYPST_EXE_NAME: &str = "typst";

const SHORT_CMD_TIMEOUT: Duration = Duration::from_secs(10);
const COMPILE_CMD_TIMEOUT: Duration = Duration::from_secs(60);
const CMD_POLL_INTERVAL: Duration = Duration::from_millis(25);
const MAX_COMMAND_OUTPUT_BYTES: usize = 8 * 1024 * 1024;
const MAX_COMPILED_PDF_BYTES: u64 = 256 * 1024 * 1024;
static TEMP_PDF_NONCE: AtomicU64 = AtomicU64::new(1);

const WATCHED_EXTENSIONS: &[&str] = &[
    "typ", "bib", "yml", "yaml", "json", "csv", "toml", "png", "jpg", "jpeg", "svg",
];

static VERIFIED_CUSTOM_TYPST_CACHE: OnceLock<Mutex<HashMap<PathBuf, (SystemTime, u64)>>> =
    OnceLock::new();

fn verified_custom_typst_cache() -> &'static Mutex<HashMap<PathBuf, (SystemTime, u64)>> {
    VERIFIED_CUSTOM_TYPST_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TypstCompileOptions {
    pub root: Option<String>,
    pub inputs: Option<Vec<String>>,
    pub font_paths: Option<Vec<String>>,
    pub typst_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypstCliStatus {
    pub available: bool,
    pub version: Option<String>,
    pub path: Option<String>,
    pub source: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypstCompileResultEvent {
    pub build_id: u64,
    pub file_path: String,
    pub file_name: String,
    pub ok: bool,
    pub duration_ms: u64,
    pub byte_length: Option<usize>,
    pub stderr: String,
    pub exit_code: Option<i32>,
    pub pdfpc_query_json: Option<String>,
}

#[derive(Default)]
pub struct WatchSession {
    pub generation: u64,
    pub active_stop: Option<Arc<AtomicBool>>,
    pub watcher: Option<RecommendedWatcher>,
}

#[derive(Clone)]
pub struct WatchCancelToken {
    pub stop_flag: Arc<AtomicBool>,
    pub generation: u64,
    pub active_generation: Arc<AtomicU64>,
}

impl WatchCancelToken {
    pub fn is_cancelled(&self) -> bool {
        self.stop_flag.load(Ordering::SeqCst)
            || self.active_generation.load(Ordering::SeqCst) != self.generation
    }
}

#[derive(Default)]
pub struct TypstWatchState {
    pub session: Mutex<WatchSession>,
    pub active_generation: Arc<AtomicU64>,
    pub last_good_pdf: Arc<Mutex<Option<Vec<u8>>>>,
    pub build_counter: Arc<AtomicU64>,
}

fn is_token_cancelled(cancel_token: Option<&WatchCancelToken>) -> bool {
    cancel_token
        .map(WatchCancelToken::is_cancelled)
        .unwrap_or(false)
}

pub(crate) fn store_last_good_pdf_if_active(
    last_good_pdf: &Mutex<Option<Vec<u8>>>,
    pdf_bytes: Vec<u8>,
    cancel_token: Option<&WatchCancelToken>,
) -> bool {
    if is_token_cancelled(cancel_token) {
        return false;
    }
    if let Ok(mut guard) = last_good_pdf.lock() {
        if is_token_cancelled(cancel_token) {
            return false;
        }
        *guard = Some(pdf_bytes);
        return true;
    }
    false
}

fn emit_compile_result(
    app: &AppHandle,
    evt: &TypstCompileResultEvent,
    cancel_token: Option<&WatchCancelToken>,
) {
    if !is_token_cancelled(cancel_token) {
        let _ = app.emit("typst-compile-result", evt);
    }
}

fn create_hidden_command(program: &std::ffi::OsStr) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn format_timeout(timeout: Duration) -> String {
    if timeout.as_secs() > 0 && timeout.subsec_millis() == 0 {
        format!("{}s", timeout.as_secs())
    } else {
        format!("{}ms", timeout.as_millis())
    }
}

fn read_pipe_capped<R: Read>(mut reader: R, max_bytes: usize) -> Vec<u8> {
    let mut out = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                if out.len() < max_bytes {
                    let take = (max_bytes - out.len()).min(n);
                    out.extend_from_slice(&chunk[..take]);
                }
            }
            Err(_) => break,
        }
    }
    out
}

fn create_isolated_temp_pdf_path(build_id: u64) -> Result<(PathBuf, PathBuf), String> {
    let nanos = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let nonce = TEMP_PDF_NONCE.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "typst-presenter-build-{}-{build_id}-{nanos}-{nonce}",
        std::process::id()
    ));
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create temporary build directory: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    }
    let pdf_path = dir.join("output.pdf");
    Ok((dir, pdf_path))
}

fn read_compiled_pdf_capped(path: &Path, max_bytes: u64) -> Result<Vec<u8>, String> {
    let meta = std::fs::symlink_metadata(path)
        .map_err(|e| format!("Failed to inspect compiled PDF metadata: {e}"))?;
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err("Compiled PDF output is not a regular file.".to_string());
    }
    if meta.len() > max_bytes {
        return Err(format!(
            "Compiled PDF exceeds maximum allowed size ({} bytes > {} bytes).",
            meta.len(),
            max_bytes
        ));
    }
    std::fs::read(path).map_err(|e| format!("Failed to read compiled PDF: {e}"))
}

fn run_command_with_timeout(
    cmd: &mut Command,
    timeout: Duration,
    stop_flag: Option<&Arc<AtomicBool>>,
) -> Result<Output, String> {
    if stop_flag
        .map(|flag| flag.load(Ordering::SeqCst))
        .unwrap_or(false)
    {
        return Err("Typst command cancelled.".to_string());
    }

    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn command: {e}"))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let stdout_handle = std::thread::spawn(move || {
        if let Some(pipe) = stdout_pipe {
            read_pipe_capped(pipe, MAX_COMMAND_OUTPUT_BYTES)
        } else {
            Vec::new()
        }
    });

    let stderr_handle = std::thread::spawn(move || {
        if let Some(pipe) = stderr_pipe {
            read_pipe_capped(pipe, MAX_COMMAND_OUTPUT_BYTES)
        } else {
            Vec::new()
        }
    });

    let started = Instant::now();
    let exit_status = loop {
        match child.try_wait() {
            Ok(Some(exit_status)) => break exit_status,
            Ok(None) => {
                if stop_flag
                    .map(|flag| flag.load(Ordering::SeqCst))
                    .unwrap_or(false)
                {
                    let _ = child.kill();
                    let _ = child.wait();
                    // Do not join reader threads on cancellation: a grandchild process may
                    // still hold stdout/stderr open and block read_to_end indefinitely.
                    return Err("Typst command cancelled.".to_string());
                }
                if started.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!(
                        "Command timed out after {}",
                        format_timeout(timeout)
                    ));
                }
                std::thread::sleep(CMD_POLL_INTERVAL);
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Failed while waiting for command: {e}"));
            }
        }
    };

    let stdout = stdout_handle.join().unwrap_or_default();
    let stderr = stderr_handle.join().unwrap_or_default();

    Ok(Output {
        status: exit_status,
        stdout,
        stderr,
    })
}

pub fn resolve_typst_in_dirs(dirs: &[PathBuf], exe_name: &str) -> Option<PathBuf> {
    for dir in dirs {
        let candidate = dir.join(exe_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

pub fn normalize_custom_typst_path(raw: Option<&str>) -> Option<String> {
    let mut s = raw?.trim();
    if s.is_empty() {
        return None;
    }
    if s.len() >= 2
        && ((s.starts_with('"') && s.ends_with('"'))
            || (s.starts_with('\'') && s.ends_with('\'')))
    {
        s = s[1..s.len() - 1].trim();
    }
    if s.is_empty() {
        None
    } else {
        Some(s.to_string())
    }
}

pub fn validate_windows_exe_extension(path: &Path) -> Result<(), String> {
    let is_exe = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("exe"))
        .unwrap_or(false);
    if !is_exe {
        return Err(format!(
            "Custom Typst binary on Windows must be a .exe file: {}",
            path.display()
        ));
    }
    Ok(())
}

pub fn validate_custom_typst_path(raw_path: &str) -> Result<PathBuf, String> {
    if is_windows_unc_path_str(raw_path) {
        return Err(format!(
            "Windows UNC network paths are not allowed: {}",
            raw_path.trim()
        ));
    }
    let normalized = strip_windows_verbatim_prefix(raw_path);
    let trimmed = normalized.trim();
    if is_windows_unc_path_str(trimmed) {
        return Err(format!(
            "Windows UNC network paths are not allowed: {}",
            trimmed
        ));
    }
    let path = PathBuf::from(trimmed);
    if !path.is_absolute() {
        return Err(format!(
            "Custom Typst path must be an absolute path: {}",
            path.display()
        ));
    }
    let metadata = match std::fs::symlink_metadata(&path) {
        Ok(meta) => meta,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Err(format!("Custom Typst binary not found: {}", path.display()));
        }
        Err(err) => {
            return Err(format!("Failed to inspect custom Typst binary: {err}"));
        }
    };
    if metadata.file_type().is_symlink() {
        return Err(format!(
            "Symbolic links are not allowed for custom Typst binary: {}",
            path.display()
        ));
    }
    if metadata.is_dir() {
        let child_candidate = path.join(TYPST_EXE_NAME);
        let child_is_regular_file = std::fs::symlink_metadata(&child_candidate)
            .map(|m| !m.file_type().is_symlink() && m.is_file())
            .unwrap_or(false);
        if child_is_regular_file {
            return Err(format!(
                "Path is a directory, not an executable: {} (try {})",
                path.display(),
                child_candidate.display()
            ));
        }
        return Err(format!(
            "Path is a directory, not an executable: {}",
            path.display()
        ));
    }
    if !metadata.is_file() {
        return Err(format!(
            "Custom Typst path is not a regular file: {}",
            path.display()
        ));
    }
    #[cfg(windows)]
    validate_windows_exe_extension(&path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = metadata.permissions().mode();
        if mode & 0o111 == 0 {
            return Err(format!(
                "Custom Typst binary is not executable (missing +x permission): {}",
                path.display()
            ));
        }
    }
    Ok(path)
}

pub fn is_valid_typst_version_output(stdout: &str) -> bool {
    stdout.trim().to_ascii_lowercase().starts_with("typst ")
}

fn verify_custom_typst_binary(path: &Path) -> Result<(), String> {
    reject_windows_unc_path(path)?;
    let metadata = std::fs::symlink_metadata(path)
        .map_err(|e| format!("Failed to inspect custom Typst binary: {e}"))?;
    if metadata.file_type().is_symlink() {
        return Err(format!(
            "Symbolic links are not allowed for custom Typst binary: {}",
            path.display()
        ));
    }
    let cache_path = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let cache_fingerprint = metadata.modified().ok().map(|mtime| (mtime, metadata.len()));

    if let Some(fingerprint) = cache_fingerprint {
        if let Ok(guard) = verified_custom_typst_cache().lock() {
            if guard.get(&cache_path) == Some(&fingerprint) {
                return Ok(());
            }
        }
    }

    let mut cmd = create_hidden_command(path.as_os_str());
    cmd.arg("--version");
    let out = match run_command_with_timeout(&mut cmd, SHORT_CMD_TIMEOUT, None) {
        Ok(out) => out,
        Err(err) => {
            if let Ok(mut guard) = verified_custom_typst_cache().lock() {
                guard.remove(&cache_path);
            }
            return Err(format!("Failed to verify custom Typst binary: {err}"));
        }
    };

    if !out.status.success() {
        if let Ok(mut guard) = verified_custom_typst_cache().lock() {
            guard.remove(&cache_path);
        }
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!(
                "Custom Typst binary --version exited with status {}",
                out.status
            )
        } else {
            format!("Custom Typst binary --version failed: {stderr}")
        });
    }

    let version = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if !is_valid_typst_version_output(&version) {
        if let Ok(mut guard) = verified_custom_typst_cache().lock() {
            guard.remove(&cache_path);
        }
        return Err(format!(
            "Executable did not report a valid Typst version (got: {:?})",
            version
        ));
    }

    if let Some(fingerprint) = cache_fingerprint {
        if let Ok(mut guard) = verified_custom_typst_cache().lock() {
            guard.insert(cache_path, fingerprint);
        }
    }

    Ok(())
}

fn push_unique_dir(dirs: &mut Vec<PathBuf>, dir: PathBuf) {
    if !dir.as_os_str().is_empty() && !dirs.iter().any(|existing| existing == &dir) {
        dirs.push(dir);
    }
}

fn default_typst_search_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(path_var) = std::env::var_os("PATH") {
        for entry in std::env::split_paths(&path_var) {
            push_unique_dir(&mut dirs, entry);
        }
    }
    if let Some(cargo_home) = std::env::var_os("CARGO_HOME") {
        push_unique_dir(&mut dirs, PathBuf::from(cargo_home).join("bin"));
    }

    #[cfg(windows)]
    {
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            let base = PathBuf::from(local_app_data);
            push_unique_dir(
                &mut dirs,
                base.join("Microsoft").join("WinGet").join("Links"),
            );
            push_unique_dir(&mut dirs, base.join("Programs").join("Typst"));
        }
        if let Some(user_profile) = std::env::var_os("USERPROFILE") {
            let home = PathBuf::from(user_profile);
            push_unique_dir(&mut dirs, home.join(".cargo").join("bin"));
            push_unique_dir(&mut dirs, home.join("scoop").join("shims"));
        }
        push_unique_dir(&mut dirs, PathBuf::from(r"C:\Program Files\Typst"));
    }

    #[cfg(target_os = "macos")]
    {
        push_unique_dir(&mut dirs, PathBuf::from("/opt/homebrew/bin"));
        push_unique_dir(&mut dirs, PathBuf::from("/usr/local/bin"));
        if let Some(home) = std::env::var_os("HOME") {
            let home_dir = PathBuf::from(home);
            push_unique_dir(&mut dirs, home_dir.join(".cargo").join("bin"));
            push_unique_dir(&mut dirs, home_dir.join(".local").join("bin"));
        }
        push_unique_dir(&mut dirs, PathBuf::from("/opt/local/bin"));
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(home) = std::env::var_os("HOME") {
            let home_dir = PathBuf::from(home);
            push_unique_dir(&mut dirs, home_dir.join(".cargo").join("bin"));
            push_unique_dir(&mut dirs, home_dir.join(".local").join("bin"));
        }
        push_unique_dir(&mut dirs, PathBuf::from("/usr/local/bin"));
        push_unique_dir(&mut dirs, PathBuf::from("/usr/bin"));
        push_unique_dir(&mut dirs, PathBuf::from("/snap/bin"));
    }

    dirs
}

pub fn resolve_typst_command(
    custom_path: Option<&str>,
) -> Result<(Command, Option<String>, &'static str), String> {
    if let Some(raw) = normalize_custom_typst_path(custom_path) {
        let validated = validate_custom_typst_path(&raw)?;
        verify_custom_typst_binary(&validated)?;
        let resolved_str = validated.to_string_lossy().to_string();
        let cmd = create_hidden_command(validated.as_os_str());
        return Ok((cmd, Some(resolved_str), "custom"));
    }
    if let Some(path) = resolve_typst_in_dirs(&default_typst_search_dirs(), TYPST_EXE_NAME) {
        let resolved_str = path.to_string_lossy().to_string();
        let cmd = create_hidden_command(path.as_os_str());
        return Ok((cmd, Some(resolved_str), "auto"));
    }
    Ok((
        create_hidden_command(std::ffi::OsStr::new("typst")),
        None,
        "auto",
    ))
}

pub fn is_relevant_watch_path(path: &Path) -> bool {
    for component in path.components() {
        if let std::path::Component::Normal(os_name) = component {
            let s = os_name.to_string_lossy();
            if s == ".git" || s == "node_modules" || s == "target" || s.starts_with('.') {
                if s != "." && s != ".." {
                    return false;
                }
            }
        }
    }
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase());
    matches!(ext.as_deref(), Some(e) if WATCHED_EXTENSIONS.contains(&e))
}

pub fn normalize_watch_path_key(path: &Path) -> String {
    let raw = strip_windows_verbatim_prefix(&path.to_string_lossy());
    let cleaned = raw.trim();
    if cleaned.is_empty() {
        return String::new();
    }

    // Windows UNC path: \\server\share\...
    if cleaned.starts_with(r"\\") {
        let normalized = cleaned[2..].replace('/', r"\");
        let mut collapsed = String::with_capacity(normalized.len());
        let mut prev_sep = false;
        for ch in normalized.chars() {
            if ch == '\\' {
                if !prev_sep {
                    collapsed.push('\\');
                }
                prev_sep = true;
            } else {
                collapsed.push(ch);
                prev_sep = false;
            }
        }
        let body = collapsed.trim_end_matches('\\');
        if body.is_empty() {
            return String::new();
        }
        return format!(r"\\{}", body).to_ascii_lowercase();
    }

    // Windows drive path: C:\... or C:/...
    let bytes = cleaned.as_bytes();
    if bytes.len() >= 2
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes.len() == 2 || bytes[2] == b'\\' || bytes[2] == b'/')
    {
        let drive = cleaned[..2].to_ascii_lowercase();
        let rest_raw = cleaned[2..].replace('/', r"\");
        let mut collapsed = String::with_capacity(rest_raw.len());
        let mut prev_sep = false;
        for ch in rest_raw.chars() {
            if ch == '\\' {
                if !prev_sep {
                    collapsed.push('\\');
                }
                prev_sep = true;
            } else {
                collapsed.push(ch);
                prev_sep = false;
            }
        }
        let trimmed_rest = collapsed.trim_end_matches('\\');
        if trimmed_rest.is_empty() {
            return format!(r"{drive}\");
        }
        if trimmed_rest.starts_with('\\') {
            return format!("{drive}{}", trimmed_rest.to_ascii_lowercase());
        }
        return format!(r"{drive}\{}", trimmed_rest.to_ascii_lowercase());
    }

    // POSIX or relative path
    let mut collapsed = String::with_capacity(cleaned.len());
    let mut prev_sep = false;
    for ch in cleaned.chars() {
        if ch == '/' {
            if !prev_sep {
                collapsed.push('/');
            }
            prev_sep = true;
        } else {
            collapsed.push(ch);
            prev_sep = false;
        }
    }
    if cleaned.starts_with('/') {
        let trimmed = collapsed.trim_end_matches('/');
        if trimmed.is_empty() {
            "/".to_string()
        } else {
            trimmed.to_string()
        }
    } else {
        collapsed.trim_end_matches('/').to_string()
    }
}

pub fn is_same_or_ancestor_watch_key(ancestor: &str, target: &str) -> bool {
    if ancestor.is_empty() || target.is_empty() {
        return false;
    }
    if ancestor == target {
        return true;
    }
    if ancestor.ends_with('/') || ancestor.ends_with('\\') {
        return target.starts_with(ancestor);
    }
    target
        .strip_prefix(ancestor)
        .map(|rest| rest.starts_with('/') || rest.starts_with('\\'))
        .unwrap_or(false)
}

pub fn resolve_watch_directories(parent_dir: &Path, root_dir: Option<&Path>) -> Vec<PathBuf> {
    let parent_key = normalize_watch_path_key(parent_dir);
    let Some(root) = root_dir else {
        return vec![parent_dir.to_path_buf()];
    };
    let root_key = normalize_watch_path_key(root);
    if root_key.is_empty() || is_same_or_ancestor_watch_key(&parent_key, &root_key) {
        return vec![parent_dir.to_path_buf()];
    }
    if is_same_or_ancestor_watch_key(&root_key, &parent_key) {
        return vec![root.to_path_buf()];
    }
    vec![parent_dir.to_path_buf(), root.to_path_buf()]
}

fn strip_watch_root_relative(path: &Path, watch_root: &Path) -> Option<PathBuf> {
    if let Ok(rel) = path.strip_prefix(watch_root) {
        return Some(rel.to_path_buf());
    }
    let path_key = normalize_watch_path_key(path);
    let root_key = normalize_watch_path_key(watch_root);
    if !is_same_or_ancestor_watch_key(&root_key, &path_key) {
        return None;
    }
    let rest = path_key
        .strip_prefix(&root_key)
        .unwrap_or("")
        .trim_start_matches(['/', '\\']);
    Some(PathBuf::from(rest))
}

#[cfg(test)]
pub fn is_relevant_watch_path_in_root(path: &Path, watch_root: &Path) -> bool {
    match strip_watch_root_relative(path, watch_root) {
        Some(relative) => is_relevant_watch_path(&relative),
        None => is_relevant_watch_path(path),
    }
}

pub fn is_relevant_watch_path_in_roots(path: &Path, watch_roots: &[PathBuf]) -> bool {
    let mut best_match: Option<(usize, PathBuf)> = None;
    for root in watch_roots {
        if let Some(rel) = strip_watch_root_relative(path, root) {
            let root_len = normalize_watch_path_key(root).len();
            if best_match
                .as_ref()
                .map(|(len, _)| root_len > *len)
                .unwrap_or(true)
            {
                best_match = Some((root_len, rel));
            }
        }
    }
    match best_match {
        Some((_, relative)) => is_relevant_watch_path(&relative),
        None => is_relevant_watch_path(path),
    }
}

pub fn resolve_typst_option_path(
    raw: &str,
    typ_file_parent: Option<&Path>,
) -> Result<Option<PathBuf>, String> {
    if is_windows_unc_path_str(raw) {
        return Err(format!(
            "Windows UNC network paths are not allowed: {}",
            raw.trim()
        ));
    }
    let cleaned = strip_windows_verbatim_prefix(raw);
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if is_windows_unc_path_str(trimmed) {
        return Err(format!(
            "Windows UNC network paths are not allowed: {}",
            trimmed
        ));
    }
    let path = PathBuf::from(trimmed);
    let resolved = if path.is_relative() {
        match typ_file_parent.filter(|p| !p.as_os_str().is_empty()) {
            Some(parent) => parent.join(&path),
            None => path,
        }
    } else {
        path
    };
    if is_windows_unc_path(&resolved) {
        return Err(format!(
            "Windows UNC network paths are not allowed: {}",
            resolved.display()
        ));
    }
    let final_path = std::fs::canonicalize(&resolved).unwrap_or(resolved);
    Ok(Some(final_path))
}

fn append_common_typst_args(
    cmd: &mut Command,
    options: &TypstCompileOptions,
    typ_file_parent: Option<&Path>,
) -> Result<(), String> {
    if let Some(raw_root) = options.root.as_deref() {
        if let Some(resolved_root) = resolve_typst_option_path(raw_root, typ_file_parent)? {
            cmd.arg("--root").arg(format_display_path(&resolved_root));
        }
    }
    if let Some(inputs) = &options.inputs {
        for kv in inputs {
            let trimmed = kv.trim();
            if !trimmed.is_empty() {
                cmd.arg("--input").arg(trimmed);
            }
        }
    }
    if let Some(font_paths) = &options.font_paths {
        for dir in font_paths {
            if let Some(resolved_dir) = resolve_typst_option_path(dir, typ_file_parent)? {
                cmd.arg("--font-path")
                    .arg(format_display_path(&resolved_dir));
            }
        }
    }
    Ok(())
}

pub fn compile_typst_blocking(
    app: &AppHandle,
    last_good_pdf: &Arc<Mutex<Option<Vec<u8>>>>,
    build_counter: &Arc<AtomicU64>,
    file_path: &Path,
    options: &TypstCompileOptions,
    cancel_token: Option<&WatchCancelToken>,
) -> TypstCompileResultEvent {
    let build_id = build_counter.fetch_add(1, Ordering::SeqCst) + 1;
    let started = Instant::now();
    let file_path_str = format_display_path(file_path);
    let file_name = file_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("slides.typ")
        .to_string();

    if is_token_cancelled(cancel_token) {
        return TypstCompileResultEvent {
            build_id,
            file_path: file_path_str,
            file_name,
            ok: false,
            duration_ms: started.elapsed().as_millis() as u64,
            byte_length: None,
            stderr: "Typst command cancelled.".to_string(),
            exit_code: None,
            pdfpc_query_json: None,
        };
    }

    let stop_flag = cancel_token.map(|token| &token.stop_flag);

    let (mut compile_cmd, resolved_typst_path, _) =
        match resolve_typst_command(options.typst_path.as_deref()) {
            Ok(resolved) => resolved,
            Err(err_msg) => {
                let evt = TypstCompileResultEvent {
                    build_id,
                    file_path: file_path_str,
                    file_name,
                    ok: false,
                    duration_ms: started.elapsed().as_millis() as u64,
                    byte_length: None,
                    stderr: err_msg,
                    exit_code: None,
                    pdfpc_query_json: None,
                };
                emit_compile_result(app, &evt, cancel_token);
                return evt;
            }
        };

    let (tmp_dir, tmp_pdf) = match create_isolated_temp_pdf_path(build_id) {
        Ok(pair) => pair,
        Err(err_msg) => {
            let evt = TypstCompileResultEvent {
                build_id,
                file_path: file_path_str,
                file_name,
                ok: false,
                duration_ms: started.elapsed().as_millis() as u64,
                byte_length: None,
                stderr: err_msg,
                exit_code: None,
                pdfpc_query_json: None,
            };
            emit_compile_result(app, &evt, cancel_token);
            return evt;
        }
    };

    compile_cmd
        .arg("compile")
        .arg("--diagnostic-format")
        .arg("short");
    if let Err(err_msg) = append_common_typst_args(&mut compile_cmd, options, file_path.parent()) {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        let evt = TypstCompileResultEvent {
            build_id,
            file_path: file_path_str,
            file_name,
            ok: false,
            duration_ms: started.elapsed().as_millis() as u64,
            byte_length: None,
            stderr: err_msg,
            exit_code: None,
            pdfpc_query_json: None,
        };
        emit_compile_result(app, &evt, cancel_token);
        return evt;
    }
    compile_cmd.arg(file_path).arg(&tmp_pdf);

    let output = match run_command_with_timeout(&mut compile_cmd, COMPILE_CMD_TIMEOUT, stop_flag) {
        Ok(out) => out,
        Err(err) => {
            let _ = std::fs::remove_dir_all(&tmp_dir);
            let evt = TypstCompileResultEvent {
                build_id,
                file_path: file_path_str,
                file_name,
                ok: false,
                duration_ms: started.elapsed().as_millis() as u64,
                byte_length: None,
                stderr: format!("Failed to invoke typst CLI: {err}"),
                exit_code: None,
                pdfpc_query_json: None,
            };
            emit_compile_result(app, &evt, cancel_token);
            return evt;
        }
    };

    let stderr_str = String::from_utf8_lossy(&output.stderr).to_string();
    let exit_code = output.status.code();

    if !output.status.success() {
        // Live Compile Guard: keep `last_good_pdf` untouched on failure.
        let _ = std::fs::remove_dir_all(&tmp_dir);
        let evt = TypstCompileResultEvent {
            build_id,
            file_path: file_path_str,
            file_name,
            ok: false,
            duration_ms: started.elapsed().as_millis() as u64,
            byte_length: None,
            stderr: stderr_str,
            exit_code,
            pdfpc_query_json: None,
        };
        emit_compile_result(app, &evt, cancel_token);
        return evt;
    }

    let pdf_bytes = match read_compiled_pdf_capped(&tmp_pdf, MAX_COMPILED_PDF_BYTES) {
        Ok(bytes) => {
            let _ = std::fs::remove_dir_all(&tmp_dir);
            bytes
        }
        Err(err) => {
            let _ = std::fs::remove_dir_all(&tmp_dir);
            let evt = TypstCompileResultEvent {
                build_id,
                file_path: file_path_str,
                file_name,
                ok: false,
                duration_ms: started.elapsed().as_millis() as u64,
                byte_length: None,
                stderr: format!("Compiled PDF could not be read: {err}"),
                exit_code,
                pdfpc_query_json: None,
            };
            emit_compile_result(app, &evt, cancel_token);
            return evt;
        }
    };

    let byte_length = pdf_bytes.len();
    if byte_length == 0 {
        let evt = TypstCompileResultEvent {
            build_id,
            file_path: file_path_str,
            file_name,
            ok: false,
            duration_ms: started.elapsed().as_millis() as u64,
            byte_length: None,
            stderr: "Compiled PDF was empty (0 bytes); kept previous good output.".to_string(),
            exit_code,
            pdfpc_query_json: None,
        };
        emit_compile_result(app, &evt, cancel_token);
        return evt;
    }

    if !store_last_good_pdf_if_active(last_good_pdf, pdf_bytes, cancel_token) {
        return TypstCompileResultEvent {
            build_id,
            file_path: file_path_str,
            file_name,
            ok: false,
            duration_ms: started.elapsed().as_millis() as u64,
            byte_length: None,
            stderr: "Typst command cancelled.".to_string(),
            exit_code,
            pdfpc_query_json: None,
        };
    }

    // Best-effort `<pdfpc>` metadata query for Polylux/Touying compatibility (Appendix A Option 1).
    let mut query_cmd = match resolved_typst_path.as_deref() {
        Some(path) => create_hidden_command(std::ffi::OsStr::new(path)),
        None => create_hidden_command(std::ffi::OsStr::new("typst")),
    };
    query_cmd
        .arg("query")
        .arg("--format")
        .arg("json")
        .arg("--field")
        .arg("value");
    let pdfpc_query_json = if append_common_typst_args(&mut query_cmd, options, file_path.parent()).is_ok() {
        query_cmd.arg(file_path).arg("<pdfpc>");
        run_command_with_timeout(&mut query_cmd, COMPILE_CMD_TIMEOUT, stop_flag)
            .ok()
            .and_then(|q_out| {
                if q_out.status.success() {
                    let text = String::from_utf8_lossy(&q_out.stdout).trim().to_string();
                    if !text.is_empty() && text != "[]" {
                        return Some(text);
                    }
                }
                None
            })
    } else {
        None
    };

    let evt = TypstCompileResultEvent {
        build_id,
        file_path: file_path_str,
        file_name,
        ok: true,
        duration_ms: started.elapsed().as_millis() as u64,
        byte_length: Some(byte_length),
        stderr: stderr_str,
        exit_code,
        pdfpc_query_json,
    };
    emit_compile_result(app, &evt, cancel_token);
    evt
}

pub(crate) fn stop_existing_watch(state: &TypstWatchState) {
    if let Ok(mut session) = state.session.lock() {
        session.generation = session.generation.wrapping_add(1);
        state
            .active_generation
            .store(session.generation, Ordering::SeqCst);
        if let Some(flag) = session.active_stop.take() {
            flag.store(true, Ordering::SeqCst);
        }
        session.watcher = None;
    }
}

pub(crate) fn begin_watch_session(state: &TypstWatchState) -> Result<WatchCancelToken, String> {
    let mut session = state.session.lock().map_err(|e| e.to_string())?;
    if let Some(flag) = session.active_stop.take() {
        flag.store(true, Ordering::SeqCst);
    }
    session.watcher = None;

    session.generation = session.generation.wrapping_add(1);
    let generation = session.generation;
    state.active_generation.store(generation, Ordering::SeqCst);

    let stop_flag = Arc::new(AtomicBool::new(false));
    session.active_stop = Some(Arc::clone(&stop_flag));

    Ok(WatchCancelToken {
        stop_flag,
        generation,
        active_generation: Arc::clone(&state.active_generation),
    })
}

fn install_watcher_if_current(
    state: &TypstWatchState,
    token: &WatchCancelToken,
    watcher: RecommendedWatcher,
) -> Result<bool, String> {
    let mut session = state.session.lock().map_err(|e| e.to_string())?;
    if session.generation != token.generation || token.is_cancelled() {
        return Ok(false);
    }
    session.watcher = Some(watcher);
    Ok(true)
}

#[tauri::command]
pub async fn check_typst_cli(
    window: WebviewWindow,
    typst_path: Option<String>,
) -> Result<TypstCliStatus, String> {
    ensure_main_window(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (mut cmd, resolved_path, source) = match resolve_typst_command(typst_path.as_deref()) {
            Ok(resolved) => resolved,
            Err(err) => {
                return TypstCliStatus {
                    available: false,
                    version: None,
                    path: normalize_custom_typst_path(typst_path.as_deref())
                        .map(|p| strip_windows_verbatim_prefix(&p)),
                    source: Some("custom".to_string()),
                    error: Some(err),
                };
            }
        };
        let display_path = resolved_path.map(|p| strip_windows_verbatim_prefix(&p));
        cmd.arg("--version");
        let out = run_command_with_timeout(&mut cmd, SHORT_CMD_TIMEOUT, None);
        match out {
            Ok(res) if res.status.success() => {
                let version = String::from_utf8_lossy(&res.stdout).trim().to_string();
                if !is_valid_typst_version_output(&version) {
                    return TypstCliStatus {
                        available: false,
                        version: None,
                        path: display_path,
                        source: Some(source.to_string()),
                        error: Some(format!(
                            "Executable did not report a valid Typst version (got: {:?})",
                            version
                        )),
                    };
                }
                TypstCliStatus {
                    available: true,
                    version: Some(version),
                    path: display_path,
                    source: Some(source.to_string()),
                    error: None,
                }
            }
            Ok(res) => {
                let stderr = String::from_utf8_lossy(&res.stderr).trim().to_string();
                let err_msg = if stderr.is_empty() {
                    format!("typst --version exited with status {}", res.status)
                } else {
                    stderr
                };
                TypstCliStatus {
                    available: false,
                    version: None,
                    path: display_path,
                    source: Some(source.to_string()),
                    error: Some(err_msg),
                }
            }
            Err(err) => TypstCliStatus {
                available: false,
                version: None,
                path: display_path,
                source: Some(source.to_string()),
                error: Some(err),
            },
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_typst_fonts(
    window: WebviewWindow,
    font_paths: Option<Vec<String>>,
    typst_path: Option<String>,
) -> Result<Vec<String>, String> {
    ensure_main_window(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (mut cmd, _, _) = resolve_typst_command(typst_path.as_deref())?;
        cmd.arg("fonts");
        if let Some(paths) = font_paths {
            for dir in paths {
                if let Some(resolved_dir) = resolve_typst_option_path(&dir, None)? {
                    cmd.arg("--font-path")
                        .arg(format_display_path(&resolved_dir));
                }
            }
        }
        let out = run_command_with_timeout(&mut cmd, SHORT_CMD_TIMEOUT, None)
            .map_err(|e| format!("Failed to run typst fonts: {e}"))?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(if stderr.is_empty() {
                format!("typst fonts exited with status {}", out.status)
            } else {
                stderr
            });
        }
        let mut set = BTreeSet::new();
        for line in String::from_utf8_lossy(&out.stdout).lines() {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                set.insert(trimmed.to_string());
            }
        }
        Ok(set.into_iter().collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pick_typst_file(
    window: WebviewWindow,
    app: AppHandle,
    allowed_paths: State<'_, AllowedPathsState>,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("Typst Source", &["typ"])
            .blocking_pick_file();
        picked.and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| e.to_string())?;

    match picked {
        Some(path) => {
            let canonical = allowed_paths.allow_path(&path)?;
            Ok(Some(format_display_path(&canonical)))
        }
        None => Ok(None),
    }
}

#[tauri::command]
pub async fn pick_typst_binary(
    window: WebviewWindow,
    app: AppHandle,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        let dialog = app
            .dialog()
            .file()
            .set_title("Select Typst executable")
            .add_filter("Executable", &["exe"]);
        #[cfg(not(windows))]
        let dialog = app.dialog().file().set_title("Select Typst executable");
        let picked = dialog.blocking_pick_file();
        Ok(picked.and_then(|fp| fp.into_path().ok().map(|p| format_display_path(&p))))
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn resolve_dialog_default_directory(default_path: Option<&str>) -> Option<PathBuf> {
    let trimmed = default_path?.trim();
    if trimmed.is_empty() || is_windows_unc_path_str(trimmed) {
        return None;
    }
    let normalized = strip_windows_verbatim_prefix(trimmed);
    let normalized_trimmed = normalized.trim();
    if normalized_trimmed.is_empty() || is_windows_unc_path_str(normalized_trimmed) {
        return None;
    }
    let candidate = PathBuf::from(normalized_trimmed);
    let meta = std::fs::symlink_metadata(&candidate).ok()?;
    if meta.file_type().is_symlink() {
        return None;
    }
    if meta.is_dir() {
        return Some(candidate);
    }
    if meta.is_file() {
        if let Some(parent) = candidate.parent() {
            if let Ok(parent_meta) = std::fs::symlink_metadata(parent) {
                if !parent_meta.file_type().is_symlink() && parent_meta.is_dir() {
                    return Some(parent.to_path_buf());
                }
            }
        }
    }
    None
}

#[tauri::command]
pub async fn pick_directory(
    window: WebviewWindow,
    app: AppHandle,
    title: Option<String>,
    default_path: Option<String>,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app.dialog().file();
        if let Some(t) = title.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            dialog = dialog.set_title(t);
        }
        if let Some(dir) = resolve_dialog_default_directory(default_path.as_deref()) {
            dialog = dialog.set_directory(dir);
        }
        let picked = dialog.blocking_pick_folder();
        Ok(picked.and_then(|fp| fp.into_path().ok().map(|p| format_display_path(&p))))
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn validate_allowed_typst_file(
    allowed: &AllowedPathsState,
    raw_file_path: &str,
) -> Result<PathBuf, String> {
    if is_windows_unc_path_str(raw_file_path) {
        return Err(format!(
            "Windows UNC network paths are not allowed: {}",
            raw_file_path.trim()
        ));
    }
    let normalized_file_path = strip_windows_verbatim_prefix(raw_file_path);
    let trimmed = normalized_file_path.trim();
    if trimmed.is_empty() {
        return Err("Typst file path is empty.".to_string());
    }
    let target = PathBuf::from(trimmed);
    let canonical = validate_non_symlink_regular_file(&target)?;
    if !allowed.is_allowed_canonical(&canonical)? {
        return Err(format!(
            "Access denied: Typst file path is not authorized ({})",
            raw_file_path
        ));
    }
    Ok(canonical)
}

#[tauri::command]
pub async fn start_typst_watch(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, TypstWatchState>,
    allowed_paths: State<'_, AllowedPathsState>,
    file_path: String,
    options: Option<TypstCompileOptions>,
) -> Result<(), String> {
    ensure_main_window(&window)?;

    let canonical = match validate_allowed_typst_file(&allowed_paths, &file_path) {
        Ok(path) => path,
        Err(err) => {
            stop_existing_watch(&state);
            return Err(err);
        }
    };
    let compile_opts = options.unwrap_or_default();

    let parent_dir = canonical
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));

    let resolved_root_opt = match compile_opts.root.as_deref() {
        Some(raw_root) => match resolve_typst_option_path(raw_root, Some(&parent_dir)) {
            Ok(resolved) => resolved,
            Err(err) => {
                stop_existing_watch(&state);
                return Err(err);
            }
        },
        None => None,
    };
    if let Some(font_paths) = &compile_opts.font_paths {
        for dir in font_paths {
            if let Err(err) = resolve_typst_option_path(dir, Some(&parent_dir)) {
                stop_existing_watch(&state);
                return Err(err);
            }
        }
    }

    let cancel_token = begin_watch_session(&state)?;

    let last_good_pdf = Arc::clone(&state.last_good_pdf);
    let build_counter = Arc::clone(&state.build_counter);

    let app_init = app.clone();
    let canonical_init = canonical.clone();
    let opts_init = compile_opts.clone();
    let pdf_init = Arc::clone(&last_good_pdf);
    let counter_init = Arc::clone(&build_counter);
    let token_init = cancel_token.clone();
    tauri::async_runtime::spawn_blocking(move || {
        compile_typst_blocking(
            &app_init,
            &pdf_init,
            &counter_init,
            &canonical_init,
            &opts_init,
            Some(&token_init),
        );
    })
    .await
    .map_err(|e| e.to_string())?;

    if cancel_token.is_cancelled() {
        return Ok(());
    }

    let valid_root_dir = resolved_root_opt
        .filter(|p| {
            std::fs::symlink_metadata(p)
                .map(|m| !m.file_type().is_symlink() && m.is_dir())
                .unwrap_or(false)
        })
        .map(|p| std::fs::canonicalize(&p).unwrap_or(p));

    let watch_dirs = resolve_watch_directories(&parent_dir, valid_root_dir.as_deref());
    let watch_roots_for_filter = watch_dirs.clone();

    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = RecommendedWatcher::new(
        move |res: Result<Event, notify::Error>| {
            match handle_notify_watch_result(res, &watch_roots_for_filter) {
                Ok(true) => {
                    let _ = tx.send(());
                }
                Ok(false) => {}
                Err(msg) => {
                    eprintln!("[typst-watch] {msg}");
                }
            }
        },
        Config::default(),
    )
    .map_err(|e| format!("Failed to create file watcher: {e}"))?;

    watch_directories_with(&watch_dirs, |dir| {
        watcher.watch(dir, RecursiveMode::Recursive)
    })?;

    if !install_watcher_if_current(&state, &cancel_token, watcher)? {
        return Ok(());
    }

    std::thread::spawn(move || {
        let debounce = Duration::from_millis(250);
        while !cancel_token.is_cancelled() {
            match rx.recv_timeout(Duration::from_millis(250)) {
                Ok(()) => {
                    while rx.recv_timeout(debounce).is_ok() {
                        if cancel_token.is_cancelled() {
                            return;
                        }
                    }
                    if cancel_token.is_cancelled() {
                        return;
                    }
                    compile_typst_blocking(
                        &app,
                        &last_good_pdf,
                        &build_counter,
                        &canonical,
                        &compile_opts,
                        Some(&cancel_token),
                    );
                }
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
    });

    Ok(())
}

fn handle_notify_watch_result(
    res: Result<Event, notify::Error>,
    watch_roots: &[PathBuf],
) -> Result<bool, String> {
    match res {
        Ok(event) => Ok(event
            .paths
            .iter()
            .any(|p| is_relevant_watch_path_in_roots(p, watch_roots))),
        Err(err) => Err(format!("Typst file watcher error: {err}")),
    }
}

fn watch_directories_with<F>(watch_dirs: &[PathBuf], mut watch_fn: F) -> Result<(), String>
where
    F: FnMut(&Path) -> Result<(), notify::Error>,
{
    for (idx, dir) in watch_dirs.iter().enumerate() {
        if let Err(err) = watch_fn(dir) {
            let label = if idx == 0 {
                "primary"
            } else {
                "secondary (--root)"
            };
            let msg = format!(
                "Failed to watch {label} directory '{}': {err}",
                dir.display()
            );
            eprintln!("[typst-watch] {msg}");
            return Err(msg);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn stop_typst_watch(
    window: WebviewWindow,
    state: State<'_, TypstWatchState>,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    stop_existing_watch(&state);
    Ok(())
}

#[tauri::command]
pub async fn read_compiled_pdf(
    window: WebviewWindow,
    state: State<'_, TypstWatchState>,
) -> Result<tauri::ipc::Response, String> {
    ensure_main_window(&window)?;
    let bytes = state
        .last_good_pdf
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or_else(|| "No compiled PDF available yet.".to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_temp_dir(prefix: &str) -> PathBuf {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("{prefix}-{}-{unique}", std::process::id()))
    }

    #[test]
    fn filters_watched_extensions_and_ignored_dirs() {
        assert!(is_relevant_watch_path(Path::new("deck/slides.typ")));
        assert!(is_relevant_watch_path(Path::new("deck/refs.bib")));
        assert!(is_relevant_watch_path(Path::new("deck/fig.png")));
        assert!(!is_relevant_watch_path(Path::new("deck/slides.pdf")));
        assert!(!is_relevant_watch_path(Path::new("deck/.git/index")));
        assert!(!is_relevant_watch_path(Path::new("deck/node_modules/a.typ")));
        assert!(!is_relevant_watch_path(Path::new("deck/target/tmp.typ")));
    }

    #[test]
    fn allows_watch_root_under_hidden_or_target_parent_dir() {
        let root = Path::new("/home/user/.workspace/target/talk");
        assert!(is_relevant_watch_path_in_root(
            Path::new("/home/user/.workspace/target/talk/slides.typ"),
            root
        ));
        assert!(!is_relevant_watch_path_in_root(
            Path::new("/home/user/.workspace/target/talk/.git/a.typ"),
            root
        ));
        assert!(!is_relevant_watch_path_in_root(
            Path::new("/home/user/.workspace/target/talk/target/out.typ"),
            root
        ));
    }

    #[test]
    fn resolves_typst_binary_from_fallback_dir() {
        let root = unique_temp_dir("tp-typst-resolve");
        let first_dir = root.join("empty");
        let second_dir = root.join("fallback");
        std::fs::create_dir_all(&first_dir).unwrap();
        std::fs::create_dir_all(&second_dir).unwrap();

        let binary = second_dir.join(TYPST_EXE_NAME);
        std::fs::write(&binary, b"stub").unwrap();

        let resolved = resolve_typst_in_dirs(&[first_dir, second_dir], TYPST_EXE_NAME);
        assert_eq!(resolved.as_deref(), Some(binary.as_path()));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn returns_none_when_typst_binary_missing() {
        let empty_dir = unique_temp_dir("tp-typst-missing");
        std::fs::create_dir_all(&empty_dir).unwrap();

        let resolved = resolve_typst_in_dirs(&[empty_dir.clone()], TYPST_EXE_NAME);
        assert!(resolved.is_none());

        let _ = std::fs::remove_dir_all(&empty_dir);
    }

    #[test]
    fn normalizes_custom_typst_path_quotes_and_whitespace() {
        assert_eq!(normalize_custom_typst_path(None), None);
        assert_eq!(normalize_custom_typst_path(Some("")), None);
        assert_eq!(normalize_custom_typst_path(Some("   ")), None);
        assert_eq!(normalize_custom_typst_path(Some("\"\"")), None);
        assert_eq!(normalize_custom_typst_path(Some("  '  '  ")), None);
        assert_eq!(
            normalize_custom_typst_path(Some("  \"/usr/local/bin/typst\"  ")),
            Some("/usr/local/bin/typst".to_string())
        );
        assert_eq!(
            normalize_custom_typst_path(Some("'/opt/homebrew/bin/typst'")),
            Some("/opt/homebrew/bin/typst".to_string())
        );
    }

    #[test]
    fn rejects_relative_custom_typst_path() {
        let err_bare = validate_custom_typst_path("typst").unwrap_err();
        assert!(err_bare.contains("absolute path"));

        let err_rel = validate_custom_typst_path("./bin/typst").unwrap_err();
        assert!(err_rel.contains("absolute path"));

        let err_parent = validate_custom_typst_path("../typst").unwrap_err();
        assert!(err_parent.contains("absolute path"));
    }

    #[test]
    fn validates_windows_exe_extension_helper() {
        assert!(validate_windows_exe_extension(Path::new("/tools/typst.exe")).is_ok());
        assert!(validate_windows_exe_extension(Path::new("/tools/TYPST.EXE")).is_ok());
        assert!(validate_windows_exe_extension(Path::new("/tools/Typst.Exe")).is_ok());

        assert!(validate_windows_exe_extension(Path::new("/tools/typst.bat")).is_err());
        assert!(validate_windows_exe_extension(Path::new("/tools/typst.cmd")).is_err());
        assert!(validate_windows_exe_extension(Path::new("/tools/typst.txt")).is_err());
        assert!(validate_windows_exe_extension(Path::new("/tools/typst")).is_err());
    }

    #[test]
    fn rejects_missing_custom_typst_path_without_fallback() {
        let root = unique_temp_dir("tp-typst-custom-missing");
        let missing = root.join(TYPST_EXE_NAME);
        let err = resolve_typst_command(Some(&missing.to_string_lossy())).unwrap_err();
        assert!(err.contains("not found"));
    }

    #[test]
    fn rejects_directory_custom_typst_path_with_hint() {
        let dir = unique_temp_dir("tp-typst-custom-dir");
        std::fs::create_dir_all(&dir).unwrap();

        let err_empty = validate_custom_typst_path(&dir.to_string_lossy()).unwrap_err();
        assert!(err_empty.contains("directory"));
        assert!(!err_empty.contains("try "));

        let child = dir.join(TYPST_EXE_NAME);
        std::fs::write(&child, b"stub").unwrap();
        let err_with_child = validate_custom_typst_path(&dir.to_string_lossy()).unwrap_err();
        assert!(err_with_child.contains("directory"));
        assert!(err_with_child.contains(&child.to_string_lossy().to_string()));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn validates_executable_custom_typst_path_and_returns_custom_source() {
        let dir = unique_temp_dir("tp-typst-custom-exec");
        std::fs::create_dir_all(&dir).unwrap();
        let binary = dir.join(TYPST_EXE_NAME);
        std::fs::write(&binary, b"#!/bin/sh\necho 'typst 0.14.2'\n").unwrap();

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o644)).unwrap();
            let err = validate_custom_typst_path(&binary.to_string_lossy()).unwrap_err();
            assert!(err.contains("not executable"));

            std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();

            let (_, resolved, source) =
                resolve_typst_command(Some(&format!("  \"{}\"  ", binary.to_string_lossy())))
                    .unwrap();
            assert_eq!(resolved.as_deref(), Some(binary.to_string_lossy().as_ref()));
            assert_eq!(source, "custom");
        }

        #[cfg(not(unix))]
        {
            let validated = validate_custom_typst_path(&binary.to_string_lossy()).unwrap();
            assert_eq!(validated, binary);
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_custom_typst_binary_with_invalid_version_output() {
        use std::os::unix::fs::PermissionsExt;
        let dir = unique_temp_dir("tp-typst-invalid-ver");
        std::fs::create_dir_all(&dir).unwrap();
        let binary = dir.join(TYPST_EXE_NAME);
        std::fs::write(&binary, b"#!/bin/sh\necho 'git version 2.45.0'\n").unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();

        let err = resolve_typst_command(Some(&binary.to_string_lossy())).unwrap_err();
        assert!(err.contains("valid Typst version"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolves_auto_source_when_custom_path_empty_or_none() {
        let (_, _, source_none) = resolve_typst_command(None).unwrap();
        assert_eq!(source_none, "auto");

        let (_, _, source_blank) = resolve_typst_command(Some("   ")).unwrap();
        assert_eq!(source_blank, "auto");
    }

    #[test]
    fn validates_typst_version_output_prefix() {
        assert!(is_valid_typst_version_output("typst 0.14.2 (abc1234)"));
        assert!(is_valid_typst_version_output("  Typst 0.13.1\n"));
        assert!(!is_valid_typst_version_output("git version 2.45.0"));
        assert!(!is_valid_typst_version_output(""));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_non_regular_file_custom_typst_path() {
        let err = validate_custom_typst_path("/dev/null").unwrap_err();
        assert!(err.contains("not a regular file"));
    }

    #[test]
    fn aborts_immediately_when_stop_flag_already_true() {
        let stop_flag = Arc::new(AtomicBool::new(true));
        let mut cmd =
            create_hidden_command(std::ffi::OsStr::new("nonexistent-binary-for-cancel-test"));
        let err =
            run_command_with_timeout(&mut cmd, Duration::from_secs(5), Some(&stop_flag)).unwrap_err();
        assert!(err.contains("cancelled"));
    }

    #[cfg(unix)]
    #[test]
    fn kills_command_when_timeout_expires() {
        let mut cmd = create_hidden_command(std::ffi::OsStr::new("sleep"));
        cmd.arg("5");
        let started = Instant::now();
        let err =
            run_command_with_timeout(&mut cmd, Duration::from_millis(100), None).unwrap_err();
        assert!(err.contains("timed out"));
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "command should have been killed promptly, elapsed: {:?}",
            started.elapsed()
        );
    }

    #[cfg(unix)]
    #[test]
    fn returns_promptly_on_timeout_even_when_grandchild_holds_pipes() {
        let mut cmd = create_hidden_command(std::ffi::OsStr::new("sh"));
        cmd.arg("-c").arg("sleep 3 & sleep 3");
        let started = Instant::now();
        let err =
            run_command_with_timeout(&mut cmd, Duration::from_millis(100), None).unwrap_err();
        assert!(err.contains("timed out"));
        assert!(
            started.elapsed() < Duration::from_secs(1),
            "timeout must not block on stdout/stderr reader threads, elapsed: {:?}",
            started.elapsed()
        );
    }

    #[cfg(unix)]
    #[test]
    fn kills_command_when_stop_flag_is_set() {
        let stop_flag = Arc::new(AtomicBool::new(false));
        let flag_setter = Arc::clone(&stop_flag);
        let handle = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            flag_setter.store(true, Ordering::SeqCst);
        });

        let mut cmd = create_hidden_command(std::ffi::OsStr::new("sleep"));
        cmd.arg("5");
        let started = Instant::now();
        let err =
            run_command_with_timeout(&mut cmd, Duration::from_secs(5), Some(&stop_flag)).unwrap_err();
        let _ = handle.join();
        assert!(err.contains("cancelled"));
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "command should have been cancelled promptly, elapsed: {:?}",
            started.elapsed()
        );
    }

    #[test]
    fn begin_watch_session_atomically_cancels_previous_session_and_bumps_generation() {
        let state = TypstWatchState::default();
        let first = begin_watch_session(&state).unwrap();
        assert_eq!(first.generation, 1);
        assert!(!first.is_cancelled());

        let second = begin_watch_session(&state).unwrap();
        assert_eq!(second.generation, 2);
        assert!(first.stop_flag.load(Ordering::SeqCst));
        assert!(first.is_cancelled());
        assert!(!second.is_cancelled());

        stop_existing_watch(&state);
        assert!(second.stop_flag.load(Ordering::SeqCst));
        assert!(second.is_cancelled());
    }

    #[test]
    fn blocks_stale_last_good_pdf_update_after_session_superseded_or_stopped() {
        let state = TypstWatchState::default();
        let first = begin_watch_session(&state).unwrap();
        assert!(store_last_good_pdf_if_active(
            &state.last_good_pdf,
            b"%PDF-first".to_vec(),
            Some(&first),
        ));
        assert_eq!(
            state.last_good_pdf.lock().unwrap().as_deref(),
            Some(b"%PDF-first".as_slice())
        );

        let second = begin_watch_session(&state).unwrap();
        // Stale first session must not overwrite last_good_pdf.
        assert!(!store_last_good_pdf_if_active(
            &state.last_good_pdf,
            b"%PDF-stale".to_vec(),
            Some(&first),
        ));
        assert_eq!(
            state.last_good_pdf.lock().unwrap().as_deref(),
            Some(b"%PDF-first".as_slice())
        );

        // Active second session can update last_good_pdf.
        assert!(store_last_good_pdf_if_active(
            &state.last_good_pdf,
            b"%PDF-second".to_vec(),
            Some(&second),
        ));
        assert_eq!(
            state.last_good_pdf.lock().unwrap().as_deref(),
            Some(b"%PDF-second".as_slice())
        );

        stop_existing_watch(&state);
        assert!(!store_last_good_pdf_if_active(
            &state.last_good_pdf,
            b"%PDF-after-stop".to_vec(),
            Some(&second),
        ));
        assert_eq!(
            state.last_good_pdf.lock().unwrap().as_deref(),
            Some(b"%PDF-second".as_slice())
        );
    }

    #[test]
    fn deserializes_compile_options_camel_case_and_serializes_status_source() {
        let opts: TypstCompileOptions =
            serde_json::from_str(r#"{"typstPath":"/opt/bin/typst"}"#).unwrap();
        assert_eq!(opts.typst_path.as_deref(), Some("/opt/bin/typst"));

        let default_opts: TypstCompileOptions = serde_json::from_str("{}").unwrap();
        assert_eq!(default_opts.typst_path, None);

        let status = TypstCliStatus {
            available: true,
            version: Some("typst 0.14.2".to_string()),
            path: Some("/opt/bin/typst".to_string()),
            source: Some("custom".to_string()),
            error: None,
        };
        let json = serde_json::to_value(&status).unwrap();
        assert_eq!(json["source"], "custom");
        assert_eq!(json["available"], true);
    }

    #[test]
    fn resolves_dialog_default_directory_from_dir_file_missing_empty_and_verbatim_paths() {
        let root = unique_temp_dir("tp-dialog-default-dir");
        std::fs::create_dir_all(&root).unwrap();
        let sample_file = root.join("slides.typ");
        std::fs::write(&sample_file, "= Slide").unwrap();
        let missing = root.join("does-not-exist");

        assert_eq!(
            resolve_dialog_default_directory(Some(&root.to_string_lossy())),
            Some(root.clone())
        );
        assert_eq!(
            resolve_dialog_default_directory(Some(&sample_file.to_string_lossy())),
            Some(root.clone())
        );
        assert_eq!(
            resolve_dialog_default_directory(Some(&missing.to_string_lossy())),
            None
        );
        assert_eq!(resolve_dialog_default_directory(Some("")), None);
        assert_eq!(resolve_dialog_default_directory(Some("   ")), None);
        assert_eq!(resolve_dialog_default_directory(None), None);

        let verbatim_dir = format!(r"\\?\{}", root.to_string_lossy());
        assert_eq!(
            resolve_dialog_default_directory(Some(&verbatim_dir)),
            Some(root.clone())
        );
        let verbatim_file = format!(r"\\?\{}", sample_file.to_string_lossy());
        assert_eq!(
            resolve_dialog_default_directory(Some(&verbatim_file)),
            Some(root.clone())
        );
        let quoted_dir = format!(r#"  "{}"  "#, root.to_string_lossy());
        assert_eq!(
            resolve_dialog_default_directory(Some(&quoted_dir)),
            Some(root.clone())
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn resolves_watch_directories_without_windows_verbatim_duplicates_and_respects_ancestry() {
        // Same directory with and without Windows verbatim prefix (\\?\) and case/slash differences
        let dirs = resolve_watch_directories(
            Path::new(r"\\?\C:\Users\Me\Proj\Decks"),
            Some(Path::new(r"c:/users/me/proj/decks/")),
        );
        assert_eq!(dirs.len(), 1);
        assert_eq!(dirs[0], PathBuf::from(r"\\?\C:\Users\Me\Proj\Decks"));

        // When --root is an ancestor of parent_dir, watching --root recursively covers both
        let dirs_ancestor = resolve_watch_directories(
            Path::new(r"\\?\C:\Users\Me\Proj\Decks"),
            Some(Path::new(r"C:\Users\Me\Proj")),
        );
        assert_eq!(dirs_ancestor.len(), 1);
        assert_eq!(dirs_ancestor[0], PathBuf::from(r"C:\Users\Me\Proj"));

        // When --root is a child of parent_dir, watching parent_dir recursively covers both
        let dirs_child = resolve_watch_directories(
            Path::new("/work/proj"),
            Some(Path::new("/work/proj/sub")),
        );
        assert_eq!(dirs_child.len(), 1);
        assert_eq!(dirs_child[0], PathBuf::from("/work/proj"));

        // Disjoint directories watch both
        let dirs_disjoint = resolve_watch_directories(
            Path::new("/work/decks"),
            Some(Path::new("/work/shared")),
        );
        assert_eq!(dirs_disjoint.len(), 2);
        assert_eq!(dirs_disjoint[0], PathBuf::from("/work/decks"));
        assert_eq!(dirs_disjoint[1], PathBuf::from("/work/shared"));
    }

    #[test]
    fn filters_watch_paths_across_root_and_parent_including_hidden_ancestors() {
        // Project lives inside a dot-prefixed ancestor directory (e.g. .hidden-workspace)
        let watch_roots = resolve_watch_directories(
            Path::new("/home/.hidden-workspace/project/decks"),
            Some(Path::new("/home/.hidden-workspace/project")),
        );
        assert_eq!(watch_roots.len(), 1);

        // Shared file under --root (outside decks/) must NOT be ignored despite .hidden-workspace ancestor
        assert!(is_relevant_watch_path_in_roots(
            Path::new("/home/.hidden-workspace/project/shared/theme.typ"),
            &watch_roots,
        ));
        assert!(is_relevant_watch_path_in_roots(
            Path::new("/home/.hidden-workspace/project/decks/slides.typ"),
            &watch_roots,
        ));
        // Dot-prefixed directories inside --root (like .git) must still be ignored
        assert!(!is_relevant_watch_path_in_roots(
            Path::new("/home/.hidden-workspace/project/.git/index.typ"),
            &watch_roots,
        ));

        // Windows verbatim vs non-verbatim event path matching against watch_roots
        let win_roots = vec![PathBuf::from(r"\\?\C:\.hidden\Proj")];
        assert!(is_relevant_watch_path_in_roots(
            Path::new(r"C:\.hidden\Proj\shared\macros.typ"),
            &win_roots,
        ));
        assert!(!is_relevant_watch_path_in_roots(
            Path::new(r"C:\.hidden\Proj\.git\HEAD.typ"),
            &win_roots,
        ));
    }

    #[test]
    fn validates_allowed_typst_file_against_allowlist() {
        let root = unique_temp_dir("tp-typst-allowlist");
        let sub = root.join("sub");
        std::fs::create_dir_all(&sub).unwrap();
        let allowed_typ = root.join("slides.typ");
        let unauth_typ = root.join("secret.typ");
        std::fs::write(&allowed_typ, "= Allowed").unwrap();
        std::fs::write(&unauth_typ, "= Secret").unwrap();

        let allowed = AllowedPathsState::default();

        let err_unregistered =
            validate_allowed_typst_file(&allowed, &allowed_typ.to_string_lossy()).unwrap_err();
        assert!(err_unregistered.contains("not authorized"));

        let canonical_allowed = allowed.allow_path(&allowed_typ).unwrap();
        let validated =
            validate_allowed_typst_file(&allowed, &allowed_typ.to_string_lossy()).unwrap();
        assert_eq!(validated, canonical_allowed);

        // Normalized dot segments resolve to the registered canonical path
        let dot_path = sub.join("..").join("slides.typ");
        let validated_dot =
            validate_allowed_typst_file(&allowed, &dot_path.to_string_lossy()).unwrap();
        assert_eq!(validated_dot, canonical_allowed);

        // Unregistered sibling remains rejected
        let err_other =
            validate_allowed_typst_file(&allowed, &unauth_typ.to_string_lossy()).unwrap_err();
        assert!(err_other.contains("not authorized"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn resolves_relative_root_and_font_path_against_typst_file_parent() {
        let workspace = unique_temp_dir("tp-typst-rel-opts");
        let decks_dir = workspace.join("decks");
        let fonts_dir = workspace.join("shared").join("fonts");
        std::fs::create_dir_all(&decks_dir).unwrap();
        std::fs::create_dir_all(&fonts_dir).unwrap();

        let expected_workspace = std::fs::canonicalize(&workspace).unwrap();
        let expected_fonts = std::fs::canonicalize(&fonts_dir).unwrap();

        // Relative --root ".." resolves against decks_dir (the .typ parent), not process CWD
        let resolved_root = resolve_typst_option_path("..", Some(&decks_dir))
            .unwrap()
            .unwrap();
        assert_eq!(resolved_root, expected_workspace);

        // Relative --font-path "../shared/fonts" resolves against decks_dir
        let resolved_font = resolve_typst_option_path("../shared/fonts", Some(&decks_dir))
            .unwrap()
            .unwrap();
        assert_eq!(resolved_font, expected_fonts);

        // Absolute path is preserved without joining typ_file_parent
        let resolved_abs = resolve_typst_option_path(&fonts_dir.to_string_lossy(), Some(&decks_dir))
            .unwrap()
            .unwrap();
        assert_eq!(resolved_abs, expected_fonts);

        // Empty / whitespace returns None
        assert_eq!(resolve_typst_option_path("   ", Some(&decks_dir)).unwrap(), None);

        let _ = std::fs::remove_dir_all(&workspace);
    }

    #[test]
    fn rejects_windows_unc_paths_before_fs_access_in_typst_helpers() {
        let allowed = AllowedPathsState::default();
        for unc in [
            r"\\server\share\a.typ",
            r"\\?\UNC\server\share\a.typ",
            "//server/share/a.typ",
        ] {
            let err_custom = validate_custom_typst_path(unc).unwrap_err();
            assert!(
                err_custom.contains("UNC"),
                "validate_custom_typst_path failed for {unc}: {err_custom}"
            );

            let err_watch = validate_allowed_typst_file(&allowed, unc).unwrap_err();
            assert!(
                err_watch.contains("UNC"),
                "validate_allowed_typst_file failed for {unc}: {err_watch}"
            );

            let err_opt = resolve_typst_option_path(unc, Some(Path::new("/tmp"))).unwrap_err();
            assert!(
                err_opt.contains("UNC"),
                "resolve_typst_option_path failed for {unc}: {err_opt}"
            );

            assert_eq!(resolve_dialog_default_directory(Some(unc)), None);
        }
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_in_custom_typst_path_watch_target_and_dialog_dir() {
        use std::os::unix::fs::{symlink, PermissionsExt};

        let root = unique_temp_dir("tp-typst-symlink");
        let real_dir = root.join("real-dir");
        std::fs::create_dir_all(&real_dir).unwrap();

        let real_bin = real_dir.join(TYPST_EXE_NAME);
        std::fs::write(&real_bin, b"#!/bin/sh\necho 'typst 0.14.2'\n").unwrap();
        std::fs::set_permissions(&real_bin, std::fs::Permissions::from_mode(0o755)).unwrap();

        let link_bin = root.join("link-typst");
        symlink(&real_bin, &link_bin).unwrap();
        let err_bin = validate_custom_typst_path(&link_bin.to_string_lossy()).unwrap_err();
        assert!(err_bin.contains("Symbolic links are not allowed"));

        let real_typ = real_dir.join("slides.typ");
        std::fs::write(&real_typ, "= Hello").unwrap();
        let link_typ = root.join("link.typ");
        symlink(&real_typ, &link_typ).unwrap();

        let allowed = AllowedPathsState::default();
        allowed.allow_path(&real_typ).unwrap();
        let err_watch =
            validate_allowed_typst_file(&allowed, &link_typ.to_string_lossy()).unwrap_err();
        assert!(err_watch.contains("Symbolic links are not allowed"));

        let link_dir = root.join("link-dir");
        symlink(&real_dir, &link_dir).unwrap();
        assert_eq!(
            resolve_dialog_default_directory(Some(&link_dir.to_string_lossy())),
            None
        );
        assert_eq!(
            resolve_dialog_default_directory(Some(&link_typ.to_string_lossy())),
            None
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn read_pipe_capped_truncates_at_limit_and_drains_remaining() {
        let payload = vec![b'a'; 20_000];
        let capped = read_pipe_capped(std::io::Cursor::new(payload), 1024);
        assert_eq!(capped.len(), 1024);
        assert!(capped.iter().all(|&b| b == b'a'));
    }

    #[test]
    fn read_compiled_pdf_capped_enforces_size_limit_and_isolated_dir() {
        let (dir, pdf) = create_isolated_temp_pdf_path(42).unwrap();
        assert!(dir.is_dir());
        std::fs::write(&pdf, b"%PDF-1.4
1234567890").unwrap();

        let ok_bytes = read_compiled_pdf_capped(&pdf, 64).unwrap();
        assert_eq!(ok_bytes, b"%PDF-1.4
1234567890");

        let err = read_compiled_pdf_capped(&pdf, 8).unwrap_err();
        assert!(err.contains("exceeds maximum allowed size"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn windows_resolves_relative_options_and_rejects_unc_and_missing_exe() {
        let workspace = unique_temp_dir("tp-typst-win-opts");
        let deck_dir = workspace.join("slides");
        let fonts_dir = deck_dir.join("fonts");
        std::fs::create_dir_all(&fonts_dir).unwrap();

        let resolved_fonts = resolve_typst_option_path(r".\fonts", Some(&deck_dir))
            .unwrap()
            .expect("relative fonts path should resolve");
        assert_eq!(
            std::fs::canonicalize(&resolved_fonts).unwrap(),
            std::fs::canonicalize(&fonts_dir).unwrap()
        );

        let err_unc = validate_custom_typst_path(r"\\server\share\typst.exe").unwrap_err();
        assert!(err_unc.contains("UNC"));

        let missing = workspace.join("missing-typst.exe");
        let err_missing = validate_custom_typst_path(&missing.to_string_lossy()).unwrap_err();
        assert!(
            err_missing.contains("does not exist")
                || err_missing.contains("not found")
                || err_missing.contains("inspect")
        );

        let _ = std::fs::remove_dir_all(&workspace);
    }

    #[test]
    fn handle_notify_watch_result_surfaces_notify_errors_and_filters_paths() {
        let root = unique_temp_dir("tp-typst-notify-res");
        let typ_file = root.join("slides.typ");
        let roots = vec![root.clone()];

        let err = handle_notify_watch_result(
            Err(notify::Error::generic("simulated notify failure")),
            &roots,
        )
        .unwrap_err();
        assert!(err.contains("Typst file watcher error"));
        assert!(err.contains("simulated notify failure"));

        let mut relevant_event = Event::default();
        relevant_event.paths.push(typ_file);
        assert_eq!(
            handle_notify_watch_result(Ok(relevant_event), &roots).unwrap(),
            true
        );

        let mut irrelevant_event = Event::default();
        irrelevant_event.paths.push(root.join("notes.tmp"));
        assert_eq!(
            handle_notify_watch_result(Ok(irrelevant_event), &roots).unwrap(),
            false
        );
    }

    #[test]
    fn watch_directories_with_reports_primary_and_secondary_watch_failures() {
        let primary = PathBuf::from("primary-dir");
        let secondary = PathBuf::from("secondary-root");
        let dirs = vec![primary.clone(), secondary.clone()];

        let ok = watch_directories_with(&dirs, |_| Ok(()));
        assert!(ok.is_ok());

        let err_primary = watch_directories_with(&dirs, |dir| {
            if dir == primary.as_path() {
                Err(notify::Error::generic("primary denied"))
            } else {
                Ok(())
            }
        })
        .unwrap_err();
        assert!(err_primary.contains("primary"));
        assert!(err_primary.contains("primary denied"));

        let err_secondary = watch_directories_with(&dirs, |dir| {
            if dir == secondary.as_path() {
                Err(notify::Error::generic("root dir inaccessible"))
            } else {
                Ok(())
            }
        })
        .unwrap_err();
        assert!(err_secondary.contains("secondary (--root)"));
        assert!(err_secondary.contains("root dir inaccessible"));
    }
}
