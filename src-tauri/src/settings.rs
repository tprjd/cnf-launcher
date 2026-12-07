use std::fmt;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tempfile::NamedTempFile;

use crate::launch::{self, PS5_PRO, PS5_PRO_UNAVAILABLE};

mod discovery;
pub use discovery::discover;

mod graphics;
pub use graphics::{GraphicsChoice, has_previous_graphics, optimize, restore_previous_graphics};

const JSON_FILE: &str = "launcher.json";
const OPTIONS_FILE: &str = "options.ini";
const CONTROLS_FILE: &str = "controls.ini";
const GAME_PATH_FILE: &str = "game-dir.txt";

#[derive(Debug, Serialize)]
#[serde(transparent)]
pub struct LauncherError(pub String);

impl fmt::Display for LauncherError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

impl std::error::Error for LauncherError {}

impl From<&str> for LauncherError {
    fn from(message: &str) -> Self {
        Self(message.into())
    }
}

impl From<String> for LauncherError {
    fn from(message: String) -> Self {
        Self(message)
    }
}

fn file_error(action: &str, path: &Path, error: impl fmt::Display) -> LauncherError {
    LauncherError(format!("Cannot {action} {}. {error}", path.display()))
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FolderKind {
    Game,
    Runtime,
}

impl FolderKind {
    pub fn marker(self) -> &'static str {
        match self {
            Self::Game => crate::launch::GAME_EXE,
            Self::Runtime => crate::launch::RUNTIME_EXE,
        }
    }

    pub fn is_valid(self, path: &Path) -> bool {
        path.is_absolute() && path.join(self.marker()).is_file()
    }

    pub fn validate(self, path: &Path) -> Result<(), LauncherError> {
        if self.is_valid(path) {
            return Ok(());
        }
        Err(LauncherError(format!(
            "Cannot use {}. Choose a folder that contains {} and is accessible.",
            path.display(),
            self.marker()
        )))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlayerProfile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub avatar: String,
}

impl Default for PlayerProfile {
    fn default() -> Self {
        Self {
            id: "default".into(),
            name: "Player 1".into(),
            avatar: String::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(skip)]
    app_data: Option<PathBuf>,
    pub game_folder: Option<PathBuf>,
    pub runtime_folder: Option<PathBuf>,
    pub runtime_version: Option<String>,
    #[serde(skip)]
    ps5_pro_executable_hash: Option<String>,
    pub profile: String,
    pub frame_rate: u32,
    pub stream_budget: String,
    pub kb_enabled: bool,
    pub mouse_camera: String,
    pub skip_intro: bool,
    pub auto_backup: bool,
    pub background: String,
    pub profiles: Vec<PlayerProfile>,
    pub active_profile: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            app_data: None,
            game_folder: None,
            runtime_folder: None,
            runtime_version: None,
            ps5_pro_executable_hash: None,
            profile: "s".into(),
            frame_rate: 60,
            stream_budget: "default".into(),
            kb_enabled: false,
            mouse_camera: "direct".into(),
            skip_intro: true,
            auto_backup: true,
            background: String::new(),
            profiles: vec![PlayerProfile::default()],
            active_profile: "default".into(),
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    #[serde(skip_deserializing)]
    pub game_folder: Option<PathBuf>,
    #[serde(skip_deserializing)]
    pub runtime_folder: Option<PathBuf>,
    #[serde(skip_deserializing)]
    pub ps5_pro_executable_hash: Option<String>,
    pub profile: Option<String>,
    pub frame_rate: Option<u32>,
    pub stream_budget: Option<String>,
    pub kb_enabled: Option<bool>,
    pub mouse_camera: Option<String>,
    pub skip_intro: Option<bool>,
    pub auto_backup: Option<bool>,
    #[serde(skip_deserializing)]
    pub background: Option<String>,
    #[serde(skip_deserializing)]
    pub profiles: Option<Vec<PlayerProfile>>,
    #[serde(skip_deserializing)]
    pub active_profile: Option<String>,
}

fn read_optional(path: &Path) -> Result<Option<Vec<u8>>, LauncherError> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(file_error("read", path, error)),
    }
}

fn parse_json(path: &Path, bytes: &[u8]) -> Result<Map<String, Value>, LauncherError> {
    if bytes.is_empty() {
        return Ok(Map::new());
    }
    let bytes = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes);
    serde_json::from_slice(bytes).map_err(|error| file_error("read", path, error))
}

