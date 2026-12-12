use crate::commands::{ensure_main_window, format_display_path};
use serde::Serialize;
use std::collections::HashSet;
use std::fs::{File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

pub const MAX_TEXT_FILE_BYTES: u64 = 10 * 1024 * 1024; // 10 MiB
pub const MAX_BINARY_FILE_BYTES: u64 = 200 * 1024 * 1024; // 200 MiB

#[derive(Default, Clone)]
pub struct AllowedPathsState(pub Arc<Mutex<HashSet<PathBuf>>>);

impl AllowedPathsState {
    pub fn allow_path(&self, path: &Path) -> Result<PathBuf, String> {
        let canonical = validate_non_symlink_regular_file(path)?;
        let mut guard = self.0.lock().map_err(|e| e.to_string())?;
        guard.insert(canonical.clone());
        Ok(canonical)
    }

    pub fn is_allowed_canonical(&self, canonical: &Path) -> Result<bool, String> {
        let guard = self.0.lock().map_err(|e| e.to_string())?;
        Ok(guard.contains(canonical))
    }
}

pub fn is_windows_unc_path_str(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    let s = if trimmed.len() >= 2
        && ((trimmed.starts_with('"') && trimmed.ends_with('"'))
            || (trimmed.starts_with('\'') && trimmed.ends_with('\'')))
    {
        trimmed[1..trimmed.len() - 1].trim()
    } else {
        trimmed
    };

    let bytes = s.as_bytes();
    if bytes.len() < 2 {
        return false;
    }

    let is_sep = |b: u8| b == b'\\' || b == b'/';
    if !is_sep(bytes[0]) || !is_sep(bytes[1]) {
        return false;
    }

    // Handle extended-length / device prefixes: \\?\, \\.\, //?/, //./
    if bytes.len() >= 4 && (bytes[2] == b'?' || bytes[2] == b'.') && is_sep(bytes[3]) {
        let rest = &s[4..];
        if rest.len() >= 4
            && rest.as_bytes()[..3].eq_ignore_ascii_case(b"UNC")
            && is_sep(rest.as_bytes()[3])
        {
            return true;
        }
        return is_windows_unc_path_str(rest);
    }

    // Pure POSIX triple-or-more leading slashes (e.g. "///tmp/foo") are local paths,
    // whereas "\\server\share", "//server/share", "\/server\share", "/\server/share" are UNC.
    if bytes[0] == b'/' && bytes[1] == b'/' && bytes.get(2) == Some(&b'/') {
        return false;
    }

    true
}

pub fn is_windows_unc_path(path: &Path) -> bool {
    is_windows_unc_path_str(&path.to_string_lossy())
}

pub fn reject_windows_unc_path(path: &Path) -> Result<(), String> {
    if is_windows_unc_path(path) {
        return Err(format!(
            "Windows UNC network paths are not allowed: {}",
            path.display()
        ));
    }
    Ok(())
}

pub fn validate_non_symlink_regular_file(path: &Path) -> Result<PathBuf, String> {
    reject_windows_unc_path(path)?;
    let meta = std::fs::symlink_metadata(path)
        .map_err(|e| format!("Failed to inspect {}: {e}", path.display()))?;
    if meta.file_type().is_symlink() {
        return Err(format!("Symbolic links are not allowed: {}", path.display()));
    }
    if !meta.is_file() {
        return Err(format!("Path is not a regular file: {}", path.display()));
    }
    std::fs::canonicalize(path)
        .map_err(|e| format!("Failed to resolve canonical path for {}: {e}", path.display()))
}

fn resolve_non_symlink_write_path(path: &Path) -> Result<PathBuf, String> {
    reject_windows_unc_path(path)?;
    match std::fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() {
                return Err(format!("Symbolic links are not allowed: {}", path.display()));
            }
            if !meta.is_file() {
                return Err(format!("Path is not a regular file: {}", path.display()));
            }
            std::fs::canonicalize(path).map_err(|e| {
                format!(
                    "Failed to resolve canonical path for {}: {e}",
                    path.display()
                )
            })
        }
        Err(err) if err.kind() == ErrorKind::NotFound => {
            let parent = path
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .ok_or_else(|| format!("Missing parent directory for {}", path.display()))?;
            let file_name = path
                .file_name()
                .filter(|name| !name.is_empty())
                .ok_or_else(|| format!("Invalid target file name: {}", path.display()))?;
            let canonical_parent = std::fs::canonicalize(parent).map_err(|e| {
                format!(
                    "Failed to resolve parent directory for {}: {e}",
                    path.display()
                )
            })?;
            Ok(canonical_parent.join(file_name))
        }
        Err(err) => Err(format!("Failed to inspect {}: {err}", path.display())),
    }
}

