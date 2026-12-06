use serde::Serialize;
use std::{
    fs::File,
    io::Write,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

use crate::LOGS_DIRECTORY_NAME;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticReportExport {
    destination_path: String,
    log_file_count: usize,
}

pub fn collect_system_environment(app: &tauri::AppHandle) -> serde_json::Value {
    let monitors = app
        .available_monitors()
        .map(|monitors| {
            monitors
                .iter()
                .map(|monitor| {
                    serde_json::json!({
                        "name": monitor.name(),
                        "position": [monitor.position().x, monitor.position().y],
                        "size": [monitor.size().width, monitor.size().height],
                        "scaleFactor": monitor.scale_factor(),
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let primary_monitor = app.primary_monitor().ok().flatten().map(|monitor| {
        serde_json::json!({
            "name": monitor.name(),
            "position": [monitor.position().x, monitor.position().y],
            "size": [monitor.size().width, monitor.size().height],
            "scaleFactor": monitor.scale_factor(),
        })
    });
    serde_json::json!({
        "osVersion": tauri_plugin_os::version().to_string(),
        "webview2Version": tauri::webview_version().unwrap_or_else(|_| String::from("unknown")),
        "monitors": monitors,
        "primaryMonitor": primary_monitor,
    })
}

fn current_unix_timestamp_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or_default()
}

fn list_diagnostic_log_files(logs_dir: &Path) -> Result<Vec<PathBuf>, String> {
    if !logs_dir.exists() {
        return Ok(Vec::new());
    }
    let mut log_files = Vec::new();
    let entries = std::fs::read_dir(logs_dir)
        .map_err(|error| format!("Could not read diagnostic files: {error}"))?;
    for entry in entries {
        let entry = entry.map_err(|error| format!("Could not read diagnostic file: {error}"))?;
        let file_type = entry
            .file_type()
            .map_err(|error| format!("Could not inspect diagnostic file: {error}"))?;
        if file_type.is_file() {
            log_files.push(entry.path());
        }
    }
    log_files.sort_by(|a, b| a.file_name().cmp(&b.file_name()));
    Ok(log_files)
}

fn zip_file_name(path: &Path) -> Option<String> {
    path.file_name()
        .map(|file_name| format!("logs/{}", file_name.to_string_lossy()))
}

fn add_bytes_to_diagnostic_zip(
    zip: &mut ZipWriter<File>,
    entry_name: &str,
    bytes: &[u8],
    options: SimpleFileOptions,
) -> Result<(), String> {
    zip.start_file(entry_name, options)
        .map_err(|error| format!("Could not write diagnostic report entry: {error}"))?;
    zip.write_all(bytes)
        .map_err(|error| format!("Could not write diagnostic report entry: {error}"))
}

fn add_file_to_diagnostic_zip(
    zip: &mut ZipWriter<File>,
    source_path: &Path,
    entry_name: &str,
    options: SimpleFileOptions,
) -> Result<(), String> {
    zip.start_file(entry_name, options)
        .map_err(|error| format!("Could not write diagnostic report entry: {error}"))?;
    let mut source = File::open(source_path)
        .map_err(|error| format!("Could not read diagnostic file: {error}"))?;
    std::io::copy(&mut source, zip)
        .map_err(|error| format!("Could not write diagnostic file: {error}"))?;
    Ok(())
}

fn export_diagnostic_report_to_path(
    app: &tauri::AppHandle,
    destination_path: &Path,
) -> Result<DiagnosticReportExport, String> {
    if destination_path.as_os_str().is_empty() {
        return Err(String::from("Choose where to save the report."));
    }
    if let Some(parent) = destination_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("Could not prepare the report location: {error}"))?;
    }
    let logs_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate diagnostic files: {error}"))?
        .join(LOGS_DIRECTORY_NAME);
    let log_files = list_diagnostic_log_files(&logs_dir)?;
    let destination = File::create(destination_path)
        .map_err(|error| format!("Could not create diagnostic report: {error}"))?;
    let mut zip = ZipWriter::new(destination);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let system_environment = collect_system_environment(app);
    let metadata = serde_json::json!({
        "schemaVersion": 2,
        "appName": "Pinote",
        "appVersion": app.package_info().version.to_string(),
        "platform": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "osVersion": system_environment["osVersion"],
        "webview2Version": system_environment["webview2Version"],
        "monitors": system_environment["monitors"],
        "primaryMonitor": system_environment["primaryMonitor"],
        "generatedAtUnixSeconds": current_unix_timestamp_seconds(),
        "logFileCount": log_files.len(),
    });
    let metadata_bytes = serde_json::to_vec_pretty(&metadata)
        .map_err(|error| format!("Could not prepare diagnostic metadata: {error}"))?;
    add_bytes_to_diagnostic_zip(&mut zip, "metadata.json", &metadata_bytes, options)?;
    if log_files.is_empty() {
        add_bytes_to_diagnostic_zip(
            &mut zip,
            "logs/README.txt",
            b"No log files were found.\n",
            options,
        )?;
    } else {
        for log_file in &log_files {
            if let Some(entry_name) = zip_file_name(log_file) {
                add_file_to_diagnostic_zip(&mut zip, log_file, &entry_name, options)?;
            }
        }
    }
    zip.finish()
        .map_err(|error| format!("Could not finish diagnostic report: {error}"))?;
    Ok(DiagnosticReportExport {
        destination_path: destination_path.to_string_lossy().into_owned(),
        log_file_count: log_files.len(),
    })
}

#[tauri::command]
pub async fn export_diagnostic_report(
    app: tauri::AppHandle,
    destination_path: String,
) -> Result<DiagnosticReportExport, String> {
    export_diagnostic_report_to_path(&app, Path::new(destination_path.trim()))
}
