use log::{error, info};
use std::{
    mem::size_of,
    path::{Component, Path, PathBuf, Prefix},
};
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow, WebviewWindowBuilder};
use windows_sys::Win32::{
    Foundation::INVALID_HANDLE_VALUE,
    System::Console::{ATTACH_PARENT_PROCESS, AttachConsole, GetStdHandle, STD_OUTPUT_HANDLE},
    UI::Input::KeyboardAndMouse::{
        INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, SendInput, VK_LWIN, VK_Z,
    },
};
use winreg::{
    RegKey,
    enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE},
};

use super::{
    ContextMenuPlacement, CoordinateRect, physical_apply_window_shake_offset,
    physical_monitor_area, physical_monitor_work_area, physical_resolve_context_menu_placement,
    physical_resolve_cursor_window_bounds, physical_set_context_menu_position,
    physical_set_window_coordinate_position, physical_window_coordinate_position,
    physical_window_coordinate_rect,
};
use crate::{
    locale,
    window_state::{MonitorArea, WindowBounds},
};

const OPEN_WITH_PINOTE_MENU_KEY: &str = "OpenWithPinote";
const OPEN_WITH_PINOTE_EXTENSIONS: [&str; 2] = [".md", ".markdown"];
const PINOTE_MARKDOWN_PROG_ID: &str = "Pinote.Markdown";

pub fn runtime_platform_name() -> &'static str {
    "windows"
}

pub fn configure_builder(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
}

pub fn setup_app(app: &mut tauri::App) -> tauri::Result<()> {
    if let Err(err) = sync_locale(app.handle()) {
        error!("sync_windows_shell_locale_failed error={err}");
    }
    Ok(())
}

pub fn sync_locale(app: &tauri::AppHandle) -> Result<(), String> {
    if is_open_with_pinote_enabled() {
        set_open_with_pinote_enabled_windows(app, true)?;
    }
    if is_default_markdown_open_enabled() {
        set_default_markdown_open_enabled_windows(app, true)?;
    }
    Ok(())
}

pub fn handle_run_event(_app: &tauri::AppHandle, _event: &tauri::RunEvent) {}

pub fn on_settings_window_shown(_app: &tauri::AppHandle) {}

pub fn on_settings_window_hidden(_app: &tauri::AppHandle) {}

pub fn focus_existing_settings_window(window: &WebviewWindow) {
    let was_always_on_top = window.is_always_on_top().unwrap_or(false);
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }
    let _ = window.show();
    let _ = window.set_focus();
    if !was_always_on_top {
        let _ = window.set_always_on_top(true);
        let _ = window.set_always_on_top(false);
    }
}

pub fn attach_parent_console() {
    unsafe {
        let handle = GetStdHandle(STD_OUTPUT_HANDLE);
        if handle.is_null() || handle == INVALID_HANDLE_VALUE {
            AttachConsole(ATTACH_PARENT_PROCESS);
        }
    }
}

pub fn normalize_cli_note_path(path: PathBuf) -> PathBuf {
    let mut components = path.components();
    let Some(Component::Prefix(prefix_component)) = components.next() else {
        return path;
    };
    match prefix_component.kind() {
        Prefix::VerbatimDisk(letter) => {
            let mut normalized = PathBuf::from(format!("{}:\\", char::from(letter)));
            for component in components {
                if matches!(component, Component::RootDir) {
                    continue;
                }
                normalized.push(component.as_os_str());
            }
            normalized
        }
        Prefix::VerbatimUNC(server, share) => {
            let mut normalized = PathBuf::from(r"\\");
            normalized.push(server);
            normalized.push(share);
            for component in components {
                if matches!(component, Component::RootDir) {
                    continue;
                }
                normalized.push(component.as_os_str());
            }
            normalized
        }
        _ => path,
    }
}

pub fn normalize_path_key(path: &Path) -> PathBuf {
    PathBuf::from(
        normalize_cli_note_path(path.to_path_buf())
            .to_string_lossy()
            .to_lowercase()
            .replace('/', "\\"),
    )
}

