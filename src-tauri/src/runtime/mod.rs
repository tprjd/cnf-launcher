use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{Manager, State, ipc::Channel};

use crate::app::AppState;
use crate::settings::FolderKind;

use release::{DownloadProgress, ReleaseAsset};

pub mod release;
pub use release::VerifiedPackage;

pub use crate::settings::LauncherError;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PackageKind {
    Full,
    Update,
}

#[derive(Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum PackageStatus {
    #[default]
    Idle,
    Checking,
    Current,
    Available,
    Downloading,
    Verified,
    Failed,
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageState {
    status: PackageStatus,
    kind: Option<PackageKind>,
    runtime_folder: Option<PathBuf>,
    installed_version: Option<String>,
    release: Option<ReleaseAsset>,
    progress: Option<DownloadProgress>,
    error: Option<String>,
    #[serde(skip)]
    verified: Option<Arc<VerifiedPackage>>,
}

impl PackageState {
    fn require_idle(&self) -> Result<(), LauncherError> {
        match self.status {
            PackageStatus::Checking | PackageStatus::Downloading => {
                Err("A runtime package operation is already in progress.".into())
            }
            _ => Ok(()),
        }
    }

    fn fail(&mut self, error: LauncherError) {
        self.status = PackageStatus::Failed;
        self.error = Some(error.0);
    }
}

#[derive(Default)]
pub struct RuntimePackages(Mutex<PackageState>);

impl RuntimePackages {
    fn state(&self) -> Result<MutexGuard<'_, PackageState>, LauncherError> {
        self.0
            .lock()
            .map_err(|_| "Cannot read runtime package state.".into())
    }

    pub fn verified_package(&self) -> Result<Arc<VerifiedPackage>, LauncherError> {
        self.state()?
            .verified
            .clone()
            .ok_or_else(|| "Download and verify the CNF package first.".into())
    }
}

#[tauri::command]
pub fn runtime_package_state(
    app: State<AppState>,
    packages: State<RuntimePackages>,
) -> Result<PackageState, LauncherError> {
    app.require_live()?;
    Ok(packages.state()?.clone())
}

#[tauri::command]
pub async fn check_runtime_package(
    app: State<'_, AppState>,
    packages: State<'_, RuntimePackages>,
    kind: PackageKind,
) -> Result<PackageState, LauncherError> {
    app.require_live()?;
    let runtime_folder = match kind {
        PackageKind::Full => None,
        PackageKind::Update => Some(
            app.launcher_state()?
                .runtime_folder
                .filter(|folder| FolderKind::Runtime.is_valid(folder))
                .ok_or("Select a CNF runtime folder before checking for updates.")?,
        ),
    };
    {
        let mut state = packages.state()?;
        state.require_idle()?;
        *state = PackageState {
            status: PackageStatus::Checking,
            kind: Some(kind),
            runtime_folder: runtime_folder.clone(),
            ..PackageState::default()
        };
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        let installed = runtime_folder
            .as_deref()
            .and_then(release::installed_version);
        release::latest(kind).map(|release| (installed, release))
    })
    .await
    .map_err(|error| LauncherError(format!("Cannot check for CNF runtime releases. {error}")))
    .and_then(|result| result);

    let mut state = packages.state()?;
    match result {
        Ok((installed, release)) => {
            state.status = if installed
                .as_deref()
                .is_some_and(|version| !release.is_newer_than(version))
            {
                PackageStatus::Current
            } else {
                PackageStatus::Available
            };
            state.installed_version = installed;
            state.release = Some(release);
        }
        Err(error) => state.fail(error),
    }
    Ok(state.clone())
}

#[tauri::command]
pub async fn download_runtime_package(
    handle: tauri::AppHandle,
    app: State<'_, AppState>,
    packages: State<'_, RuntimePackages>,
    progress: Channel<DownloadProgress>,
) -> Result<PackageState, LauncherError> {
    app.require_live()?;
    let runtime_folder = app.launcher_state()?.runtime_folder;
    let staging = handle
        .path()
        .app_cache_dir()
        .map_err(|error| format!("Cannot find the launcher cache folder. {error}"))?
        .join("runtime-packages");
    let release = {
        let mut state = packages.state()?;
        state.require_idle()?;
        let release = state
            .release
            .clone()
            .ok_or("Check for a CNF runtime package first.")?;
        if release.kind() == PackageKind::Update && state.runtime_folder != runtime_folder {
            return Err("The CNF runtime folder changed. Check for an update again.".into());
        }
        if !matches!(
            state.status,
            PackageStatus::Available | PackageStatus::Failed
        ) {
            return Err("There is no CNF runtime package to download.".into());
        }
        state.status = PackageStatus::Downloading;
        state.error = None;
        state.progress = Some(DownloadProgress {
            received: 0,
            total: release.size(),
        });
        release
    };
    let result = tauri::async_runtime::spawn_blocking(move || {
        let packages = handle.state::<RuntimePackages>();
        let mut last_update = Instant::now();
        release::download_with_progress(&release, &staging, |bytes| {
            if bytes.received == bytes.total || last_update.elapsed() >= Duration::from_millis(200)
            {
                last_update = Instant::now();
                if let Ok(mut state) = packages.state() {
                    state.progress = Some(bytes);
                }
                let _ = progress.send(bytes);
            }
        })
    })
    .await
    .map_err(|error| LauncherError(format!("Cannot download the CNF runtime package. {error}")))
    .and_then(|result| result);

    let mut state = packages.state()?;
    match result {
        Ok(package) => {
            state.verified = Some(Arc::new(package));
            state.status = PackageStatus::Verified;
        }
        Err(error) => state.fail(error),
    }
    Ok(state.clone())
}
