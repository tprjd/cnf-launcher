#[cfg(windows)]
use windows_sys::Win32::UI::Input::XboxController::{
    XINPUT_STATE, XInputGetState, XUSER_MAX_COUNT,
};

pub fn any_controller_connected(is_connected: impl FnMut(u32) -> bool) -> bool {
    #[cfg(windows)]
    let slots = XUSER_MAX_COUNT;
    #[cfg(not(windows))]
    let slots = 4;
    (0..slots).any(is_connected)
}

pub fn controller_connected() -> bool {
    #[cfg(windows)]
    {
        any_controller_connected(|slot| {
            let mut state = XINPUT_STATE::default();
            // The state buffer is writable for the duration of this call.
            unsafe { XInputGetState(slot, &mut state) == 0 }
        })
    }
    #[cfg(not(windows))]
    {
        false
    }
}

use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;

use crate::settings::LauncherError;

#[cfg(windows)]
mod windows;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NvidiaGpu {
    pub name: String,
    pub vram_mb: u32,
    pub driver: String,
    pub recommended_mb: u32,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareState {
    pub gpu: Option<NvidiaGpu>,
    pub profile_mb: Option<u32>,
    pub write_message: Option<String>,
}

pub trait NvidiaProbe {
    fn gpu_output(&self) -> Option<String>;
    fn profile_output(&self, runtime: &Path) -> Option<String>;
    /// Returns false when Windows cancels the elevation request.
    fn write_profile(&self, runtime: &Path, target_mb: u32) -> Result<bool, LauncherError>;
}

fn parse_gpu(output: &str) -> Option<NvidiaGpu> {
    let mut fields = output.trim().lines().next()?.split(',').map(str::trim);
    let name = fields.next()?;
    let vram_mb = fields.next()?.parse().ok()?;
    let driver = fields.next()?;
    if name.is_empty() || driver.is_empty() || vram_mb == 0 || fields.next().is_some() {
        return None;
    }
    Some(NvidiaGpu {
        name: name.into(),
        vram_mb,
        driver: driver.into(),
        recommended_mb: if vram_mb >= 12000 { 2048 } else { 1024 },
    })
}

fn read_profile(source: &impl NvidiaProbe, runtime: &Path) -> Option<u32> {
    static PROFILE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\b([0-9]+)\s*MiB\b").expect("valid profile regex"));
    let output = source.profile_output(runtime)?;
    PROFILE.captures(&output)?.get(1)?.as_str().parse().ok()
}

pub fn probe_with(source: &impl NvidiaProbe, runtime: &Path) -> HardwareState {
    let gpu = source.gpu_output().and_then(|output| parse_gpu(&output));
    let profile_mb = gpu.as_ref().and_then(|_| read_profile(source, runtime));
    HardwareState {
        gpu,
        profile_mb,
        write_message: None,
    }
}

pub fn set_profile_with(
    source: &impl NvidiaProbe,
    runtime: &Path,
    target_mb: u32,
) -> Result<HardwareState, LauncherError> {
    let mut state = probe_with(source, runtime);
    let gpu = state.gpu.as_ref().ok_or("No NVIDIA GPU detected.")?;
    if target_mb != gpu.recommended_mb {
        return Err(
            "The recommended profile changed. Refresh the GPU status and try again.".into(),
        );
    }
    if state.profile_mb == Some(target_mb) {
        state.write_message = Some(format!(
            "The NVIDIA profile is already set to {target_mb} MiB."
        ));
        return Ok(state);
    }

    let result = source.write_profile(runtime, target_mb);
    state.profile_mb = read_profile(source, runtime);
    let message = match result {
        Ok(false) => "NVIDIA profile change canceled.".into(),
        Ok(true) if state.profile_mb == Some(target_mb) => {
            format!("NVIDIA profile set to {target_mb} MiB.")
        }
        Ok(true) => {
            "Windows finished the profile command. The new value could not be verified.".into()
        }
        Err(error) => error.0,
    };
    state.write_message = Some(message);
    Ok(state)
}

pub fn probe(runtime: &Path) -> HardwareState {
    #[cfg(windows)]
    {
        probe_with(&windows::Host, runtime)
    }
    #[cfg(not(windows))]
    {
        let _ = runtime;
        HardwareState::default()
    }
}

pub(crate) fn gpu_memory() -> Option<u32> {
    #[cfg(windows)]
    {
        let gpu = parse_gpu(&windows::Host.gpu_output()?)?;
        Some(gpu.vram_mb)
    }
    #[cfg(not(windows))]
    {
        None
    }
}

pub fn set_nvidia_profile(runtime: &Path, target_mb: u32) -> Result<HardwareState, LauncherError> {
    #[cfg(windows)]
    {
        set_profile_with(&windows::Host, runtime, target_mb)
    }
    #[cfg(not(windows))]
    {
        let _ = (runtime, target_mb);
        Err("NVIDIA profile changes require Windows.".into())
    }
}