fn read_file_bounded(canonical: &Path, max_bytes: u64) -> Result<Vec<u8>, String> {
    let file = File::open(canonical)
        .map_err(|e| format!("Failed to open {}: {e}", canonical.display()))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("Failed to read metadata for {}: {e}", canonical.display()))?;
    if !meta.is_file() {
        return Err(format!(
            "Path is not a regular file: {}",
            canonical.display()
        ));
    }
    if meta.len() > max_bytes {
        return Err(format!(
            "File {} exceeds maximum allowed size of {} bytes",
            canonical.display(),
            max_bytes
        ));
    }

    let mut buf = Vec::with_capacity(meta.len().min(max_bytes) as usize);
    file.take(max_bytes.saturating_add(1))
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed to read {}: {e}", canonical.display()))?;
    if (buf.len() as u64) > max_bytes {
        return Err(format!(
            "File {} exceeds maximum allowed size of {} bytes",
            canonical.display(),
            max_bytes
        ));
    }
    Ok(buf)
}

pub fn read_allowed_text_file(
    allowed: &AllowedPathsState,
    path: &Path,
    max_bytes: u64,
) -> Result<String, String> {
    let canonical = validate_non_symlink_regular_file(path)?;
    if !allowed.is_allowed_canonical(&canonical)? {
        return Err(format!(
            "Access denied: file path is not authorized ({})",
            path.display()
        ));
    }
    let bytes = read_file_bounded(&canonical, max_bytes)?;
    String::from_utf8(bytes)
        .map_err(|e| format!("File {} is not valid UTF-8: {e}", canonical.display()))
}

pub fn read_allowed_binary_file(
    allowed: &AllowedPathsState,
    path: &Path,
    max_bytes: u64,
) -> Result<Vec<u8>, String> {
    let canonical = validate_non_symlink_regular_file(path)?;
    if !allowed.is_allowed_canonical(&canonical)? {
        return Err(format!(
            "Access denied: file path is not authorized ({})",
            path.display()
        ));
    }
    read_file_bounded(&canonical, max_bytes)
}

pub fn write_allowed_markdown_file(
    allowed: &AllowedPathsState,
    path: &Path,
    content: &str,
    max_bytes: u64,
) -> Result<(), String> {
    if (content.len() as u64) > max_bytes {
        return Err(format!(
            "Content exceeds maximum allowed size of {} bytes",
            max_bytes
        ));
    }
    let canonical = resolve_non_symlink_write_path(path)?;
    if !allowed.is_allowed_canonical(&canonical)? {
        return Err(format!(
            "Access denied: file path is not authorized ({})",
            path.display()
        ));
    }
    write_markdown_file_atomic(&canonical, content)
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LaunchFileRequest {
    pub path: String,
    pub kind: String,
}

#[derive(Default)]
pub struct LaunchFileState(pub Mutex<Option<LaunchFileRequest>>);

impl LaunchFileState {
    pub fn from_env_args() -> Self {
        Self(Mutex::new(parse_launch_file_from_args(
            std::env::args().skip(1),
        )))
    }

    pub fn peek_path(&self) -> Option<String> {
        self.0
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().map(|req| req.path.clone()))
    }
}