fn json_path(json: &Map<String, Value>, key: &str) -> Option<PathBuf> {
    let path = json.get(key)?.as_str()?.trim();
    (!path.is_empty()).then(|| PathBuf::from(path))
}

fn parse_frame_rate(text: &str) -> Option<u32> {
    match text.trim() {
        "30" => Some(30),
        "40" => Some(40),
        "60" => Some(60),
        _ => None,
    }
}

fn valid_budget(text: &str) -> bool {
    text.eq_ignore_ascii_case("default")
        || (!text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit()))
}

fn limited_text(path: &Path) -> Option<String> {
    let mut buffer = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(4096)
        .read_to_end(&mut buffer)
        .ok()?;
    Some(String::from_utf8_lossy(&buffer).into_owned())
}

pub fn runtime_version(runtime: &Path) -> Option<String> {
    let text = limited_text(&runtime.join("BUILD.txt"))?;
    text.match_indices('v').find_map(|(start, _)| {
        let version = &text[start + 1..];
        let mut length = 1;
        let mut rest = version;
        for i in 0..3 {
            let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
            if digits == 0 {
                return None;
            }
            length += digits;
            rest = &rest[digits..];
            if i < 2 {
                rest = rest.strip_prefix('.')?;
                length += 1;
            }
        }
        Some(text[start..start + length].to_owned())
    })
}

pub fn load(app_data: &Path) -> Result<Settings, LauncherError> {
    let path = app_data.join(JSON_FILE);
    let json = parse_json(&path, &read_optional(&path)?.unwrap_or_default())?;
    settings_from_json(Some(app_data.to_path_buf()), &json)
}

fn settings_from_json(
    app_data: Option<PathBuf>,
    json: &Map<String, Value>,
) -> Result<Settings, LauncherError> {
    let mut settings = Settings {
        app_data,
        game_folder: json_path(json, "game_dir"),
        runtime_folder: json_path(json, "larp_dir"),
        ps5_pro_executable_hash: json
            .get("ps5_pro_executable_hash")
            .and_then(Value::as_str)
            .map(str::to_owned),
        ..Settings::default()
    };
    if let Some(profile @ ("x" | PS5_PRO)) = json.get("profile").and_then(Value::as_str) {
        settings.profile = profile.into();
    }
    if matches!(
        json.get("mouse_camera").and_then(Value::as_str),
        Some("stick" | "0" | "off")
    ) {
        settings.mouse_camera = "stick".into();
    }
    if let Some(rate) = json.get("frame_rate").and_then(|value| {
        value.as_str().and_then(parse_frame_rate).or_else(|| {
            value
                .as_u64()
                .and_then(|number| parse_frame_rate(&number.to_string()))
        })
    }) {
        settings.frame_rate = rate;
    }
    let legacy_mb = json
        .get("stream_mb")
        .and_then(|value| value.as_u64().or_else(|| value.as_str()?.parse().ok()));
    let legacy_budget = match json.get("stream_auto").and_then(Value::as_bool) {
        Some(true) => Some("default".into()),
        Some(false) => Some(
            legacy_mb
                .filter(|mb| (500..=10000).contains(mb))
                .unwrap_or(2500)
                .to_string(),
        ),
        None => json
            .get("stream_budget")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| valid_budget(value))
            .map(str::to_ascii_lowercase),
    };
    if let Some(budget) = legacy_budget {
        settings.stream_budget = budget;
    }
    settings.kb_enabled = json
        .get("kb_enabled")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    settings.skip_intro = json
        .get("skip_intro")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    settings.auto_backup = json
        .get("auto_backup")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    settings.background = json
        .get("background")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .to_owned();
    if let Some(profiles) = json.get("profiles").and_then(Value::as_array) {
        settings.profiles = profiles
            .iter()
            .filter_map(|value| serde_json::from_value::<PlayerProfile>(value.clone()).ok())
            .filter(|profile| crate::profiles::valid_id(&profile.id))
            .collect();
        if !settings
            .profiles
            .iter()
            .any(|profile| profile.id == "default")
        {
            settings.profiles.insert(0, PlayerProfile::default());
        }
    }
    if let Some(active) = json.get("active_profile").and_then(Value::as_str)
        && settings.profiles.iter().any(|profile| profile.id == active)
    {
        settings.active_profile = active.to_owned();
    }
    if let Some(avatar) = json.get("avatar").and_then(Value::as_str)
        && let Some(profile) = settings
            .profiles
            .iter_mut()
            .find(|profile| profile.id == settings.active_profile)
    {
        profile.avatar = avatar.trim().to_owned();
    }
    settings.refresh_runtime()?;
    Ok(settings)
}

