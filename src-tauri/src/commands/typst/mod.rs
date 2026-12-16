mod binary;
mod compiler;
mod dialogs;
mod process;
mod watcher;

use crate::commands::ensure_main_window;
use crate::commands::files::AllowedPathsState;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State, WebviewWindow};

pub(crate) use watcher::stop_existing_watch;
pub use binary::AllowedTypstBinariesState;
pub use watcher::TypstWatchState;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TypstCompileOptions {
    pub root: Option<String>,
    pub inputs: Option<Vec<String>>,
    pub font_paths: Option<Vec<String>>,
    pub typst_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypstCliStatus {
    pub available: bool,
    pub version: Option<String>,
    pub path: Option<String>,
    pub source: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypstCompileResultEvent {
    pub build_id: u64,
    pub file_path: String,
    pub file_name: String,
    pub ok: bool,
    pub duration_ms: u64,
    pub byte_length: Option<usize>,
    pub stderr: String,
    pub exit_code: Option<i32>,
    pub pdfpc_query_json: Option<String>,
}

#[tauri::command]
pub async fn check_typst_cli(
    window: WebviewWindow,
    allowed_binaries: State<'_, AllowedTypstBinariesState>,
    typst_path: Option<String>,
) -> Result<TypstCliStatus, String> {
    ensure_main_window(&window)?;
    let allowed = allowed_binaries.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        binary::check_typst_cli_blocking(typst_path, Some(&allowed))
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_typst_fonts(
    window: WebviewWindow,
    allowed_binaries: State<'_, AllowedTypstBinariesState>,
    font_paths: Option<Vec<String>>,
    typst_path: Option<String>,
) -> Result<Vec<String>, String> {
    ensure_main_window(&window)?;
    let allowed = allowed_binaries.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        binary::list_typst_fonts_blocking(font_paths, typst_path, Some(&allowed))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pick_typst_file(
    window: WebviewWindow,
    app: AppHandle,
    allowed_paths: State<'_, AllowedPathsState>,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    dialogs::pick_typst_file_impl(app, &allowed_paths).await
}

#[tauri::command]
pub async fn pick_typst_binary(
    window: WebviewWindow,
    app: AppHandle,
    allowed_binaries: State<'_, AllowedTypstBinariesState>,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    dialogs::pick_typst_binary_impl(app, &allowed_binaries).await
}

#[tauri::command]
pub async fn pick_directory(
    window: WebviewWindow,
    app: AppHandle,
    title: Option<String>,
    default_path: Option<String>,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    dialogs::pick_directory_impl(app, title, default_path).await
}

#[tauri::command]
pub async fn start_typst_watch(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, TypstWatchState>,
    allowed_paths: State<'_, AllowedPathsState>,
    allowed_binaries: State<'_, AllowedTypstBinariesState>,
    file_path: String,
    options: Option<TypstCompileOptions>,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    watcher::start_typst_watch_impl(
        app,
        &state,
        &allowed_paths,
        allowed_binaries.inner().clone(),
        file_path,
        options,
    )
    .await
}

#[tauri::command]
pub async fn stop_typst_watch(
    window: WebviewWindow,
    state: State<'_, TypstWatchState>,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    stop_existing_watch(&state);
    Ok(())
}

#[tauri::command]
pub async fn read_compiled_pdf(
    window: WebviewWindow,
    state: State<'_, TypstWatchState>,
) -> Result<tauri::ipc::Response, String> {
    ensure_main_window(&window)?;
    let bytes = state
        .last_good_pdf
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or_else(|| "No compiled PDF available yet.".to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_compile_options_camel_case_and_serializes_status_source() {
        let opts: TypstCompileOptions =
            serde_json::from_str(r#"{"typstPath":"/opt/bin/typst"}"#).unwrap();
        assert_eq!(opts.typst_path.as_deref(), Some("/opt/bin/typst"));

        let default_opts: TypstCompileOptions = serde_json::from_str("{}").unwrap();
        assert_eq!(default_opts.typst_path, None);

        let status = TypstCliStatus {
            available: true,
            version: Some("typst 0.14.2".to_string()),
            path: Some("/opt/bin/typst".to_string()),
            source: Some("custom".to_string()),
            error: None,
        };
        let json = serde_json::to_value(&status).unwrap();
        assert_eq!(json["source"], "custom");
        assert_eq!(json["available"], true);
    }
}