pub fn parse_launch_file_from_args_with_cwd<I: IntoIterator<Item = String>>(
    args: I,
    cwd: Option<&Path>,
) -> Option<LaunchFileRequest> {
    for arg in args {
        let trimmed = arg.trim();
        if trimmed.is_empty() || trimmed.starts_with('-') {
            continue;
        }
        if is_windows_unc_path_str(trimmed) {
            continue;
        }
        let raw_path = Path::new(trimmed);
        let candidate = if raw_path.is_relative() {
            match cwd {
                Some(base) => {
                    if is_windows_unc_path(base) {
                        continue;
                    }
                    base.join(raw_path)
                }
                None => raw_path.to_path_buf(),
            }
        } else {
            raw_path.to_path_buf()
        };
        if is_windows_unc_path(&candidate) {
            continue;
        }
        let ext = candidate
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase());
        let kind = match ext.as_deref() {
            Some("typ") => "typ",
            Some("pdf") => "pdf",
            _ => continue,
        };
        let Ok(resolved) = validate_non_symlink_regular_file(&candidate) else {
            continue;
        };
        return Some(LaunchFileRequest {
            path: format_display_path(&resolved),
            kind: kind.to_string(),
        });
    }
    None
}

pub fn parse_launch_file_from_args<I: IntoIterator<Item = String>>(
    args: I,
) -> Option<LaunchFileRequest> {
    parse_launch_file_from_args_with_cwd(args, None)
}

pub fn is_allowed_markdown_write_path(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("md") | Some("markdown")
    )
}

#[tauri::command]
pub fn get_launch_file(
    window: WebviewWindow,
    state: State<'_, LaunchFileState>,
) -> Result<Option<LaunchFileRequest>, String> {
    ensure_main_window(&window)?;
    Ok(state.0.lock().ok().and_then(|mut guard| guard.take()))
}

#[tauri::command]
pub async fn pick_notes_file(
    window: WebviewWindow,
    app: AppHandle,
    allowed_paths: State<'_, AllowedPathsState>,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("Speaker Notes", &["md", "markdown", "json", "pdfpc"])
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
pub async fn read_local_text_file(
    window: WebviewWindow,
    allowed_paths: State<'_, AllowedPathsState>,
    path: String,
) -> Result<String, String> {
    ensure_main_window(&window)?;
    let allowed = allowed_paths.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        read_allowed_text_file(&allowed, Path::new(&path), MAX_TEXT_FILE_BYTES)
    })
    .await
    .map_err(|e| e.to_string())?
}

static ATOMIC_TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn create_unique_temp_file(
    parent_dir: &Path,
    target: &Path,
) -> Result<(PathBuf, std::fs::File), String> {
    let base_name = target
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("notes");
    let pid = std::process::id();

    for _ in 0..16 {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = ATOMIC_TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let tmp_path = parent_dir.join(format!(".{base_name}.tmp.{pid}.{nanos}.{seq}"));
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
        {
            Ok(file) => return Ok((tmp_path, file)),
            Err(err) if err.kind() == ErrorKind::AlreadyExists => continue,
            Err(err) => {
                return Err(format!(
                    "Failed to create temporary file for {}: {err}",
                    target.display()
                ));
            }
        }
    }

    Err(format!(
        "Failed to allocate a unique temporary file for {}",
        target.display()
    ))
}

fn rename_atomic_replace(tmp_path: &Path, target: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        // On Windows, std::fs::rename uses MOVEFILE_REPLACE_EXISTING / ReplaceIfExists
        // to replace an existing target without pre-deleting it, but antivirus scanners
        // or file watchers can briefly hold a handle (ERROR_ACCESS_DENIED=5 /
        // ERROR_SHARING_VIOLATION=32). Retry briefly before failing safely.
        let mut last_err: Option<std::io::Error> = None;
        for attempt in 0..4 {
            match std::fs::rename(tmp_path, target) {
                Ok(()) => return Ok(()),
                Err(err) => {
                    let is_transient = err.kind() == ErrorKind::PermissionDenied
                        || matches!(err.raw_os_error(), Some(5) | Some(32) | Some(33));
                    if is_transient && attempt < 3 {
                        last_err = Some(err);
                        std::thread::sleep(std::time::Duration::from_millis(15));
                        continue;
                    }
                    return Err(err);
                }
            }
        }
        Err(last_err.unwrap_or_else(|| {
            std::io::Error::new(ErrorKind::Other, "Failed to replace target file")
        }))
    }

    #[cfg(not(windows))]
    {
        std::fs::rename(tmp_path, target)
    }
}