impl Settings {
    pub(crate) fn supports_ps5_pro(&self) -> bool {
        let Some(expected) = &self.ps5_pro_executable_hash else {
            return false;
        };
        self.runtime_folder
            .as_deref()
            .filter(|runtime| FolderKind::Runtime.is_valid(runtime))
            .and_then(launch::executable_hash)
            .is_some_and(|actual| actual == *expected)
    }

    pub(crate) fn app_data(&self) -> Option<&Path> {
        self.app_data.as_deref()
    }

    pub fn refresh_runtime(&mut self) -> Result<(), LauncherError> {
        self.runtime_version = None;
        let Some(runtime) = self
            .runtime_folder
            .as_deref()
            .filter(|path| FolderKind::Runtime.is_valid(path))
        else {
            return Ok(());
        };
        let options = read_optional(&runtime.join(OPTIONS_FILE))?.unwrap_or_default();
        let controls = read_optional(&runtime.join(CONTROLS_FILE))?.unwrap_or_default();
        if let Some(rate) = ini_value(&options, "frame_rate") {
            self.frame_rate = parse_frame_rate(rate).unwrap_or(60);
        }
        if let Some(budget) =
            ini_value(&options, "stream_budget").filter(|value| valid_budget(value))
        {
            self.stream_budget = budget.to_ascii_lowercase();
        }
        self.kb_enabled = match ini_value(&controls, "enabled") {
            Some("1") => true,
            Some("0") => false,
            _ => self.kb_enabled,
        };
        if self.game_folder.is_none() {
            self.game_folder = limited_text(&runtime.join(GAME_PATH_FILE)).and_then(|text| {
                let path = text.trim_start_matches('\u{feff}').lines().next()?.trim();
                (!path.is_empty()).then(|| PathBuf::from(path))
            });
        }
        self.runtime_version = runtime_version(runtime);
        Ok(())
    }
}

fn ini_value_span(line: &[u8], key: &str) -> Option<std::ops::Range<usize>> {
    let line = line.strip_suffix(b"\n").unwrap_or(line);
    let line = line.strip_suffix(b"\r").unwrap_or(line);
    let start = if line.starts_with(&[0xef, 0xbb, 0xbf]) {
        3
    } else {
        0
    };
    let end = line
        .iter()
        .position(|byte| matches!(byte, b';' | b'#'))
        .unwrap_or(line.len());
    let bytes = line.get(start..end)?;
    let eq = bytes.iter().position(|byte| *byte == b'=')?;
    if !bytes[..eq]
        .trim_ascii()
        .eq_ignore_ascii_case(key.as_bytes())
    {
        return None;
    }
    let value = &bytes[eq + 1..];
    let begin = start + eq + 1 + (value.len() - value.trim_ascii_start().len());
    Some(begin..begin + value.trim_ascii().len())
}

fn ini_value<'a>(bytes: &'a [u8], key: &str) -> Option<&'a str> {
    let (line, span) = bytes
        .split_inclusive(|byte| *byte == b'\n')
        .filter_map(|line| ini_value_span(line, key).map(|span| (line, span)))
        .next_back()?;
    std::str::from_utf8(&line[span]).ok()
}

fn set_ini_value(bytes: &mut Vec<u8>, key: &str, value: &str) {
    let mut offset = 0;
    let mut span = None;
    for line in bytes.split_inclusive(|byte| *byte == b'\n') {
        if let Some(range) = ini_value_span(line, key) {
            span = Some(offset + range.start..offset + range.end);
        }
        offset += line.len();
    }
    if let Some(span) = span {
        bytes.splice(span, value.bytes());
    } else {
        let newline = if bytes.windows(2).any(|pair| pair == b"\r\n") {
            b"\r\n".as_slice()
        } else {
            b"\n"
        };
        if !bytes.is_empty() && bytes.as_slice() != [0xef, 0xbb, 0xbf] && !bytes.ends_with(b"\n") {
            bytes.extend_from_slice(newline);
        }
        bytes.extend_from_slice(format!("{key} = {value}").as_bytes());
        bytes.extend_from_slice(newline);
    }
}

pub fn save_patch(current: &Settings, patch: SettingsPatch) -> Result<Settings, LauncherError> {
    save_patch_with_snapshot(current, patch, None)
}

