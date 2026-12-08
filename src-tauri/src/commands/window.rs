use crate::commands::typst::{stop_existing_watch, TypstWatchState};
use crate::commands::{ensure_audience_or_main_window, ensure_main_window};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::window::Monitor;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Position, Size, State, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder,
};

#[derive(Default)]
pub struct CloseGuardState(pub AtomicBool);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub index: usize,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub runtime: String,
    pub os: String,
    pub arch: String,
    pub version: String,
}

pub fn validate_session_id(session_id: &str) -> Result<(), String> {
    if session_id.is_empty() || session_id.len() > 64 {
        return Err("Invalid session_id: must be between 1 and 64 characters.".to_string());
    }
    if !session_id
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(
            "Invalid session_id: only ASCII letters, digits, '_' and '-' are allowed.".to_string(),
        );
    }
    Ok(())
}

pub fn compute_any_window_fullscreen(app: &AppHandle) -> bool {
    let main_fullscreen = app
        .get_webview_window("main")
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false);
    let audience_fullscreen = app
        .get_webview_window("audience")
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false);
    main_fullscreen || audience_fullscreen
}

pub fn emit_window_fullscreen_changed(app: &AppHandle) {
    let _ = app.emit(
        "window-fullscreen-changed",
        compute_any_window_fullscreen(app),
    );
}

fn monitors_match(a: &Monitor, b: &Monitor) -> bool {
    a.position() == b.position()
        && a.size() == b.size()
        && a.name() == b.name()
        && (a.scale_factor() - b.scale_factor()).abs() < f64::EPSILON
}

fn resolve_target_monitor(
    app: &AppHandle,
    monitor_index: Option<usize>,
) -> Result<Option<Monitor>, String> {
    let available = app.available_monitors().map_err(|e| e.to_string())?;
    if available.is_empty() {
        return Ok(None);
    }

    if let Some(idx) = monitor_index {
        let monitor = available
            .into_iter()
            .nth(idx)
            .ok_or_else(|| format!("Monitor index {idx} out of range"))?;
        return Ok(Some(monitor));
    }

    let primary = app.primary_monitor().map_err(|e| e.to_string())?;
    if let Some(ref primary_mon) = primary {
        if let Some(non_primary) = available.iter().find(|m| !monitors_match(m, primary_mon)) {
            return Ok(Some(non_primary.clone()));
        }
        return Ok(Some(primary_mon.clone()));
    }

    Ok(available.into_iter().next())
}

fn apply_monitor_and_fullscreen(
    window: &WebviewWindow,
    monitor: Option<&Monitor>,
    fullscreen: bool,
) -> Result<(), String> {
    if window.is_fullscreen().unwrap_or(false) {
        window.set_fullscreen(false).map_err(|e| e.to_string())?;
    }

    if let Some(mon) = monitor {
        let pos = mon.position();
        let size = mon.size();
        if fullscreen {
            window
                .set_position(Position::Physical(PhysicalPosition::new(pos.x, pos.y)))
                .map_err(|e| e.to_string())?;
            window
                .set_size(Size::Physical(PhysicalSize::new(size.width, size.height)))
                .map_err(|e| e.to_string())?;
        } else {
            window
                .set_position(Position::Physical(PhysicalPosition::new(
                    pos.x + 80,
                    pos.y + 60,
                )))
                .map_err(|e| e.to_string())?;
        }
    }

    window.set_fullscreen(fullscreen).map_err(|e| e.to_string())?;
    let _ = window.unminimize();
    let _ = window.show();
    window.set_focus().map_err(|e| e.to_string())?;
    emit_window_fullscreen_changed(window.app_handle());

    Ok(())
}

#[tauri::command]
pub fn list_monitors(
    window: WebviewWindow,
    app: AppHandle,
) -> Result<Vec<MonitorInfo>, String> {
    ensure_main_window(&window)?;
    let available = app.available_monitors().map_err(|e| e.to_string())?;
    let primary = app.primary_monitor().map_err(|e| e.to_string())?;

    Ok(available
        .into_iter()
        .enumerate()
        .map(|(index, monitor)| {
            let pos = monitor.position();
            let size = monitor.size();
            let name = monitor
                .name()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .unwrap_or_else(|| format!("Display {}", index + 1));
            let is_primary = match primary.as_ref() {
                Some(p) => monitors_match(&monitor, p),
                None => false,
            };

            MonitorInfo {
                index,
                name,
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                scale_factor: monitor.scale_factor(),
                is_primary,
            }
        })
        .collect())
}

