use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use super::{AppState, LauncherState};
use crate::profiles::{self, check_directory, path_error};
use crate::saves::{self, Snapshot, SnapshotId, SnapshotKind};
use crate::settings::{self, LauncherError, Settings, SettingsPatch, is_link};

const MAX_PICTURE_BYTES: u64 = 40 * 1024 * 1024;
const MAX_AVATAR_DATA_URL: usize = 2 * 1024 * 1024;

impl AppState {
    fn set_profile_picture(
        settings: &mut Settings,
        id: &str,
        picture: String,
    ) -> Result<(), LauncherError> {
        profiles::find(settings, id)?;
        let mut profiles = settings.profiles.clone();
        if let Some(profile) = profiles.iter_mut().find(|profile| profile.id == id) {
            profile.avatar = picture;
        }
        *settings = settings::save_patch(
            settings,
            SettingsPatch {
                profiles: Some(profiles),
                ..Default::default()
            },
        )?;
        Ok(())
    }
}

async fn run_profile_action<T: Send + 'static>(
    app: AppHandle,
    action: impl FnOnce(&AppState) -> Result<T, LauncherError> + Send + 'static,
) -> Result<T, LauncherError> {
    tauri::async_runtime::spawn_blocking(move || action(&app.state::<AppState>()))
        .await
        .map_err(|_| LauncherError("Cannot finish the profile action.".into()))?
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum ProfileAction {
    Create { name: String },
    Switch { id: String },
    Remove { id: String },
    Preset { id: String, preset: AvatarPreset },
    Crop { id: String, picture: String },
    ClearBackground,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AvatarPreset {
    Default,
    Jason,
    Lucia,
}

#[tauri::command]
pub async fn change_profile(
    app: AppHandle,
    change: ProfileAction,
) -> Result<LauncherState, LauncherError> {
    run_profile_action(app.clone(), move |state| state.change_profile(change)).await?;
    app.state::<AppState>().launcher_state()
}

impl AppState {
    pub fn change_profile(&self, change: ProfileAction) -> Result<(), LauncherError> {
        self.with_settings(
            !matches!(change, ProfileAction::ClearBackground),
            move |settings| {
                match change {
                    ProfileAction::Create { name } => {
                        *settings =
                            settings::save_patch(settings, profiles::create(settings, &name)?)?;
                    }
                    ProfileAction::Switch { id } => {
                        *settings =
                            settings::save_patch(settings, profiles::switch(settings, &id)?)?;
                    }
                    ProfileAction::Remove { id } => remove_profile(settings, &id)?,
                    ProfileAction::Preset { id, preset } => {
                        let picture = match preset {
                            AvatarPreset::Default => "",
                            AvatarPreset::Jason => "preset:jason",
                            AvatarPreset::Lucia => "preset:lucia",
                        };
                        AppState::set_profile_picture(settings, &id, picture.into())?;
                    }
                    ProfileAction::Crop { id, picture } => save_crop(settings, &id, &picture)?,
                    ProfileAction::ClearBackground => {
                        *settings = settings::save_patch(
                            settings,
                            SettingsPatch {
                                background: Some(String::new()),
                                ..Default::default()
                            },
                        )?;
                    }
                }
                Ok(())
            },
        )
    }
}

fn remove_profile(settings: &mut Settings, id: &str) -> Result<(), LauncherError> {
    let (data, patch) = profiles::removal(settings, id)?;
    let Some(data) = data else {
        *settings = settings::save_patch(settings, patch)?;
        return Ok(());
    };
    let parent = data.parent().expect("profile data has a parent");
    let stage = tempfile::Builder::new()
        .prefix(".removed-profile-")
        .tempdir_in(parent)
        .map_err(|error| path_error("prepare removal of", &data, error))?;
    let staged = stage.path().join("data");
    fs::rename(&data, &staged).map_err(|error| path_error("stage removal of", &data, error))?;
    match settings::save_patch(settings, patch) {
        Ok(next) => *settings = next,
        Err(mut error) => {
            if let Err(restore_error) = fs::rename(&staged, &data) {
                error.0.push_str(&format!(
                    " Cannot put the profile saves back. They remain in {}. {restore_error}",
                    stage.keep().display()
                ));
            }
            return Err(error);
        }
    }
    let path = stage.path().to_owned();
    stage
        .close()
        .map_err(|error| path_error("remove the staged profile at", &path, error))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum SaveAction {
    Backup,
    Archive { id: SnapshotId, archived: bool },
    Restore { id: SnapshotId },
}

#[tauri::command]
pub async fn change_saves(app: AppHandle, change: SaveAction) -> Result<(), LauncherError> {
    run_profile_action(app, move |state| state.change_saves(change)).await
}

impl AppState {
    pub fn change_saves(&self, change: SaveAction) -> Result<(), LauncherError> {
        self.with_settings(
            !matches!(change, SaveAction::Archive { .. }),
            move |settings| {
                let root = profiles::snapshot_root(settings)?;
                match change {
                    SaveAction::Backup => {
                        saves::snapshot(
                            &profiles::checked_data_dir(settings)?,
                            &root,
                            SnapshotKind::Manual,
                        )?;
                    }
                    SaveAction::Archive { id, archived } => {
                        saves::set_archived(&root, &id, archived)?
                    }
                    SaveAction::Restore { id } => {
                        saves::restore(&profiles::checked_data_dir(settings)?, &root, &id)?;
                    }
                }
                Ok(())
            },
        )
    }
}

#[tauri::command]
pub async fn list_save_snapshots(app: AppHandle) -> Result<Vec<Snapshot>, LauncherError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state
            .require_live()
            .map_err(|error| LauncherError(error.into()))?;
        let settings = state.settings_guard()?;
        saves::list(&profiles::snapshot_root(&settings)?)
    })
    .await
    .map_err(|_| LauncherError("Cannot list save snapshots.".into()))?
}