pub fn write_text_file_atomic(target: &Path, content: &str) -> Result<(), String> {
    let parent_dir = match target.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent,
        _ => Path::new("."),
    };

    let (tmp_path, mut file) = create_unique_temp_file(parent_dir, target)?;

    let write_res = file
        .write_all(content.as_bytes())
        .and_then(|()| file.flush())
        .and_then(|()| file.sync_all());

    // Close the file handle before renaming (required on Windows) or removing.
    drop(file);

    if let Err(err) = write_res {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!("Failed to write {}: {err}", target.display()));
    }

    if let Err(err) = rename_atomic_replace(&tmp_path, target) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!("Failed to replace {}: {err}", target.display()));
    }

    Ok(())
}

pub fn write_markdown_file_atomic(target: &Path, content: &str) -> Result<(), String> {
    if !is_allowed_markdown_write_path(target) {
        return Err("Only .md or .markdown files can be overwritten directly.".to_string());
    }
    write_text_file_atomic(target, content)
}

#[tauri::command]
pub async fn write_local_text_file(
    window: WebviewWindow,
    allowed_paths: State<'_, AllowedPathsState>,
    path: String,
    content: String,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    let allowed = allowed_paths.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        write_allowed_markdown_file(&allowed, Path::new(&path), &content, MAX_TEXT_FILE_BYTES)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_local_binary_file(
    window: WebviewWindow,
    allowed_paths: State<'_, AllowedPathsState>,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    ensure_main_window(&window)?;
    let allowed = allowed_paths.inner().clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        read_allowed_binary_file(&allowed, Path::new(&path), MAX_BINARY_FILE_BYTES)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn rejects_non_markdown_write_paths() {
        assert!(is_allowed_markdown_write_path(Path::new("notes.md")));
        assert!(is_allowed_markdown_write_path(Path::new("notes.MARKDOWN")));
        assert!(!is_allowed_markdown_write_path(Path::new("slides.typ")));
        assert!(!is_allowed_markdown_write_path(Path::new("notes.json")));
        assert!(!is_allowed_markdown_write_path(Path::new("deck.pdf")));
    }

    #[test]
    fn parses_launch_file_ignoring_flags_and_missing_files() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let tmp_dir = std::env::temp_dir().join(format!("tp-launch-test-{unique}"));
        std::fs::create_dir_all(&tmp_dir).unwrap();
        let typ_path = tmp_dir.join("talk.typ");
        std::fs::write(&typ_path, "= Hello").unwrap();

        let parsed = parse_launch_file_from_args(vec![
            "--fullscreen".to_string(),
            "nonexistent.typ".to_string(),
            typ_path.to_string_lossy().to_string(),
        ]);

        assert!(parsed.is_some());
        let req = parsed.unwrap();
        assert_eq!(req.kind, "typ");
        assert!(req.path.ends_with("talk.typ"));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn resolves_relative_launch_file_against_cwd() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let tmp_dir = std::env::temp_dir().join(format!("tp-launch-cwd-test-{unique}"));
        let sub_dir = tmp_dir.join("slides");
        std::fs::create_dir_all(&sub_dir).unwrap();
        let pdf_path = sub_dir.join("deck.pdf");
        std::fs::write(&pdf_path, b"%PDF-1.4").unwrap();

        let parsed = parse_launch_file_from_args_with_cwd(
            vec!["slides/deck.pdf".to_string()],
            Some(tmp_dir.as_path()),
        );

        assert!(parsed.is_some());
        let req = parsed.unwrap();
        assert_eq!(req.kind, "pdf");
        assert!(req.path.ends_with("deck.pdf"));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    fn make_unique_test_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let seq = ATOMIC_TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("{prefix}-{unique}-{seq}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn list_entry_names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn writes_new_markdown_file_atomically_without_leaving_temp_files() {
        let tmp_dir = make_unique_test_dir("tp-atomic-new");
        let target = tmp_dir.join("notes.md");

        write_markdown_file_atomic(&target, "<!-- slide: 1 -->\nHello atomic world").unwrap();

        assert_eq!(
            std::fs::read_to_string(&target).unwrap(),
            "<!-- slide: 1 -->\nHello atomic world"
        );
        assert_eq!(list_entry_names(&tmp_dir), vec!["notes.md".to_string()]);

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn overwrites_existing_markdown_file_atomically_without_leaving_temp_files() {
        let tmp_dir = make_unique_test_dir("tp-atomic-overwrite");
        let target = tmp_dir.join("notes.markdown");
        std::fs::write(&target, "original content").unwrap();

        write_markdown_file_atomic(&target, "updated content").unwrap();

        assert_eq!(std::fs::read_to_string(&target).unwrap(), "updated content");
        assert_eq!(
            list_entry_names(&tmp_dir),
            vec!["notes.markdown".to_string()]
        );

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn rejects_non_markdown_path_without_creating_or_modifying_file() {
        let tmp_dir = make_unique_test_dir("tp-atomic-reject");
        let target = tmp_dir.join("slides.typ");
        std::fs::write(&target, "= Keep Original").unwrap();

        let err = write_markdown_file_atomic(&target, "= Overwritten").unwrap_err();
        assert!(err.contains(".md or .markdown"));
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "= Keep Original");
        assert_eq!(list_entry_names(&tmp_dir), vec!["slides.typ".to_string()]);

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn errors_when_parent_directory_is_missing_and_leaves_existing_files_intact() {
        let tmp_dir = make_unique_test_dir("tp-atomic-missing-parent");
        let sibling = tmp_dir.join("keep.md");
        std::fs::write(&sibling, "must remain intact").unwrap();

        let missing_target = tmp_dir.join("does-not-exist").join("notes.md");
        let res = write_markdown_file_atomic(&missing_target, "new content");

        assert!(res.is_err());
        assert!(!missing_target.exists());
        assert_eq!(
            std::fs::read_to_string(&sibling).unwrap(),
            "must remain intact"
        );
        assert_eq!(list_entry_names(&tmp_dir), vec!["keep.md".to_string()]);

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn cleans_up_temp_file_and_preserves_target_when_rename_fails() {
        let tmp_dir = make_unique_test_dir("tp-atomic-rename-fail");
        let target_dir = tmp_dir.join("occupied.md");
        std::fs::create_dir_all(&target_dir).unwrap();
        let marker = target_dir.join("marker.txt");
        std::fs::write(&marker, "preserve").unwrap();

        let res = write_markdown_file_atomic(&target_dir, "cannot overwrite directory");

        assert!(res.is_err());
        assert!(target_dir.is_dir());
        assert_eq!(std::fs::read_to_string(&marker).unwrap(), "preserve");
        assert_eq!(list_entry_names(&tmp_dir), vec!["occupied.md".to_string()]);

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn rejects_unauthorized_paths_for_read_and_write() {
        let tmp_dir = make_unique_test_dir("tp-allowlist-unauth");
        let notes = tmp_dir.join("notes.md");
        let pdf = tmp_dir.join("deck.pdf");
        std::fs::write(&notes, "secret").unwrap();
        std::fs::write(&pdf, b"%PDF-1.7").unwrap();

        let allowed = AllowedPathsState::default();

        let err_text = read_allowed_text_file(&allowed, &notes, MAX_TEXT_FILE_BYTES).unwrap_err();
        assert!(err_text.contains("not authorized"));

        let err_bin = read_allowed_binary_file(&allowed, &pdf, MAX_BINARY_FILE_BYTES).unwrap_err();
        assert!(err_bin.contains("not authorized"));

        let err_write =
            write_allowed_markdown_file(&allowed, &notes, "overwrite", MAX_TEXT_FILE_BYTES)
                .unwrap_err();
        assert!(err_write.contains("not authorized"));
        assert_eq!(std::fs::read_to_string(&notes).unwrap(), "secret");

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn allows_registered_paths_and_normalizes_dot_segments() {
        let tmp_dir = make_unique_test_dir("tp-allowlist-ok");
        let sub_dir = tmp_dir.join("sub");
        std::fs::create_dir_all(&sub_dir).unwrap();
        let notes = tmp_dir.join("notes.md");
        let pdf = tmp_dir.join("deck.pdf");
        let other = tmp_dir.join("other.md");
        std::fs::write(&notes, "initial notes").unwrap();
        std::fs::write(&pdf, b"%PDF-1.7").unwrap();
        std::fs::write(&other, "other notes").unwrap();

        let allowed = AllowedPathsState::default();
        allowed.allow_path(&notes).unwrap();
        allowed.allow_path(&pdf).unwrap();

        let dot_path = sub_dir.join("..").join("notes.md");
        assert_eq!(
            read_allowed_text_file(&allowed, &dot_path, MAX_TEXT_FILE_BYTES).unwrap(),
            "initial notes"
        );
        write_allowed_markdown_file(&allowed, &dot_path, "updated notes", MAX_TEXT_FILE_BYTES)
            .unwrap();
        assert_eq!(std::fs::read_to_string(&notes).unwrap(), "updated notes");

        assert_eq!(
            read_allowed_binary_file(&allowed, &pdf, MAX_BINARY_FILE_BYTES).unwrap(),
            b"%PDF-1.7"
        );

        let traversal_other = sub_dir.join("..").join("other.md");
        let err =
            read_allowed_text_file(&allowed, &traversal_other, MAX_TEXT_FILE_BYTES).unwrap_err();
        assert!(err.contains("not authorized"));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn enforces_size_limits_on_read_and_write() {
        let tmp_dir = make_unique_test_dir("tp-allowlist-size");
        let notes = tmp_dir.join("notes.md");
        let pdf = tmp_dir.join("deck.pdf");
        std::fs::write(&notes, "0123456789abcdef").unwrap(); // 16 bytes
        std::fs::write(&pdf, vec![0x25u8; 64]).unwrap(); // 64 bytes

        let allowed = AllowedPathsState::default();
        allowed.allow_path(&notes).unwrap();
        allowed.allow_path(&pdf).unwrap();

        assert!(read_allowed_text_file(&allowed, &notes, 16).is_ok());
        let err_text = read_allowed_text_file(&allowed, &notes, 15).unwrap_err();
        assert!(err_text.contains("exceeds maximum allowed size"));

        assert!(read_allowed_binary_file(&allowed, &pdf, 64).is_ok());
        let err_bin = read_allowed_binary_file(&allowed, &pdf, 63).unwrap_err();
        assert!(err_bin.contains("exceeds maximum allowed size"));

        let err_write =
            write_allowed_markdown_file(&allowed, &notes, "0123456789abcdef", 15).unwrap_err();
        assert!(err_write.contains("exceeds maximum allowed size"));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_on_allow_read_and_write() {
        use std::os::unix::fs::symlink;

        let tmp_dir = make_unique_test_dir("tp-allowlist-symlink");
        let real_file = tmp_dir.join("real.md");
        let link_file = tmp_dir.join("link.md");
        std::fs::write(&real_file, "real content").unwrap();
        symlink(&real_file, &link_file).unwrap();

        let allowed = AllowedPathsState::default();

        let err_allow = allowed.allow_path(&link_file).unwrap_err();
        assert!(err_allow.contains("Symbolic links are not allowed"));

        // Even if the real target is authorized, accessing via a symlink must be rejected.
        allowed.allow_path(&real_file).unwrap();
        let err_read =
            read_allowed_text_file(&allowed, &link_file, MAX_TEXT_FILE_BYTES).unwrap_err();
        assert!(err_read.contains("Symbolic links are not allowed"));

        let err_bin =
            read_allowed_binary_file(&allowed, &link_file, MAX_BINARY_FILE_BYTES).unwrap_err();
        assert!(err_bin.contains("Symbolic links are not allowed"));

        let err_write =
            write_allowed_markdown_file(&allowed, &link_file, "hacked", MAX_TEXT_FILE_BYTES)
                .unwrap_err();
        assert!(err_write.contains("Symbolic links are not allowed"));
        assert_eq!(std::fs::read_to_string(&real_file).unwrap(), "real content");

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn detects_and_rejects_windows_unc_paths_without_false_positives() {
        assert!(is_windows_unc_path_str(r"\\server\share\a.typ"));
        assert!(is_windows_unc_path_str(r"\\?\UNC\server\share\a.typ"));
        assert!(is_windows_unc_path_str(r"\\?\unc\server\share\a.typ"));
        assert!(is_windows_unc_path_str(r"\\.\UNC\server\share\a.typ"));
        assert!(is_windows_unc_path_str("//server/share/a.typ"));
        assert!(is_windows_unc_path_str(r#"  "\\server\share\a.typ"  "#));

        assert!(!is_windows_unc_path_str(r"C:\foo\bar.typ"));
        assert!(!is_windows_unc_path_str(r"\\?\C:\foo\bar.typ"));
        assert!(!is_windows_unc_path_str("/tmp/foo.typ"));
        assert!(!is_windows_unc_path_str("relative/slides.typ"));
        assert!(!is_windows_unc_path_str(""));

        let allowed = AllowedPathsState::default();
        for unc in [
            r"\\server\share\notes.md",
            r"\\?\UNC\server\share\notes.md",
            "//server/share/notes.md",
        ] {
            let unc_path = Path::new(unc);
            let err_allow = allowed.allow_path(unc_path).unwrap_err();
            assert!(err_allow.contains("UNC"), "allow_path failed for {unc}: {err_allow}");

            let err_read =
                read_allowed_text_file(&allowed, unc_path, MAX_TEXT_FILE_BYTES).unwrap_err();
            assert!(err_read.contains("UNC"), "read_text failed for {unc}: {err_read}");

            let err_bin =
                read_allowed_binary_file(&allowed, unc_path, MAX_BINARY_FILE_BYTES).unwrap_err();
            assert!(err_bin.contains("UNC"), "read_bin failed for {unc}: {err_bin}");

            let err_write =
                write_allowed_markdown_file(&allowed, unc_path, "body", MAX_TEXT_FILE_BYTES)
                    .unwrap_err();
            assert!(err_write.contains("UNC"), "write failed for {unc}: {err_write}");

            assert!(parse_launch_file_from_args(vec![unc.to_string()]).is_none());
        }
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_in_launch_file_args() {
        use std::os::unix::fs::symlink;

        let tmp_dir = make_unique_test_dir("tp-launch-symlink");
        let real_typ = tmp_dir.join("real.typ");
        let link_typ = tmp_dir.join("link.typ");
        std::fs::write(&real_typ, "= Hello").unwrap();
        symlink(&real_typ, &link_typ).unwrap();

        let parsed_link =
            parse_launch_file_from_args(vec![link_typ.to_string_lossy().to_string()]);
        assert!(parsed_link.is_none());

        let parsed_real =
            parse_launch_file_from_args(vec![real_typ.to_string_lossy().to_string()]);
        assert!(parsed_real.is_some());
        assert_eq!(parsed_real.unwrap().kind, "typ");

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[cfg(windows)]
    #[test]
    fn windows_allows_regular_local_files_and_rejects_unc_paths() {
        let tmp_dir = make_unique_test_dir("tp-win-files");
        let notes = tmp_dir.join("NOTES.MD");
        std::fs::write(&notes, "# Windows Notes").unwrap();

        let allowed = AllowedPathsState::default();
        allowed.allow_path(&notes).unwrap();
        let text = read_allowed_text_file(&allowed, &notes, MAX_TEXT_FILE_BYTES).unwrap();
        assert_eq!(text, "# Windows Notes");

        let parsed = parse_launch_file_from_args(vec![notes.to_string_lossy().to_string()]);
        assert!(parsed.is_none());

        let deck = tmp_dir.join("SLIDES.TYP");
        std::fs::write(&deck, "= Slide").unwrap();
        let parsed_typ = parse_launch_file_from_args(vec![deck.to_string_lossy().to_string()]);
        assert!(parsed_typ.is_some());
        assert_eq!(parsed_typ.unwrap().kind, "typ");

        let unc_err = allowed.allow_path(Path::new(r"\\server\share\slides.typ")).unwrap_err();
        assert!(unc_err.contains("UNC"));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
