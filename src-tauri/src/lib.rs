mod cli;
mod context_menu;
mod data_export;
mod diagnostics;
mod document;
mod fonts;
mod legacy_markdown;
mod lifecycle;
mod locale;
mod note_history;
mod platform;
mod settings;
mod shortcut;
mod storage;
mod tray;
mod update_scheduler;
mod window;
mod window_state;

use log::{Level, LevelFilter, error, info};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};
use uuid::Uuid;

const NOTE_WINDOW_WIDTH: f64 = 400.0;
const NOTE_WINDOW_HEIGHT: f64 = 500.0;
const NEW_NOTE_WINDOW_WIDTH: f64 = 360.0;
const NEW_NOTE_WINDOW_HEIGHT: f64 = 440.0;
const NOTE_WINDOW_MIN_WIDTH: f64 = 1.0;
const NOTE_WINDOW_MIN_HEIGHT: f64 = 1.0;
const DEFAULT_NOTE_DIRECTORY_NAME: &str = "notes";
const DEFAULT_HIDE_NOTE_WINDOWS_FROM_TASKBAR: bool = true;
pub(crate) const LOGS_DIRECTORY_NAME: &str = "logs";
const LOG_FILE_NAME: &str = "pinote";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CliOpenNoteRequest {
    note_path: String,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct OpenNoteWindowOptions {
    window_id: Option<String>,
    note_path: Option<String>,
    visibility: Option<window_state::WindowVisibility>,
    focus: Option<bool>,
    always_on_top: Option<bool>,
    read_only: Option<bool>,
    opacity: Option<f64>,
    scroll_top: Option<f64>,
    bounds: Option<window_state::WindowBounds>,
    width: Option<f64>,
    height: Option<f64>,
    skip_taskbar: Option<bool>,
    center_on_create: Option<bool>,
    source_window_id: Option<String>,
    source_opacity: Option<f64>,
}

fn is_markdown_file_path(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extension.eq_ignore_ascii_case("md") || extension.eq_ignore_ascii_case("markdown")
        })
}

fn resolve_cli_note_path(raw_path: &str, cwd: Option<&Path>) -> Option<String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.starts_with('-') {
        return None;
    }
    let path = PathBuf::from(trimmed);
    if !is_markdown_file_path(&path) {
        return None;
    }
    let resolved = if path.is_absolute() {
        path
    } else if let Some(base) = cwd {
        base.join(path)
    } else {
        path
    };
    let normalized = match resolved.canonicalize() {
        Ok(path) => path,
        Err(_) => resolved,
    };
    let normalized = platform::normalize_cli_note_path(normalized);
    Some(normalized.to_string_lossy().into_owned())
}

fn parse_cli_open_note_requests(argv: &[String], cwd: Option<&str>) -> Vec<CliOpenNoteRequest> {
    let cwd_path = cwd.and_then(|value| {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(PathBuf::from(trimmed))
        }
    });
    let mut seen = HashSet::new();
    let mut requests = Vec::new();
    for arg in argv {
        let Some(note_path) = resolve_cli_note_path(arg, cwd_path.as_deref()) else {
            continue;
        };
        let dedupe_key = document::path_key(Path::new(&note_path));
        if !seen.insert(dedupe_key) {
            continue;
        }
        requests.push(CliOpenNoteRequest { note_path });
    }
    requests
}

fn extract_note_id_from_path(note_path: &str) -> String {
    Path::new(note_path)
        .file_stem()
        .and_then(|value| value.to_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| Uuid::new_v4().to_string())
}

fn encode_query_component(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        let is_unreserved =
            byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~');
        if is_unreserved {
            encoded.push(char::from(byte));
            continue;
        }
        encoded.push('%');
        encoded.push_str(&format!("{byte:02X}"));
    }
    encoded
}

