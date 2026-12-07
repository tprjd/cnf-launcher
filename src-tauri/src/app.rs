use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::launch;
use crate::settings::{self, LauncherError, Settings, SettingsPatch};

pub mod hardware_actions;
pub mod profile_actions;
pub mod runtime_actions;
pub mod session_actions;
use crate::session::{SessionManager, SessionStatus};
use std::sync::atomic::{AtomicBool, AtomicU64};

pub use crate::settings::FolderKind;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AppMode {
    Live,
    Preview,
}

impl AppMode {
    pub fn from_args(args: impl IntoIterator<Item = impl AsRef<OsStr>>) -> Self {
        if args.into_iter().any(|arg| arg.as_ref() == "--no-run") {
            Self::Preview
        } else {
            Self::Live
        }
    }
}

impl FolderKind {
    fn title(self) -> &'static str {
        match self {
            Self::Game => "Choose the game folder",
            Self::Runtime => "Choose the CNF runtime folder",
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherState {
    pub mode: AppMode,
    pub game_folder: Option<PathBuf>,
    pub runtime_folder: Option<PathBuf>,
    pub game_ready: bool,
    pub runtime_ready: bool,
    pub supports_ps5_pro: bool,
    pub runtime_version: Option<String>,
    pub profile_data_path: Option<PathBuf>,
    pub profile_data_status: DirectoryStatus,
    pub runtime_cache_path: Option<PathBuf>,
    pub runtime_cache_status: DirectoryStatus,
    pub settings: Settings,
    pub has_previous_graphics: bool,
    pub game_session: SessionStatus,
    pub session_id: Option<u64>,
    pub session_error: Option<String>,
    pub runtime_operation: RuntimeOperation,
    pub launch_command: Option<String>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RuntimeOperation {
    Idle,
    Installing,
    RecoveryRequired,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DirectoryStatus {
    Present,
    Missing,
    Unavailable,
}

impl DirectoryStatus {
    fn inspect(path: Option<&Path>) -> Self {
        match path.map(crate::profiles::check_directory) {
            Some(Ok(true)) => Self::Present,
            Some(Ok(false)) => Self::Missing,
            _ => Self::Unavailable,
        }
    }
}

pub struct AppState {
    mode: AppMode,
    settings: Mutex<Settings>,
    sessions: SessionManager,
    operation: Mutex<()>,
    starting: AtomicBool,
    installing: AtomicBool,
    subscription: AtomicU64,
}

impl AppState {
    pub fn new(mode: AppMode) -> Self {
        Self {
            mode,
            settings: Mutex::default(),
            sessions: SessionManager::default(),
            operation: Mutex::default(),
            starting: AtomicBool::default(),
            installing: AtomicBool::default(),
            subscription: AtomicU64::default(),
        }
    }

    pub fn with_app_data(mode: AppMode, app_data: &Path) -> Result<Self, LauncherError> {
        match mode {
            AppMode::Live => {
                let settings = settings::load(app_data)?;
                let runtime = settings.runtime_folder.clone();
                let state = Self {
                    mode,
                    settings: Mutex::new(settings),
                    ..Self::new(mode)
                };
                // Keep the window available if recovery is deferred or a file is locked.
                // The live session watcher retries and shows the error while Play stays disabled.
                let _ = state.retry_recovery(runtime.as_deref());
                Ok(state)
            }
            AppMode::Preview => Ok(Self::new(mode)),
        }
    }

    pub fn require_live(&self) -> Result<(), &'static str> {
        match self.mode {
            AppMode::Live => Ok(()),
            AppMode::Preview => Err("This action is unavailable in read-only preview."),
        }
    }

    fn settings_guard(&self) -> Result<std::sync::MutexGuard<'_, Settings>, LauncherError> {
        self.settings
            .lock()
            .map_err(|_| LauncherError("Cannot read launcher settings.".into()))
    }

    fn current_launch_settings(&self) -> Result<Settings, LauncherError> {
        let mut settings = self.settings_guard()?.clone();
        let selected_game = settings.game_folder.clone();
        settings.refresh_runtime()?;
        // Preview only uses the game folder the player selected.
        if self.mode == AppMode::Preview {
            settings.game_folder = selected_game;
        }
        Ok(settings)
    }

    pub fn launcher_state(&self) -> Result<LauncherState, LauncherError> {
        let settings = self.current_launch_settings()?;
        let game_ready = settings
            .game_folder
            .as_deref()
            .is_some_and(|path| FolderKind::Game.is_valid(path));
        let runtime_ready = settings
            .runtime_folder
            .as_deref()
            .is_some_and(|path| FolderKind::Runtime.is_valid(path));
        let launch_command = launch::plan(&settings, crate::hardware::controller_connected())
            .ok()
            .map(|plan| plan.display());

        let runtime = settings.runtime_folder.as_deref().filter(|_| runtime_ready);
        let profile_data_path = runtime.map(|_| crate::profiles::data_dir(&settings));
        let runtime_cache_path = runtime.map(|path| path.join("cache"));
        let (game_session, session_id, session_error) =
            self.session_status(settings.runtime_folder.as_deref());
        Ok(LauncherState {
            mode: self.mode,
            game_folder: settings.game_folder.clone(),
            runtime_folder: settings.runtime_folder.clone(),
            game_ready,
            runtime_ready,
            supports_ps5_pro: settings.supports_ps5_pro(),
            runtime_version: settings.runtime_version.clone().filter(|_| runtime_ready),
            profile_data_status: DirectoryStatus::inspect(profile_data_path.as_deref()),
            profile_data_path,
            runtime_cache_status: DirectoryStatus::inspect(runtime_cache_path.as_deref()),
            runtime_cache_path,
            has_previous_graphics: settings::has_previous_graphics(&settings),
            game_session,
            session_id,
            session_error,
            runtime_operation: self.runtime_operation(settings.runtime_folder.as_deref()),
            launch_command,
            settings,
        })
    }

    pub fn inspect_folder(&self, kind: FolderKind, path: PathBuf) -> Result<(), LauncherError> {
        let _operation = self.operation_guard()?;
        kind.validate(&path)?;
        let mut settings = self.settings_guard()?;
        if self.mode == AppMode::Preview {
            match kind {
                FolderKind::Game => settings.game_folder = Some(path),
                FolderKind::Runtime => {
                    let mut preview = Settings::default();
                    preview.runtime_folder = Some(path);
                    preview.game_folder = settings.game_folder.clone();
                    preview.refresh_runtime()?;
                    preview.game_folder.clone_from(&settings.game_folder);
                    *settings = preview;
                }
            }
        } else {
            self.check_selected(&settings)?;
            if matches!(kind, FolderKind::Runtime) {
                self.sessions.require_idle(&path)?;
            }
            let mut patch = SettingsPatch::default();
            match kind {
                FolderKind::Game => patch.game_folder = Some(path),
                FolderKind::Runtime => patch.runtime_folder = Some(path),
            }
            *settings = settings::save_patch(&settings, patch)?;
        }
        Ok(())
    }

    pub fn update_settings(&self, patch: SettingsPatch) -> Result<(), LauncherError> {
        self.with_settings(
            patch.kb_enabled.is_some()
                || patch.profile.as_deref() == Some(launch::PS5_PRO)
                || patch.active_profile.is_some()
                || patch.profiles.is_some()
                || patch.runtime_folder.is_some()
                || patch.game_folder.is_some(),
            |settings| {
                *settings = settings::save_patch(settings, patch)?;
                Ok(())
            },
        )
    }

    pub fn check_ps5_pro(&self) -> Result<(), LauncherError> {
        self.with_idle_settings(|settings| {
            let runtime = settings
                .runtime_folder
                .as_deref()
                .ok_or("Choose the CNF runtime folder first.")?;
            let hash = launch::check_ps5_pro(runtime)?;
            *settings = settings::save_patch(
                settings,
                SettingsPatch {
                    ps5_pro_executable_hash: Some(hash),
                    ..SettingsPatch::default()
                },
            )?;
            Ok(())
        })
    }
}

#[tauri::command]
pub fn launcher_state(state: State<AppState>) -> Result<LauncherState, LauncherError> {
    state.launcher_state()
}

#[tauri::command]
pub async fn browse_folder(
    window: WebviewWindow,
    state: State<'_, AppState>,
    kind: FolderKind,
) -> Result<LauncherState, LauncherError> {
    let path = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_title(kind.title())
            .set_parent(&window)
            .blocking_pick_folder()
    })
    .await
    .map_err(|_| LauncherError("Cannot open the folder picker.".into()))?;

