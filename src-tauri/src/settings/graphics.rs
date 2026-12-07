use super::{
    LauncherError, Settings, SettingsPatch, file_error, parse_json, read_optional, save_patch,
    save_patch_with_snapshot, settings_from_json,
};

use serde::Deserialize;
use serde_json::json;

const SNAPSHOT_FILE: &str = "pre-optimize.json";

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GraphicsChoice {
    Recommended,
    Lightest,
    BestPicture,
    Optimize,
    Previous,
    Defaults,
}

fn graphics(profile: &str, frame_rate: u32, stream_budget: &str) -> SettingsPatch {
    SettingsPatch {
        profile: Some(profile.into()),
        frame_rate: Some(frame_rate),
        stream_budget: Some(stream_budget.into()),
        ..SettingsPatch::default()
    }
}

impl GraphicsChoice {
    pub fn apply(
        self,
        settings: &Settings,
        vram_mb: Option<u32>,
    ) -> Result<Settings, LauncherError> {
        let patch = match self {
            Self::Recommended => graphics("s", 60, "2500"),
            Self::Lightest => graphics("s", 30, "1500"),
            Self::BestPicture => graphics("x", 60, "default"),
            Self::Optimize => {
                return optimize(
                    settings,
                    vram_mb.ok_or(
                        "NVIDIA GPU memory is unavailable. Choose a setup preset instead.",
                    )?,
                );
            }
            Self::Previous => return restore_previous_graphics(settings),
            Self::Defaults => SettingsPatch {
                kb_enabled: Some(false),
                mouse_camera: Some("direct".into()),
                skip_intro: Some(true),
                ..graphics(
                    if vram_mb.unwrap_or(0) >= 16384 {
                        "x"
                    } else {
                        "s"
                    },
                    60,
                    "default",
                )
            },
        };
        save_patch(settings, patch)
    }
}

pub fn optimize(settings: &Settings, vram_mb: u32) -> Result<Settings, LauncherError> {
    let patch = match vram_mb {
        16384.. => graphics("x", 60, "default"),
        12000.. => graphics("s", 60, "3000"),
        8000.. => graphics("s", 60, "2500"),
        6000.. => graphics("s", 30, "1500"),
        _ => graphics("s", 30, "1024"),
    };

    let snapshot = json!({
        "game_dir": settings.game_folder.as_deref().and_then(std::path::Path::to_str).unwrap_or_default(),
        "larp_dir": settings.runtime_folder.as_deref().and_then(std::path::Path::to_str).unwrap_or_default(),
        "profile": settings.profile,
        "frame_rate": settings.frame_rate.to_string(),
        "stream_budget": settings.stream_budget,
        "kb_enabled": settings.kb_enabled,
        "mouse_camera": settings.mouse_camera,
        "skip_intro": settings.skip_intro,
        "auto_backup": settings.auto_backup,
        "background": settings.background,
        "profiles": settings.profiles,
        "active_profile": settings.active_profile,
    });
    let mut bytes = serde_json::to_vec_pretty(&snapshot)
        .map_err(|error| file_error("encode", SNAPSHOT_FILE.as_ref(), error))?;
    bytes.push(b'\n');
    save_patch_with_snapshot(settings, patch, Some((SNAPSHOT_FILE, bytes)))
}

fn previous_graphics(settings: &Settings) -> Result<SettingsPatch, LauncherError> {
    let path = settings
        .app_data()
        .ok_or("Launcher data folder is unavailable.")?
        .join(SNAPSHOT_FILE);
    let bytes = read_optional(&path)?.ok_or("No settings have been saved by Auto-optimize.")?;
    let mut json = parse_json(&path, &bytes)?;
    if !json.contains_key("profile")
        || !json.contains_key("frame_rate")
        || !(json.contains_key("stream_budget") || json.contains_key("stream_auto"))
    {
        return Err("The pre-optimize settings file is incomplete.".into());
    }
    json.remove("game_dir");
    json.remove("larp_dir");
    let previous = settings_from_json(None, &json)?;
    Ok(graphics(
        &previous.profile,
        previous.frame_rate,
        &previous.stream_budget,
    ))
}

pub fn has_previous_graphics(settings: &Settings) -> bool {
    previous_graphics(settings).is_ok()
}

pub fn restore_previous_graphics(settings: &Settings) -> Result<Settings, LauncherError> {
    save_patch(settings, previous_graphics(settings)?)
}
