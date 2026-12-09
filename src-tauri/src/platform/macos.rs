use std::{
    ffi::{CString, c_char, c_int, c_long},
    os::unix::ffi::OsStrExt,
    path::{Path, PathBuf},
};
use tauri::{
    LogicalPosition, PhysicalPosition, PhysicalSize, TitleBarStyle, WebviewWindow,
    WebviewWindowBuilder,
};

use super::{ContextMenuPlacement, CoordinateRect, macos_shortcuts};
use crate::{
    locale, open_cli_note_windows, parse_cli_open_note_requests, window,
    window_state::{MonitorArea, WindowBounds},
};

const MACOS_QUIT_MENU_ID: &str = "pinote-macos-quit";

pub fn runtime_platform_name() -> &'static str {
    "macos"
}

pub fn configure_builder(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
}

fn build_and_set_macos_menu(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, MenuItem, PredefinedMenuItem, SubmenuBuilder};

    let text = locale::current_text(app);
    let quit_item = MenuItem::with_id(
        app,
        MACOS_QUIT_MENU_ID,
        text.macos_quit_pinote,
        true,
        Some("CmdOrCtrl+Q"),
    )?;
    let app_submenu = SubmenuBuilder::new(app, "Pinote")
        .item(&PredefinedMenuItem::about(
            app,
            Some(text.macos_about_pinote),
            None,
        )?)
        .separator()
        .item(&PredefinedMenuItem::services(
            app,
            Some(text.macos_services),
        )?)
        .separator()
        .item(&PredefinedMenuItem::hide(
            app,
            Some(text.macos_hide_pinote),
        )?)
        .item(&PredefinedMenuItem::hide_others(
            app,
            Some(text.macos_hide_others),
        )?)
        .item(&PredefinedMenuItem::show_all(
            app,
            Some(text.macos_show_all),
        )?)
        .separator()
        .item(&quit_item)
        .build()?;
    let edit_submenu = SubmenuBuilder::new(app, text.macos_edit_menu)
        .item(&PredefinedMenuItem::undo(app, Some(text.macos_undo))?)
        .item(&PredefinedMenuItem::redo(app, Some(text.macos_redo))?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, Some(text.macos_cut))?)
        .item(&PredefinedMenuItem::copy(app, Some(text.macos_copy))?)
        .item(&PredefinedMenuItem::paste(app, Some(text.macos_paste))?)
        .item(&PredefinedMenuItem::select_all(
            app,
            Some(text.macos_select_all),
        )?)
        .build()?;
    let window_submenu = SubmenuBuilder::new(app, text.macos_window_menu)
        .item(&PredefinedMenuItem::minimize(
            app,
            Some(text.macos_minimize),
        )?)
        .item(&PredefinedMenuItem::close_window(
            app,
            Some(text.macos_close_window),
        )?)
        .build()?;
    let menu = MenuBuilder::new(app)
        .items(&[&app_submenu, &edit_submenu, &window_submenu])
        .build()?;
    app.set_menu(menu)?;
    Ok(())
}

pub fn setup_app(app: &mut tauri::App) -> tauri::Result<()> {
    // 必须在 tauri::App 上设置，确保 tao 启动后不会在 applicationDidFinishLaunching 中覆盖回 Regular
    app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    let handle = app.handle();
    build_and_set_macos_menu(handle)?;
    handle.on_menu_event(|app, event| {
        if event.id() == MACOS_QUIT_MENU_ID {
            app.exit(0);
        }
    });
    macos_shortcuts::install_local_shortcut_monitor(handle);
    Ok(())
}

pub fn sync_locale(app: &tauri::AppHandle) -> Result<(), String> {
    build_and_set_macos_menu(app).map_err(|error| error.to_string())
}

pub fn on_settings_window_shown(app: &tauri::AppHandle) {
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
}

pub fn on_settings_window_hidden(app: &tauri::AppHandle) {
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
}

pub fn focus_existing_settings_window(window: &WebviewWindow) {
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }
    let _ = window.show();
    let _ = window.set_focus();
}

pub fn handle_run_event(app: &tauri::AppHandle, event: &tauri::RunEvent) {
    match event {
        tauri::RunEvent::Reopen { .. } => {
            let _ = window::show_settings_window(app, None);
        }
        tauri::RunEvent::Opened { urls } => {
            let files: Vec<String> = urls
                .iter()
                .filter_map(|url| url.to_file_path().ok())
                .map(|path| path.to_string_lossy().into_owned())
                .collect();
            let requests = parse_cli_open_note_requests(&files, None);
            open_cli_note_windows(app, requests);
        }
        _ => {}
    }
}

pub fn attach_parent_console() {}

pub fn normalize_cli_note_path(path: PathBuf) -> PathBuf {
    path
}

fn is_case_insensitive_volume(path: &Path) -> bool {
    // macOS <sys/unistd.h> 中 _PC_CASE_SENSITIVE 的常量值为 11
    const PC_CASE_SENSITIVE: c_int = 11;
    unsafe extern "C" {
        fn pathconf(path: *const c_char, name: c_int) -> c_long;
    }

    let mut probe = Some(path);
    while let Some(current) = probe {
        if current.exists() {
            let Ok(c_path) = CString::new(current.as_os_str().as_bytes()) else {
                return false;
            };
            let result = unsafe { pathconf(c_path.as_ptr(), PC_CASE_SENSITIVE) };
            return result == 0;
        }
        probe = current.parent();
    }
    false
}