fn save_patch_with_snapshot(
    current: &Settings,
    mut patch: SettingsPatch,
    snapshot: Option<(&str, Vec<u8>)>,
) -> Result<Settings, LauncherError> {
    let app_data = current.app_data.as_ref().ok_or_else(|| {
        LauncherError("Settings changes are unavailable without a launcher data folder.".into())
    })?;
    if patch
        .profile
        .as_deref()
        .is_some_and(|value| !matches!(value, "s" | "x" | PS5_PRO))
        || patch
            .frame_rate
            .is_some_and(|value| !matches!(value, 30 | 40 | 60))
        || patch
            .stream_budget
            .as_deref()
            .is_some_and(|value| !valid_budget(value))
        || patch
            .mouse_camera
            .as_deref()
            .is_some_and(|value| !matches!(value, "direct" | "stick"))
    {
        return Err(LauncherError("Choose a supported settings value.".into()));
    }
    if patch.profile.as_deref() == Some(PS5_PRO) && !current.supports_ps5_pro() {
        return Err(PS5_PRO_UNAVAILABLE.into());
    }

    let json_path = app_data.join(JSON_FILE);
    let json_original = read_optional(&json_path)?;
    let mut json = parse_json(&json_path, json_original.as_deref().unwrap_or_default())?;
    let previous_json = json.clone();

    let selected_game = patch.game_folder.is_some();
    let selected_runtime = patch.runtime_folder.is_some();
    if let Some(game) = patch.game_folder {
        FolderKind::Game.validate(&game)?;
        json.insert("game_dir".into(), json!(game));
    }
    if let Some(runtime) = patch.runtime_folder {
        FolderKind::Runtime.validate(&runtime)?;
        json.insert("larp_dir".into(), json!(runtime));
    }
    if (patch.profiles.is_some() || patch.active_profile.is_some())
        && json.remove("avatar").is_some()
    {
        patch
            .profiles
            .get_or_insert_with(|| current.profiles.clone());
    }
    for (key, value) in [
        ("profile", patch.profile.map(|value| json!(value))),
        (
            "ps5_pro_executable_hash",
            patch.ps5_pro_executable_hash.map(|value| json!(value)),
        ),
        ("mouse_camera", patch.mouse_camera.map(|value| json!(value))),
        ("skip_intro", patch.skip_intro.map(|value| json!(value))),
        ("auto_backup", patch.auto_backup.map(|value| json!(value))),
        ("background", patch.background.map(|value| json!(value))),
        (
            "active_profile",
            patch.active_profile.map(|value| json!(value)),
        ),
    ] {
        if let Some(value) = value {
            json.insert(key.into(), value);
        }
    }
    if let Some(profiles) = patch.profiles {
        let previous_profiles = json.get("profiles").and_then(Value::as_array);
        let profiles: Vec<_> = profiles
            .into_iter()
            .map(|profile| {
                let item = previous_profiles
                    .and_then(|items| {
                        items.iter().find(|item| {
                            item.get("id").and_then(Value::as_str) == Some(&profile.id)
                        })
                    })
                    .and_then(Value::as_object);
                let mut item = item.cloned().unwrap_or_default();
                item.insert("id".into(), json!(profile.id));
                item.insert("name".into(), json!(profile.name));
                item.insert("avatar".into(), json!(profile.avatar));
                item
            })
            .collect();
        json.insert("profiles".into(), json!(profiles));
    }

    let next = settings_from_json(Some(app_data.clone()), &json)?;
    let mut writes = Vec::new();
    if let Some((name, contents)) = snapshot {
        fs::create_dir_all(app_data).map_err(|error| file_error("create", app_data, error))?;
        let path = app_data.join(name);
        let previous = read_optional(&path)?;
        queue_write(&mut writes, path, previous, contents)?;
    }
    if patch.frame_rate.is_some() || patch.stream_budget.is_some() || patch.kb_enabled.is_some() {
        let runtime = next
            .runtime_folder
            .as_deref()
            .ok_or_else(|| LauncherError("Choose the CNF runtime folder first.".into()))?;
        FolderKind::Runtime.validate(runtime)?;
        if patch.frame_rate.is_some() || patch.stream_budget.is_some() {
            let frame_rate = patch.frame_rate.map(|rate| rate.to_string());
            let stream_budget = patch
                .stream_budget
                .map(|budget| budget.to_ascii_lowercase());
            queue_ini(
                &mut writes,
                runtime.join(OPTIONS_FILE),
                [
                    ("frame_rate", frame_rate.as_deref()),
                    ("stream_budget", stream_budget.as_deref()),
                ],
            )?;
        }
        if let Some(enabled) = patch.kb_enabled {
            queue_ini(
                &mut writes,
                runtime.join(CONTROLS_FILE),
                [("enabled", Some(if enabled { "1" } else { "0" }))],
            )?;
        }
    }
    if (selected_game || selected_runtime)
        && let Some(runtime) = next
            .runtime_folder
            .as_deref()
            .filter(|path| FolderKind::Runtime.is_valid(path))
        && let Some(game) = json
            .get("game_dir")
            .and_then(Value::as_str)
            .map(Path::new)
            .filter(|path| FolderKind::Game.is_valid(path))
    {
        let path = runtime.join(GAME_PATH_FILE);
        let previous = read_optional(&path)?;
        let replacement = format!("{}\n", game.display()).into_bytes();
        queue_write(&mut writes, path, previous, replacement)?;
    }
    if json != previous_json {
        let mut bytes = serde_json::to_vec_pretty(&json)
            .map_err(|error| file_error("encode", &json_path, error))?;
        bytes.push(b'\n');
        fs::create_dir_all(app_data).map_err(|error| file_error("create", app_data, error))?;
        queue_write(&mut writes, json_path, json_original, bytes)?;
    }

    commit_writes(writes)?;
    load(app_data)
}

