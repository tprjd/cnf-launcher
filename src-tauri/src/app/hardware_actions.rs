use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use super::{AppState, LauncherState};
use crate::hardware::{self, HardwareState};
use crate::settings::{GraphicsChoice, LauncherError};

impl AppState {
    pub fn apply_graphics(
        &self,
        choice: GraphicsChoice,
        vram_mb: Option<u32>,
    ) -> Result<(), LauncherError> {
        self.with_idle_settings(|settings| {
            *settings = choice.apply(settings, vram_mb)?;
            Ok(())
        })
    }

    fn set_nvidia_profile(
        &self,
        confirmed: bool,
        runtime: &Path,
        target_mb: u32,
    ) -> Result<HardwareState, LauncherError> {
        self.require_live()?;
        if !confirmed {
            return Err("Confirm the NVIDIA profile change first.".into());
        }
        let _operation = self.operation_guard()?;
        let settings = self.settings_guard()?.clone();
        if settings.runtime_folder.as_deref() != Some(runtime) {
            return Err(
                "The selected CNF runtime changed. Confirm the NVIDIA profile again.".into(),
            );
        }
        self.check_selected(&settings)?;
        hardware::set_nvidia_profile(runtime, target_mb)
    }
}

#[tauri::command]
pub fn controller_connected() -> bool {
    hardware::controller_connected()
}

#[tauri::command]
pub async fn hardware_state(app: AppHandle) -> Result<HardwareState, LauncherError> {
    let state = app.state::<AppState>();
    state.require_live()?;
    let runtime = state.settings_guard()?.runtime_folder.clone();
    tauri::async_runtime::spawn_blocking(move || {
        hardware::probe(runtime.as_deref().unwrap_or_else(|| Path::new("")))
    })
    .await
    .map_err(|_| "Cannot read NVIDIA GPU status.".into())
}

#[tauri::command]
pub async fn configure_nvidia_profile(
    app: AppHandle,
    confirmed: bool,
    runtime: PathBuf,
    target_mb: u32,
) -> Result<HardwareState, LauncherError> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>()
            .set_nvidia_profile(confirmed, &runtime, target_mb)
    })
    .await
    .map_err(|_| "Cannot finish the NVIDIA profile change.")?
}

#[tauri::command]
pub async fn apply_graphics_choice(
    app: AppHandle,
    choice: GraphicsChoice,
) -> Result<LauncherState, LauncherError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state.require_live()?;
        let vram_mb = match choice {
            GraphicsChoice::Optimize | GraphicsChoice::Defaults => hardware::gpu_memory(),
            _ => None,
        };
        state.apply_graphics(choice, vram_mb)?;
        state.launcher_state()
    })
    .await
    .map_err(|_| "Cannot apply these graphics settings.")?
}