fn build_note_window_url(
    window_id: &str,
    note_id: Option<&str>,
    note_path: &str,
    note_opacity: Option<f64>,
    read_only: bool,
    scroll_top: f64,
) -> String {
    let encoded_window_id = encode_query_component(window_id);
    let encoded_note_path = encode_query_component(note_path);
    let mut url =
        format!("index.html?view=note&windowId={encoded_window_id}&notePath={encoded_note_path}");
    if let Some(note_id) = note_id.map(str::trim).filter(|value| !value.is_empty()) {
        let encoded_note_id = encode_query_component(note_id);
        url.push_str("&noteId=");
        url.push_str(&encoded_note_id);
    }
    if let Some(opacity) = note_opacity
        && opacity.is_finite()
    {
        let opacity_value = opacity.clamp(0.0, 1.0);
        let encoded_note_opacity = encode_query_component(&opacity_value.to_string());
        url.push_str("&noteOpacity=");
        url.push_str(&encoded_note_opacity);
    }
    url.push_str(&format!(
        "&noteReadOnly={read_only}&noteScrollTop={scroll_top}"
    ));
    url
}

fn clamp_note_opacity(value: Option<f64>) -> f64 {
    value.unwrap_or(1.0).clamp(0.0, 1.0)
}

fn clamp_note_scroll_top(value: Option<f64>) -> f64 {
    value.unwrap_or(0.0).max(0.0)
}

fn migrate_window_state_sizes(app: &tauri::AppHandle) -> Result<(), String> {
    let (monitors, primary) = window::monitor_areas(app)?;
    if app
        .state::<document::DocumentService>()
        .cache
        .migrate_physical_sizes(&monitors, primary.as_ref())?
    {
        info!("window_state_migrated monitors={}", monitors.len());
    }
    Ok(())
}

fn capture_note_window_state(
    window: &WebviewWindow,
    note_id: &str,
    note_path: &str,
    read_only: bool,
    opacity: f64,
    scroll_top: f64,
) -> Result<window_state::CachedWindowState, String> {
    let bounds = window::capture_window_bounds(window)?;
    let always_on_top = window
        .is_always_on_top()
        .map_err(|error| format!("Failed to read always-on-top state: {error}"))?;
    let visible = window
        .is_visible()
        .map_err(|error| format!("Failed to read window visibility: {error}"))?;
    Ok(window_state::CachedWindowState {
        window_id: window.label().to_string(),
        note_id: note_id.to_string(),
        note_path: note_path.to_string(),
        visibility: if visible {
            window_state::WindowVisibility::Visible
        } else {
            window_state::WindowVisibility::Hidden
        },
        always_on_top,
        read_only,
        opacity,
        scroll_top,
        bounds,
        updated_at: String::new(),
    })
}

fn level_allowed_for_filter(level: Level, minimum: LevelFilter) -> bool {
    match minimum {
        LevelFilter::Off => false,
        LevelFilter::Error => matches!(level, Level::Error),
        LevelFilter::Warn => matches!(level, Level::Error | Level::Warn),
        LevelFilter::Info => matches!(level, Level::Error | Level::Warn | Level::Info),
        LevelFilter::Debug => {
            matches!(
                level,
                Level::Error | Level::Warn | Level::Info | Level::Debug
            )
        }
        LevelFilter::Trace => true,
    }
}

fn load_hide_note_windows_from_taskbar(app: &tauri::AppHandle) -> bool {
    app.state::<settings::SettingsStore>()
        .hide_note_windows_from_taskbar(DEFAULT_HIDE_NOTE_WINDOWS_FROM_TASKBAR)
}

fn resolve_managed_notes_directory(app: &tauri::AppHandle) -> Option<PathBuf> {
    if let Some(custom) = app.state::<settings::SettingsStore>().new_note_directory() {
        return Some(PathBuf::from(custom));
    }
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join(DEFAULT_NOTE_DIRECTORY_NAME))
}

async fn restore_cached_note_windows(
    app: &tauri::AppHandle,
    skip_taskbar: bool,
) -> Result<usize, String> {
    let cached_windows = window_state::load_windows_for_startup(app)?;
    let mut restored = 0;
    for cached in cached_windows {
        let result = app
            .state::<document::DocumentService>()
            .open(
                app.clone(),
                OpenNoteWindowOptions {
                    note_path: Some(cached.note_path),
                    visibility: Some(cached.visibility),
                    always_on_top: Some(cached.always_on_top),
                    read_only: Some(cached.read_only),
                    opacity: Some(cached.opacity),
                    scroll_top: Some(cached.scroll_top),
                    bounds: Some(cached.bounds),
                    skip_taskbar: Some(skip_taskbar),
                    ..Default::default()
                },
                false,
            )
            .await;
        match result {
            Ok(_) => restored += 1,
            Err(error) => error!("restore_cached_window_failed error={error}"),
        }
    }
    Ok(restored)
}