fn queue_ini<const N: usize>(
    writes: &mut Vec<PendingWrite>,
    path: PathBuf,
    patch: [(&str, Option<&str>); N],
) -> Result<(), LauncherError> {
    let previous = read_optional(&path)?;
    let mut replacement = previous.clone().unwrap_or_default();
    for (key, value) in patch {
        if let Some(value) = value {
            set_ini_value(&mut replacement, key, value);
        }
    }
    queue_write(writes, path, previous, replacement)
}

struct PendingWrite {
    path: PathBuf,
    previous: Option<Vec<u8>>,
    replacement: Vec<u8>,
    staged: NamedTempFile,
}

fn stage(path: &Path, contents: &[u8]) -> Result<NamedTempFile, LauncherError> {
    let parent = path.parent().expect("settings path has a parent");
    let mut temp =
        NamedTempFile::new_in(parent).map_err(|error| file_error("prepare", path, error))?;
    temp.write_all(contents)
        .and_then(|()| temp.as_file().sync_all())
        .map_err(|error| file_error("prepare", path, error))?;
    Ok(temp)
}

fn queue_write(
    writes: &mut Vec<PendingWrite>,
    path: PathBuf,
    previous: Option<Vec<u8>>,
    replacement: Vec<u8>,
) -> Result<(), LauncherError> {
    if previous.as_deref() == Some(replacement.as_slice()) {
        return Ok(());
    }
    if fs::symlink_metadata(&path).is_ok_and(|metadata| is_link(&metadata)) {
        return Err(file_error(
            "replace",
            &path,
            "The file points to another location.",
        ));
    }
    let staged = stage(&path, &replacement)?;
    writes.push(PendingWrite {
        path,
        previous,
        replacement,
        staged,
    });
    Ok(())
}

fn commit_writes(writes: Vec<PendingWrite>) -> Result<(), LauncherError> {
    let mut committed: Vec<(PathBuf, Option<Vec<u8>>, Vec<u8>)> = Vec::new();
    for write in writes {
        let result = read_optional(&write.path).and_then(|current| {
            if current != write.previous {
                return Err(file_error(
                    "save",
                    &write.path,
                    "The file changed while saving. Try again.",
                ));
            }
            write
                .staged
                .persist(&write.path)
                .map_err(|error| file_error("save", &write.path, error.error))?;
            Ok(())
        });
        if let Err(mut error) = result {
            for (path, previous, replacement) in committed.into_iter().rev() {
                if let Err(restore_error) = restore(&path, previous, replacement) {
                    error.0.push_str(&format!(" {restore_error}"));
                }
            }
            return Err(error);
        }
        committed.push((write.path, write.previous, write.replacement));
    }
    Ok(())
}

fn restore(
    path: &Path,
    previous: Option<Vec<u8>>,
    replacement: Vec<u8>,
) -> Result<(), LauncherError> {
    if read_optional(path)? != Some(replacement) {
        return Err(file_error(
            "restore",
            path,
            "The file changed after saving.",
        ));
    }
    if let Some(previous) = previous {
        stage(path, &previous)?
            .persist(path)
            .map_err(|error| file_error("restore", path, error.error))?;
    } else {
        fs::remove_file(path).map_err(|error| file_error("restore", path, error))?;
    }
    Ok(())
}

pub(crate) fn is_link(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    metadata.file_type().is_symlink()
}