pub fn normalize_path_key(path: &Path) -> PathBuf {
    if is_case_insensitive_volume(path) {
        PathBuf::from(path.to_string_lossy().to_lowercase())
    } else {
        path.to_path_buf()
    }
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
    let area = monitor.work_area();
    let scale = monitor.scale_factor().max(1.0);
    CoordinateRect {
        x: (f64::from(area.position.x) / scale).round() as i64,
        y: (f64::from(area.position.y) / scale).round() as i64,
        width: (f64::from(area.size.width) / scale).round() as i64,
        height: (f64::from(area.size.height) / scale).round() as i64,
    }
}

pub fn monitor_area(monitor: &tauri::Monitor) -> MonitorArea {
    let area = monitor.work_area();
    let scale = monitor.scale_factor().max(1.0);
    MonitorArea {
        name: monitor.name().cloned().unwrap_or_default(),
        x: (f64::from(area.position.x) / scale).round() as i32,
        y: (f64::from(area.position.y) / scale).round() as i32,
        width: (f64::from(area.size.width) / scale).round().max(0.0) as u32,
        height: (f64::from(area.size.height) / scale).round().max(0.0) as u32,
        scale_factor: 1.0,
    }
}

pub fn window_coordinate_position(window: &WebviewWindow) -> Result<(i32, i32), String> {
    let position = window
        .outer_position()
        .map_err(|error| format!("Failed to read window position: {error}"))?;
    let scale = window.scale_factor().unwrap_or(1.0).max(1.0);
    let logical = position.to_logical::<f64>(scale);
    Ok((logical.x.round() as i32, logical.y.round() as i32))
}

pub fn window_coordinate_rect(
    window: &WebviewWindow,
) -> Result<(PhysicalPosition<i32>, PhysicalSize<u32>), String> {
    let raw_position = window
        .outer_position()
        .map_err(|error| format!("Failed to read window position: {error}"))?;
    let raw_size = window
        .outer_size()
        .map_err(|error| format!("Failed to read window size: {error}"))?;
    let scale = window.scale_factor().unwrap_or(1.0).max(1.0);
    let logical_pos = raw_position.to_logical::<f64>(scale);
    let logical_size = raw_size.to_logical::<f64>(scale);
    Ok((
        PhysicalPosition::new(logical_pos.x.round() as i32, logical_pos.y.round() as i32),
        PhysicalSize::new(
            logical_size.width.round().max(1.0) as u32,
            logical_size.height.round().max(1.0) as u32,
        ),
    ))
}

pub fn set_window_coordinate_position(
    window: &WebviewWindow,
    x: i32,
    y: i32,
) -> Result<(), String> {
    window
        .set_position(LogicalPosition::new(f64::from(x), f64::from(y)))
        .map_err(|error| format!("Failed to set window position: {error}"))
}

pub fn apply_window_shake_offset(
    window: &WebviewWindow,
    base_x: i32,
    base_y: i32,
    offset: i32,
    _scale: f64,
) {
    let _ = window.set_position(LogicalPosition::new(
        f64::from(base_x + offset),
        f64::from(base_y),
    ));
}

pub fn configure_note_window_builder<'a>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>,
    restored_bounds: Option<&WindowBounds>,
) -> WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    if let Some(restored) = restored_bounds {
        builder.position(f64::from(restored.x), f64::from(restored.y))
    } else {
        builder
    }
}

pub fn configure_settings_window_builder<'a>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>,
) -> WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    builder
        .decorations(true)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
}

pub fn resolve_context_menu_placement(
    app: &tauri::AppHandle,
    target: &WebviewWindow,
    menu_logical_size: (f64, f64),
    screen_x: f64,
    screen_y: f64,
) -> Result<ContextMenuPlacement, String> {
    let fail = |error: tauri::Error| format!("failed to open context menu: {error}");
    let pointer = (screen_x.round() as i64, screen_y.round() as i64);
    let monitor = match app.monitor_from_point(screen_x, screen_y).map_err(fail)? {
        Some(monitor) => Some(monitor),
        None => target.current_monitor().map_err(fail)?,
    };
    let size = (
        menu_logical_size.0.round() as i64,
        menu_logical_size.1.round() as i64,
    );
    let work_area = monitor.as_ref().map(monitor_work_area);
    Ok(ContextMenuPlacement {
        pointer,
        size,
        work_area,
    })
}

pub fn set_context_menu_position(menu: &WebviewWindow, x: i64, y: i64) -> Result<(), tauri::Error> {
    menu.set_position(LogicalPosition::new(x as f64, y as f64))
}

pub fn resolve_cursor_window_bounds(
    app: &tauri::AppHandle,
    logical_width: f64,
    logical_height: f64,
) -> Option<WindowBounds> {
    let raw = app.cursor_position().ok()?;
    let primary_scale = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|monitor| monitor.scale_factor().max(1.0))
        .unwrap_or(1.0);
    let cursor_x = raw.x / primary_scale;
    let cursor_y = raw.y / primary_scale;
    let monitor = app
        .monitor_from_point(cursor_x, cursor_y)
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten());
    let work_area = monitor.as_ref().map(monitor_work_area);
    let (x, y) = super::cursor_centered_position(
        (cursor_x.round() as i64, cursor_y.round() as i64),
        (logical_width.round() as i64, logical_height.round() as i64),
        work_area,
    );
    Some(WindowBounds {
        x,
        y,
        width: logical_width,
        height: logical_height,
        monitor: monitor.as_ref().map(monitor_area),
    })
}