    if let Some(path) = path {
        let path = path
            .into_path()
            .map_err(|_| LauncherError("Choose a local folder.".into()))?;
        state.inspect_folder(kind, path)?;
    }
    state.launcher_state()
}

#[tauri::command]
pub async fn discover_folders(
    window: WebviewWindow,
    state: State<'_, AppState>,
    kind: FolderKind,
) -> Result<Vec<PathBuf>, LauncherError> {
    let mut roots = Vec::new();
    let selected = state.launcher_state()?;
    for folder in [selected.runtime_folder, selected.game_folder]
        .into_iter()
        .flatten()
    {
        if let Some(parent) = folder.parent() {
            roots.push(parent.to_path_buf());
        }
        roots.push(folder);
    }
    let paths = window.path();
    if let Ok(home) = paths.home_dir() {
        roots.push(home.join("Larp"));
        roots.push(home);
    }
    for path in [
        paths.desktop_dir(),
        paths.download_dir(),
        paths.document_dir(),
    ]
    .into_iter()
    .flatten()
    {
        roots.push(path);
    }
    if let Ok(local_data) = paths.local_data_dir() {
        roots.push(local_data.join("CNF-Larp"));
    }
    #[cfg(windows)]
    for drive in 'C'..='Z' {
        roots.push(PathBuf::from(format!("{drive}:\\Games")));
    }
    tauri::async_runtime::spawn_blocking(move || settings::discover(kind, &roots))
        .await
        .map_err(|_| LauncherError("Cannot finish searching for folders.".into()))
}

#[tauri::command]
pub fn select_folder(
    state: State<AppState>,
    kind: FolderKind,
    path: PathBuf,
) -> Result<LauncherState, LauncherError> {
    state.inspect_folder(kind, path)?;
    state.launcher_state()
}

#[tauri::command]
pub fn update_settings(
    state: State<AppState>,
    patch: SettingsPatch,
) -> Result<LauncherState, LauncherError> {
    state.update_settings(patch)?;
    state.launcher_state()
}

#[tauri::command]
pub async fn check_ps5_pro(app: tauri::AppHandle) -> Result<LauncherState, LauncherError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state.check_ps5_pro()?;
        state.launcher_state()
    })
    .await
    .map_err(|_| "Cannot finish the PS5 Pro support check.")?
}
