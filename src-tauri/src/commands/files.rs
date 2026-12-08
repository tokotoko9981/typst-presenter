use serde::Serialize;
use std::fs::OpenOptions;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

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
        Self(Mutex::new(parse_launch_file_from_args(std::env::args().skip(1))))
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
        let raw_path = Path::new(trimmed);
        let candidate = if raw_path.is_relative() {
            match cwd {
                Some(base) => base.join(raw_path),
                None => raw_path.to_path_buf(),
            }
        } else {
            raw_path.to_path_buf()
        };
        let ext = candidate
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase());
        let kind = match ext.as_deref() {
            Some("typ") => "typ",
            Some("pdf") => "pdf",
            _ => continue,
        };
        if !candidate.is_file() {
            continue;
        }
        let resolved = std::fs::canonicalize(&candidate).unwrap_or(candidate);
        return Some(LaunchFileRequest {
            path: resolved.to_string_lossy().to_string(),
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
pub fn get_launch_file(state: State<'_, LaunchFileState>) -> Option<LaunchFileRequest> {
    state.0.lock().ok().and_then(|mut guard| guard.take())
}

#[tauri::command]
pub async fn pick_notes_file(app: AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("Speaker Notes", &["md", "markdown", "json", "pdfpc"])
            .blocking_pick_file();
        Ok(picked.and_then(|fp| fp.into_path().ok().map(|p| p.to_string_lossy().to_string())))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_local_text_file(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::read_to_string(&path).map_err(|e| format!("Failed to read {path}: {e}"))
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
        match OpenOptions::new().write(true).create_new(true).open(&tmp_path) {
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
pub async fn write_local_text_file(path: String, content: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = PathBuf::from(&path);
        write_markdown_file_atomic(&target, &content)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_local_binary_file(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        std::fs::read(&path).map_err(|e| format!("Failed to read {path}: {e}"))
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
        assert_eq!(list_entry_names(&tmp_dir), vec!["notes.markdown".to_string()]);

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
        assert_eq!(std::fs::read_to_string(&sibling).unwrap(), "must remain intact");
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
}
