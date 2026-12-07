use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use time::{Duration, OffsetDateTime, PrimitiveDateTime, macros::format_description};

use crate::profiles::{check_directory, path_error};
use crate::settings::{LauncherError, is_link};

const PARTS: [&str; 2] = ["saves", "storage"];
const ARCHIVED: &str = "ARCHIVED";
const KEEP_AUTO: usize = 20;

pub type SnapshotId = String;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SnapshotKind {
    Auto,
    Manual,
    PreRestore,
}

impl SnapshotKind {
    fn prefix(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Manual => "manual",
            Self::PreRestore => "pre-restore",
        }
    }

    fn from_id(id: &str) -> Option<(Self, &str)> {
        [Self::Auto, Self::Manual, Self::PreRestore]
            .into_iter()
            .find_map(|kind| {
                let stamp = id.strip_prefix(kind.prefix())?.strip_prefix('-')?;
                PrimitiveDateTime::parse(stamp, &stamp_format()).ok()?;
                Some((kind, stamp))
            })
    }
}

fn stamp_format() -> impl time::formatting::Formattable + time::parsing::Parsable {
    format_description!("[year][month][day]-[hour][minute][second]")
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub id: SnapshotId,
    pub kind: SnapshotKind,
    pub stamp: String,
    pub archived: bool,
}

fn entries(path: &Path) -> Result<Vec<PathBuf>, LauncherError> {
    fs::read_dir(path)
        .and_then(|entries| {
            entries
                .map(|entry| entry.map(|entry| entry.path()))
                .collect()
        })
        .map_err(|error| path_error("list", path, error))
}

fn container_dir(data: &Path) -> Result<PathBuf, LauncherError> {
    let preferred = data.join("7952987A");
    if !check_directory(data)? || check_directory(&preferred.join("saves"))? {
        return Ok(preferred);
    }
    let mut candidates = entries(data)?;
    candidates.sort();
    for candidate in candidates {
        let metadata = fs::symlink_metadata(&candidate)
            .map_err(|error| path_error("inspect", &candidate, error))?;
        if metadata.is_dir() && !is_link(&metadata) && check_directory(&candidate.join("saves"))? {
            return Ok(candidate);
        }
    }
    Ok(preferred)
}

fn copy_tree(source: &Path, target: &Path) -> Result<(), LauncherError> {
    fs::create_dir(target).map_err(|error| path_error("create", target, error))?;
    for entry in entries(source)? {
        let metadata =
            fs::symlink_metadata(&entry).map_err(|error| path_error("inspect", &entry, error))?;
        let target = target.join(entry.file_name().expect("directory entry has a name"));
        if is_link(&metadata) {
            return Err(path_error(
                "copy",
                &entry,
                "The file points to another location.",
            ));
        }
        if metadata.is_dir() {
            copy_tree(&entry, &target)?;
        } else if metadata.is_file() {
            fs::copy(&entry, &target).map_err(|error| path_error("copy", &entry, error))?;
        } else {
            return Err(path_error("copy", &entry, "Expected a file or folder."));
        }
    }
    Ok(())
}

fn copy_pair(source: &Path, target: &Path) -> Result<(), LauncherError> {
    for part in PARTS {
        let directory = source.join(part);
        if check_directory(&directory)? {
            copy_tree(&directory, &target.join(part))?;
        }
    }
    Ok(())
}

pub fn snapshot(
    data_dir: &Path,
    snapshot_root: &Path,
    kind: SnapshotKind,
) -> Result<SnapshotId, LauncherError> {
    let container = container_dir(data_dir)?;
    check_directory(snapshot_root)?;
    if kind != SnapshotKind::PreRestore
        && !check_directory(&container.join("saves"))?
        && !check_directory(&container.join("storage"))?
    {
        return Err(LauncherError(
            "There are no saves to back up for this profile.".into(),
        ));
    }
    fs::create_dir_all(snapshot_root)
        .map_err(|error| path_error("create", snapshot_root, error))?;
    let stage = tempfile::Builder::new()
        .prefix(".snapshot-")
        .tempdir_in(snapshot_root)
        .map_err(|error| path_error("prepare a backup in", snapshot_root, error))?;
    copy_pair(&container, stage.path())?;
    let now = OffsetDateTime::now_local().unwrap_or_else(|_| OffsetDateTime::now_utc());
    for second in 0..3600 {
        let stamp = (now + Duration::seconds(second))
            .format(&stamp_format())
            .map_err(|error| LauncherError(format!("Cannot make a backup timestamp. {error}")))?;
        let id = format!("{}-{stamp}", kind.prefix());
        let target = snapshot_root.join(&id);
        if target
            .try_exists()
            .map_err(|error| path_error("inspect", &target, error))?
        {
            continue;
        }
        match fs::rename(stage.path(), &target) {
            Ok(()) => {
                if kind == SnapshotKind::Auto {
                    prune(snapshot_root)?;
                }
                return Ok(id);
            }
            Err(_) if target.exists() => continue,
            Err(error) => return Err(path_error("finish the backup in", &target, error)),
        }
    }
    Err(LauncherError("Cannot create a unique backup name.".into()))
}

