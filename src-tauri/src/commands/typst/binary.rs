use crate::commands::files::{is_windows_unc_path_str, reject_windows_unc_path};
use crate::commands::{format_display_path, strip_windows_verbatim_prefix};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::SystemTime;

use super::compiler::resolve_typst_option_path;
use super::process::{create_hidden_command, run_command_with_timeout, SHORT_CMD_TIMEOUT};
use super::TypstCliStatus;

#[cfg(windows)]
const TYPST_EXE_NAME: &str = "typst.exe";
#[cfg(not(windows))]
const TYPST_EXE_NAME: &str = "typst";

#[derive(Default, Clone)]
pub struct AllowedTypstBinariesState(pub Arc<Mutex<HashSet<PathBuf>>>);

impl AllowedTypstBinariesState {
    pub fn allow_binary(&self, path: &Path) -> Result<PathBuf, String> {
        let validated = validate_custom_typst_path(&path.to_string_lossy())?;
        let canonical = std::fs::canonicalize(&validated).map_err(|e| {
            format!(
                "Failed to resolve canonical path for {}: {e}",
                validated.display()
            )
        })?;
        let mut guard = self.0.lock().map_err(|e| e.to_string())?;
        guard.insert(canonical.clone());
        Ok(canonical)
    }

    pub fn is_allowed_binary(&self, path: &Path) -> Result<bool, String> {
        let canonical = std::fs::canonicalize(path).map_err(|e| {
            format!(
                "Failed to resolve canonical path for {}: {e}",
                path.display()
            )
        })?;
        let guard = self.0.lock().map_err(|e| e.to_string())?;
        Ok(guard.contains(&canonical))
    }
}

static VERIFIED_CUSTOM_TYPST_CACHE: OnceLock<Mutex<HashMap<PathBuf, (SystemTime, u64, String)>>> =
    OnceLock::new();

fn verified_custom_typst_cache() -> &'static Mutex<HashMap<PathBuf, (SystemTime, u64, String)>> {
    VERIFIED_CUSTOM_TYPST_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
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