fn open_with_pinote_shell_key_path(extension: &str) -> String {
    format!(
        r"Software\Classes\SystemFileAssociations\{extension}\shell\{OPEN_WITH_PINOTE_MENU_KEY}"
    )
}

fn open_with_pinote_command(executable_path: &Path) -> String {
    let executable = executable_path.to_string_lossy().replace('"', "\\\"");
    format!("\"{executable}\" \"%1\"")
}

fn open_with_pinote_icon(executable_path: &Path) -> String {
    let executable = executable_path.to_string_lossy().replace('"', "\\\"");
    format!("\"{executable}\",0")
}

pub fn is_open_with_pinote_enabled() -> bool {
    let classes = RegKey::predef(HKEY_CURRENT_USER);
    OPEN_WITH_PINOTE_EXTENSIONS.iter().all(|extension| {
        let path = open_with_pinote_shell_key_path(extension);
        classes.open_subkey(path).is_ok()
    })
}

fn set_open_with_pinote_enabled_windows(
    app: &tauri::AppHandle,
    enabled: bool,
) -> Result<(), String> {
    let classes = RegKey::predef(HKEY_CURRENT_USER);
    if !enabled {
        for extension in OPEN_WITH_PINOTE_EXTENSIONS {
            let path = open_with_pinote_shell_key_path(extension);
            let _ = classes.delete_subkey_all(&path);
        }
        info!("open_with_pinote_disabled");
        return Ok(());
    }
    let executable_path = std::env::current_exe()
        .map_err(|error| format!("Failed to resolve executable path: {error}"))?;
    let command = open_with_pinote_command(&executable_path);
    let icon = open_with_pinote_icon(&executable_path);
    let label = locale::current_text(app).open_with_pinote;
    for extension in OPEN_WITH_PINOTE_EXTENSIONS {
        let path = open_with_pinote_shell_key_path(extension);
        let (menu_key, _) = classes
            .create_subkey(&path)
            .map_err(|error| format!("Failed to create registry key `{path}`: {error}"))?;
        menu_key
            .set_value("", &label)
            .map_err(|error| format!("Failed to write label for `{path}`: {error}"))?;
        menu_key
            .set_value("Icon", &icon)
            .map_err(|error| format!("Failed to write icon for `{path}`: {error}"))?;
        let (command_key, _) = menu_key
            .create_subkey("command")
            .map_err(|error| format!("Failed to create command key for `{path}`: {error}"))?;
        command_key
            .set_value("", &command)
            .map_err(|error| format!("Failed to write command value for `{path}`: {error}"))?;
    }
    info!("open_with_pinote_enabled");
    Ok(())
}

pub fn set_open_with_pinote_enabled(app: &tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    set_open_with_pinote_enabled_windows(app, enabled)?;
    Ok(is_open_with_pinote_enabled())
}

fn markdown_default_extension_key_path(extension: &str) -> String {
    format!(r"Software\Classes\{extension}")
}

fn markdown_default_prog_id_key_path() -> String {
    format!(r"Software\Classes\{PINOTE_MARKDOWN_PROG_ID}")
}

pub fn is_default_markdown_open_enabled() -> bool {
    let classes = RegKey::predef(HKEY_CURRENT_USER);
    let prog_id_path = markdown_default_prog_id_key_path();
    if classes.open_subkey(prog_id_path).is_err() {
        return false;
    }
    OPEN_WITH_PINOTE_EXTENSIONS.iter().all(|extension| {
        let key_path = markdown_default_extension_key_path(extension);
        let Ok(extension_key) = classes.open_subkey(key_path) else {
            return false;
        };
        let prog_id = extension_key.get_value::<String, _>("").unwrap_or_default();
        prog_id.eq_ignore_ascii_case(PINOTE_MARKDOWN_PROG_ID)
    })
}

