mod commands;

use commands::files::{AllowedPathsState, LaunchFileState};
use commands::typst::TypstWatchState;
use commands::window::CloseGuardState;
use std::path::Path;
use std::sync::atomic::Ordering;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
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
