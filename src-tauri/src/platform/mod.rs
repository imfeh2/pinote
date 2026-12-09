use std::path::{Path, PathBuf};
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow, WebviewWindowBuilder};

use crate::window_state::{MonitorArea, WindowBounds};

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
mod macos_shortcuts;
#[cfg(target_os = "macos")]
use macos as imp;

#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
use windows as imp;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod linux;
#[cfg(target_os = "linux")]
mod linux_webview;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
use linux as imp;

#[derive(Clone, Copy)]
pub struct CoordinateRect {
    pub x: i64,
    pub y: i64,
    pub width: i64,
    pub height: i64,
}

impl CoordinateRect {
    pub fn right(self) -> i64 {
        self.x + self.width
    }

    pub fn bottom(self) -> i64 {
        self.y + self.height
    }
}

pub struct ContextMenuPlacement {
    pub pointer: (i64, i64),
    pub size: (i64, i64),
    pub work_area: Option<CoordinateRect>,
}

#[cfg(not(target_os = "macos"))]
pub(super) fn physical_monitor_work_area(monitor: &tauri::Monitor) -> CoordinateRect {
    let area = monitor.work_area();
    CoordinateRect {
        x: i64::from(area.position.x),
        y: i64::from(area.position.y),
        width: i64::from(area.size.width),
        height: i64::from(area.size.height),
    }
}

#[cfg(not(target_os = "macos"))]
pub(super) fn physical_monitor_area(monitor: &tauri::Monitor) -> MonitorArea {
    let area = monitor.work_area();
    MonitorArea {
        name: monitor.name().cloned().unwrap_or_default(),
        x: area.position.x,
        y: area.position.y,
        width: area.size.width,
        height: area.size.height,
        scale_factor: monitor.scale_factor(),
    }
}

#[cfg(not(target_os = "macos"))]
pub(super) fn physical_window_coordinate_position(
    window: &WebviewWindow,
) -> Result<(i32, i32), String> {
    let position = window
        .outer_position()
        .map_err(|error| format!("Failed to read window position: {error}"))?;
    Ok((position.x, position.y))
}

#[cfg(not(target_os = "macos"))]
pub(super) fn physical_window_coordinate_rect(
    window: &WebviewWindow,
) -> Result<(PhysicalPosition<i32>, PhysicalSize<u32>), String> {
    let position = window
        .outer_position()
        .map_err(|error| format!("Failed to read window position: {error}"))?;
    let size = window
        .outer_size()
        .map_err(|error| format!("Failed to read window size: {error}"))?;
    Ok((position, size))
}

#[cfg(not(target_os = "macos"))]
pub(super) fn physical_set_window_coordinate_position(
    window: &WebviewWindow,
    x: i32,
    y: i32,
) -> Result<(), String> {
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|error| format!("Failed to set window position: {error}"))
}

#[cfg(not(target_os = "macos"))]
pub(super) fn physical_apply_window_shake_offset(
    window: &WebviewWindow,
    base_x: i32,
    base_y: i32,
    offset: i32,
    scale: f64,
) {
    let _ = window.set_position(PhysicalPosition::new(
        base_x + (f64::from(offset) * scale).round() as i32,
        base_y,
    ));
}

#[cfg(not(target_os = "macos"))]
pub(super) fn physical_resolve_context_menu_placement(
    app: &tauri::AppHandle,
    target: &WebviewWindow,
    menu_logical_size: (f64, f64),
    screen_x: f64,
    screen_y: f64,
) -> Result<ContextMenuPlacement, String> {
    let fail = |error: tauri::Error| format!("failed to open context menu: {error}");
    let note_scale = target.scale_factor().map_err(fail)?;
    let pointer = (
        (screen_x * note_scale).round() as i64,
        (screen_y * note_scale).round() as i64,
    );
    let monitor = app
        .monitor_from_point(pointer.0 as f64, pointer.1 as f64)
        .map_err(fail)?;
    let monitor_scale = monitor
        .as_ref()
        .map_or(note_scale, |monitor| monitor.scale_factor());
    let size = (
        (menu_logical_size.0 * monitor_scale).round() as i64,
        (menu_logical_size.1 * monitor_scale).round() as i64,
    );
    let work_area = monitor.as_ref().map(physical_monitor_work_area);
    Ok(ContextMenuPlacement {
        pointer,
        size,
        work_area,
    })
}

#[cfg(not(target_os = "macos"))]
pub(super) fn physical_set_context_menu_position(
    menu: &WebviewWindow,
    x: i64,
    y: i64,
) -> Result<(), tauri::Error> {
    menu.set_position(PhysicalPosition::new(x as i32, y as i32))
}

pub(super) fn cursor_centered_position(
    pointer: (i64, i64),
    size: (i64, i64),
    area: Option<CoordinateRect>,
) -> (i32, i32) {
    let (pointer_x, pointer_y) = pointer;
    let width = size.0.max(1);
    let height = size.1.max(1);
    let mut x = pointer_x - width / 2;
    let mut y = pointer_y - height / 2;
    if let Some(area) = area {
        let min_x = area.x;
        let max_x = (area.right() - width).max(min_x);
        let min_y = area.y;
        let max_y = (area.bottom() - height).max(min_y);
        x = x.clamp(min_x, max_x);
        y = y.clamp(min_y, max_y);
    }
    (
        x.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32,
        y.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32,
    )
}