async fn open_cli_requests(app: &tauri::AppHandle, requests: Vec<CliOpenNoteRequest>) {
    let count = requests.len();
    for (index, request) in requests.into_iter().enumerate() {
        if let Err(error) = app
            .state::<document::DocumentService>()
            .open(
                app.clone(),
                OpenNoteWindowOptions {
                    note_path: Some(request.note_path),
                    focus: Some(index + 1 == count),
                    ..Default::default()
                },
                true,
            )
            .await
        {
            error!("cli_open_failed error={error}");
        }
    }
    window::bring_note_windows_back_on_screen(app);
}

fn open_cli_note_windows(app: &tauri::AppHandle, requests: Vec<CliOpenNoteRequest>) {
    if requests.is_empty() {
        return;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        open_cli_requests(&handle, requests).await;
    });
}

#[derive(Clone, Debug, PartialEq)]
struct FocusedNoteSnapshot {
    width: Option<f64>,
    height: Option<f64>,
    always_on_top: Option<bool>,
    opacity: Option<f64>,
}

fn capture_focused_note_snapshot(
    app: &tauri::AppHandle,
    source_window_id: Option<&str>,
) -> Option<FocusedNoteSnapshot> {
    let (label, window) = source_window_id
        .map(str::trim)
        .filter(|label| label.starts_with("note-"))
        .and_then(|label| {
            app.get_webview_window(label)
                .map(|window| (label.to_string(), window))
        })
        .or_else(|| {
            app.webview_windows().into_iter().find(|(label, window)| {
                label.starts_with("note-") && window.is_focused().unwrap_or(false)
            })
        })?;
    let logical_size = window
        .scale_factor()
        .ok()
        .zip(window.inner_size().ok())
        .map(|(scale_factor, size)| size.to_logical::<f64>(scale_factor));
    let opacity = window_state::get_window_state(app, &label)
        .ok()
        .flatten()
        .map(|state| state.opacity);
    Some(FocusedNoteSnapshot {
        width: logical_size.map(|size| size.width),
        height: logical_size.map(|size| size.height),
        always_on_top: window.is_always_on_top().ok(),
        opacity,
    })
}

fn resolve_new_note_window_options(
    mut options: OpenNoteWindowOptions,
    defaults: &settings::NewNoteDefaults,
    focused: Option<&FocusedNoteSnapshot>,
    default_skip_taskbar: bool,
) -> OpenNoteWindowOptions {
    let source = if defaults.follow_focused {
        focused
    } else {
        None
    };
    let source_opacity = options
        .source_opacity
        .take()
        .filter(|value| value.is_finite())
        .map(|value| value.clamp(0.0, 1.0));
    options.source_window_id = None;

    if options.width.is_none() {
        options.width = Some(
            source
                .and_then(|snapshot| snapshot.width)
                .filter(|value| value.is_finite() && *value >= NOTE_WINDOW_MIN_WIDTH)
                .unwrap_or(defaults.width),
        );
    }
    if options.height.is_none() {
        options.height = Some(
            source
                .and_then(|snapshot| snapshot.height)
                .filter(|value| value.is_finite() && *value >= NOTE_WINDOW_MIN_HEIGHT)
                .unwrap_or(defaults.height),
        );
    }
    if options.always_on_top.is_none() {
        options.always_on_top = Some(
            source
                .and_then(|snapshot| snapshot.always_on_top)
                .unwrap_or(defaults.always_on_top),
        );
    }
    if options.opacity.is_none() {
        options.opacity = Some(
            source
                .and_then(|snapshot| source_opacity.or(snapshot.opacity))
                .map(|value| value.clamp(0.0, 1.0))
                .unwrap_or(defaults.opacity),
        );
    }
    if options.skip_taskbar.is_none() {
        options.skip_taskbar = Some(default_skip_taskbar);
    }
    if options.center_on_create.is_none() {
        options.center_on_create = Some(true);
    }
    options
}