#[derive(Serialize)]
pub struct SavedPictures {
    pub background: Option<String>,
    pub avatars: Vec<(String, String)>,
}

#[tauri::command]
pub async fn saved_pictures(app: AppHandle) -> Result<SavedPictures, LauncherError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state
            .require_live()
            .map_err(|error| LauncherError(error.into()))?;
        let settings = state.settings_guard()?.clone();
        let background = (!settings.background.is_empty())
            .then(|| picture_url(Path::new(&settings.background)).ok())
            .flatten();
        let avatars = settings
            .profiles
            .iter()
            .filter(|profile| !profile.avatar.is_empty() && !profile.avatar.starts_with("preset:"))
            .filter_map(|profile| {
                picture_url(Path::new(&profile.avatar))
                    .ok()
                    .map(|url| (profile.id.clone(), url))
            })
            .collect();
        Ok(SavedPictures {
            background,
            avatars,
        })
    })
    .await
    .map_err(|_| LauncherError("Cannot read the profile pictures.".into()))?
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PictureKind {
    Avatar,
    Background,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PickedPicture {
    Avatar { picture: String },
    Background,
}

#[tauri::command]
pub async fn pick_picture(
    window: WebviewWindow,
    kind: PictureKind,
) -> Result<Option<PickedPicture>, LauncherError> {
    let app = window.app_handle().clone();
    app.state::<AppState>()
        .require_live()
        .map_err(|error| LauncherError(error.into()))?;
    let path = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_title(match kind {
                PictureKind::Avatar => "Choose a profile picture",
                PictureKind::Background => "Choose a Play background",
            })
            .set_parent(&window)
            .add_filter("Pictures", &["png", "jpg", "jpeg", "webp"])
            .blocking_pick_file()
    })
    .await
    .map_err(|_| LauncherError("Cannot open the picture picker.".into()))?;

    let Some(path) = path else {
        return Ok(None);
    };
    let path = path
        .into_path()
        .map_err(|_| LauncherError("Choose a local picture.".into()))?;
    run_profile_action(app, move |state| {
        state.with_settings(matches!(kind, PictureKind::Avatar), |settings| {
            let picture = picture_url(&path)?;
            Ok(Some(match kind {
                PictureKind::Avatar => PickedPicture::Avatar { picture },
                PictureKind::Background => {
                    let path = path.to_str().ok_or_else(|| {
                        LauncherError("Choose a picture with a valid file name.".into())
                    })?;
                    *settings = settings::save_patch(
                        settings,
                        SettingsPatch {
                            background: Some(path.into()),
                            ..Default::default()
                        },
                    )?;
                    PickedPicture::Background
                }
            }))
        })
    })
    .await
}

