use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::settings::{FolderKind, LauncherError, PlayerProfile, Settings, SettingsPatch, is_link};

pub const DEFAULT: &str = "default";

pub fn valid_id(id: &str) -> bool {
    let stem = id.trim_end_matches(|character: char| character.is_ascii_digit());
    !id.is_empty()
        && id.len() <= 255
        && id
            .bytes()
            .all(|byte| matches!(byte, b'a'..=b'z' | b'0'..=b'9' | b'-'))
        && !matches!(id, "con" | "prn" | "aux" | "nul")
        && !(matches!(stem, "com" | "lpt") && id.len() == 4)
}

fn data_path(runtime: &Path, id: &str) -> PathBuf {
    if id == DEFAULT {
        return runtime.join("data");
    }
    runtime.join("profiles").join(id).join("data")
}

pub fn data_dir(settings: &Settings) -> PathBuf {
    let runtime = settings.runtime_folder.as_deref().unwrap_or(Path::new(""));
    let id = settings.active_profile.as_str();
    data_path(runtime, if valid_id(id) { id } else { DEFAULT })
}

pub fn checked_data_dir(settings: &Settings) -> Result<PathBuf, LauncherError> {
    let runtime = runtime(settings)?;
    let profile = find(settings, &settings.active_profile)?;
    let data = data_path(&runtime, &profile.id);
    check_directory(&data)?;
    Ok(data)
}

pub fn snapshot_root(settings: &Settings) -> Result<PathBuf, LauncherError> {
    let runtime = runtime(settings)?;
    let profile = find(settings, &settings.active_profile)?;
    let root = runtime.join("save-snapshots").join(&profile.id);
    check_directory(&root)?;
    Ok(root)
}

pub(crate) fn find<'a>(
    settings: &'a Settings,
    id: &str,
) -> Result<&'a PlayerProfile, LauncherError> {
    settings
        .profiles
        .iter()
        .find(|profile| profile.id == id && valid_id(id))
        .ok_or_else(|| LauncherError("That player profile is unavailable.".into()))
}

pub(crate) fn create(settings: &Settings, name: &str) -> Result<SettingsPatch, LauncherError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
        return Err(LauncherError(
            "Enter a profile name with 1 to 80 characters.".into(),
        ));
    }
    let lower = name.to_lowercase();
    let slug = lower
        .split(|character: char| !character.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    let base: String = if slug.is_empty() {
        "profile".into()
    } else {
        slug
    };
    if !valid_id(&base) || settings.profiles.iter().any(|profile| profile.id == base) {
        return Err(LauncherError("Choose a different profile name.".into()));
    }
    let mut id = base.clone();
    if settings.runtime_folder.is_some() {
        let runtime = runtime(settings)?;
        let mut suffix = 2;
        while settings.profiles.iter().any(|profile| profile.id == id)
            || check_directory(&runtime.join("save-snapshots").join(&id))?
            || check_directory(&data_path(&runtime, &id))?
        {
            id = format!("{base}-{suffix}");
            suffix += 1;
        }
    }
    let mut profiles = settings.profiles.clone();
    profiles.push(PlayerProfile {
        id: id.clone(),
        name: name.into(),
        avatar: String::new(),
    });
    Ok(SettingsPatch {
        profiles: Some(profiles),
        active_profile: Some(id),
        ..Default::default()
    })
}

pub(crate) fn switch(settings: &Settings, id: &str) -> Result<SettingsPatch, LauncherError> {
    find(settings, id)?;
    if settings.runtime_folder.is_some() {
        check_directory(&data_path(&runtime(settings)?, id))?;
    }
    Ok(SettingsPatch {
        active_profile: Some(id.into()),
        ..Default::default()
    })
}

pub(crate) fn removal(
    settings: &Settings,
    id: &str,
) -> Result<(Option<PathBuf>, SettingsPatch), LauncherError> {
    find(settings, id)?;
    if id == DEFAULT {
        return Err(LauncherError(
            "The default profile holds your original saves.".into(),
        ));
    }
    let data = if settings.runtime_folder.is_some() {
        let data = data_path(&runtime(settings)?, id);
        check_directory(&data)?.then_some(data)
    } else {
        None
    };
    Ok((
        data,
        SettingsPatch {
            profiles: Some(
                settings
                    .profiles
                    .iter()
                    .filter(|profile| profile.id != id)
                    .cloned()
                    .collect(),
            ),
            active_profile: (settings.active_profile == id).then(|| DEFAULT.into()),
            ..Default::default()
        },
    ))
}

fn runtime(settings: &Settings) -> Result<PathBuf, LauncherError> {
    let runtime = settings
        .runtime_folder
        .as_deref()
        .ok_or_else(|| LauncherError("Choose the CNF runtime folder first.".into()))?;
    FolderKind::Runtime.validate(runtime)?;
    runtime
        .canonicalize()
        .map_err(|error| path_error("open", runtime, error))
}

pub(crate) fn check_directory(path: &Path) -> Result<bool, LauncherError> {
    if !path.is_absolute()
        || path
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Err(path_error("use", path, "Choose an absolute folder path."));
    }
    let ancestors: Vec<_> = path.ancestors().collect();
    for ancestor in ancestors.into_iter().rev() {
        if !ancestor.has_root() {
            continue;
        }
        match fs::symlink_metadata(ancestor) {
            Ok(metadata) if metadata.is_dir() && !is_link(&metadata) => {}
            Ok(_) => {
                return Err(path_error(
                    "use",
                    ancestor,
                    "Expected a folder that does not point to another location.",
                ));
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            Err(error) => return Err(path_error("open", ancestor, error)),
        }
    }
    Ok(path.is_dir())
}

pub(crate) fn path_error(
    action: &str,
    path: &Path,
    error: impl std::fmt::Display,
) -> LauncherError {
    LauncherError(format!("Cannot {action} {}. {error}", path.display()))
}
