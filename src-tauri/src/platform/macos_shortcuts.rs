use log::error;
use serde_json::Value;
use std::ptr::NonNull;
use tauri::{Emitter, Manager};

const NOTE_WINDOW_LABEL_PREFIX: &str = "note-";
const LOCAL_SHORTCUT_EVENT: &str = "note-local-shortcut";

const LOCAL_SHORTCUT_FIELDS: [(&str, &str, &str); 6] = [
    ("hideWindow", "hide-window", "Escape"),
    ("closeWindow", "close-window", "Ctrl+Shift+W"),
    ("deleteNote", "delete-note", "Alt+Y"),
    ("toggleAlwaysOnTop", "toggle-always-on-top", "Alt+A"),
    ("toggleReadOnly", "toggle-read-only", "Alt+R"),
    ("toggleTheme", "toggle-theme", "Ctrl+Shift+D"),
];

fn normalize_token(token: &str) -> Option<String> {
    let lowered = token.trim().to_ascii_lowercase();
    if lowered.is_empty() {
        return None;
    }
    let mapped = match lowered.as_str() {
        "control" | "ctrl" => "Ctrl",
        "option" | "alt" => "Alt",
        "shift" => "Shift",
        "cmd" | "command" | "meta" | "super" | "win" => "Meta",
        "esc" | "escape" => "Escape",
        "enter" | "return" => "Enter",
        "tab" => "Tab",
        "space" | "spacebar" => "Space",
        "backspace" => "Backspace",
        "delete" => "Delete",
        "insert" => "Insert",
        "home" => "Home",
        "end" => "End",
        "pageup" => "PageUp",
        "pagedown" => "PageDown",
        "arrowup" => "ArrowUp",
        "arrowdown" => "ArrowDown",
        "arrowleft" => "ArrowLeft",
        "arrowright" => "ArrowRight",
        _ => "",
    };
    if !mapped.is_empty() {
        return Some(mapped.to_string());
    }
    if lowered.len() == 1 {
        return Some(lowered.to_ascii_uppercase());
    }
    if let Some(rest) = lowered.strip_prefix('f')
        && let Ok(num) = rest.parse::<u8>()
        && (1..=24).contains(&num)
    {
        return Some(format!("F{num}"));
    }
    Some(token.trim().to_string())
}

fn is_modifier(token: &str) -> bool {
    matches!(token, "Ctrl" | "Alt" | "Shift" | "Meta")
}

fn normalize_shortcut(shortcut: &str) -> Option<String> {
    let mut ctrl = false;
    let mut alt = false;
    let mut shift = false;
    let mut meta = false;
    let mut key: Option<String> = None;

    for raw in shortcut.split('+') {
        let token = normalize_token(raw)?;
        if is_modifier(&token) {
            match token.as_str() {
                "Ctrl" => ctrl = true,
                "Alt" => alt = true,
                "Shift" => shift = true,
                "Meta" => meta = true,
                _ => {}
            }
            continue;
        }
        if key.is_some() {
            return None;
        }
        key = Some(token);
    }

    let key = key?;
    let mut parts = Vec::with_capacity(5);
    if ctrl {
        parts.push("Ctrl");
    }
    if alt {
        parts.push("Alt");
    }
    if shift {
        parts.push("Shift");
    }
    if meta {
        parts.push("Meta");
    }
    parts.push(&key);
    Some(parts.join("+"))
}

fn macos_keycode_to_key(key_code: u16) -> Option<&'static str> {
    match key_code {
        0x00 => Some("A"),
        0x0B => Some("B"),
        0x08 => Some("C"),
        0x02 => Some("D"),
        0x0E => Some("E"),
        0x03 => Some("F"),
        0x05 => Some("G"),
        0x04 => Some("H"),
        0x22 => Some("I"),
        0x26 => Some("J"),
        0x28 => Some("K"),
        0x25 => Some("L"),
        0x2E => Some("M"),
        0x2D => Some("N"),
        0x1F => Some("O"),
        0x23 => Some("P"),
        0x0C => Some("Q"),
        0x0F => Some("R"),
        0x01 => Some("S"),
        0x11 => Some("T"),
        0x20 => Some("U"),
        0x09 => Some("V"),
        0x0D => Some("W"),
        0x07 => Some("X"),
        0x10 => Some("Y"),
        0x06 => Some("Z"),
        0x1D => Some("0"),
        0x12 => Some("1"),
        0x13 => Some("2"),
        0x14 => Some("3"),
        0x15 => Some("4"),
        0x17 => Some("5"),
        0x16 => Some("6"),
        0x1A => Some("7"),
        0x1C => Some("8"),
        0x19 => Some("9"),
        0x35 => Some("Escape"),
        0x24 => Some("Enter"),
        0x30 => Some("Tab"),
        0x31 => Some("Space"),
        0x33 => Some("Backspace"),
        0x75 => Some("Delete"),
        0x7E => Some("ArrowUp"),
        0x7D => Some("ArrowDown"),
        0x7B => Some("ArrowLeft"),
        0x7C => Some("ArrowRight"),
        0x73 => Some("Home"),
        0x77 => Some("End"),
        0x74 => Some("PageUp"),
        0x79 => Some("PageDown"),
        0x7A => Some("F1"),
        0x78 => Some("F2"),
        0x63 => Some("F3"),
        0x76 => Some("F4"),
        0x60 => Some("F5"),
        0x61 => Some("F6"),
        0x62 => Some("F7"),
        0x64 => Some("F8"),
        0x65 => Some("F9"),
        0x6D => Some("F10"),
        0x67 => Some("F11"),
        0x6F => Some("F12"),
        0x1B => Some("-"),
        0x18 => Some("="),
        0x21 => Some("["),
        0x1E => Some("]"),
        0x2A => Some("\\"),
        0x29 => Some(";"),
        0x27 => Some("'"),
        0x2B => Some(","),
        0x2F => Some("."),
        0x2C => Some("/"),
        0x32 => Some("`"),
        _ => None,
    }
}

