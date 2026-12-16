use crate::commands::files::{is_windows_unc_path_str, AllowedPathsState};
use crate::commands::{format_display_path, strip_windows_verbatim_prefix};
use std::path::PathBuf;
use tauri::AppHandle;
use super::binary::AllowedTypstBinariesState;
use tauri_plugin_dialog::DialogExt;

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

pub(super) async fn pick_typst_file_impl(
    app: AppHandle,
    allowed_paths: &AllowedPathsState,
) -> Result<Option<String>, String> {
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

pub(super) async fn pick_typst_binary_impl(
    app: AppHandle,
    allowed_binaries: &AllowedTypstBinariesState,
) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        let dialog = app
            .dialog()
            .file()
            .set_title("Select Typst executable")
            .add_filter("Executable", &["exe"]);
        #[cfg(not(windows))]
        let dialog = app.dialog().file().set_title("Select Typst executable");
        dialog.blocking_pick_file().and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| e.to_string())?;

    match picked {
        Some(path) => {
            let canonical = allowed_binaries.allow_binary(&path)?;
            Ok(Some(format_display_path(&canonical)))
        }
        None => Ok(None),
    }
}

pub(super) async fn pick_directory_impl(
    app: AppHandle,
    title: Option<String>,
    default_path: Option<String>,
) -> Result<Option<String>, String> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::SystemTime;

    fn unique_temp_dir(prefix: &str) -> PathBuf {
        let unique = std::time::SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("{prefix}-{}-{unique}", std::process::id()))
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
    fn rejects_windows_unc_paths_in_dialog_default_directory() {
        for unc in [
            r"\\server\share\a.typ",
            r"\\?\UNC\server\share\a.typ",
            "//server/share/a.typ",
        ] {
            assert_eq!(resolve_dialog_default_directory(Some(unc)), None);
        }
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_in_dialog_default_directory() {
        use std::os::unix::fs::symlink;

        let root = unique_temp_dir("tp-typst-dialog-symlink");
        let real_dir = root.join("real-dir");
        std::fs::create_dir_all(&real_dir).unwrap();

        let real_typ = real_dir.join("slides.typ");
        std::fs::write(&real_typ, "= Hello").unwrap();
        let link_typ = root.join("link.typ");
        symlink(&real_typ, &link_typ).unwrap();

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
}
