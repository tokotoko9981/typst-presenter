mod commands;

use commands::files::{AllowedPathsState, LaunchFileState};
use commands::typst::TypstWatchState;
use commands::window::CloseGuardState;
use std::path::Path;
use std::sync::atomic::Ordering;
use tauri::{Emitter, Manager};

/// Injected into every Tauri webview at document creation (before any page script runs).
/// Neutralizes `navigator.serviceWorker.register`, unregisters any legacy Service Workers
/// registered by older desktop builds (e.g. v0.5.0), clears CacheStorage, and reloads once
/// if stale SW/caches were present. Never touches IndexedDB or localStorage.
pub(crate) const TAURI_DISABLE_SW_INIT_SCRIPT: &str = r#"(function () {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  var RELOAD_GUARD_KEY = '__tp_tauri_sw_cleanup_reloaded__';

  try {
    var sw = navigator.serviceWorker;
    if (sw && typeof sw.register === 'function') {
      var noopRegister = function () {
        return Promise.resolve(undefined);
      };
      try {
        Object.defineProperty(sw, 'register', {
          value: noopRegister,
          configurable: true,
          writable: true,
        });
      } catch (_e) {
        try {
          sw.register = noopRegister;
        } catch (_e2) {}
      }
    }
  } catch (_e) {}

  var tasks = [];
  var hadLegacySw = false;
  var hadLegacyCaches = false;

  try {
    if (navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === 'function') {
      tasks.push(
        navigator.serviceWorker
          .getRegistrations()
          .then(function (regs) {
            if (regs && regs.length > 0) {
              hadLegacySw = true;
              return Promise.all(
                regs.map(function (reg) {
                  return reg.unregister().catch(function () {
                    return false;
                  });
                }),
              );
            }
          })
          .catch(function () {}),
      );
    }
  } catch (_e) {}

  try {
    if (typeof window.caches !== 'undefined' && typeof window.caches.keys === 'function') {
      tasks.push(
        window.caches
          .keys()
          .then(function (keys) {
            if (keys && keys.length > 0) {
              hadLegacyCaches = true;
              return Promise.all(
                keys.map(function (key) {
                  return window.caches.delete(key).catch(function () {
                    return false;
                  });
                }),
              );
            }
          })
          .catch(function () {}),
      );
    }
  } catch (_e) {}

  if (tasks.length === 0) return;

  Promise.all(tasks).then(function () {
    if (!hadLegacySw && !hadLegacyCaches) {
      try {
        if (window.sessionStorage) {
          window.sessionStorage.removeItem(RELOAD_GUARD_KEY);
        }
      } catch (_e) {}
      return;
    }

    var alreadyReloaded = false;
    try {
      alreadyReloaded =
        Boolean(window.sessionStorage) &&
        window.sessionStorage.getItem(RELOAD_GUARD_KEY) === '1';
      if (!alreadyReloaded && window.sessionStorage) {
        window.sessionStorage.setItem(RELOAD_GUARD_KEY, '1');
      }
    } catch (_e) {
      alreadyReloaded = true;
    }

    if (!alreadyReloaded) {
      window.location.reload();
    }
  });
})();"#;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default().plugin(
        tauri::plugin::Builder::<tauri::Wry, ()>::new("disable-service-worker")
            .js_init_script(TAURI_DISABLE_SW_INIT_SCRIPT)
            .build(),
    );
    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                let cwd_path = Path::new(&cwd);
                let cwd_opt = if cwd.trim().is_empty() {
                    None
                } else {
                    Some(cwd_path)
                };
                if let Some(req) = commands::files::parse_launch_file_from_args_with_cwd(
                    argv.into_iter().skip(1),
                    cwd_opt,
                ) {
                    if let Some(allowed) = app.try_state::<AllowedPathsState>() {
                        let _ = allowed.allow_path(Path::new(&req.path));
                    }
                    let _ = app.emit("open-launch-file", &req);
                }
            }))
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }

    let allowed_paths = AllowedPathsState::default();
    let launch_file = LaunchFileState::from_env_args();
    if let Some(path) = launch_file.peek_path() {
        let _ = allowed_paths.allow_path(Path::new(&path));
    }

    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .manage(CloseGuardState::default())
        .manage(TypstWatchState::default())
        .manage(allowed_paths)
        .manage(launch_file)
        .on_window_event(|window, event| {
            let label = window.label();
            if label == "main" {
                match event {
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        let guard_enabled = window
                            .app_handle()
                            .try_state::<CloseGuardState>()
                            .map(|s| s.0.load(Ordering::SeqCst))
                            .unwrap_or(false);
                        if guard_enabled {
                            api.prevent_close();
                            let _ = window.emit("close-guard-blocked", ());
                        } else {
                            if let Some(watch_state) =
                                window.app_handle().try_state::<TypstWatchState>()
                            {
                                commands::typst::stop_existing_watch(&watch_state);
                            }
                            if let Some(audience) =
                                window.app_handle().get_webview_window("audience")
                            {
                                let _ = audience.destroy();
                            }
                        }
                    }
                    tauri::WindowEvent::Destroyed => {
                        if let Some(watch_state) =
                            window.app_handle().try_state::<TypstWatchState>()
                        {
                            commands::typst::stop_existing_watch(&watch_state);
                        }
                        if let Some(audience) = window.app_handle().get_webview_window("audience") {
                            let _ = audience.destroy();
                        }
                    }
                    _ => {}
                }
            }
            if (label == "main" || label == "audience")
                && matches!(
                    event,
                    tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Destroyed
                )
            {
                commands::window::emit_window_fullscreen_changed(window.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::window::list_monitors,
            commands::window::open_audience_window,
            commands::window::close_audience_window,
            commands::window::set_audience_fullscreen,
            commands::window::is_audience_fullscreen,
            commands::window::is_any_window_fullscreen,
            commands::window::get_platform_info,
            commands::window::set_close_guard,
            commands::window::force_close_app,
            commands::typst::check_typst_cli,
            commands::typst::list_typst_fonts,
            commands::typst::pick_typst_file,
            commands::typst::pick_typst_binary,
            commands::typst::pick_directory,
            commands::typst::start_typst_watch,
            commands::typst::stop_typst_watch,
            commands::typst::read_compiled_pdf,
            commands::files::get_launch_file,
            commands::files::pick_notes_file,
            commands::files::read_local_text_file,
            commands::files::write_local_text_file,
            commands::files::read_local_binary_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(watch_state) = app_handle.try_state::<TypstWatchState>() {
                commands::typst::stop_existing_watch(&watch_state);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::TAURI_DISABLE_SW_INIT_SCRIPT;

    #[test]
    fn tauri_disable_sw_init_script_clears_sw_and_caches_without_touching_idb_or_local_storage() {
        assert!(TAURI_DISABLE_SW_INIT_SCRIPT.contains("getRegistrations"));
        assert!(TAURI_DISABLE_SW_INIT_SCRIPT.contains("unregister"));
        assert!(TAURI_DISABLE_SW_INIT_SCRIPT.contains("caches"));
        assert!(TAURI_DISABLE_SW_INIT_SCRIPT.contains("__tp_tauri_sw_cleanup_reloaded__"));
        assert!(!TAURI_DISABLE_SW_INIT_SCRIPT.contains("indexedDB"));
        assert!(!TAURI_DISABLE_SW_INIT_SCRIPT.contains("localStorage"));
        assert!(!TAURI_DISABLE_SW_INIT_SCRIPT.contains("clear_all_browsing_data"));
    }
}
