use log::warn;
use serde::{Deserialize, Serialize};
use std::{str::FromStr, sync::Mutex};
use tauri::Manager;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::{
    open_new_note_window,
    window::{restore_hidden_window, show_all_hidden_windows, toggle_visible_note_windows},
};

const DEFAULT_NEW_NOTE_SHORTCUT: &str = "Alt+C";
const DEFAULT_RESTORE_WINDOW_SHORTCUT: &str = "Alt+S";
const DEFAULT_SHOW_ALL_HIDDEN_WINDOWS_SHORTCUT: &str = "Alt+Shift+H";
const DEFAULT_TOGGLE_VISIBLE_WINDOWS_SHORTCUT: &str = "Alt+D";

static PAUSE_COUNT: Mutex<usize> = Mutex::new(0);

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalShortcutConfig {
    pub new_note: String,
    pub restore_window: String,
    pub show_all_hidden_windows: String,
    pub toggle_visible_windows: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalShortcutRegistrationSnapshot {
    pub new_note: bool,
    pub restore_window: bool,
    pub show_all_hidden_windows: bool,
    pub toggle_visible_windows: bool,
    pub errors: Vec<String>,
}

struct LoadedShortcuts {
    new_note: String,
    restore_window: String,
    show_all_hidden_windows: String,
    toggle_visible_windows: String,
}

pub fn setup_shortcuts(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let shortcuts = load_shortcuts(app);
    let snapshot = register_shortcuts(
        app,
        &shortcuts.new_note,
        &shortcuts.restore_window,
        &shortcuts.show_all_hidden_windows,
        &shortcuts.toggle_visible_windows,
    );
    for message in snapshot.errors {
        warn!("global_shortcut_register_failed error={message}");
    }
    Ok(())
}

pub fn apply_global_shortcuts(
    app: &tauri::AppHandle,
    shortcuts: &GlobalShortcutConfig,
) -> GlobalShortcutRegistrationSnapshot {
    let pause_count = PAUSE_COUNT.lock().expect("Shortcut pause lock poisoned");
    if *pause_count > 0 {
        return GlobalShortcutRegistrationSnapshot {
            new_note: false,
            restore_window: false,
            show_all_hidden_windows: false,
            toggle_visible_windows: false,
            errors: Vec::new(),
        };
    }
    register_shortcuts(
        app,
        &shortcuts.new_note,
        &shortcuts.restore_window,
        &shortcuts.show_all_hidden_windows,
        &shortcuts.toggle_visible_windows,
    )
}

#[tauri::command]
pub fn pause_global_shortcuts(app: tauri::AppHandle) -> Result<(), String> {
    let mut pause_count = PAUSE_COUNT.lock().expect("Shortcut pause lock poisoned");
    let first_pause = *pause_count == 0;
    *pause_count += 1;
    if !first_pause {
        return Ok(());
    }
    app.global_shortcut()
        .unregister_all()
        .map_err(|error| format!("failed to clear global shortcuts: {error}"))
}

#[tauri::command]
pub fn resume_global_shortcuts(app: tauri::AppHandle) -> GlobalShortcutRegistrationSnapshot {
    let mut pause_count = PAUSE_COUNT.lock().expect("Shortcut pause lock poisoned");
    *pause_count = pause_count.saturating_sub(1);
    if *pause_count > 0 {
        return GlobalShortcutRegistrationSnapshot {
            new_note: false,
            restore_window: false,
            show_all_hidden_windows: false,
            toggle_visible_windows: false,
            errors: Vec::new(),
        };
    }
    let shortcuts = load_shortcuts(&app);
    register_shortcuts(
        &app,
        &shortcuts.new_note,
        &shortcuts.restore_window,
        &shortcuts.show_all_hidden_windows,
        &shortcuts.toggle_visible_windows,
    )
}

fn split_shortcut_tokens(shortcut: &str) -> Vec<&str> {
    let trimmed = shortcut.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    if trimmed == "+" {
        return vec!["+"];
    }
    let raw_parts: Vec<&str> = trimmed.split('+').map(str::trim).collect();
    let ends_with_plus_key = raw_parts.len() >= 3
        && raw_parts[raw_parts.len() - 1].is_empty()
        && raw_parts[raw_parts.len() - 2].is_empty();
    let mut tokens: Vec<&str> = raw_parts
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect();
    if ends_with_plus_key && !tokens.is_empty() {
        tokens.push("+");
    }
    tokens
}

fn map_shortcut_token_for_global_hotkey(token: &str) -> &str {
    match token.to_ascii_lowercase().as_str() {
        "meta" | "cmd" | "command" | "super" | "win" => "Super",
        "+" => "NumpadAdd",
        "-" => "Minus",
        "=" => "Equal",
        "[" => "BracketLeft",
        "]" => "BracketRight",
        "\\" => "Backslash",
        ";" => "Semicolon",
        "'" => "Quote",
        "`" => "Backquote",
        "," => "Comma",
        "." => "Period",
        "/" => "Slash",
        _ => token,
    }
}

fn parse_global_shortcut(text: &str) -> Result<Shortcut, String> {
    let tokens = split_shortcut_tokens(text);
    if tokens.is_empty() {
        return Err(String::from("empty shortcut"));
    }
    let normalized = tokens
        .into_iter()
        .map(map_shortcut_token_for_global_hotkey)
        .collect::<Vec<_>>()
        .join("+");
    Shortcut::from_str(&normalized).map_err(|error| error.to_string())
}

fn register_shortcuts(
    app: &tauri::AppHandle,
    new_note_shortcut_text: &str,
    restore_window_shortcut_text: &str,
    show_all_hidden_windows_shortcut_text: &str,
    toggle_visible_windows_shortcut_text: &str,
) -> GlobalShortcutRegistrationSnapshot {
    let mut snapshot = GlobalShortcutRegistrationSnapshot {
        new_note: false,
        restore_window: false,
        show_all_hidden_windows: false,
        toggle_visible_windows: false,
        errors: Vec::new(),
    };

    let manager = app.global_shortcut();
    if let Err(error) = manager.unregister_all() {
        snapshot
            .errors
            .push(format!("failed to clear global shortcuts: {error}"));
    }

    match parse_global_shortcut(restore_window_shortcut_text) {
        Ok(shortcut) => {
            if let Err(error) = manager.on_shortcut(shortcut, |app, _shortcut, event| {
                if event.state != ShortcutState::Pressed {
                    return;
                }
                restore_hidden_window(app);
            }) {
                snapshot.errors.push(format!(
                    "failed to register global shortcut `{restore_window_shortcut_text}`: {error}"
                ));
            } else {
                snapshot.restore_window = true;
            }
        }
        Err(error) => {
            snapshot.errors.push(format!(
                "invalid shortcut `{restore_window_shortcut_text}`: {error}"
            ));
        }
    }

    match parse_global_shortcut(new_note_shortcut_text) {
        Ok(shortcut) => {
            if let Err(error) = manager.on_shortcut(shortcut, |app, _shortcut, event| {
                if event.state != ShortcutState::Pressed {
                    return;
                }
                open_new_note_window(app);
            }) {
                snapshot.errors.push(format!(
                    "failed to register global shortcut `{new_note_shortcut_text}`: {error}"
                ));
            } else {
                snapshot.new_note = true;
            }
        }
        Err(error) => {
            snapshot.errors.push(format!(
                "invalid shortcut `{new_note_shortcut_text}`: {error}"
            ));
        }
    }

    match parse_global_shortcut(show_all_hidden_windows_shortcut_text) {
        Ok(shortcut) => {
            if let Err(error) = manager.on_shortcut(shortcut, |app, _shortcut, event| {
                if event.state != ShortcutState::Pressed {
                    return;
                }
                show_all_hidden_windows(app);
            }) {
                snapshot.errors.push(format!(
                    "failed to register global shortcut `{show_all_hidden_windows_shortcut_text}`: {error}"
                ));
            } else {
                snapshot.show_all_hidden_windows = true;
            }
        }
        Err(error) => {
            snapshot.errors.push(format!(
                "invalid shortcut `{show_all_hidden_windows_shortcut_text}`: {error}"
            ));
        }
    }

    match parse_global_shortcut(toggle_visible_windows_shortcut_text) {
        Ok(shortcut) => {
            if let Err(error) = manager.on_shortcut(shortcut, |app, _shortcut, event| {
                if event.state != ShortcutState::Pressed {
                    return;
                }
                toggle_visible_note_windows(app);
            }) {
                snapshot.errors.push(format!(
                    "failed to register global shortcut `{toggle_visible_windows_shortcut_text}`: {error}"
                ));
            } else {
                snapshot.toggle_visible_windows = true;
            }
        }
        Err(error) => {
            snapshot.errors.push(format!(
                "invalid shortcut `{toggle_visible_windows_shortcut_text}`: {error}"
            ));
        }
    }

    snapshot
}

fn load_shortcuts(app: &tauri::AppHandle) -> LoadedShortcuts {
    let store = app.state::<crate::settings::SettingsStore>();
    let new_note = store
        .shortcut_str("newNote")
        .unwrap_or_else(|| DEFAULT_NEW_NOTE_SHORTCUT.to_string());
    let restore_window = store
        .shortcut_str("restoreWindow")
        .or_else(|| store.shortcut_str("toggleWindow"))
        .unwrap_or_else(|| DEFAULT_RESTORE_WINDOW_SHORTCUT.to_string());
    let show_all_hidden_windows = store
        .shortcut_str("showAllHiddenWindows")
        .unwrap_or_else(|| DEFAULT_SHOW_ALL_HIDDEN_WINDOWS_SHORTCUT.to_string());
    let toggle_visible_windows = store
        .shortcut_str("toggleVisibleWindows")
        .unwrap_or_else(|| DEFAULT_TOGGLE_VISIBLE_WINDOWS_SHORTCUT.to_string());
    LoadedShortcuts {
        new_note,
        restore_window,
        show_all_hidden_windows,
        toggle_visible_windows,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_meta_plus_space_and_punctuation_global_shortcuts() {
        for shortcut in [
            "Meta+Shift+N",
            "Ctrl++",
            "Alt+Space",
            "Ctrl+-",
            "Ctrl+/",
            "Alt+Shift+A",
        ] {
            assert!(
                parse_global_shortcut(shortcut).is_ok(),
                "expected `{shortcut}` to parse as a global shortcut"
            );
        }
        assert!(parse_global_shortcut("").is_err());
        assert!(parse_global_shortcut("Ctrl+").is_err());
    }
}
