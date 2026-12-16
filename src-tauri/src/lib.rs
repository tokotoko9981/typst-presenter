mod commands;

use commands::files::{AllowedPathsState, LaunchFileState};
use commands::typst::{AllowedTypstBinariesState, TypstWatchState};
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct PhysicalRectGeometry {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ClampedWindowGeometry {
    pub position: (i32, i32),
    pub inner_size: (u32, u32),
    pub outer_size: (u32, u32),
    pub needs_resize: bool,
    pub needs_move: bool,
}

/// Computes a clamped window position and inner size so the window's outer bounds
/// fit inside `work_area` without overflowing any edge (handles high-DPI scaling
/// and negative multi-monitor coordinates safely via i64 arithmetic).
pub(crate) fn clamp_window_to_work_area(
    window_outer: PhysicalRectGeometry,
    window_inner_size: (u32, u32),
    work_area: PhysicalRectGeometry,
) -> Option<ClampedWindowGeometry> {
    if work_area.width == 0 || work_area.height == 0 {
        return None;
    }

    let frame_w = window_outer.width.saturating_sub(window_inner_size.0);
    let frame_h = window_outer.height.saturating_sub(window_inner_size.1);

    let clamped_outer_w = window_outer.width.min(work_area.width);
    let clamped_outer_h = window_outer.height.min(work_area.height);

    let needs_resize =
        clamped_outer_w != window_outer.width || clamped_outer_h != window_outer.height;

    let target_inner_w = if needs_resize {
        clamped_outer_w.saturating_sub(frame_w).max(1)
    } else {
        window_inner_size.0
    };
    let target_inner_h = if needs_resize {
        clamped_outer_h.saturating_sub(frame_h).max(1)
    } else {
        window_inner_size.1
    };

    let min_x = i64::from(work_area.x);
    let min_y = i64::from(work_area.y);
    let max_x = min_x + i64::from(work_area.width.saturating_sub(clamped_outer_w));
    let max_y = min_y + i64::from(work_area.height.saturating_sub(clamped_outer_h));

    let clamped_x = i64::from(window_outer.x).clamp(min_x, max_x) as i32;
    let clamped_y = i64::from(window_outer.y).clamp(min_y, max_y) as i32;

    let needs_move = clamped_x != window_outer.x || clamped_y != window_outer.y;

    Some(ClampedWindowGeometry {
        position: (clamped_x, clamped_y),
        inner_size: (target_inner_w, target_inner_h),
        outer_size: (clamped_outer_w, clamped_outer_h),
        needs_resize,
        needs_move,
    })
}

fn clamp_main_window_to_monitor(window: &tauri::WebviewWindow) {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        return;
    };

    let (Ok(outer_pos), Ok(outer_size), Ok(inner_size)) = (
        window.outer_position(),
        window.outer_size(),
        window.inner_size(),
    ) else {
        return;
    };

    let wa = monitor.work_area();
    let work_area = PhysicalRectGeometry {
        x: wa.position.x,
        y: wa.position.y,
        width: wa.size.width,
        height: wa.size.height,
    };
    let window_outer = PhysicalRectGeometry {
        x: outer_pos.x,
        y: outer_pos.y,
        width: outer_size.width,
        height: outer_size.height,
    };

    let Some(clamped) = clamp_window_to_work_area(
        window_outer,
        (inner_size.width, inner_size.height),
        work_area,
    ) else {
        return;
    };

    if clamped.needs_resize {
        // Lower min_size when the monitor work_area is smaller than the configured
        // logical minimum (1024x680), otherwise the OS rejects or snaps back set_size.
        let scale = monitor.scale_factor().max(0.5);
        let default_min_w = (1024.0 * scale).round() as u32;
        let default_min_h = (680.0 * scale).round() as u32;
        if clamped.inner_size.0 < default_min_w || clamped.inner_size.1 < default_min_h {
            let _ = window.set_min_size(Some(tauri::Size::Physical(tauri::PhysicalSize::new(
                clamped.inner_size.0.min(default_min_w),
                clamped.inner_size.1.min(default_min_h),
            ))));
        }
        let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
            clamped.inner_size.0,
            clamped.inner_size.1,
        )));
    }
    if clamped.needs_move || clamped.needs_resize {
        let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
            clamped.position.0,
            clamped.position.1,
        )));
    }
}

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
        .manage(AllowedTypstBinariesState::default())
        .manage(allowed_paths)
        .manage(launch_file)
        .setup(|app| {
            if let Some(main_window) = app.get_webview_window("main") {
                clamp_main_window_to_monitor(&main_window);
            }
            Ok(())
        })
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
    use super::{
        clamp_window_to_work_area, PhysicalRectGeometry, TAURI_DISABLE_SW_INIT_SCRIPT,
    };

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

    #[test]
    fn clamp_1920x1080_at_150_percent_dpi_shrinks_oversized_window_and_keeps_right_edge_visible() {
        // 1920x1080 physical @ 150% DPI, taskbar 60px physical -> work area 1920x1020
        let work_area = PhysicalRectGeometry {
            x: 0,
            y: 0,
            width: 1920,
            height: 1020,
        };
        // Legacy oversized 1440x900 logical -> 2160x1350 inner, +24x58 frame -> 2184x1408 outer
        let window_outer = PhysicalRectGeometry {
            x: 120,
            y: 80,
            width: 2184,
            height: 1408,
        };
        let clamped = clamp_window_to_work_area(window_outer, (2160, 1350), work_area)
            .expect("valid work area");

        assert!(clamped.needs_resize);
        assert!(clamped.needs_move);
        assert_eq!(clamped.outer_size, (1920, 1020));
        assert_eq!(clamped.inner_size, (1896, 962));
        assert_eq!(clamped.position, (0, 0));
    }

    #[test]
    fn clamp_1920x1080_at_125_percent_dpi_shifts_overflowing_window_inside_work_area() {
        // 1920x1080 physical @ 125% DPI, taskbar 50px physical -> work area 1920x1030
        let work_area = PhysicalRectGeometry {
            x: 0,
            y: 0,
            width: 1920,
            height: 1030,
        };
        // 1200x720 logical @ 125% = 1500x900 inner, +20x48 frame -> 1520x948 outer, placed too far right
        let window_outer = PhysicalRectGeometry {
            x: 600,
            y: 150,
            width: 1520,
            height: 948,
        };
        let clamped = clamp_window_to_work_area(window_outer, (1500, 900), work_area)
            .expect("valid work area");

        assert!(!clamped.needs_resize);
        assert!(clamped.needs_move);
        assert_eq!(clamped.outer_size, (1520, 948));
        assert_eq!(clamped.inner_size, (1500, 900));
        assert_eq!(clamped.position, (400, 82));
        assert!(clamped.position.0 + clamped.outer_size.0 as i32 <= work_area.x + work_area.width as i32);
        assert!(clamped.position.1 + clamped.outer_size.1 as i32 <= work_area.y + work_area.height as i32);
    }

    #[test]
    fn clamp_2560x1440_at_100_percent_dpi_leaves_fitting_window_untouched() {
        let work_area = PhysicalRectGeometry {
            x: 0,
            y: 0,
            width: 2560,
            height: 1400,
        };
        let window_outer = PhysicalRectGeometry {
            x: 200,
            y: 120,
            width: 1216,
            height: 759,
        };
        let clamped = clamp_window_to_work_area(window_outer, (1200, 720), work_area)
            .expect("valid work area");

        assert!(!clamped.needs_resize);
        assert!(!clamped.needs_move);
        assert_eq!(clamped.position, (200, 120));
        assert_eq!(clamped.inner_size, (1200, 720));
    }

    #[test]
    fn clamp_negative_coordinate_secondary_monitor_keeps_window_inside_bounds() {
        // Bottom-left laptop monitor in negative X space: [-1920, 0) x [360, 1380)
        let work_area = PhysicalRectGeometry {
            x: -1920,
            y: 360,
            width: 1920,
            height: 1020,
        };
        // Window placed past the right edge of the left monitor and slightly above top edge
        let window_outer = PhysicalRectGeometry {
            x: -300,
            y: 300,
            width: 1820,
            height: 1120,
        };
        let clamped = clamp_window_to_work_area(window_outer, (1800, 1080), work_area)
            .expect("valid work area");

        assert!(clamped.needs_resize);
        assert!(clamped.needs_move);
        assert_eq!(clamped.outer_size, (1820, 1020));
        assert_eq!(clamped.inner_size, (1800, 980));
        assert_eq!(clamped.position, (-1820, 360));
        assert!(clamped.position.0 >= work_area.x);
        assert!(clamped.position.0 + clamped.outer_size.0 as i32 <= work_area.x + work_area.width as i32);
        assert!(clamped.position.1 >= work_area.y);
        assert!(clamped.position.1 + clamped.outer_size.1 as i32 <= work_area.y + work_area.height as i32);
    }

    #[test]
    fn clamp_returns_none_for_zero_sized_work_area() {
        let zero_w = PhysicalRectGeometry {
            x: 0,
            y: 0,
            width: 0,
            height: 1080,
        };
        let zero_h = PhysicalRectGeometry {
            x: 0,
            y: 0,
            width: 1920,
            height: 0,
        };
        let win = PhysicalRectGeometry {
            x: 0,
            y: 0,
            width: 1200,
            height: 720,
        };
        assert_eq!(clamp_window_to_work_area(win, (1200, 720), zero_w), None);
        assert_eq!(clamp_window_to_work_area(win, (1200, 720), zero_h), None);
    }
}
