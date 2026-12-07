use std::ffi::{OsStr, OsString};
use std::fs;
use std::path::{Path, PathBuf};

use crate::profiles::{self, check_directory, path_error};
use crate::settings::{FolderKind, LauncherError, Settings};

pub const GAME_EXE: &str = "game_scarlett_master.exe";
pub const RUNTIME_EXE: &str = "bin\\larp.exe";

pub struct LaunchPlan {
    pub executable: PathBuf,
    pub cwd: PathBuf,
    pub args: Vec<OsString>,
    pub environment: Vec<(OsString, OsString)>,
    data: PathBuf,
}

impl LaunchPlan {
    pub fn display(&self) -> String {
        let quote = |value: &OsStr| format!("'{}'", value.to_string_lossy().replace('\'', "''"));
        let mut command = format!("& {}", quote(self.executable.as_os_str()));
        for (index, arg) in self.args.iter().enumerate() {
            command.push(' ');
            if index == 1 {
                command.push_str(&quote(arg));
            } else {
                command.push_str(&arg.to_string_lossy());
            }
        }
        command
    }

    pub(crate) fn prepare(&self) -> Result<(), LauncherError> {
        for folder in [&self.cwd.join("cache"), &self.data, &self.cwd.join("logs")] {
            if !check_directory(folder)? {
                fs::create_dir_all(folder).map_err(|error| path_error("create", folder, error))?;
            }
        }
        Ok(())
    }
}

pub fn plan(settings: &Settings, controller_connected: bool) -> Result<LaunchPlan, LauncherError> {
    let game = settings
        .game_folder
        .as_deref()
        .ok_or_else(|| LauncherError("Choose the game folder first.".into()))?;
    let runtime = settings
        .runtime_folder
        .as_deref()
        .ok_or_else(|| LauncherError("Choose the CNF runtime folder first.".into()))?;
    FolderKind::Game.validate(game)?;
    FolderKind::Runtime.validate(runtime)?;
    profiles::find(settings, &settings.active_profile)?;
    let data = profiles::data_dir(settings);
    let mut args = vec![
        OsString::from("run"),
        game.join(GAME_EXE).into_os_string(),
        "--execute".into(),
    ];
    if settings.profile == "s" {
        args.extend(["--console".into(), "series-s".into()]);
    }
    if settings.stream_budget != "default" {
        args.extend([
            "--stream-budget".into(),
            settings.stream_budget.clone().into(),
        ]);
    }
    args.push("--".into());
    if settings.skip_intro {
        args.push("-skipToIIS".into());
    }
    let mut environment: Vec<_> = std::env::vars_os()
        .filter(|(key, _)| {
            !key.as_encoded_bytes()
                .get(..5)
                .is_some_and(|s| s.eq_ignore_ascii_case(b"LARP_"))
        })
        .collect();
    environment.extend([
        (
            "LARP_CACHE_DIR".into(),
            runtime.join("cache").into_os_string(),
        ),
        ("LARP_DATA_DIR".into(), data.clone().into_os_string()),
        (
            "LARP_FRAME_RATE".into(),
            settings.frame_rate.to_string().into(),
        ),
        (
            "LARP_DLSS_PATH".into(),
            runtime.join("bin").join("dlss").into_os_string(),
        ),
        (
            "LARP_FSR_PATH".into(),
            runtime.join("bin").join("fsr").into_os_string(),
        ),
        ("LARP_DS_TRIGGERS".into(), "1".into()),
        ("LARP_TRAINER".into(), "1".into()),
        (
            "LARP_PROMPTS".into(),
            if !settings.kb_enabled && controller_connected {
                "xbox"
            } else {
                "auto"
            }
            .into(),
        ),
    ]);
    if settings.kb_enabled {
        environment.push((
            "LARP_MOUSE_CAMERA".into(),
            settings.mouse_camera.clone().into(),
        ));
    }
    Ok(LaunchPlan {
        executable: runtime.join(RUNTIME_EXE),
        cwd: runtime.to_owned(),
        args,
        environment,
        data,
    })
}

// Task 5 supplies the live XInput probe at this boundary.
pub(crate) fn controller_connected() -> bool {
    false
}

pub(crate) fn log_path(runtime: &Path) -> PathBuf {
    runtime.join("logs").join("play.log")
}
