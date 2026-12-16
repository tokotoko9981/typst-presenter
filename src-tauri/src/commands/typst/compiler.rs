use crate::commands::files::{is_windows_unc_path, is_windows_unc_path_str};
use crate::commands::{format_display_path, strip_windows_verbatim_prefix};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime};
use tauri::{AppHandle, Emitter};

use super::binary::{resolve_typst_command_with_allowlist, AllowedTypstBinariesState};
use super::process::{create_hidden_command, run_command_with_timeout, COMPILE_CMD_TIMEOUT};
use super::watcher::WatchCancelToken;
use super::{TypstCompileOptions, TypstCompileResultEvent};

const MAX_COMPILED_PDF_BYTES: u64 = 256 * 1024 * 1024;
static TEMP_PDF_NONCE: AtomicU64 = AtomicU64::new(1);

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
    let file = std::fs::File::open(path)
        .map_err(|e| format!("Failed to open compiled PDF: {e}"))?;
    let mut buf = Vec::new();
    file.take(max_bytes.saturating_add(1))
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed to read compiled PDF: {e}"))?;
    if (buf.len() as u64) > max_bytes {
        return Err(format!(
            "Compiled PDF exceeds maximum allowed size (> {} bytes).",
            max_bytes
        ));
    }
    Ok(buf)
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
    allowed_binaries: Option<&AllowedTypstBinariesState>,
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

    let (mut compile_cmd, resolved_typst_path, _, _) =
        match resolve_typst_command_with_allowlist(options.typst_path.as_deref(), allowed_binaries) {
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
    let pdfpc_query_json =
        if append_common_typst_args(&mut query_cmd, options, file_path.parent()).is_ok() {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::typst::watcher::{begin_watch_session, stop_existing_watch, TypstWatchState};

    fn unique_temp_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("{prefix}-{}-{unique}", std::process::id()))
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
        assert_eq!(state.last_good_pdf.lock().unwrap().as_deref(), None);
        assert!(!store_last_good_pdf_if_active(
            &state.last_good_pdf,
            b"%PDF-after-stop".to_vec(),
            Some(&second),
        ));
        assert_eq!(state.last_good_pdf.lock().unwrap().as_deref(), None);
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
    fn rejects_windows_unc_paths_in_option_path() {
        for unc in [
            r"\\server\share\a.typ",
            r"\\?\UNC\server\share\a.typ",
            "//server/share/a.typ",
        ] {
            let err_opt = resolve_typst_option_path(unc, Some(Path::new("/tmp"))).unwrap_err();
            assert!(
                err_opt.contains("UNC"),
                "resolve_typst_option_path failed for {unc}: {err_opt}"
            );
        }
    }

    #[test]
    fn read_compiled_pdf_capped_enforces_size_limit_and_isolated_dir() {
        let (dir, pdf) = create_isolated_temp_pdf_path(42).unwrap();
        assert!(dir.is_dir());
        std::fs::write(&pdf, b"%PDF-1.4\n1234567890").unwrap();

        let ok_bytes = read_compiled_pdf_capped(&pdf, 64).unwrap();
        assert_eq!(ok_bytes, b"%PDF-1.4\n1234567890");

        let err = read_compiled_pdf_capped(&pdf, 8).unwrap_err();
        assert!(err.contains("exceeds maximum allowed size"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn windows_resolves_relative_options() {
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

        let _ = std::fs::remove_dir_all(&workspace);
    }
}
