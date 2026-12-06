use crate::{document::DocumentService, locale};
use std::{collections::HashSet, time::Duration};
use tauri::{Emitter, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tokio::sync::{RwLock, watch};
use uuid::Uuid;

enum ExitState {
    Running,
    Draining {
        renderer_failed: bool,
    },
    Saving {
        attempt: String,
        pending: HashSet<String>,
        failed: bool,
    },
    UpdateReady {
        attempt: String,
    },
    Confirmed {
        attempt: String,
        code: i32,
    },
}

pub struct ApplicationLifecycle {
    pub operations: RwLock<()>,
    state: watch::Sender<ExitState>,
}

impl Default for ApplicationLifecycle {
    fn default() -> Self {
        Self {
            operations: RwLock::new(()),
            state: watch::channel(ExitState::Running).0,
        }
    }
}

impl ApplicationLifecycle {
    pub fn ensure_running(&self) -> Result<(), String> {
        if matches!(*self.state.borrow(), ExitState::Running) {
            Ok(())
        } else {
            Err(String::from("The application is closing."))
        }
    }

    fn begin(&self) -> bool {
        self.state.send_if_modified(|state| {
            if !matches!(state, ExitState::Running) {
                return false;
            }
            *state = ExitState::Draining {
                renderer_failed: false,
            };
            true
        })
    }

    pub fn confirmed(&self, code: Option<i32>) -> bool {
        matches!(*self.state.borrow(), ExitState::Confirmed { code: expected, .. } if code == Some(expected))
    }

    pub fn confirm_update_exit(&self, code: Option<i32>) -> bool {
        self.state.send_if_modified(|state| {
            let ExitState::UpdateReady { attempt } = state else {
                return false;
            };
            let attempt = std::mem::take(attempt);
            *state = ExitState::Confirmed {
                attempt,
                code: code.unwrap_or(0),
            };
            true
        })
    }

    fn mark_update_ready(&self, attempt: String) {
        self.state.send_replace(ExitState::UpdateReady { attempt });
    }

    fn saving(&self, attempt: String, labels: Vec<String>) {
        self.state.send_if_modified(|state| {
            let failed = matches!(
                state,
                ExitState::Draining {
                    renderer_failed: true
                }
            );
            *state = ExitState::Saving {
                attempt,
                pending: labels.into_iter().collect(),
                failed,
            };
            true
        });
    }

    #[cfg(target_os = "linux")]
    pub fn renderer_terminated(&self) {
        self.state.send_if_modified(|state| {
            match state {
                ExitState::Draining { renderer_failed } => *renderer_failed = true,
                ExitState::Saving { failed, .. } => *failed = true,
                _ => return false,
            }
            true
        });
    }

    pub fn acknowledge(&self, label: &str, attempt: Option<&str>, ready: bool) -> bool {
        self.state.send_if_modified(|state| {
            let ExitState::Saving {
                attempt: current,
                pending,
                failed,
            } = state
            else {
                return false;
            };
            if attempt.is_some_and(|attempt| attempt != current) || !pending.remove(label) {
                return false;
            }
            *failed |= !ready;
            true
        })
    }

    async fn wait_ready(&self, attempt: &str) -> Result<(), String> {
        let mut receiver = self.state.subscribe();
        let result = tokio::time::timeout(Duration::from_secs(15), receiver.wait_for(|state| {
            !matches!(state, ExitState::Saving { attempt: current, pending, failed } if current == attempt && !failed && !pending.is_empty())
        })).await.map_err(|_| String::from("Note save confirmation timed out."))?;
        let state = result.expect("Exit state sender disappeared");
        if matches!(&*state, ExitState::Saving { attempt: current, failed: false, .. } if current == attempt)
        {
            Ok(())
        } else {
            Err(String::from("Some notes could not be saved."))
        }
    }

    pub async fn wait_finished(&self, attempt: &str) -> bool {
        let mut receiver = self.state.subscribe();
        let state = receiver
            .wait_for(|state| {
                !matches!(
                    state,
                    ExitState::Saving { attempt: current, .. }
                        | ExitState::UpdateReady { attempt: current }
                        if current == attempt
                )
            })
            .await
            .expect("Exit state sender disappeared");
        matches!(&*state, ExitState::Confirmed { attempt: current, .. } if current == attempt)
    }

    fn cancel(&self) -> Option<String> {
        match self.state.send_replace(ExitState::Running) {
            ExitState::Saving { attempt, .. } | ExitState::UpdateReady { attempt } => Some(attempt),
            _ => None,
        }
    }
}

pub fn show_error(app: &tauri::AppHandle, message: impl Into<String>) {
    app.dialog()
        .message(message)
        .title("Pinote")
        .kind(MessageDialogKind::Error)
        .show(|_| {});
}

pub fn cancel_exit(app: &tauri::AppHandle) {
    let service = app.state::<DocumentService>();
    if let Some(attempt) = service.lifecycle.cancel() {
        for window in app.webview_windows().values() {
            if let Err(error) = window.emit_to(window.label(), "note-cancel-exit", &attempt) {
                log::error!("exit_cancel_notification_failed error={error}");
            }
        }
    }
}

pub async fn prepare_update_exit(app: &tauri::AppHandle) -> Result<(), String> {
    let service = app.state::<DocumentService>();
    if !service.lifecycle.begin() {
        return Err(String::from("Application is already preparing to exit."));
    }
    let _exclusive = service.lifecycle.operations.write().await;
    let attempt = Uuid::new_v4().to_string();
    let preparation = async {
        let labels = service
            .ready_sessions()
            .await
            .map_err(|error| error.to_string())?;
        service.lifecycle.saving(attempt.clone(), labels.clone());
        for label in labels {
            if let Some(window) = app.get_webview_window(&label) {
                window
                    .emit_to(window.label(), "note-prepare-exit", &attempt)
                    .map_err(|error| error.to_string())?;
            } else {
                service.lifecycle.acknowledge(&label, Some(&attempt), true);
            }
        }
        service.lifecycle.wait_ready(&attempt).await
    }
    .await;
    match preparation {
        Ok(()) => {
            service.lifecycle.mark_update_ready(attempt);
            Ok(())
        }
        Err(error) => {
            cancel_exit(app);
            log::error!("update_exit_cancelled error={error}");
            show_error(app, locale::current_text(app).exit_failed);
            Err(error)
        }
    }
}

pub fn request_exit(app: &tauri::AppHandle, code: i32) {
    if !app.state::<DocumentService>().lifecycle.begin() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let service = app.state::<DocumentService>();
        let _exclusive = service.lifecycle.operations.write().await;
        let attempt = Uuid::new_v4().to_string();
        let preparation = async {
            let labels = service
                .ready_sessions()
                .await
                .map_err(|error| error.to_string())?;
            service.lifecycle.saving(attempt.clone(), labels.clone());
            for label in labels {
                if let Some(window) = app.get_webview_window(&label) {
                    window
                        .emit_to(window.label(), "note-prepare-exit", &attempt)
                        .map_err(|error| error.to_string())?;
                } else {
                    service.lifecycle.acknowledge(&label, Some(&attempt), true);
                }
            }
            service.lifecycle.wait_ready(&attempt).await
        }
        .await;
        match preparation {
            Ok(()) => {
                service
                    .finish_exit()
                    .await
                    .expect("Document shutdown failed");
                service
                    .lifecycle
                    .state
                    .send_replace(ExitState::Confirmed { attempt, code });
                app.exit(code);
            }
            Err(error) => {
                if let Some(attempt) = service.lifecycle.cancel() {
                    for window in app.webview_windows().values() {
                        if let Err(error) =
                            window.emit_to(window.label(), "note-cancel-exit", &attempt)
                        {
                            log::error!("exit_cancel_notification_failed error={error}");
                        }
                    }
                }
                log::error!("exit_cancelled error={error}");
                show_error(&app, locale::current_text(&app).exit_failed);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_every_window_and_ignores_replies_from_old_attempts() {
        tauri::async_runtime::block_on(async {
            let lifecycle = ApplicationLifecycle::default();
            assert!(lifecycle.begin());
            assert!(!lifecycle.begin());
            assert!(lifecycle.ensure_running().is_err());
            lifecycle.saving("first".into(), vec!["a".into(), "b".into()]);
            assert!(lifecycle.acknowledge("a", Some("first"), true));
            assert!(
                matches!(&*lifecycle.state.borrow(), ExitState::Saving { pending, .. } if pending.contains("b"))
            );
            assert!(lifecycle.acknowledge("b", Some("first"), false));
            assert!(lifecycle.wait_ready("first").await.is_err());
            assert_eq!(lifecycle.cancel().as_deref(), Some("first"));
            assert!(!lifecycle.wait_finished("first").await);
            assert!(lifecycle.ensure_running().is_ok());
            assert!(lifecycle.begin());
            lifecycle.saving("second".into(), vec!["a".into(), "b".into()]);
            assert!(!lifecycle.acknowledge("a", Some("first"), false));
            assert!(lifecycle.acknowledge("a", Some("second"), true));
            assert!(lifecycle.acknowledge("b", None, true));
            assert!(lifecycle.wait_ready("second").await.is_ok());
            lifecycle.state.send_replace(ExitState::Confirmed {
                attempt: "second".into(),
                code: 0,
            });
            assert!(lifecycle.wait_finished("second").await);
            assert!(!lifecycle.wait_finished("first").await);
            assert!(lifecycle.confirmed(Some(0)));
        });
    }

    #[test]
    fn update_ready_allows_restart_confirmation_and_supports_cancel() {
        tauri::async_runtime::block_on(async {
            let lifecycle = ApplicationLifecycle::default();
            assert!(lifecycle.begin());
            lifecycle.saving("update-1".into(), vec!["note".into()]);
            assert!(lifecycle.acknowledge("note", Some("update-1"), true));
            assert!(lifecycle.wait_ready("update-1").await.is_ok());
            lifecycle.mark_update_ready("update-1".into());
            assert_eq!(lifecycle.cancel().as_deref(), Some("update-1"));
            assert!(!lifecycle.wait_finished("update-1").await);
            assert!(lifecycle.ensure_running().is_ok());

            assert!(lifecycle.begin());
            lifecycle.saving("update-2".into(), Vec::new());
            assert!(lifecycle.wait_ready("update-2").await.is_ok());
            lifecycle.mark_update_ready("update-2".into());
            assert!(lifecycle.confirm_update_exit(Some(42)));
            assert!(lifecycle.confirmed(Some(42)));
            assert!(lifecycle.wait_finished("update-2").await);
        });
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn renderer_loss_cancels_exit_before_or_after_save_acknowledgement() {
        tauri::async_runtime::block_on(async {
            let lifecycle = ApplicationLifecycle::default();
            assert!(lifecycle.begin());
            lifecycle.renderer_terminated();
            lifecycle.saving("before".into(), vec!["note".into()]);
            assert!(lifecycle.acknowledge("note", Some("before"), true));
            assert!(lifecycle.wait_ready("before").await.is_err());
            lifecycle.cancel();

            assert!(lifecycle.begin());
            lifecycle.saving("after".into(), vec!["note".into()]);
            assert!(lifecycle.acknowledge("note", Some("after"), true));
            lifecycle.renderer_terminated();
            assert!(lifecycle.wait_ready("after").await.is_err());
            lifecycle.cancel();

            assert!(lifecycle.begin());
            lifecycle.saving("retry".into(), Vec::new());
            assert!(lifecycle.wait_ready("retry").await.is_ok());
        });
    }
}
