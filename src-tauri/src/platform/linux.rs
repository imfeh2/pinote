use std::path::{Path, PathBuf};
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow, WebviewWindowBuilder};

use super::{
    ContextMenuPlacement, CoordinateRect, physical_apply_window_shake_offset,
    physical_monitor_area, physical_monitor_work_area, physical_resolve_context_menu_placement,
    physical_resolve_cursor_window_bounds, physical_set_context_menu_position,
    physical_set_window_coordinate_position, physical_window_coordinate_position,
    physical_window_coordinate_rect,
};
use crate::window_state::{MonitorArea, WindowBounds};

pub fn runtime_platform_name() -> &'static str {
    "other"
}

pub fn configure_builder(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    #[cfg(target_os = "linux")]
    let builder = builder.plugin(super::linux_webview::init());
    builder
}

pub fn setup_app(_app: &mut tauri::App) -> tauri::Result<()> {
    Ok(())
}

pub fn sync_locale(_app: &tauri::AppHandle) -> Result<(), String> {
    Ok(())
}

pub fn handle_run_event(_app: &tauri::AppHandle, _event: &tauri::RunEvent) {}

pub fn on_settings_window_shown(_app: &tauri::AppHandle) {}

pub fn on_settings_window_hidden(_app: &tauri::AppHandle) {}

pub fn focus_existing_settings_window(window: &WebviewWindow) {
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }
    let _ = window.show();
    let _ = window.set_focus();
}

pub fn attach_parent_console() {}

pub fn normalize_cli_note_path(path: PathBuf) -> PathBuf {
    path
}

pub fn normalize_path_key(path: &Path) -> PathBuf {
    path.to_path_buf()
}

pub fn is_open_with_pinote_enabled() -> bool {
    false
}

pub fn set_open_with_pinote_enabled(
    _app: &tauri::AppHandle,
    _enabled: bool,
) -> Result<bool, String> {
    Err(String::from("Only supported on Windows"))
}

pub fn is_default_markdown_open_enabled() -> bool {
    false
}

pub fn set_default_markdown_open_enabled(
    _app: &tauri::AppHandle,
    _enabled: bool,
) -> Result<bool, String> {
    Err(String::from("Only supported on Windows"))
}

pub fn show_snap_overlay() -> Result<(), String> {
    Ok(())
}

pub fn monitor_work_area(monitor: &tauri::Monitor) -> CoordinateRect {
    physical_monitor_work_area(monitor)
}

pub fn monitor_area(monitor: &tauri::Monitor) -> MonitorArea {
    physical_monitor_area(monitor)
}

pub fn window_coordinate_position(window: &WebviewWindow) -> Result<(i32, i32), String> {
    physical_window_coordinate_position(window)
}

pub fn window_coordinate_rect(
    window: &WebviewWindow,
) -> Result<(PhysicalPosition<i32>, PhysicalSize<u32>), String> {
    physical_window_coordinate_rect(window)
}

pub fn set_window_coordinate_position(
    window: &WebviewWindow,
    x: i32,
    y: i32,
) -> Result<(), String> {
    physical_set_window_coordinate_position(window, x, y)
}

pub fn apply_window_shake_offset(
    window: &WebviewWindow,
    base_x: i32,
    base_y: i32,
    offset: i32,
    scale: f64,
) {
    physical_apply_window_shake_offset(window, base_x, base_y, offset, scale);
}

pub fn configure_note_window_builder<'a>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>,
    _restored_bounds: Option<&WindowBounds>,
) -> WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    builder
}

pub fn configure_settings_window_builder<'a>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>,
) -> WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    builder.decorations(false)
}

pub fn resolve_context_menu_placement(
    app: &tauri::AppHandle,
    target: &WebviewWindow,
    menu_logical_size: (f64, f64),
    screen_x: f64,
    screen_y: f64,
) -> Result<ContextMenuPlacement, String> {
    physical_resolve_context_menu_placement(app, target, menu_logical_size, screen_x, screen_y)
}

pub fn set_context_menu_position(menu: &WebviewWindow, x: i64, y: i64) -> Result<(), tauri::Error> {
    physical_set_context_menu_position(menu, x, y)
}

pub fn resolve_cursor_window_bounds(
    app: &tauri::AppHandle,
    logical_width: f64,
    logical_height: f64,
) -> Option<WindowBounds> {
    physical_resolve_cursor_window_bounds(app, logical_width, logical_height)
}
