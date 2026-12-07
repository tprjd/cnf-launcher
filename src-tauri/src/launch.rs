use std::ffi::{OsStr, OsString};
use std::fs;
use std::path::{Path, PathBuf};

use crate::profiles::{self, check_directory, path_error};
use crate::settings::{FolderKind, LauncherError, Settings};

pub const GAME_EXE: &str = "game_scarlett_master.exe";
pub const RUNTIME_EXE: &str = "bin\\larp.exe";
pub(crate) const PS5_PRO: &str = "ps5-pro";
pub(crate) const PS5_PRO_UNAVAILABLE: &str =
    "The selected CNF runtime has no verified PS5 Pro support.";

pub(crate) fn executable_hash(runtime: &Path) -> Option<String> {
    crate::runtime::install::digest(&runtime.join(RUNTIME_EXE)).ok()
}

#[cfg(windows)]
pub(crate) fn check_ps5_pro(runtime: &Path) -> Result<String, LauncherError> {
    FolderKind::Runtime.validate(runtime)?;
    let hash = executable_hash(runtime).ok_or("Cannot read the CNF runtime executable.")?;
    let help = crate::command::capture(
        runtime.join(RUNTIME_EXE),
        &["run", "--help"],
        Some(runtime),
        std::time::Duration::from_secs(3),
    )
    .ok_or("Cannot read the CNF runtime command help.")?;
    let mut lines = help
        .lines()
        .map(str::trim)
        .skip_while(|line| !line.starts_with("--preset "));
    let advertised = lines.next().is_some_and(|first| {
        std::iter::once(first)
            .chain(lines.take_while(|line| !line.starts_with('-')))
            .any(|line| {
                line.split_once("[possible values: ")
                    .and_then(|(_, values)| values.split_once(']'))
                    .is_some_and(|(values, _)| {
                        values.split(',').any(|value| value.trim() == PS5_PRO)
                    })
            })
    });
    if !advertised {
        return Err("The selected CNF runtime does not list the PS5 Pro preset.".into());
    }
    if executable_hash(runtime).as_deref() != Some(&hash) {
        return Err("The CNF runtime executable changed during the check. Check again.".into());
    }
    Ok(hash)
}

#[cfg(not(windows))]
pub(crate) fn check_ps5_pro(_runtime: &Path) -> Result<String, LauncherError> {
    Err("The PS5 Pro support check requires Windows.".into())
}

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
    match settings.profile.as_str() {
        "s" => args.extend(["--console".into(), "series-s".into()]),
        PS5_PRO if settings.supports_ps5_pro() => args.extend(["--preset".into(), PS5_PRO.into()]),
        PS5_PRO => return Err(PS5_PRO_UNAVAILABLE.into()),
        _ => {}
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

pub(crate) fn log_path(runtime: &Path) -> PathBuf {
    runtime.join("logs").join("play.log")
}