fn verify_custom_typst_binary(path: &Path) -> Result<String, String> {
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

    if let Some((mtime, len)) = cache_fingerprint {
        if let Ok(guard) = verified_custom_typst_cache().lock() {
            if let Some((cached_mtime, cached_len, cached_version)) = guard.get(&cache_path) {
                if *cached_mtime == mtime && *cached_len == len {
                    return Ok(cached_version.clone());
                }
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

    if let Some((mtime, len)) = cache_fingerprint {
        if let Ok(mut guard) = verified_custom_typst_cache().lock() {
            guard.insert(cache_path, (mtime, len, version.clone()));
        }
    }

    Ok(version)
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

pub fn is_same_as_known_typst_in_dirs(validated: &Path, dirs: &[PathBuf]) -> bool {
    let Ok(canonical_validated) = std::fs::canonicalize(validated) else {
        return false;
    };
    for dir in dirs {
        let candidate = dir.join(TYPST_EXE_NAME);
        if candidate.is_file() {
            if let Ok(canonical_candidate) = std::fs::canonicalize(&candidate) {
                if canonical_candidate == canonical_validated {
                    return true;
                }
            }
        }
    }
    false
}

pub fn resolve_typst_command_with_allowlist(
    custom_path: Option<&str>,
    allowed_binaries: Option<&AllowedTypstBinariesState>,
) -> Result<(Command, Option<String>, &'static str, Option<String>), String> {
    if let Some(raw) = normalize_custom_typst_path(custom_path) {
        let validated = validate_custom_typst_path(&raw)?;
        if let Some(allowlist) = allowed_binaries {
            let allowed_by_user = allowlist.is_allowed_binary(&validated)?;
            let matches_default = !allowed_by_user
                && is_same_as_known_typst_in_dirs(&validated, &default_typst_search_dirs());
            if !allowed_by_user && !matches_default {
                return Err(format!(
                    "Access denied: Custom Typst binary is not authorized; select it via Browse ({})",
                    validated.display()
                ));
            }
        }
        let verified_version = verify_custom_typst_binary(&validated)?;
        let resolved_str = validated.to_string_lossy().to_string();
        let cmd = create_hidden_command(validated.as_os_str());
        return Ok((cmd, Some(resolved_str), "custom", Some(verified_version)));
    }
    if let Some(path) = resolve_typst_in_dirs(&default_typst_search_dirs(), TYPST_EXE_NAME) {
        let resolved_str = path.to_string_lossy().to_string();
        let cmd = create_hidden_command(path.as_os_str());
        return Ok((cmd, Some(resolved_str), "auto", None));
    }
    Ok((
        create_hidden_command(std::ffi::OsStr::new("typst")),
        None,
        "auto",
        None,
    ))
}

#[cfg(test)]
pub fn resolve_typst_command(
    custom_path: Option<&str>,
) -> Result<(Command, Option<String>, &'static str), String> {
    let (cmd, resolved, source, _) = resolve_typst_command_with_allowlist(custom_path, None)?;
    Ok((cmd, resolved, source))
}

pub(super) fn check_typst_cli_blocking(
    typst_path: Option<String>,
    allowed_binaries: Option<&AllowedTypstBinariesState>,
) -> TypstCliStatus {
    let (mut cmd, resolved_path, source, verified_version) =
        match resolve_typst_command_with_allowlist(typst_path.as_deref(), allowed_binaries) {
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
    if let Some(version) = verified_version {
        return TypstCliStatus {
            available: true,
            version: Some(version),
            path: display_path,
            source: Some(source.to_string()),
            error: None,
        };
    }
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
}

pub(super) fn list_typst_fonts_blocking(
    font_paths: Option<Vec<String>>,
    typst_path: Option<String>,
    allowed_binaries: Option<&AllowedTypstBinariesState>,
) -> Result<Vec<String>, String> {
    let (mut cmd, _, _, _) =
        resolve_typst_command_with_allowlist(typst_path.as_deref(), allowed_binaries)?;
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
    fn rejects_windows_unc_paths_in_custom_typst_path() {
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
        }
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_custom_typst_binary() {
        use std::os::unix::fs::{symlink, PermissionsExt};

        let root = unique_temp_dir("tp-typst-bin-symlink");
        let real_dir = root.join("real-dir");
        std::fs::create_dir_all(&real_dir).unwrap();

        let real_bin = real_dir.join(TYPST_EXE_NAME);
        std::fs::write(&real_bin, b"#!/bin/sh\necho 'typst 0.14.2'\n").unwrap();
        std::fs::set_permissions(&real_bin, std::fs::Permissions::from_mode(0o755)).unwrap();

        let link_bin = root.join("link-typst");
        symlink(&real_bin, &link_bin).unwrap();
        let err_bin = validate_custom_typst_path(&link_bin.to_string_lossy()).unwrap_err();
        assert!(err_bin.contains("Symbolic links are not allowed"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn allowlist_blocks_unregistered_binary_before_exec_and_runs_version_once_on_cache_miss() {
        use std::os::unix::fs::PermissionsExt;

        let dir = unique_temp_dir("tp-typst-allowlist-once");
        std::fs::create_dir_all(&dir).unwrap();
        let counter_file = dir.join("count.txt");
        let binary = dir.join(TYPST_EXE_NAME);
        let script = format!(
            "#!/bin/sh\necho x >> \"{}\"\necho 'typst 0.14.2'\n",
            counter_file.display()
        );
        std::fs::write(&binary, script).unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();

        let allowlist = AllowedTypstBinariesState::default();
        let status_denied = check_typst_cli_blocking(
            Some(binary.to_string_lossy().to_string()),
            Some(&allowlist),
        );
        assert!(!status_denied.available);
        assert!(status_denied
            .error
            .as_deref()
            .unwrap_or("")
            .contains("not authorized"));
        // Must NOT have executed --version at all before allowlist check
        assert!(!counter_file.exists());

        allowlist.allow_binary(&binary).unwrap();
        let status_ok = check_typst_cli_blocking(
            Some(binary.to_string_lossy().to_string()),
            Some(&allowlist),
        );
        assert!(status_ok.available);
        assert_eq!(status_ok.version.as_deref(), Some("typst 0.14.2"));

        let invocations = std::fs::read_to_string(&counter_file)
            .unwrap()
            .lines()
            .count();
        assert_eq!(invocations, 1, "expected exactly 1 --version invocation on cache miss");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn is_same_as_known_typst_in_dirs_matches_only_known_dirs() {
        let known_dir = unique_temp_dir("tp-typst-known-dir");
        let unknown_dir = unique_temp_dir("tp-typst-unknown-dir");
        std::fs::create_dir_all(&known_dir).unwrap();
        std::fs::create_dir_all(&unknown_dir).unwrap();

        let known_bin = known_dir.join(TYPST_EXE_NAME);
        let unknown_bin = unknown_dir.join(TYPST_EXE_NAME);
        std::fs::write(&known_bin, b"stub").unwrap();
        std::fs::write(&unknown_bin, b"stub").unwrap();

        let known_canon = std::fs::canonicalize(&known_bin).unwrap();
        let unknown_canon = std::fs::canonicalize(&unknown_bin).unwrap();

        assert!(is_same_as_known_typst_in_dirs(&known_canon, &[known_dir.clone()]));
        assert!(!is_same_as_known_typst_in_dirs(&unknown_canon, &[known_dir.clone()]));

        let _ = std::fs::remove_dir_all(&known_dir);
        let _ = std::fs::remove_dir_all(&unknown_dir);
    }

    #[cfg(windows)]
    #[test]
    fn windows_rejects_unc_and_missing_exe() {
        let workspace = unique_temp_dir("tp-typst-win-bin");
        let err_unc = validate_custom_typst_path(r"\\server\share\typst.exe").unwrap_err();
        assert!(err_unc.contains("UNC"));

        let missing = workspace.join("missing-typst.exe");
        let err_missing = validate_custom_typst_path(&missing.to_string_lossy()).unwrap_err();
        assert!(
            err_missing.contains("does not exist")
                || err_missing.contains("not found")
                || err_missing.contains("inspect")
        );
    }
}
