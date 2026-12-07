use std::path::Path;
use std::sync::MutexGuard;
use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager, ipc::Channel};

use super::{AppMode, AppState, LauncherState};
use crate::{
    launch, profiles, saves,
    session::{self, SessionManager, SessionStatus},
    settings::{LauncherError, Settings},
};

impl AppState {
    pub(super) fn operation_guard(&self) -> Result<MutexGuard<'_, ()>, LauncherError> {
        self.operation.try_lock().map_err(|_| {
            "Another launcher operation is in progress. Try again when it ends.".into()
        })
    }

    pub fn with_idle_runtime<T, E: From<LauncherError>>(
        &self,
        runtime: &Path,
        action: impl FnOnce(&SessionManager) -> Result<T, E>,
    ) -> Result<T, E> {
        self.require_live().map_err(LauncherError::from)?;
        let _operation = self.operation_guard()?;
        self.sessions.require_idle(runtime)?;
        action(&self.sessions)
    }

    pub(super) fn check_selected(&self, settings: &Settings) -> Result<(), LauncherError> {
        if let Some(runtime) = &settings.runtime_folder {
            self.sessions.require_idle(runtime)?;
            self.require_recovered(runtime)?;
        }
        Ok(())
    }

    pub(super) fn with_settings<T>(
        &self,
        idle: bool,
        action: impl FnOnce(&mut Settings) -> Result<T, LauncherError>,
    ) -> Result<T, LauncherError> {
        self.require_live()?;
        let _operation = self.operation_guard()?;
        let mut settings = self.settings_guard()?;
        if idle {
            self.check_selected(&settings)?;
        }
        action(&mut settings)
    }

    pub fn with_idle_settings<T>(
        &self,
        action: impl FnOnce(&mut Settings) -> Result<T, LauncherError>,
    ) -> Result<T, LauncherError> {
        self.with_settings(true, action)
    }

    pub(super) fn session_status(
        &self,
        runtime: Option<&Path>,
    ) -> (SessionStatus, Option<u64>, Option<String>) {
        if self.mode == AppMode::Preview {
            return (SessionStatus::Idle, None, None);
        }
        match self.sessions.observation(runtime) {
            Ok((status, id)) => (status, id, None),
            Err(error) => (SessionStatus::Unavailable, None, Some(error.0)),
        }
    }

    pub fn play(&self) -> Result<(), LauncherError> {
        self.require_live()?;
        let _operation = self.operation_guard()?;
        self.starting.store(true, Ordering::Release);
        let result = self.launch_selected();
        self.starting.store(false, Ordering::Release);
        result
    }

    fn launch_selected(&self) -> Result<(), LauncherError> {
        let settings = self.current_launch_settings()?;
        let plan = launch::plan(&settings, crate::hardware::controller_connected())?;
        self.require_recovered(&plan.cwd)?;
        self.sessions.require_idle(&plan.cwd)?;
        let note = settings.auto_backup.then(|| {
            let backup = || {
                saves::snapshot(
                    &profiles::checked_data_dir(&settings)?,
                    &profiles::snapshot_root(&settings)?,
                    saves::SnapshotKind::Auto,
                )
            };
            match backup() {
                Ok(_) => "Backed up your saves before launch.".to_owned(),
                Err(error) => {
                    format!("Save backup before launch failed ({error}). Starting the game.")
                }
            }
        });
        self.sessions.start_with_note(&plan, note.as_deref())
    }

    pub fn stop(&self, confirmed: bool, id: u64) -> Result<(), LauncherError> {
        self.require_live()?;
        if !confirmed {
            return Err("Confirm Stop to end the game session.".into());
        }
        let _operation = self.operation_guard()?;
        if self.sessions.observation(None)?.1 != Some(id) {
            return Err("That launcher-started session is no longer active.".into());
        }
        self.sessions.stop_owned()
    }

    pub(crate) fn keep_window(&self) -> bool {
        self.starting.load(Ordering::Acquire) || self.sessions.keep_window()
    }

    pub fn session_view(&self) -> Result<SessionView, LauncherError> {
        self.require_live()?;
        let runtime = self.settings_guard()?.runtime_folder.clone();
        let recovery_error = self
            .retry_recovery(runtime.as_deref())
            .err()
            .map(|error| error.0);
        let runtime_operation = self.runtime_operation(runtime.as_deref());
        let (game_session, session_id, session_error) = self.session_status(runtime.as_deref());
        let error = recovery_error.or(session_error);
        let log = runtime.as_deref().map(session::log_tail).transpose();
        let (log, error) = match log {
            Ok(text) => (text.unwrap_or_default(), error),
            Err(log_error) => (String::new(), error.or(Some(log_error.0))),
        };
        Ok(SessionView {
            game_session,
            runtime_operation,
            session_id,
            error,
            log,
            runtime_folder: runtime,
        })
    }
}

#[derive(Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionView {
    pub runtime_operation: super::RuntimeOperation,
    pub game_session: SessionStatus,
    pub session_id: Option<u64>,
    pub error: Option<String>,
    pub log: String,
    pub runtime_folder: Option<std::path::PathBuf>,
}

#[tauri::command]
pub async fn play_game(app: AppHandle) -> Result<LauncherState, LauncherError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state.play()?;
        state.launcher_state()
    })
    .await
    .map_err(|_| "Cannot start the game session.")?
}

#[tauri::command]
pub async fn stop_game(
    app: AppHandle,
    confirmed: bool,
    id: u64,
) -> Result<LauncherState, LauncherError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state.stop(confirmed, id)?;
        state.launcher_state()
    })
    .await
    .map_err(|_| "Cannot stop the game session.")?
}

#[tauri::command]
pub fn watch_session(app: AppHandle, events: Channel<SessionView>) -> Result<(), LauncherError> {
    let state = app.state::<AppState>();
    state.require_live()?;
    let ticket = state.subscription.fetch_add(1, Ordering::AcqRel) + 1;
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let mut last = None;
        while state.subscription.load(Ordering::Acquire) == ticket {
            let Ok(view) = state.session_view() else {
                break;
            };
            if last.as_ref() != Some(&view) {
                if events.send(view.clone()).is_err() {
                    break;
                }
                last = Some(view);
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    });
    Ok(())
}
