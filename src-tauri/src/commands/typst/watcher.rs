use crate::commands::files::{
    is_windows_unc_path_str, validate_non_symlink_regular_file, AllowedPathsState,
};
use crate::commands::strip_windows_verbatim_prefix;
use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;
use tauri::AppHandle;

use super::binary::AllowedTypstBinariesState;
use super::compiler::{compile_typst_blocking, resolve_typst_option_path};
use super::TypstCompileOptions;

const WATCHED_EXTENSIONS: &[&str] = &[
    "typ", "bib", "yml", "yaml", "json", "csv", "toml", "png", "jpg", "jpeg", "svg",
];

const WATCH_DEBOUNCE_DURATION: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WatchSignal {
    FileChanged,
    Stop,
}

#[derive(Default)]
pub(crate) struct WatchSession {
    generation: u64,
    active_stop: Option<Arc<AtomicBool>>,
    stop_tx: Option<mpsc::Sender<WatchSignal>>,
    watcher: Option<RecommendedWatcher>,
}

#[derive(Clone)]
pub struct WatchCancelToken {
    pub(crate) stop_flag: Arc<AtomicBool>,
    pub(crate) generation: u64,
    pub(crate) active_generation: Arc<AtomicU64>,
}

impl WatchCancelToken {
    pub fn is_cancelled(&self) -> bool {
        self.stop_flag.load(Ordering::SeqCst)
            || self.active_generation.load(Ordering::SeqCst) != self.generation
    }
}

#[derive(Default)]
pub struct TypstWatchState {
    session: Mutex<WatchSession>,
    pub(crate) active_generation: Arc<AtomicU64>,
    pub(crate) last_good_pdf: Arc<Mutex<Option<Vec<u8>>>>,
    pub(crate) build_counter: Arc<AtomicU64>,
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
        if let Some(tx) = session.stop_tx.take() {
            let _ = tx.send(WatchSignal::Stop);
        }
        session.watcher = None;
    }
    if let Ok(mut pdf) = state.last_good_pdf.lock() {
        *pdf = None;
    }
}

