use chrono::{DateTime, Duration as ChronoDuration, SecondsFormat, Utc};
use log::{error, info, warn};
use serde_json::{Map, Value};
use std::time::Duration;
use tauri::Manager;
use tauri_plugin_updater::UpdaterExt;

use crate::{document::DocumentService, settings, window};

const UPDATE_CHECK_INTERVAL_HOURS: i64 = 24;
const SCHEDULER_POLL_INTERVAL: Duration = Duration::from_secs(30 * 60);

fn should_check_for_update(
    last_checked_at: Option<&str>,
    now: DateTime<Utc>,
    interval: ChronoDuration,
) -> bool {
    let Some(raw) = last_checked_at
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return true;
    };
    let Ok(parsed) = DateTime::parse_from_rfc3339(raw) else {
        return true;
    };
    let elapsed = now.signed_duration_since(parsed.with_timezone(&Utc));
    elapsed >= interval
}

fn should_prompt_version(
    latest_version: &str,
    dismissed_version: Option<&str>,
    pending_prompt_version: Option<&str>,
) -> bool {
    if dismissed_version.is_some_and(|version| version == latest_version) {
        return false;
    }
    if pending_prompt_version.is_some_and(|version| version == latest_version) {
        return false;
    }
    true
}

async fn save_update_settings(
    app: &tauri::AppHandle,
    patch: Map<String, Value>,
) -> Result<(), String> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || settings::patch_and_emit(&app, patch))
        .await
        .map_err(|error| error.to_string())?
        .map(|_| ())
        .map_err(|error| format!("{error:?}"))
}

async fn run_periodic_update_check(app: &tauri::AppHandle) {
    if app
        .state::<DocumentService>()
        .lifecycle
        .ensure_running()
        .is_err()
    {
        return;
    }

    let store = app.state::<settings::SettingsStore>();
    let last_checked_at = store.string_value("lastUpdateCheckAt");
    let now = Utc::now();
    if !should_check_for_update(
        last_checked_at.as_deref(),
        now,
        ChronoDuration::hours(UPDATE_CHECK_INTERVAL_HOURS),
    ) {
        return;
    }

    let updater = match app.updater() {
        Ok(updater) => updater,
        Err(error) => {
            warn!("periodic_update_unavailable error={error}");
            return;
        }
    };

    let checked_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    match updater.check().await {
        Ok(Some(update)) => {
            let latest_version = update.version.clone();
            let dismissed = store.string_value("dismissedUpdateVersion");
            let pending = store.string_value("pendingUpdatePromptVersion");
            let should_prompt =
                should_prompt_version(&latest_version, dismissed.as_deref(), pending.as_deref());

            let mut patch = Map::new();
            patch.insert(String::from("lastUpdateCheckAt"), Value::String(checked_at));
            if should_prompt {
                patch.insert(
                    String::from("pendingUpdatePromptVersion"),
                    Value::String(latest_version.clone()),
                );
            }
            if let Err(error) = save_update_settings(app, patch).await {
                error!("periodic_update_settings_save_failed error={error}");
                return;
            }

            info!(
                "periodic_update_available latest={} prompted={should_prompt}",
                latest_version
            );
            if should_prompt {
                let handle = app.clone();
                if let Err(error) = app.run_on_main_thread(move || {
                    if let Err(error) =
                        window::show_settings_window(&handle, Some(String::from("about")))
                    {
                        error!("periodic_update_show_settings_failed error={error}");
                    }
                }) {
                    error!("periodic_update_dispatch_failed error={error}");
                }
            }
        }
        Ok(None) => {
            let mut patch = Map::new();
            patch.insert(String::from("lastUpdateCheckAt"), Value::String(checked_at));
            if let Err(error) = save_update_settings(app, patch).await {
                error!("periodic_update_settings_save_failed error={error}");
            }
            info!("periodic_update_not_found");
        }
        Err(error) => {
            warn!("periodic_update_check_failed error={error}");
        }
    }
}

pub fn start(app: &tauri::AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(SCHEDULER_POLL_INTERVAL);
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        // 首次启动已有 startup-update 检查，跳过立即触发的第一个 tick
        interval.tick().await;
        loop {
            interval.tick().await;
            if handle
                .state::<DocumentService>()
                .lifecycle
                .ensure_running()
                .is_err()
            {
                break;
            }
            run_periodic_update_check(&handle).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_only_when_missing_invalid_or_interval_elapsed() {
        let now = DateTime::parse_from_rfc3339("2026-12-06T12:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let interval = ChronoDuration::hours(24);

        assert!(should_check_for_update(None, now, interval));
        assert!(should_check_for_update(Some(""), now, interval));
        assert!(should_check_for_update(
            Some("not-a-timestamp"),
            now,
            interval
        ));
        assert!(should_check_for_update(
            Some("2026-12-05T12:00:00Z"),
            now,
            interval
        ));
        assert!(should_check_for_update(
            Some("2026-12-04T08:00:00Z"),
            now,
            interval
        ));
        assert!(!should_check_for_update(
            Some("2026-12-05T12:00:01Z"),
            now,
            interval
        ));
        assert!(!should_check_for_update(
            Some("2026-12-07T00:00:00Z"),
            now,
            interval
        ));
    }

    #[test]
    fn skips_prompt_for_dismissed_or_already_pending_versions() {
        assert!(should_prompt_version("0.7.5", None, None));
        assert!(should_prompt_version("0.7.5", Some("0.7.4"), Some("0.7.4")));
        assert!(!should_prompt_version("0.7.5", Some("0.7.5"), None));
        assert!(!should_prompt_version("0.7.5", None, Some("0.7.5")));
    }
}