pub(crate) fn open_new_note_window(app: &tauri::AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = create_note_window(handle, None).await {
            error!("new_note_failed error={error}");
        }
    });
}

#[tauri::command]
async fn save_note_preferences(
    app: tauri::AppHandle,
    window: WebviewWindow,
    preferences: window_state::WindowPreferences,
    options: Option<window_state::UpdateWindowStateOptions>,
) -> Result<(), document::DocumentError> {
    let label = window.label().to_string();
    let document = app
        .state::<document::DocumentService>()
        .for_window(&label)?;
    document::DocumentService::run(document, move |document| {
        document.check(&label)?;
        let path = platform::normalize_cli_note_path(document.path().to_path_buf())
            .to_string_lossy()
            .into_owned();
        let mut state = capture_note_window_state(
            &window,
            &extract_note_id_from_path(&path),
            &path,
            preferences.read_only,
            clamp_note_opacity(Some(preferences.opacity)),
            clamp_note_scroll_top(Some(preferences.scroll_top)),
        )?;
        if let Some(visibility) = preferences.visibility {
            state.visibility = visibility;
        }
        window_state::upsert_window_state(&app, state, options.unwrap_or_default())
            .map_err(Into::into)
    })
    .await
}

#[tauri::command]
async fn show_settings_window(
    app: tauri::AppHandle,
    section: Option<String>,
) -> Result<(), String> {
    window::show_settings_window(&app, section).map_err(|error| error.to_string())
}

#[tauri::command]
fn show_windows_snap_overlay() -> Result<(), String> {
    window::show_windows_snap_overlay()
}

#[tauri::command]
async fn show_all_hidden_note_windows(app: tauri::AppHandle) {
    window::show_all_hidden_windows(&app);
}

#[tauri::command]
async fn open_note_window(
    app: tauri::AppHandle,
    options: Option<OpenNoteWindowOptions>,
) -> Result<window_state::CachedWindowState, document::DocumentError> {
    app.state::<document::DocumentService>()
        .open(app.clone(), options.unwrap_or_default(), false)
        .await
}

#[tauri::command]
async fn create_note_window(
    app: tauri::AppHandle,
    options: Option<OpenNoteWindowOptions>,
) -> Result<window_state::CachedWindowState, document::DocumentError> {
    let directory = resolve_managed_notes_directory(&app).ok_or_else(|| {
        document::DocumentError::from(String::from("Could not locate the notes directory."))
    })?;
    let incoming = options.unwrap_or_default();
    let defaults = app.state::<settings::SettingsStore>().new_note_defaults();
    let focused = if defaults.follow_focused {
        capture_focused_note_snapshot(&app, incoming.source_window_id.as_deref())
    } else {
        None
    };
    let mut options = resolve_new_note_window_options(
        incoming,
        &defaults,
        focused.as_ref(),
        load_hide_note_windows_from_taskbar(&app),
    );
    if defaults.position == settings::NewNotePosition::Cursor
        && options.bounds.is_none()
        && let Some(bounds) = platform::resolve_cursor_window_bounds(
            &app,
            options.width.unwrap_or(defaults.width),
            options.height.unwrap_or(defaults.height),
        )
    {
        options.bounds = Some(bounds);
        options.center_on_create = Some(false);
    }
    options.note_path = Some(
        directory
            .join(format!("{}.md", Uuid::new_v4()))
            .to_string_lossy()
            .into_owned(),
    );
    app.state::<document::DocumentService>()
        .open(app.clone(), options, true)
        .await
}

#[tauri::command]
async fn read_note(
    app: tauri::AppHandle,
    window: WebviewWindow,
) -> Result<document::FileSnapshot, document::DocumentError> {
    let label = window.label().to_string();
    let document = app
        .state::<document::DocumentService>()
        .for_window(&label)?;
    document::DocumentService::run(document, move |document| {
        app.state::<document::DocumentService>()
            .lifecycle
            .ensure_running()?;
        document.load(&label)
    })
    .await
}