pub fn list(snapshot_root: &Path) -> Result<Vec<Snapshot>, LauncherError> {
    let mut snapshots = Vec::new();
    if !check_directory(snapshot_root)? {
        return Ok(snapshots);
    }
    for path in entries(snapshot_root)? {
        let Some(id) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        let Some((kind, stamp)) = SnapshotKind::from_id(id) else {
            continue;
        };
        let metadata =
            fs::symlink_metadata(&path).map_err(|error| path_error("inspect", &path, error))?;
        if metadata.is_dir() && !is_link(&metadata) {
            snapshots.push(Snapshot {
                id: id.into(),
                kind,
                stamp: stamp.into(),
                archived: marker_exists(&path)?,
            });
        }
    }
    snapshots.sort_by(|first, second| {
        second
            .archived
            .cmp(&first.archived)
            .then_with(|| second.stamp.cmp(&first.stamp))
            .then_with(|| first.id.cmp(&second.id))
    });
    Ok(snapshots)
}

fn prune(snapshot_root: &Path) -> Result<(), LauncherError> {
    for snapshot in list(snapshot_root)?
        .into_iter()
        .filter(|backup| backup.kind == SnapshotKind::Auto && !backup.archived)
        .skip(KEEP_AUTO)
    {
        let path = snapshot_root.join(snapshot.id);
        if check_directory(&path)? && !marker_exists(&path)? {
            fs::remove_dir_all(&path)
                .map_err(|error| path_error("remove the old backup at", &path, error))?;
        }
    }
    Ok(())
}

fn marker_exists(path: &Path) -> Result<bool, LauncherError> {
    let marker = path.join(ARCHIVED);
    match fs::symlink_metadata(&marker) {
        Ok(metadata) if metadata.is_file() && !is_link(&metadata) => Ok(true),
        Ok(_) => Err(path_error("use", &marker, "Expected a regular file.")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(path_error("inspect", &marker, error)),
    }
}

fn snapshot_path(root: &Path, id: &SnapshotId) -> Result<PathBuf, LauncherError> {
    if SnapshotKind::from_id(id).is_some() {
        let path = root.join(id);
        if check_directory(&path)? {
            return Ok(path);
        }
    }
    Err(LauncherError("That backup is unavailable.".into()))
}

pub fn set_archived(root: &Path, id: &SnapshotId, archived: bool) -> Result<(), LauncherError> {
    let path = snapshot_path(root, id)?;
    let marker = path.join(ARCHIVED);
    match (archived, marker_exists(&path)?) {
        (true, false) => fs::File::create_new(&marker).map(|_| ()),
        (false, true) => fs::remove_file(&marker),
        _ => Ok(()),
    }
    .map_err(|error| path_error("change the archive status of", &path, error))
}

pub fn restore(
    data_dir: &Path,
    snapshot_root: &Path,
    id: &SnapshotId,
) -> Result<(), LauncherError> {
    restore_with_checkpoint(data_dir, snapshot_root, id, || Ok(()))
}

pub fn restore_with_checkpoint(
    data_dir: &Path,
    snapshot_root: &Path,
    id: &SnapshotId,
    after_first_change: impl FnOnce() -> Result<(), LauncherError>,
) -> Result<(), LauncherError> {
    let source = snapshot_path(snapshot_root, id)?;
    let live = container_dir(data_dir)?;
    fs::create_dir_all(&live).map_err(|error| path_error("create", &live, error))?;
    let stage = tempfile::Builder::new()
        .prefix(".restore-")
        .tempdir_in(&live)
        .map_err(|error| path_error("prepare a restore in", &live, error))?;
    let incoming = stage.path().join("incoming");
    let previous = stage.path().join("previous");
    for path in [&incoming, &previous] {
        fs::create_dir(path).map_err(|error| path_error("create", path, error))?;
    }
    copy_pair(&source, &incoming)?;
    let backup = snapshot(data_dir, snapshot_root, SnapshotKind::PreRestore)?;

    let mut moved = [false; 2];
    let mut installed = [false; 2];
    let mut checkpoint = Some(after_first_change);
    let result: Result<(), LauncherError> = (|| {
        for (index, part) in PARTS.into_iter().enumerate() {
            let target = live.join(part);
            if check_directory(&target)? {
                move_folder(&target, &previous.join(part))?;
                moved[index] = true;
            }
            let copy = incoming.join(part);
            if copy.is_dir() {
                move_folder(&copy, &target)?;
                installed[index] = true;
            }
            if (moved[index] || installed[index])
                && let Some(checkpoint) = checkpoint.take()
            {
                checkpoint()?;
            }
        }
        Ok(())
    })();

    if let Err(mut error) = result {
        let mut rollback_failed = false;
        for (index, part) in PARTS.into_iter().enumerate().rev() {
            let target = live.join(part);
            let rollback = (|| {
                if installed[index] {
                    move_folder(&target, &incoming.join(part))?;
                }
                if moved[index] {
                    move_folder(&previous.join(part), &target)?;
                }
                Ok::<(), LauncherError>(())
            })();
            if let Err(rollback_error) = rollback {
                rollback_failed = true;
                error.0.push_str(&format!(" {rollback_error}"));
            }
        }
        if rollback_failed {
            error.0.push_str(&format!(
                " The pre-restore backup is {backup}. The staged files remain in {}.",
                stage.keep().display()
            ));
        }
        return Err(error);
    }
    Ok(())
}

fn move_folder(from: &Path, to: &Path) -> Result<(), LauncherError> {
    fs::rename(from, to).map_err(|error| path_error("move", from, error))
}