fn format_event_shortcut(
    ctrl: bool,
    alt: bool,
    shift: bool,
    meta: bool,
    key_code: u16,
) -> Option<String> {
    let key = macos_keycode_to_key(key_code)?;
    let mut parts = Vec::with_capacity(5);
    if ctrl {
        parts.push("Ctrl");
    }
    if alt {
        parts.push("Alt");
    }
    if shift {
        parts.push("Shift");
    }
    if meta {
        parts.push("Meta");
    }
    parts.push(key);
    Some(parts.join("+"))
}

fn match_local_shortcut_action(
    settings: &serde_json::Map<String, Value>,
    incoming: &str,
) -> Option<&'static str> {
    let shortcuts = settings.get("shortcuts").and_then(Value::as_object);
    for (field, action, default_value) in LOCAL_SHORTCUT_FIELDS {
        let configured = shortcuts
            .and_then(|map| map.get(field))
            .and_then(Value::as_str)
            .unwrap_or(default_value);
        if normalize_shortcut(configured).as_deref() == Some(incoming) {
            return Some(action);
        }
    }
    None
}

pub fn install_local_shortcut_monitor(app: &tauri::AppHandle) {
    use block2::RcBlock;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSEvent, NSEventMask, NSEventModifierFlags};

    let app_handle = app.clone();
    let handler = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        let event_ref = unsafe { event.as_ref() };
        let flags = event_ref.modifierFlags();
        // 只拦截包含 Option (Alt) 修饰键的本地快捷键，避免在 WKWebView 中触发特殊字符输入
        if !flags.contains(NSEventModifierFlags::Option) {
            return event.as_ptr();
        }
        let Some(mtm) = MainThreadMarker::new() else {
            return event.as_ptr();
        };
        let Some(ns_window) = event_ref.window(mtm) else {
            return event.as_ptr();
        };
        let target_ptr = objc2::rc::Retained::as_ptr(&ns_window) as *mut std::ffi::c_void;
        let target_window = app_handle.webview_windows().into_values().find(|window| {
            window.label().starts_with(NOTE_WINDOW_LABEL_PREFIX)
                && window.ns_window().ok() == Some(target_ptr)
        });
        let Some(target_window) = target_window else {
            return event.as_ptr();
        };

        let Some(incoming) = format_event_shortcut(
            flags.contains(NSEventModifierFlags::Control),
            true,
            flags.contains(NSEventModifierFlags::Shift),
            flags.contains(NSEventModifierFlags::Command),
            event_ref.keyCode(),
        ) else {
            return event.as_ptr();
        };

        let snapshot = app_handle
            .state::<crate::settings::SettingsStore>()
            .snapshot();
        let Some(action) = match_local_shortcut_action(&snapshot.settings, &incoming) else {
            return event.as_ptr();
        };
        if event_ref.isARepeat() {
            return std::ptr::null_mut();
        }

        if let Err(err) = target_window.emit_to(target_window.label(), LOCAL_SHORTCUT_EVENT, action)
        {
            error!(
                "macos_local_shortcut_emit_failed window={} action={} error={err}",
                target_window.label(),
                action
            );
            return event.as_ptr();
        }
        std::ptr::null_mut()
    });

    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::KeyDown, &handler)
    };
    if let Some(monitor) = monitor {
        // 监听器随应用整个生命周期保持存活
        std::mem::forget(monitor);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn matches_option_local_shortcuts_by_hardware_keycode() {
        let settings = json!({
            "shortcuts": {
                "toggleAlwaysOnTop": "Alt+A",
                "toggleReadOnly": "Option+R",
                "deleteNote": "Alt+Y"
            }
        })
        .as_object()
        .unwrap()
        .clone();

        let opt_a = format_event_shortcut(false, true, false, false, 0x00).unwrap();
        let opt_r = format_event_shortcut(false, true, false, false, 0x0F).unwrap();
        let opt_y = format_event_shortcut(false, true, false, false, 0x10).unwrap();
        let opt_x = format_event_shortcut(false, true, false, false, 0x07).unwrap();
        let opt_bracket = format_event_shortcut(false, true, false, false, 0x21).unwrap();
        let opt_slash = format_event_shortcut(false, true, false, false, 0x2C).unwrap();

        assert_eq!(
            match_local_shortcut_action(&settings, &opt_a),
            Some("toggle-always-on-top")
        );
        assert_eq!(
            match_local_shortcut_action(&settings, &opt_r),
            Some("toggle-read-only")
        );
        assert_eq!(
            match_local_shortcut_action(&settings, &opt_y),
            Some("delete-note")
        );
        assert_eq!(match_local_shortcut_action(&settings, &opt_x), None);
        assert_eq!(opt_bracket, "Alt+[");
        assert_eq!(opt_slash, "Alt+/");
    }
}