pub(crate) fn begin_watch_session(state: &TypstWatchState) -> Result<WatchCancelToken, String> {
    let mut session = state.session.lock().map_err(|e| e.to_string())?;
    if let Some(flag) = session.active_stop.take() {
        flag.store(true, Ordering::SeqCst);
    }
    if let Some(tx) = session.stop_tx.take() {
        let _ = tx.send(WatchSignal::Stop);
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
    stop_tx: mpsc::Sender<WatchSignal>,
) -> Result<bool, String> {
    let mut session = state.session.lock().map_err(|e| e.to_string())?;
    if session.generation != token.generation || token.is_cancelled() {
        let _ = stop_tx.send(WatchSignal::Stop);
        return Ok(false);
    }
    session.watcher = Some(watcher);
    session.stop_tx = Some(stop_tx);
    Ok(true)
}

pub(crate) fn run_watch_event_loop<F>(
    rx: mpsc::Receiver<WatchSignal>,
    cancel_token: &WatchCancelToken,
    debounce: Duration,
    mut on_trigger: F,
) where
    F: FnMut(),
{
    while !cancel_token.is_cancelled() {
        match rx.recv() {
            Ok(WatchSignal::FileChanged) => {
                loop {
                    match rx.recv_timeout(debounce) {
                        Ok(WatchSignal::FileChanged) => {
                            if cancel_token.is_cancelled() {
                                return;
                            }
                        }
                        Ok(WatchSignal::Stop) | Err(mpsc::RecvTimeoutError::Disconnected) => {
                            return;
                        }
                        Err(mpsc::RecvTimeoutError::Timeout) => break,
                    }
                }
                if cancel_token.is_cancelled() {
                    return;
                }
                on_trigger();
            }
            Ok(WatchSignal::Stop) | Err(mpsc::RecvError) => break,
        }
    }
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

pub(super) async fn start_typst_watch_impl(
    app: AppHandle,
    state: &TypstWatchState,
    allowed_paths: &AllowedPathsState,
    allowed_binaries: AllowedTypstBinariesState,
    file_path: String,
    options: Option<TypstCompileOptions>,
) -> Result<(), String> {
    let canonical = match validate_allowed_typst_file(allowed_paths, &file_path) {
        Ok(path) => path,
        Err(err) => {
            stop_existing_watch(state);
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
                stop_existing_watch(state);
                return Err(err);
            }
        },
        None => None,
    };
    if let Some(font_paths) = &compile_opts.font_paths {
        for dir in font_paths {
            if let Err(err) = resolve_typst_option_path(dir, Some(&parent_dir)) {
                stop_existing_watch(state);
                return Err(err);
            }
        }
    }

    let cancel_token = begin_watch_session(state)?;

    let last_good_pdf = Arc::clone(&state.last_good_pdf);
    let build_counter = Arc::clone(&state.build_counter);

    let app_init = app.clone();
    let canonical_init = canonical.clone();
    let opts_init = compile_opts.clone();
    let pdf_init = Arc::clone(&last_good_pdf);
    let counter_init = Arc::clone(&build_counter);
    let token_init = cancel_token.clone();
    let allowed_bin_init = allowed_binaries.clone();
    tauri::async_runtime::spawn_blocking(move || {
        compile_typst_blocking(
            &app_init,
            &pdf_init,
            &counter_init,
            &canonical_init,
            &opts_init,
            Some(&token_init),
            Some(&allowed_bin_init),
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

    let (tx, rx) = mpsc::channel::<WatchSignal>();
    let notify_tx = tx.clone();
    let mut watcher = RecommendedWatcher::new(
        move |res: Result<Event, notify::Error>| {
            match handle_notify_watch_result(res, &watch_roots_for_filter) {
                Ok(true) => {
                    let _ = notify_tx.send(WatchSignal::FileChanged);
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

    if !install_watcher_if_current(state, &cancel_token, watcher, tx)? {
        return Ok(());
    }

    std::thread::spawn(move || {
        run_watch_event_loop(rx, &cancel_token, WATCH_DEBOUNCE_DURATION, || {
            compile_typst_blocking(
                &app,
                &last_good_pdf,
                &build_counter,
                &canonical,
                &compile_opts,
                Some(&cancel_token),
                Some(&allowed_binaries),
            );
        });
    });

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use std::time::{Instant, SystemTime};

    fn unique_temp_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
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
    fn resolves_watch_directories_without_windows_verbatim_duplicates_and_respects_ancestry() {
        let dirs = resolve_watch_directories(
            Path::new(r"\\?\C:\Users\Me\Proj\Decks"),
            Some(Path::new(r"c:/users/me/proj/decks/")),
        );
        assert_eq!(dirs.len(), 1);
        assert_eq!(dirs[0], PathBuf::from(r"\\?\C:\Users\Me\Proj\Decks"));

        let dirs_ancestor = resolve_watch_directories(
            Path::new(r"\\?\C:\Users\Me\Proj\Decks"),
            Some(Path::new(r"C:\Users\Me\Proj")),
        );
        assert_eq!(dirs_ancestor.len(), 1);
        assert_eq!(dirs_ancestor[0], PathBuf::from(r"C:\Users\Me\Proj"));

        let dirs_child = resolve_watch_directories(
            Path::new("/work/proj"),
            Some(Path::new("/work/proj/sub")),
        );
        assert_eq!(dirs_child.len(), 1);
        assert_eq!(dirs_child[0], PathBuf::from("/work/proj"));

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
        let watch_roots = resolve_watch_directories(
            Path::new("/home/.hidden-workspace/project/decks"),
            Some(Path::new("/home/.hidden-workspace/project")),
        );
        assert_eq!(watch_roots.len(), 1);

        assert!(is_relevant_watch_path_in_roots(
            Path::new("/home/.hidden-workspace/project/shared/theme.typ"),
            &watch_roots,
        ));
        assert!(is_relevant_watch_path_in_roots(
            Path::new("/home/.hidden-workspace/project/decks/slides.typ"),
            &watch_roots,
        ));
        assert!(!is_relevant_watch_path_in_roots(
            Path::new("/home/.hidden-workspace/project/.git/index.typ"),
            &watch_roots,
        ));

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

        let dot_path = sub.join("..").join("slides.typ");
        let validated_dot =
            validate_allowed_typst_file(&allowed, &dot_path.to_string_lossy()).unwrap();
        assert_eq!(validated_dot, canonical_allowed);

        let err_other =
            validate_allowed_typst_file(&allowed, &unauth_typ.to_string_lossy()).unwrap_err();
        assert!(err_other.contains("not authorized"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_windows_unc_paths_in_watch_target() {
        let allowed = AllowedPathsState::default();
        for unc in [
            r"\\server\share\a.typ",
            r"\\?\UNC\server\share\a.typ",
            "//server/share/a.typ",
        ] {
            let err_watch = validate_allowed_typst_file(&allowed, unc).unwrap_err();
            assert!(
                err_watch.contains("UNC"),
                "validate_allowed_typst_file failed for {unc}: {err_watch}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_in_watch_target() {
        use std::os::unix::fs::symlink;

        let root = unique_temp_dir("tp-typst-watch-symlink");
        let real_dir = root.join("real-dir");
        std::fs::create_dir_all(&real_dir).unwrap();

        let real_typ = real_dir.join("slides.typ");
        std::fs::write(&real_typ, "= Hello").unwrap();
        let link_typ = root.join("link.typ");
        symlink(&real_typ, &link_typ).unwrap();

        let allowed = AllowedPathsState::default();
        allowed.allow_path(&real_typ).unwrap();
        let err_watch =
            validate_allowed_typst_file(&allowed, &link_typ.to_string_lossy()).unwrap_err();
        assert!(err_watch.contains("Symbolic links are not allowed"));

        let _ = std::fs::remove_dir_all(&root);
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
        assert!(handle_notify_watch_result(Ok(relevant_event), &roots).unwrap());

        let mut irrelevant_event = Event::default();
        irrelevant_event.paths.push(root.join("notes.tmp"));
        assert!(!handle_notify_watch_result(Ok(irrelevant_event), &roots).unwrap());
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

    #[test]
    fn watch_event_loop_exits_immediately_on_stop_signal_when_idle() {
        let state = TypstWatchState::default();
        let token = begin_watch_session(&state).unwrap();
        let (tx, rx) = mpsc::channel::<WatchSignal>();
        {
            let mut session = state.session.lock().unwrap();
            session.stop_tx = Some(tx);
        }

        let token_clone = token.clone();
        let trigger_count = Arc::new(AtomicUsize::new(0));
        let trigger_clone = Arc::clone(&trigger_count);

        let handle = std::thread::spawn(move || {
            run_watch_event_loop(rx, &token_clone, Duration::from_secs(5), || {
                trigger_clone.fetch_add(1, Ordering::SeqCst);
            });
        });

        std::thread::sleep(Duration::from_millis(20));
        let stop_started = Instant::now();
        stop_existing_watch(&state);
        handle.join().unwrap();

        assert!(
            stop_started.elapsed() < Duration::from_millis(100),
            "watcher thread took too long to exit on stop: {:?}",
            stop_started.elapsed()
        );
        assert_eq!(trigger_count.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn watch_event_loop_exits_immediately_on_stop_signal_during_debounce() {
        let state = TypstWatchState::default();
        let token = begin_watch_session(&state).unwrap();
        let (tx, rx) = mpsc::channel::<WatchSignal>();
        let event_tx = tx.clone();
        {
            let mut session = state.session.lock().unwrap();
            session.stop_tx = Some(tx);
        }

        let token_clone = token.clone();
        let trigger_count = Arc::new(AtomicUsize::new(0));
        let trigger_clone = Arc::clone(&trigger_count);

        let handle = std::thread::spawn(move || {
            run_watch_event_loop(rx, &token_clone, Duration::from_secs(2), || {
                trigger_clone.fetch_add(1, Ordering::SeqCst);
            });
        });

        // Enter debounce window, then stop before the 2s debounce expires
        event_tx.send(WatchSignal::FileChanged).unwrap();
        std::thread::sleep(Duration::from_millis(20));

        let stop_started = Instant::now();
        stop_existing_watch(&state);
        handle.join().unwrap();

        assert!(
            stop_started.elapsed() < Duration::from_millis(150),
            "watcher thread did not wake immediately during debounce: {:?}",
            stop_started.elapsed()
        );
        assert_eq!(trigger_count.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn watch_event_loop_debounces_burst_events_into_single_compile() {
        let state = TypstWatchState::default();
        let token = begin_watch_session(&state).unwrap();
        let (tx, rx) = mpsc::channel::<WatchSignal>();
        let event_tx = tx.clone();
        {
            let mut session = state.session.lock().unwrap();
            session.stop_tx = Some(tx);
        }

        let token_clone = token.clone();
        let trigger_count = Arc::new(AtomicUsize::new(0));
        let trigger_clone = Arc::clone(&trigger_count);

        let handle = std::thread::spawn(move || {
            run_watch_event_loop(rx, &token_clone, Duration::from_millis(40), || {
                trigger_clone.fetch_add(1, Ordering::SeqCst);
            });
        });

        for _ in 0..5 {
            event_tx.send(WatchSignal::FileChanged).unwrap();
            std::thread::sleep(Duration::from_millis(5));
        }
        std::thread::sleep(Duration::from_millis(100));

        stop_existing_watch(&state);
        handle.join().unwrap();

        assert_eq!(trigger_count.load(Ordering::SeqCst), 1);
    }
}