#[cfg(not(target_os = "macos"))]
pub(super) fn physical_resolve_cursor_window_bounds(
    app: &tauri::AppHandle,
    logical_width: f64,
    logical_height: f64,
) -> Option<WindowBounds> {
    let raw = app.cursor_position().ok()?;
    let monitor = app
        .monitor_from_point(raw.x, raw.y)
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten());
    let scale = monitor
        .as_ref()
        .map(|monitor| monitor.scale_factor().max(1.0))
        .unwrap_or(1.0);
    let work_area = monitor.as_ref().map(physical_monitor_work_area);
    let (x, y) = cursor_centered_position(
        (raw.x.round() as i64, raw.y.round() as i64),
        (
            (logical_width * scale).round() as i64,
            (logical_height * scale).round() as i64,
        ),
        work_area,
    );
    Some(WindowBounds {
        x,
        y,
        width: logical_width,
        height: logical_height,
        monitor: monitor.as_ref().map(physical_monitor_area),
    })
}

pub fn runtime_platform_name() -> &'static str {
    imp::runtime_platform_name()
}

pub fn configure_builder(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    imp::configure_builder(builder)
}

pub fn setup_app(app: &mut tauri::App) -> tauri::Result<()> {
    imp::setup_app(app)
}

pub fn sync_locale(app: &tauri::AppHandle) -> Result<(), String> {
    imp::sync_locale(app)
}

pub fn handle_run_event(app: &tauri::AppHandle, event: &tauri::RunEvent) {
    imp::handle_run_event(app, event);
}

pub fn on_settings_window_shown(app: &tauri::AppHandle) {
    imp::on_settings_window_shown(app);
}

pub fn on_settings_window_hidden(app: &tauri::AppHandle) {
    imp::on_settings_window_hidden(app);
}

pub fn focus_existing_settings_window(window: &WebviewWindow) {
    imp::focus_existing_settings_window(window);
}

pub fn attach_parent_console() {
    imp::attach_parent_console();
}

pub fn normalize_cli_note_path(path: PathBuf) -> PathBuf {
    imp::normalize_cli_note_path(path)
}

pub fn normalize_path_key(path: &Path) -> PathBuf {
    imp::normalize_path_key(path)
}

pub fn is_open_with_pinote_enabled() -> bool {
    imp::is_open_with_pinote_enabled()
}

pub fn set_open_with_pinote_enabled(app: &tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    imp::set_open_with_pinote_enabled(app, enabled)
}

pub fn is_default_markdown_open_enabled() -> bool {
    imp::is_default_markdown_open_enabled()
}

pub fn set_default_markdown_open_enabled(
    app: &tauri::AppHandle,
    enabled: bool,
) -> Result<bool, String> {
    imp::set_default_markdown_open_enabled(app, enabled)
}

pub fn show_snap_overlay() -> Result<(), String> {
    imp::show_snap_overlay()
}

pub fn monitor_work_area(monitor: &tauri::Monitor) -> CoordinateRect {
    imp::monitor_work_area(monitor)
}

pub fn monitor_area(monitor: &tauri::Monitor) -> MonitorArea {
    imp::monitor_area(monitor)
}

pub fn window_coordinate_position(window: &WebviewWindow) -> Result<(i32, i32), String> {
    imp::window_coordinate_position(window)
}

pub fn window_coordinate_rect(
    window: &WebviewWindow,
) -> Result<(PhysicalPosition<i32>, PhysicalSize<u32>), String> {
    imp::window_coordinate_rect(window)
}

pub fn set_window_coordinate_position(
    window: &WebviewWindow,
    x: i32,
    y: i32,
) -> Result<(), String> {
    imp::set_window_coordinate_position(window, x, y)
}

pub fn apply_window_shake_offset(
    window: &WebviewWindow,
    base_x: i32,
    base_y: i32,
    offset: i32,
    scale: f64,
) {
    imp::apply_window_shake_offset(window, base_x, base_y, offset, scale);
}

pub fn configure_note_window_builder<'a>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>,
    restored_bounds: Option<&WindowBounds>,
) -> WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    imp::configure_note_window_builder(builder, restored_bounds)
}

pub fn configure_settings_window_builder<'a>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>,
) -> WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    imp::configure_settings_window_builder(builder)
}

pub fn resolve_context_menu_placement(
    app: &tauri::AppHandle,
    target: &WebviewWindow,
    menu_logical_size: (f64, f64),
    screen_x: f64,
    screen_y: f64,
) -> Result<ContextMenuPlacement, String> {
    imp::resolve_context_menu_placement(app, target, menu_logical_size, screen_x, screen_y)
}

pub fn set_context_menu_position(menu: &WebviewWindow, x: i64, y: i64) -> Result<(), tauri::Error> {
    imp::set_context_menu_position(menu, x, y)
}

pub fn resolve_cursor_window_bounds(
    app: &tauri::AppHandle,
    logical_width: f64,
    logical_height: f64,
) -> Option<WindowBounds> {
    imp::resolve_cursor_window_bounds(app, logical_width, logical_height)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursor_centered_position_centers_and_clamps_to_work_area() {
        let area = CoordinateRect {
            x: 100,
            y: 50,
            width: 1200,
            height: 800,
        };
        assert_eq!(
            cursor_centered_position((700, 450), (360, 440), Some(area)),
            (520, 230)
        );
        assert_eq!(
            cursor_centered_position((110, 60), (360, 440), Some(area)),
            (100, 50)
        );
        assert_eq!(
            cursor_centered_position((1290, 840), (360, 440), Some(area)),
            (940, 410)
        );
        assert_eq!(
            cursor_centered_position((700, 450), (1500, 900), Some(area)),
            (100, 50)
        );
    }
}