#[tauri::command]
async fn complete_note_exit(
    app: tauri::AppHandle,
    window: WebviewWindow,
    attempt: String,
    ready: bool,
) -> bool {
    let service = app.state::<document::DocumentService>();
    let accepted = service
        .lifecycle
        .acknowledge(window.label(), Some(&attempt), ready);
    if accepted
        && !ready
        && let Err(error) = window.show().and_then(|_| window.set_focus())
    {
        error!("show_unsaved_note_failed error={error}");
    }
    service.lifecycle.wait_finished(&attempt).await
}

#[tauri::command]
async fn prepare_update_exit(app: tauri::AppHandle) -> Result<(), String> {
    lifecycle::prepare_update_exit(&app).await
}

#[tauri::command]
async fn cancel_update_exit(app: tauri::AppHandle) {
    lifecycle::cancel_exit(&app);
}

#[tauri::command]
async fn read_note_file(
    app: tauri::AppHandle,
    note_path: String,
) -> Result<document::FileSnapshot, document::DocumentError> {
    let document = app
        .state::<document::DocumentService>()
        .for_path(note_path)
        .await?;
    document::DocumentService::run(document, |document| document.read()).await
}

#[tauri::command]
async fn save_note(
    app: tauri::AppHandle,
    window: WebviewWindow,
    content: String,
    version: String,
) -> Result<String, document::DocumentError> {
    let label = window.label().to_string();
    let document = app
        .state::<document::DocumentService>()
        .for_window(&label)?;
    document::DocumentService::run(document, move |document| {
        document.save(&label, &content, &version)
    })
    .await
}

#[tauri::command]
async fn end_note(
    app: tauri::AppHandle,
    window: WebviewWindow,
    kind: document::EndKind,
    save: Option<document::FileSnapshot>,
) -> Result<document::EndResult, document::DocumentError> {
    let mut result = app
        .state::<document::DocumentService>()
        .end_session(window.label().to_string(), kind, save)
        .await?;
    document::finish_window(&app, &mut result);
    Ok(result)
}

#[tauri::command]
async fn bring_note_windows_back_on_screen(app: tauri::AppHandle) -> Result<usize, String> {
    Ok(window::bring_note_windows_back_on_screen(&app))
}

#[tauri::command]
async fn get_open_with_pinote_enabled() -> Result<bool, String> {
    Ok(platform::is_open_with_pinote_enabled())
}

