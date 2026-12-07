use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use super::{AppMode, AppState, LauncherState, RuntimeOperation};
use crate::runtime::install::{self, InstallError, InstallProgress};
use crate::runtime::{PackageKind, VerifiedPackage};
use crate::settings::{self, LauncherError, SettingsPatch};

struct Installing<'a>(&'a AtomicBool);
impl Drop for Installing<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

impl AppState {
    pub(super) fn runtime_operation(&self, runtime: Option<&Path>) -> RuntimeOperation {
        if self.installing.load(Ordering::Acquire) {
            RuntimeOperation::Installing
        } else if self.mode == AppMode::Live
            && runtime.is_some_and(|path| install::recovery_required(path).unwrap_or(true))
        {
            RuntimeOperation::RecoveryRequired
        } else {
            RuntimeOperation::Idle
        }
    }

    pub(super) fn require_recovered(&self, runtime: &Path) -> Result<(), LauncherError> {
        if install::recovery_required(runtime)? {
            return Err("The interrupted CNF update must be recovered first.".into());
        }
        Ok(())
    }

    pub(super) fn retry_recovery(&self, runtime: Option<&Path>) -> Result<(), LauncherError> {
        let Some(runtime) = runtime else {
            return Ok(());
        };
        if !install::recovery_required(runtime)? {
            return Ok(());
        }
        let Ok(_operation) = self.operation_guard() else {
            return Ok(());
        };
        if self.settings_guard()?.runtime_folder.as_deref() != Some(runtime) {
            return Ok(());
        }
        if install::recover(runtime, &self.sessions)? == install::RecoveryState::Recovered {
            self.settings_guard()?.refresh_runtime()?;
        }
        Ok(())
    }

    pub fn install_verified(
        &self,
        runtime: &Path,
        package: &VerifiedPackage,
        progress: impl FnMut(InstallProgress),
    ) -> Result<LauncherState, InstallError> {
        self.with_idle_runtime(runtime, |sessions| {
            let previous = {
                let settings = self.settings_guard()?;
                self.check_selected(&settings)?;
                if package.kind() == PackageKind::Update
                    && settings.runtime_folder.as_deref() != Some(runtime)
                {
                    return Err("The CNF runtime folder changed. Check for an update again.".into());
                }
                settings.runtime_folder.clone()
            };
            self.installing.store(true, Ordering::Release);
            let _installing = Installing(&self.installing);
            install::apply_checked(runtime, package, sessions, previous.as_deref(), progress)?;
            let mut selected = self.settings_guard()?;
            if package.kind() == PackageKind::Full {
                sessions.require_idle(runtime)?;
                *selected = settings::save_patch(
                    &selected,
                    SettingsPatch {
                        runtime_folder: Some(runtime.into()),
                        ..Default::default()
                    },
                )?;
            } else {
                selected.refresh_runtime()?;
            }
            Ok::<(), InstallError>(())
        })?;
        self.launcher_state().map_err(Into::into)
    }
}

#[tauri::command]
pub async fn pick_runtime_install_folder(
    window: WebviewWindow,
    app: State<'_, AppState>,
) -> Result<Option<PathBuf>, LauncherError> {
    app.require_live()?;
    tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_title("Choose a new or empty CNF runtime folder")
            .set_parent(&window)
            .blocking_pick_folder()
            .map(|file| {
                file.into_path()
                    .map_err(|_| LauncherError("Choose a local folder.".into()))
            })
            .transpose()
    })
    .await
    .map_err(|_| "Cannot open the folder picker.")?
}
