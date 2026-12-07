use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::{Mutex, MutexGuard, TryLockError};

use serde::Serialize;

use crate::launch::{LaunchPlan, RUNTIME_EXE, log_path};
use crate::profiles::{check_directory, path_error};
use crate::settings::{LauncherError, is_link};

#[cfg(windows)]
mod windows;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SessionStatus {
    #[default]
    Idle,
    LauncherStarted,
    External,
    Unavailable,
}

#[derive(Default)]
struct OwnedSession {
    #[cfg(windows)]
    tree: Option<windows::Tree>,
    generation: u64,
}

#[derive(Default)]
pub struct SessionManager {
    owned: Mutex<OwnedSession>,
}

impl SessionManager {
    fn owner(&self) -> Result<MutexGuard<'_, OwnedSession>, LauncherError> {
        self.owned
            .lock()
            .map_err(|_| "Cannot check the launcher-started session.".into())
    }

    pub(crate) fn keep_window(&self) -> bool {
        #[cfg(windows)]
        match self.owned.try_lock() {
            Ok(owned) => owned
                .tree
                .as_ref()
                .is_some_and(|tree| tree.active().unwrap_or(true)),
            Err(TryLockError::WouldBlock | TryLockError::Poisoned(_)) => true,
        }
        #[cfg(not(windows))]
        false
    }

    pub(crate) fn observation(
        &self,
        runtime: Option<&Path>,
    ) -> Result<(SessionStatus, Option<u64>), LauncherError> {
        #[cfg(windows)]
        {
            let mut owned = self.owner()?;
            if let Some(tree) = &owned.tree {
                if tree.active().map_err(session_error)? {
                    return Ok((SessionStatus::LauncherStarted, Some(owned.generation)));
                }
                owned.tree = None;
            }
            if let Some(runtime) = runtime
                && windows::external(&runtime.join(RUNTIME_EXE)).map_err(session_error)?
            {
                return Ok((SessionStatus::External, None));
            }
        }
        Ok((SessionStatus::Idle, None))
    }

    pub fn observe(&self, runtime: &Path) -> Result<SessionStatus, LauncherError> {
        self.observation(Some(runtime)).map(|(status, _)| status)
    }

    pub fn require_idle(&self, runtime: &Path) -> Result<(), LauncherError> {
        if self.observe(runtime)? == SessionStatus::Idle {
            Ok(())
        } else {
            Err("A game session is running. Wait for it to end before continuing.".into())
        }
    }

    pub fn start(&self, plan: &LaunchPlan) -> Result<(), LauncherError> {
        self.start_with_note(plan, None)
    }

    pub(crate) fn start_with_note(
        &self,
        plan: &LaunchPlan,
        note: Option<&str>,
    ) -> Result<(), LauncherError> {
        self.require_idle(&plan.cwd)?;
        let mut owned = self.owner()?;
        #[cfg(windows)]
        {
            if owned.tree.is_some() {
                return Err("A launcher-started session is already running.".into());
            }
            plan.prepare()?;
            let path = log_path(&plan.cwd);
            let mut log = tempfile::NamedTempFile::new_in(path.parent().expect("log directory"))
                .map_err(|error| path_error("create the play log at", &path, error))?;
            if let Some(note) = note {
                writeln!(log, "{note}").map_err(|error| path_error("write", &path, error))?;
            }
            writeln!(log, "> {}", plan.display())
                .map_err(|error| path_error("write", &path, error))?;
            let output = log
                .persist(&path)
                .map_err(|error| path_error("open", &path, error.error))?;
            owned.tree = Some(
                windows::Tree::start(plan, output)
                    .map_err(|error| path_error("start", &plan.executable, error))?,
            );
            owned.generation += 1;
            Ok(())
        }
        #[cfg(not(windows))]
        Err("Game sessions require Windows.".into())
    }

    pub fn stop_owned(&self) -> Result<(), LauncherError> {
        let mut owned = self.owner()?;
        #[cfg(windows)]
        if let Some(tree) = &owned.tree {
            tree.stop().map_err(|error| {
                LauncherError(format!("Cannot stop the launcher-started session. {error}"))
            })?;
            owned.tree = None;
            return Ok(());
        }
        Err("There is no launcher-started session to stop.".into())
    }
}

fn session_error(error: io::Error) -> LauncherError {
    LauncherError(format!("Cannot check for an active game session. {error}"))
}

pub(crate) fn log_tail(runtime: &Path) -> Result<String, LauncherError> {
    const MAX: u64 = 64 * 1024;
    let path = log_path(runtime);
    if !check_directory(path.parent().expect("log directory"))? {
        return Ok(String::new());
    }
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if is_link(&meta) || !meta.is_file() => {
            return Err(path_error("read", &path, "Expected a local log file."));
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(String::new()),
        Err(error) => return Err(path_error("inspect", &path, error)),
        Ok(_) => {}
    }
    let read = || -> io::Result<String> {
        let mut f = std::fs::File::open(&path)?;
        let length = f.metadata()?.len();
        let offset = length.saturating_sub(MAX);
        f.seek(SeekFrom::Start(offset))?;
        let mut data = Vec::new();
        f.take(MAX).read_to_end(&mut data)?;
        Ok(String::from_utf8_lossy(&data).into_owned())
    };
    read().map_err(|error| path_error("read", &path, error))
}