fn set_default_markdown_open_enabled_windows(
    app: &tauri::AppHandle,
    enabled: bool,
) -> Result<(), String> {
    let classes = RegKey::predef(HKEY_CURRENT_USER);
    let prog_id_path = markdown_default_prog_id_key_path();
    if !enabled {
        for extension in OPEN_WITH_PINOTE_EXTENSIONS {
            let extension_path = markdown_default_extension_key_path(extension);
            if let Ok(extension_key) =
                classes.open_subkey_with_flags(&extension_path, KEY_READ | KEY_WRITE)
            {
                let current_prog_id = extension_key.get_value::<String, _>("").unwrap_or_default();
                if current_prog_id.eq_ignore_ascii_case(PINOTE_MARKDOWN_PROG_ID) {
                    let _ = extension_key.delete_value("");
                }
                if let Ok(open_with_key) =
                    extension_key.open_subkey_with_flags("OpenWithProgids", KEY_READ | KEY_WRITE)
                {
                    let _ = open_with_key.delete_value(PINOTE_MARKDOWN_PROG_ID);
                }
            }
        }
        let _ = classes.delete_subkey_all(&prog_id_path);
        info!("default_markdown_open_disabled");
        return Ok(());
    }

    let executable_path = std::env::current_exe()
        .map_err(|error| format!("Failed to resolve executable path: {error}"))?;
    let command = open_with_pinote_command(&executable_path);
    let icon = open_with_pinote_icon(&executable_path);
    let file_type = locale::current_text(app).markdown_file_type;

    let (prog_id_key, _) = classes
        .create_subkey(&prog_id_path)
        .map_err(|error| format!("Failed to create registry key `{prog_id_path}`: {error}"))?;
    prog_id_key
        .set_value("", &file_type)
        .map_err(|error| format!("Failed to write registry value for `{prog_id_path}`: {error}"))?;
    let (icon_key, _) = prog_id_key
        .create_subkey("DefaultIcon")
        .map_err(|error| format!("Failed to create icon key for `{prog_id_path}`: {error}"))?;
    icon_key
        .set_value("", &icon)
        .map_err(|error| format!("Failed to write icon value for `{prog_id_path}`: {error}"))?;
    let (command_key, _) = prog_id_key
        .create_subkey(r"shell\open\command")
        .map_err(|error| format!("Failed to create command key for `{prog_id_path}`: {error}"))?;
    command_key
        .set_value("", &command)
        .map_err(|error| format!("Failed to write command value for `{prog_id_path}`: {error}"))?;

    for extension in OPEN_WITH_PINOTE_EXTENSIONS {
        let extension_path = markdown_default_extension_key_path(extension);
        let (extension_key, _) = classes.create_subkey(&extension_path).map_err(|error| {
            format!("Failed to create registry key `{extension_path}`: {error}")
        })?;
        extension_key
            .set_value("", &PINOTE_MARKDOWN_PROG_ID)
            .map_err(|error| {
                format!("Failed to write registry value for `{extension_path}`: {error}")
            })?;
        let (open_with_key, _) =
            extension_key
                .create_subkey("OpenWithProgids")
                .map_err(|error| {
                    format!("Failed to create OpenWithProgids for `{extension_path}`: {error}")
                })?;
        open_with_key
            .set_value(PINOTE_MARKDOWN_PROG_ID, &"")
            .map_err(|error| {
                format!("Failed to write OpenWithProgids for `{extension_path}`: {error}")
            })?;
    }
    info!("default_markdown_open_enabled");
    Ok(())
}

pub fn set_default_markdown_open_enabled(
    app: &tauri::AppHandle,
    enabled: bool,
) -> Result<bool, String> {
    set_default_markdown_open_enabled_windows(app, enabled)?;
    Ok(is_default_markdown_open_enabled())
}

pub fn show_snap_overlay() -> Result<(), String> {
    let key = |vk: u16, flags: u32| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let inputs = [
        key(VK_LWIN, 0),
        key(VK_Z, 0),
        key(VK_Z, KEYEVENTF_KEYUP),
        key(VK_LWIN, KEYEVENTF_KEYUP),
    ];
    let sent = unsafe {
        SendInput(
            inputs.len() as u32,
            inputs.as_ptr(),
            size_of::<INPUT>() as i32,
        )
    };
    if sent != inputs.len() as u32 {
        return Err("failed to open Windows snap layouts".to_string());
    }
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
