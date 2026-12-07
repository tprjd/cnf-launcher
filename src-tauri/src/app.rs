use std::ffi::OsStr;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::launch;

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

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FolderKind {
    Game,
    Runtime,
}

impl FolderKind {
    fn missing_marker(self) -> &'static str {
        match self {
            Self::Game => "Choose the game folder with game_scarlett_master.exe in it.",
            Self::Runtime => "Choose the CNF folder with bin\\larp.exe in it.",
        }
    }

    fn title(self) -> &'static str {
        match self {
            Self::Game => "Choose the game folder",
            Self::Runtime => "Choose the CNF runtime folder",
        }
    }
}

#[derive(Default)]
struct SelectedFolders {
    game: Option<PathBuf>,
    runtime: Option<PathBuf>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherState {
    pub mode: AppMode,
    pub game_folder: Option<PathBuf>,
    pub runtime_folder: Option<PathBuf>,
    pub game_session: GameSession,
    pub runtime_operation: RuntimeOperation,
    pub launch_command: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub enum GameSession {
    Idle,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RuntimeOperation {
    Idle,
}

pub struct AppState {
    mode: AppMode,
    folders: Mutex<SelectedFolders>,
}

impl AppState {
    pub fn new(mode: AppMode) -> Self {
        Self {
            mode,
            folders: Mutex::default(),
        }
    }

    pub fn require_live(&self) -> Result<(), &'static str> {
        match self.mode {
            AppMode::Live => Ok(()),
            AppMode::Preview => Err("This action is unavailable in read-only preview."),
        }
    }

    pub fn launcher_state(&self) -> Result<LauncherState, &'static str> {
        let folders = self
            .folders
            .lock()
            .map_err(|_| "Cannot read launcher state.")?;
        let launch_command = folders
            .game
            .as_deref()
            .zip(folders.runtime.as_deref())
            .and_then(|(game, runtime)| launch::command_display(game, runtime));

        Ok(LauncherState {
            mode: self.mode,
            game_folder: folders.game.clone(),
            runtime_folder: folders.runtime.clone(),
            game_session: GameSession::Idle,
            runtime_operation: RuntimeOperation::Idle,
            launch_command,
        })
    }

    pub fn inspect_folder(&self, kind: FolderKind, path: PathBuf) -> Result<(), &'static str> {
        let marker = match kind {
            FolderKind::Game => launch::GAME_EXE,
            FolderKind::Runtime => launch::RUNTIME_EXE,
        };
        if !path.is_absolute() || !path.join(marker).is_file() {
            return Err(kind.missing_marker());
        }

        let mut folders = self
            .folders
            .lock()
            .map_err(|_| "Cannot update launcher state.")?;
        match kind {
            FolderKind::Game => folders.game = Some(path),
            FolderKind::Runtime => folders.runtime = Some(path),
        }
        Ok(())
    }
}

#[tauri::command]
pub fn launcher_state(state: State<AppState>) -> Result<LauncherState, &'static str> {
    state.launcher_state()
}

#[tauri::command]
pub async fn browse_folder(
    window: WebviewWindow,
    state: State<'_, AppState>,
    kind: FolderKind,
) -> Result<LauncherState, &'static str> {
    let path = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_title(kind.title())
            .set_parent(&window)
            .blocking_pick_folder()
    })
    .await
    .map_err(|_| "Cannot open the folder picker.")?;

    if let Some(path) = path {
        let path = path.into_path().map_err(|_| "Choose a local folder.")?;
        state.inspect_folder(kind, path)?;
    }
    state.launcher_state()
}