#[tauri::command]
pub async fn open_audience_window(
    window: WebviewWindow,
    app: AppHandle,
    session_id: String,
    monitor_index: Option<usize>,
    fullscreen: bool,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    validate_session_id(&session_id)?;
    let target_monitor = resolve_target_monitor(&app, monitor_index)?;

    if let Some(existing) = app.get_webview_window("audience") {
        return apply_monitor_and_fullscreen(&existing, target_monitor.as_ref(), fullscreen);
    }

    let url = WebviewUrl::App(format!("index.html#/audience?session={}", session_id).into());
    let audience_window = WebviewWindowBuilder::new(&app, "audience", url)
        .title("Typst Presenter - Audience")
        .background_color(tauri::window::Color(0, 0, 0, 255))
        .inner_size(1280.0, 720.0)
        .resizable(true)
        .build()
        .map_err(|e| e.to_string())?;

    apply_monitor_and_fullscreen(&audience_window, target_monitor.as_ref(), fullscreen)
}

#[tauri::command]
pub async fn close_audience_window(
    window: WebviewWindow,
    app: AppHandle,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    if let Some(audience) = app.get_webview_window("audience") {
        audience.close().map_err(|e| e.to_string())?;
    }
    emit_window_fullscreen_changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn set_audience_fullscreen(
    window: WebviewWindow,
    app: AppHandle,
    fullscreen: bool,
) -> Result<(), String> {
    ensure_audience_or_main_window(&window)?;
    let audience = app
        .get_webview_window("audience")
        .ok_or_else(|| "Audience window is not open".to_string())?;
    audience
        .set_fullscreen(fullscreen)
        .map_err(|e| e.to_string())?;
    emit_window_fullscreen_changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn is_audience_fullscreen(
    window: WebviewWindow,
    app: AppHandle,
) -> Result<bool, String> {
    ensure_audience_or_main_window(&window)?;
    Ok(app
        .get_webview_window("audience")
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false))
}

#[tauri::command]
pub async fn is_any_window_fullscreen(
    window: WebviewWindow,
    app: AppHandle,
) -> Result<bool, String> {
    ensure_main_window(&window)?;
    Ok(compute_any_window_fullscreen(&app))
}

#[tauri::command]
pub fn get_platform_info(window: WebviewWindow) -> Result<PlatformInfo, String> {
    ensure_main_window(&window)?;
    Ok(PlatformInfo {
        runtime: "tauri".to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    })
}

#[tauri::command]
pub fn set_close_guard(
    window: WebviewWindow,
    state: State<'_, CloseGuardState>,
    enabled: bool,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    state.0.store(enabled, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn force_close_app(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, CloseGuardState>,
    watch_state: State<'_, TypstWatchState>,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    state.0.store(false, Ordering::SeqCst);
    stop_existing_watch(&watch_state);
    if let Some(audience) = app.get_webview_window("audience") {
        let _ = audience.destroy();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.close();
    } else {
        app.exit(0);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_well_formed_session_ids() {
        assert!(validate_session_id("a").is_ok());
        assert!(validate_session_id("default").is_ok());
        assert!(validate_session_id("Session_01-abcXYZ").is_ok());
        assert!(validate_session_id("550e8400-e29b-41d4-a716-446655440000").is_ok());
        assert!(validate_session_id(&"a".repeat(64)).is_ok());
    }

    #[test]
    fn rejects_invalid_session_ids() {
        assert!(validate_session_id("").is_err());
        assert!(validate_session_id(&"a".repeat(65)).is_err());
        assert!(validate_session_id("abc/def").is_err());
        assert!(validate_session_id("abc?x=1").is_err());
        assert!(validate_session_id("abc#frag").is_err());
        assert!(validate_session_id("abc&foo=bar").is_err());
        assert!(validate_session_id("abc def").is_err());
        assert!(validate_session_id("../main").is_err());
        assert!(validate_session_id("session%20id").is_err());
        assert!(validate_session_id("セッション").is_err());
    }
}