fn picture_url(path: &Path) -> Result<String, LauncherError> {
    let kind = path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase);
    let kind = match kind.as_deref() {
        Some("png") => "png",
        Some("jpg" | "jpeg") => "jpeg",
        Some("webp") => "webp",
        _ => return Err(LauncherError("Choose a PNG, JPEG, or WebP picture.".into())),
    };
    if !path.is_absolute()
        || !fs::symlink_metadata(path).is_ok_and(|metadata| {
            metadata.is_file() && !is_link(&metadata) && metadata.len() <= MAX_PICTURE_BYTES
        })
    {
        return Err(LauncherError(
            "Choose a local picture no larger than 40 MiB.".into(),
        ));
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .and_then(|file| file.take(MAX_PICTURE_BYTES + 1).read_to_end(&mut bytes))
        .map_err(|error| path_error("read picture", path, error))?;
    if bytes.len() as u64 > MAX_PICTURE_BYTES || !picture_signature(&bytes, kind) {
        return Err(LauncherError("Cannot read the picture format.".into()));
    }
    Ok(format!(
        "data:image/{kind};base64,{}",
        STANDARD.encode(bytes)
    ))
}

fn picture_signature(bytes: &[u8], kind: &str) -> bool {
    match kind {
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpeg" => bytes.starts_with(b"\xff\xd8\xff"),
        "webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        _ => false,
    }
}

fn save_crop(settings: &mut Settings, id: &str, picture: &str) -> Result<(), LauncherError> {
    profiles::find(settings, id)?;
    let raw = picture
        .strip_prefix("data:image/png;base64,")
        .filter(|data| data.len() <= MAX_AVATAR_DATA_URL)
        .and_then(|data| STANDARD.decode(data).ok())
        .filter(|bytes| picture_signature(bytes, "png"))
        .ok_or_else(|| LauncherError("Cannot read the cropped picture.".into()))?;
    let config = settings
        .app_data()
        .ok_or_else(|| LauncherError("Cannot find the launcher data folder.".into()))?;
    fs::create_dir_all(config).map_err(|error| path_error("create", config, error))?;
    let directory = config
        .canonicalize()
        .map_err(|error| path_error("open", config, error))?
        .join("avatars");
    if !check_directory(&directory)? {
        fs::create_dir(&directory).map_err(|error| path_error("create", &directory, error))?;
    }
    let mut picture = tempfile::Builder::new()
        .prefix(&format!("{id}-"))
        .suffix(".png")
        .tempfile_in(&directory)
        .map_err(|error| path_error("prepare a profile picture in", &directory, error))?;
    picture
        .write_all(&raw)
        .and_then(|()| picture.as_file().sync_all())
        .map_err(|error| path_error("save the cropped picture in", &directory, error))?;
    let path: PathBuf = picture.path().to_owned();
    let setting = dunce_display_path(&path)
        .ok_or_else(|| LauncherError("Cannot save the picture path.".into()))?;
    let (_, path) = picture
        .keep()
        .map_err(|error| path_error("keep the profile picture at", &path, error.error))?;
    if let Err(error) = AppState::set_profile_picture(settings, id, setting) {
        let _ = fs::remove_file(path);
        return Err(error);
    }
    Ok(())
}

fn dunce_display_path(path: &Path) -> Option<String> {
    let path = path.to_str()?;
    if let Some(unc) = path.strip_prefix(r"\\?\UNC\") {
        return Some(format!(r"\\{unc}"));
    }
    Some(path.strip_prefix(r"\\?\").unwrap_or(path).to_owned())
}
