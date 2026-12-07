use std::ffi::{OsStr, OsString};
use std::io::{self, Read, Seek};
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{ERROR_CANCELLED, WAIT_OBJECT_0};
use windows_sys::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize};
use windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW;
use windows_sys::Win32::System::Threading::{
    CREATE_NO_WINDOW, GetExitCodeProcess, INFINITE, WaitForSingleObject,
};
use windows_sys::Win32::UI::Shell::{
    SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    ShellExecuteExW,
};

use super::NvidiaProbe;
use crate::launch::RUNTIME_EXE;
use crate::settings::{FolderKind, LauncherError};

pub(super) struct Host;

impl NvidiaProbe for Host {
    fn gpu_output(&self) -> Option<String> {
        let executable = nvidia_smi()?;
        capture(
            executable,
            &[
                "--query-gpu=name,memory.total,driver_version",
                "--format=csv,noheader,nounits",
            ],
            None,
            Duration::from_secs(10),
        )
    }

    fn profile_output(&self, runtime: &Path) -> Option<String> {
        if !runtime.is_absolute() || !FolderKind::Runtime.is_valid(runtime) {
            return None;
        }
        capture(
            runtime.join(RUNTIME_EXE),
            &["nv-profile"],
            Some(runtime),
            Duration::from_secs(15),
        )
    }

    fn write_profile(&self, runtime: &Path, target_mb: u32) -> Result<bool, LauncherError> {
        if !runtime.is_absolute() {
            return Err("Choose an absolute CNF runtime folder first.".into());
        }
        FolderKind::Runtime.validate(runtime)?;
        let verb = wide("runas");
        let file = wide(runtime.join(RUNTIME_EXE));
        let arguments = wide(format!("nv-profile --mb {target_mb}"));
        let directory = wide(runtime);

        let _apartment = ShellApartment::initialize()?;
        let mut info = SHELLEXECUTEINFOW {
            cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
            lpVerb: verb.as_ptr(),
            lpFile: file.as_ptr(),
            lpParameters: arguments.as_ptr(),
            lpDirectory: directory.as_ptr(),
            nShow: 0,
            ..Default::default()
        };
        // The UTF-16 buffers remain valid throughout ShellExecuteExW.
        if unsafe { ShellExecuteExW(&mut info) } == 0 {
            let error = io::Error::last_os_error();
            if error.raw_os_error() == Some(ERROR_CANCELLED as i32) {
                return Ok(false);
            }
            return Err(format!(
                "Cannot request permission for the NVIDIA profile change. {error}"
            )
            .into());
        }
        if info.hProcess.is_null() {
            return Err("Windows did not return a handle for the NVIDIA profile command.".into());
        }
        // SEE_MASK_NOCLOSEPROCESS assigns ownership of this valid process handle.
        let process = unsafe { OwnedHandle::from_raw_handle(info.hProcess) };
        let mut exit_code = 0;
        // The process handle stays open through the wait and exit-code query.
        if unsafe { WaitForSingleObject(process.as_raw_handle(), INFINITE) } != WAIT_OBJECT_0
            || unsafe { GetExitCodeProcess(process.as_raw_handle(), &mut exit_code) } == 0
        {
            return Err("Cannot verify that the NVIDIA profile command finished.".into());
        }
        if exit_code != 0 {
            return Err(format!("NVIDIA profile command failed (exit code {exit_code}).").into());
        }
        Ok(true)
    }
}

fn wide(text: impl AsRef<OsStr>) -> Vec<u16> {
    text.as_ref().encode_wide().chain([0]).collect()
}

fn nvidia_smi() -> Option<PathBuf> {
    let mut buffer = [0; 260];
    // GetSystemDirectoryW writes at most the length passed with the buffer.
    let length = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    let system = buffer
        .get(..length)
        .filter(|path| !path.is_empty() && path.len() < buffer.len())
        .map(|path| PathBuf::from(OsString::from_wide(path)).join("nvidia-smi.exe"));
    let legacy = std::env::var_os("ProgramFiles")
        .map(|path| PathBuf::from(path).join("NVIDIA Corporation/NVSMI/nvidia-smi.exe"));
    [system, legacy]
        .into_iter()
        .flatten()
        .find(|path| path.is_absolute() && path.is_file())
}

fn capture(
    executable: PathBuf,
    arguments: &[&str],
    directory: Option<&Path>,
    timeout: Duration,
) -> Option<String> {
    let mut output = tempfile::tempfile().ok()?;
    let mut command = Command::new(executable);
    command
        .args(arguments)
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::from(output.try_clone().ok()?))
        .stderr(Stdio::from(output.try_clone().ok()?));
    if let Some(directory) = directory {
        command.current_dir(directory);
    }
    let mut child = command.spawn().ok()?;
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(_)) => return None,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(25)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }

    output.rewind().ok()?;
    let mut bytes = Vec::new();
    output.take(8192).read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

struct ShellApartment;

impl ShellApartment {
    fn initialize() -> Result<Self, LauncherError> {
        // ShellExecuteExW can delegate to COM on the calling thread.
        let status = unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32) };
        if status < 0 {
            return Err("Cannot initialize the Windows permission prompt.".into());
        }
        Ok(Self)
    }
}

impl Drop for ShellApartment {
    fn drop(&mut self) {
        // Balance the successful CoInitializeEx on the same thread.
        unsafe { CoUninitialize() };
    }
}