#[tauri::command]
async fn set_open_with_pinote_enabled(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<bool, String> {
    platform::set_open_with_pinote_enabled(&app, enabled)
}

#[tauri::command]
async fn get_default_markdown_open_enabled() -> Result<bool, String> {
    Ok(platform::is_default_markdown_open_enabled())
}

#[tauri::command]
async fn set_default_markdown_open_enabled(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<bool, String> {
    platform::set_default_markdown_open_enabled(&app, enabled)
}

#[tauri::command]
fn get_runtime_platform() -> &'static str {
    platform::runtime_platform_name()
}

#[tauri::command]
async fn set_global_shortcuts(
    app: tauri::AppHandle,
    shortcuts: shortcut::GlobalShortcutConfig,
) -> Result<shortcut::GlobalShortcutRegistrationSnapshot, String> {
    Ok(shortcut::apply_global_shortcuts(&app, &shortcuts))
}

#[tauri::command]
async fn sync_native_locale(
    app: tauri::AppHandle,
    preference: locale::LanguagePreference,
) -> Result<(), String> {
    let resolved = locale::resolve_preference(preference);
    locale::set(&app, resolved);
    tray::sync_locale(&app).map_err(|error| error.to_string())?;
    platform::sync_locale(&app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_cli = cli::parse_startup();
    let builder = platform::configure_builder(tauri::Builder::default());
    builder
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let Some(forwarded) = cli::parse_forwarded(&argv) else {
                return;
            };
            if forwarded.files.is_empty() && forwarded.action.is_none() {
                let handle = app.clone();
                if let Err(error) = app.run_on_main_thread(move || {
                    if let Err(error) = window::show_settings_window(&handle, None) {
                        error!("single_instance_show_settings_failed error={error}");
                    }
                }) {
                    error!("single_instance_show_settings_dispatch_failed error={error}");
                }
                return;
            }
            let requests = parse_cli_open_note_requests(&forwarded.files, Some(cwd.as_str()));
            open_cli_note_windows(app, requests);
            if let Some(action) = forwarded.action {
                cli::run(app, action);
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            context_menu::open_context_menu,
            context_menu::show_context_menu,
            context_menu::close_context_menu,
            context_menu::take_pending_context_menu_sync,
            fonts::list_font_families,
            shortcut::pause_global_shortcuts,
            shortcut::resume_global_shortcuts,
            settings::get_settings,
            settings::update_settings,
            note_history::list_note_history,
            note_history::delete_history_notes,
            note_history::remove_history_records,
            save_note_preferences,
            show_settings_window,
            show_windows_snap_overlay,
            show_all_hidden_note_windows,
            open_note_window,
            create_note_window,
            read_note,
            read_note_file,
            save_note,
            end_note,
            complete_note_exit,
            prepare_update_exit,
            cancel_update_exit,
            bring_note_windows_back_on_screen,
            get_runtime_platform,
            diagnostics::export_diagnostic_report,
            data_export::export_app_data,
            legacy_markdown::get_legacy_note_count,
            legacy_markdown::convert_legacy_notes,
            legacy_markdown::finish_legacy_notes,
            get_open_with_pinote_enabled,
            set_open_with_pinote_enabled,
            get_default_markdown_open_enabled,
            set_default_markdown_open_enabled,
            set_global_shortcuts,
            sync_native_locale
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let stdout_level = if cfg!(debug_assertions) {
                LevelFilter::Debug
            } else {
                LevelFilter::Warn
            };
            let file_level = LevelFilter::Debug;
            let logs_path = handle.path().app_data_dir()?.join(LOGS_DIRECTORY_NAME);
            std::fs::create_dir_all(&logs_path)?;
            let log_plugin = tauri_plugin_log::Builder::new()
                .clear_targets()
                .level(LevelFilter::Debug)
                .rotation_strategy(RotationStrategy::KeepSome(5))
                .max_file_size(2_000_000)
                .targets([
                    Target::new(TargetKind::Stdout).filter(move |metadata| {
                        level_allowed_for_filter(metadata.level(), stdout_level)
                    }),
                    Target::new(TargetKind::Folder {
                        path: logs_path,
                        file_name: Some(LOG_FILE_NAME.to_string()),
                    })
                    .filter(move |metadata| level_allowed_for_filter(metadata.level(), file_level)),
                ])
                .build();
            handle.plugin(log_plugin)?;
            handle.manage(
                settings::SettingsStore::new(handle.path().app_data_dir()?.join("settings.json"))
                    .map_err(std::io::Error::other)?,
            );
            handle.manage(document::DocumentService::new(
                handle.path().app_data_dir()?,
            ));
            if let Err(error) = migrate_window_state_sizes(&handle) {
                error!("window_state_migrate_failed error={error}");
            }
            handle.manage(legacy_markdown::LegacyNotes::default());
            if let Err(error) = legacy_markdown::prepare(&handle) {
                error!("legacy_markdown_prepare_failed error={error}");
            }
            let system_environment = diagnostics::collect_system_environment(&handle);
            info!("system_environment {}", system_environment);
            let stored_language = handle.state::<settings::SettingsStore>().language();
            let language = locale::parse_stored_preference(stored_language.as_deref());
            let native_locale = locale::resolve_preference(language);
            handle.manage(locale::NativeLocaleState::new(native_locale));
            tray::setup_tray(&handle)?;
            platform::setup_app(app)?;
            shortcut::setup_shortcuts(&handle)?;
            window::open_startup_update_window(&handle);
            update_scheduler::start(&handle);
            handle.manage(context_menu::ContextMenuTarget::default());
            if let Err(error) = context_menu::create_context_menu_window(&handle) {
                error!("context_menu_window_failed error={error}");
            }
            tauri::async_runtime::spawn(async move {
                let skip_taskbar = load_hide_note_windows_from_taskbar(&handle);
                let restored_count = match restore_cached_note_windows(&handle, skip_taskbar).await
                {
                    Ok(count) => count,
                    Err(error) => {
                        error!("startup_restore_failed error={error}");
                        0
                    }
                };
                let startup_cwd = std::env::current_dir()
                    .ok()
                    .map(|path| path.to_string_lossy().into_owned());
                let requests =
                    parse_cli_open_note_requests(&startup_cli.files, startup_cwd.as_deref());
                let action = startup_cli.action;
                if requests.is_empty() && restored_count == 0 && action != Some(cli::CliAction::New)
                {
                    open_new_note_window(&handle);
                } else {
                    open_cli_requests(&handle, requests).await;
                }
                if let Some(action) = action.filter(|action| *action != cli::CliAction::Toggle) {
                    cli::run(&handle, action);
                }
                window::bring_note_windows_back_on_screen(&handle);
                info!("app_ready");
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match &event {
            tauri::RunEvent::ExitRequested { api, code, .. } => {
                let lifecycle = &app.state::<document::DocumentService>().lifecycle;
                if lifecycle.confirmed(*code) || lifecycle.confirm_update_exit(*code) {
                    return;
                }
                api.prevent_exit();
                if let Some(code) = *code {
                    lifecycle::request_exit(app, code);
                }
            }
            _ => platform::handle_run_event(app, &event),
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn custom_defaults(follow_focused: bool) -> settings::NewNoteDefaults {
        settings::NewNoteDefaults {
            follow_focused,
            position: settings::NewNotePosition::Center,
            width: 420.0,
            height: 520.0,
            always_on_top: true,
            opacity: 0.85,
        }
    }

    #[test]
    fn resolve_new_note_options_inherits_focused_note_when_enabled() {
        let focused = FocusedNoteSnapshot {
            width: Some(500.0),
            height: Some(300.0),
            always_on_top: Some(false),
            opacity: Some(0.6),
        };
        let resolved = resolve_new_note_window_options(
            OpenNoteWindowOptions {
                source_window_id: Some("note-1".into()),
                source_opacity: Some(0.7),
                ..Default::default()
            },
            &custom_defaults(true),
            Some(&focused),
            true,
        );
        assert_eq!(resolved.width, Some(500.0));
        assert_eq!(resolved.height, Some(300.0));
        assert_eq!(resolved.always_on_top, Some(false));
        assert_eq!(resolved.opacity, Some(0.7));
        assert_eq!(resolved.skip_taskbar, Some(true));
        assert_eq!(resolved.center_on_create, Some(true));
        assert!(resolved.source_window_id.is_none());
        assert!(resolved.source_opacity.is_none());
    }

    #[test]
    fn resolve_new_note_options_falls_back_to_defaults_without_focused_note() {
        let resolved = resolve_new_note_window_options(
            OpenNoteWindowOptions::default(),
            &custom_defaults(true),
            None,
            false,
        );
        assert_eq!(resolved.width, Some(420.0));
        assert_eq!(resolved.height, Some(520.0));
        assert_eq!(resolved.always_on_top, Some(true));
        assert_eq!(resolved.opacity, Some(0.85));
        assert_eq!(resolved.skip_taskbar, Some(false));
        assert_eq!(resolved.center_on_create, Some(true));
    }

    #[test]
    fn resolve_new_note_options_ignores_focused_note_when_disabled() {
        let focused = FocusedNoteSnapshot {
            width: Some(500.0),
            height: Some(300.0),
            always_on_top: Some(false),
            opacity: Some(0.5),
        };
        let resolved = resolve_new_note_window_options(
            OpenNoteWindowOptions {
                source_window_id: Some("note-1".into()),
                source_opacity: Some(0.4),
                ..Default::default()
            },
            &custom_defaults(false),
            Some(&focused),
            true,
        );
        assert_eq!(resolved.width, Some(420.0));
        assert_eq!(resolved.height, Some(520.0));
        assert_eq!(resolved.always_on_top, Some(true));
        assert_eq!(resolved.opacity, Some(0.85));
    }
}
