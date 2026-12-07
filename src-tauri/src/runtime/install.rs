use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tempfile::tempdir_in;
use zip::ZipArchive;

use super::{LauncherError, PackageKind, VerifiedPackage};
use crate::profiles::check_directory;
use crate::session::SessionManager;
use crate::settings::{FolderKind, is_link, runtime_version};

const TRANSACTION: &str = ".cnf-runtime-recovery";
const CLEANUP_RECORD: &str = ".cnf-runtime-cleanup.json";

impl From<io::Error> for LauncherError {
    fn from(error: io::Error) -> Self {
        Self(format!("Cannot complete the file operation. {error}"))
    }
}

impl From<zip::result::ZipError> for LauncherError {
    fn from(error: zip::result::ZipError) -> Self {
        Self(format!("Cannot read the CNF ZIP package. {error}"))
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum InstallErrorCode {
    ExistingRuntime,
    UnverifiedArchive,
    Other,
}

#[derive(Debug, Serialize)]
pub struct InstallError {
    pub code: InstallErrorCode,
    pub message: String,
}

impl std::fmt::Display for InstallError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for InstallError {}

impl<E: Into<LauncherError>> From<E> for InstallError {
    fn from(error: E) -> Self {
        Self {
            code: InstallErrorCode::Other,
            message: error.into().0,
        }
    }
}

#[derive(Clone, Copy, Serialize)]
pub struct InstallProgress {
    pub phase: &'static str,
    pub completed: usize,
    pub total: usize,
}

fn validate_name(name: &str) -> Result<(), LauncherError> {
    for part in name.split('/') {
        let upper = part.to_uppercase();
        let base = upper.split('.').next().unwrap_or("").trim_end();
        let device = matches!(
            base,
            "CON" | "NUL" | "AUX" | "PRN" | "CONIN$" | "CONOUT$" | "CLOCK$"
        ) || ["COM", "LPT"].iter().any(|prefix| {
            base.strip_prefix(prefix).is_some_and(|n| {
                matches!(
                    n,
                    "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            })
        });
        if part.is_empty()
            || part.ends_with(['.', ' '])
            || part
                .chars()
                .any(|ch| ch.is_control() || r#"\:*?"<>|~"#.contains(ch))
            || upper == TRANSACTION.to_ascii_uppercase()
            || upper == CLEANUP_RECORD.to_ascii_uppercase()
            || device
        {
            return Err(format!("Unsafe Windows package path: {name}").into());
        }
    }
    Ok(())
}

#[derive(Default)]
struct Payload {
    directories: BTreeSet<String>,
    files: Vec<String>,
}

fn unpack(
    verified: File,
    stage: &Path,
    progress: &mut impl FnMut(InstallProgress),
) -> Result<Payload, LauncherError> {
    let mut zip = ZipArchive::new(verified)?;
    zip.validate_header_consistency()?;

    let mut payload = Payload::default();
    let mut paths = BTreeMap::new();
    let mut entries = BTreeSet::new();
    let total = zip.len();
    for index in 0..total {
        let mut entry = zip.by_index(index)?;
        let name = entry.name()?.into_owned();
        let dir = entry.is_dir();
        let kind = entry.unix_mode().unwrap_or(0) & 0o170000;
        if entry.external_attributes() & 0x400 != 0
            || !(kind == 0 || kind == if dir { 0o040000 } else { 0o100000 })
        {
            return Err("The package contains a linked or special file.".into());
        }
        let name = name.strip_suffix('/').unwrap_or(&name);
        validate_name(name)?;
        let mut parts = name.split('/').peekable();
        if parts.peek().is_some_and(|s| s.eq_ignore_ascii_case("Larp")) {
            parts.next();
            if parts.peek().is_none() && !dir {
                return Err("Invalid Larp wrapper.".into());
            }
        }
        let mut rel = String::new();
        while let Some(part) = parts.next() {
            if !rel.is_empty() {
                rel.push('/');
            }
            rel.push_str(part);
            let is_dir = dir || parts.peek().is_some();
            let key = rel.to_uppercase();
            if let Some((old_name, old_kind)) = paths.insert(key, (rel.clone(), is_dir))
                && (old_name != rel || old_kind != is_dir)
            {
                return Err(format!("Conflicting Windows package paths at {rel}.").into());
            }
            if is_dir {
                payload.directories.insert(rel.clone());
            }
        }
        if !entries.insert(rel.clone()) {
            return Err(format!("Duplicate package entry: {rel}").into());
        }
        let target = stage.join(&rel);
        if dir {
            fs::create_dir_all(target)?;
        } else {
            fs::create_dir_all(target.parent().ok_or("Missing package folder.")?)?;
            let mut out = File::create_new(target)?;
            let length = io::copy(&mut entry, &mut out)?;
            if length != entry.size() {
                return Err("Incomplete runtime package entry.".into());
            }
            out.sync_all()?;
            payload.files.push(rel);
        }
        progress(InstallProgress {
            phase: "extracting",
            completed: index + 1,
            total,
        });
    }
    Ok(payload)
}

fn full_destination(runtime: &Path) -> Result<bool, InstallError> {
    let exists = check_directory(runtime)?;
    if exists && fs::read_dir(runtime)?.next().transpose()?.is_some() {
        if FolderKind::Runtime.is_valid(runtime) {
            return Err(InstallError {
                code: InstallErrorCode::ExistingRuntime,
                message: "This folder already contains a CNF runtime.".into(),
            });
        }
        return Err("Choose a new or empty folder for the full CNF runtime.".into());
    }
    Ok(exists)
}

pub fn apply(
    runtime: &Path,
    package: &VerifiedPackage,
    sessions: &SessionManager,
) -> Result<(), InstallError> {
    apply_with_progress(runtime, package, sessions, |_| {})
}

pub fn apply_with_progress(
    runtime: &Path,
    package: &VerifiedPackage,
    sessions: &SessionManager,
    mut progress: impl FnMut(InstallProgress),
) -> Result<(), InstallError> {
    apply_checked(runtime, package, sessions, None, &mut progress)
}

pub(crate) fn apply_checked(
    runtime: &Path,
    package: &VerifiedPackage,
    sessions: &SessionManager,
    selected: Option<&Path>,
    mut progress: impl FnMut(InstallProgress),
) -> Result<(), InstallError> {
    use std::path::Component;
    #[cfg(windows)]
    if !matches!(runtime.components().next(), Some(Component::Prefix(prefix))
        if matches!(prefix.kind(), std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_)))
    {
        return Err("Choose a local runtime folder on a drive.".into());
    }
    for component in runtime.components() {
        if let Component::Normal(name) = component {
            validate_name(
                name.to_str()
                    .ok_or("Choose a runtime folder with a valid Windows name.")?,
            )?;
        }
    }
    let parent = runtime
        .parent()
        .ok_or("Select a runtime folder below the drive root.")?;
    if !check_directory(parent)? {
        return Err("Choose a runtime folder in an existing parent folder.".into());
    }
    sessions.require_idle(runtime)?;
    match package.kind() {
        PackageKind::Full => {
            full_destination(runtime)?;
        }
        PackageKind::Update => {
            check_directory(runtime)?;
            if !regular_file(&runtime.join(crate::launch::RUNTIME_EXE))? {
                return Err("Choose a folder that contains bin/larp.exe for the update.".into());
            }
            if recovery_required(runtime)? {
                return Err("Recover the interrupted runtime update first.".into());
            }
        }
    }
    let work = tempdir_in(parent)?;
    let stage = work.path().join("payload");
    fs::create_dir(&stage)?;
    let verified = package.open_verified().map_err(|error| InstallError {
        code: InstallErrorCode::UnverifiedArchive,
        message: format!("Cannot verify the staged CNF package. {error}"),
    })?;
    let payload = unpack(verified, &stage, &mut progress)?;
    let build = runtime_version(&stage).ok_or("The package has no valid BUILD.txt.")?;
    if super::release::version(&build) != super::release::version(package.asset().tag()) {
        return Err("The package build does not match the verified release.".into());
    }
    if package.kind() == PackageKind::Update {
        return update(runtime, work, payload, &build, sessions, &mut progress).map_err(Into::into);
    }
    FolderKind::Runtime.validate(&stage)?;
    sessions.require_idle(runtime)?;
    if let Some(selected) = selected.filter(|path| *path != runtime) {
        sessions.require_idle(selected)?;
    }
    if full_destination(runtime)? {
        fs::remove_dir(runtime)?;
    }
    move_entry(&stage, runtime, false)?;
    Ok(())
}

#[cfg(windows)]
fn move_entry(from: &Path, to: &Path, replace: bool) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH, MoveFileExW,
    };
    let wide = |path: &Path| {
        path.as_os_str()
            .encode_wide()
            .chain([0])
            .collect::<Vec<_>>()
    };
    let flags = MOVEFILE_WRITE_THROUGH
        | if replace {
            MOVEFILE_REPLACE_EXISTING
        } else {
            0
        };
    if unsafe { MoveFileExW(wide(from).as_ptr(), wide(to).as_ptr(), flags) } == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
fn move_entry(from: &Path, to: &Path, replace: bool) -> io::Result<()> {
    if !replace && to.try_exists()? {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    fs::rename(from, to)
}

fn protected(path: &str) -> bool {
    let path = path.to_uppercase();
    let first = path.split('/').next().unwrap_or("");
    matches!(
        first,
        "OPTIONS.INI"
            | "CONTROLS.INI"
            | "LAUNCHER.JSON"
            | "GAME-DIR.TXT"
            | "DATA"
            | "PROFILES"
            | "SAVE-SNAPSHOTS"
            | "CACHE"
            | "LOGS"
    ) || path.split('/').any(|part| part.ends_with(".LOG"))
}

fn regular_file(path: &Path) -> Result<bool, LauncherError> {
    check_directory(path.parent().ok_or("Missing parent folder.")?)?;
    match fs::symlink_metadata(path) {
        Ok(meta) if !is_link(&meta) && meta.is_file() => Ok(true),
        Ok(_) => Err(format!("Expected a regular file at {}.", path.display()).into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.into()),
    }
}

pub fn recovery_required(runtime: &Path) -> Result<bool, LauncherError> {
    for name in [TRANSACTION, CLEANUP_RECORD] {
        match fs::symlink_metadata(runtime.join(name)) {
            Ok(_) => return Ok(true),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
    }
    Ok(false)
}

pub(crate) fn digest(path: &Path) -> Result<String, LauncherError> {
    let mut hash = Sha256::new();
    use std::io::Read;
    let mut file = File::open(path)?;
    let mut bytes = [0; 65536];
    loop {
        let n = file.read(&mut bytes)?;
        if n == 0 {
            break;
        }
        hash.update(&bytes[..n]);
    }
    Ok(hex::encode(hash.finalize()))
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Undo {
    runtime: std::path::PathBuf,
    created_dirs: Vec<String>,
    files: Vec<UndoFile>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct UndoFile {
    path: String,
    old_hash: Option<String>,
    new_hash: String,
}

fn backup(source: &Path, target: &Path) -> Result<String, LauncherError> {
    let mut file = File::create_new(target)?;
    io::copy(&mut File::open(source)?, &mut file)?;
    file.sync_all()?;
    digest(target)
}

fn update(
    runtime: &Path,
    work: tempfile::TempDir,
    payload: Payload,
    build: &str,
    sessions: &SessionManager,
    progress: &mut impl FnMut(InstallProgress),
) -> Result<(), LauncherError> {
    let root = work.path();
    let stage = root.join("payload");
    let backups = root.join("originals");
    fs::create_dir(&backups)?;
    let mut undo = Undo {
        runtime: runtime.to_owned(),
        created_dirs: Vec::new(),
        files: Vec::new(),
    };
    let planned_dirs = root.join("folders");
    fs::create_dir(&planned_dirs)?;
    for dir in payload.directories {
        if !protected(&dir) && !check_directory(&runtime.join(&dir))? {
            fs::create_dir(planned_dirs.join(undo.created_dirs.len().to_string()))?;
            undo.created_dirs.push(dir);
        }
    }
    for path in payload.files {
        if protected(&path) {
            continue;
        }
        let live = runtime.join(&path);
        let old_hash = if regular_file(&live)? {
            Some(backup(&live, &backups.join(undo.files.len().to_string()))?)
        } else {
            None
        };
        let new_hash = digest(&stage.join(&path))?;
        undo.files.push(UndoFile {
            path,
            old_hash,
            new_hash,
        });
    }
    let record = File::create_new(root.join("undo.json"))?;
    serde_json::to_writer(&record, &undo)
        .map_err(|error| format!("Cannot write update recovery data. {error}"))?;
    record.sync_all()?;
    drop(record);
    let transaction = runtime.join(TRANSACTION);
    sessions.require_idle(runtime)?;
    move_entry(root, &transaction, false)?;
    // The durable journal now owns this directory.
    let _ = work.keep();
    let stage = transaction.join("payload");
    for (index, dir) in undo.created_dirs.iter().enumerate() {
        sessions.require_idle(runtime)?;
        let dest = runtime.join(dir);
        check_directory(dest.parent().ok_or("Missing parent folder.")?)?;
        move_entry(
            &transaction.join("folders").join(index.to_string()),
            &dest,
            false,
        )?;
    }
    for (index, file) in undo.files.iter().enumerate() {
        let target = runtime.join(&file.path);
        let exists = regular_file(&target)?;
        if exists != file.old_hash.is_some() || (exists && Some(digest(&target)?) != file.old_hash)
        {
            return Err(format!("The file changed during update: {}", target.display()).into());
        }
        sessions.require_idle(runtime)?;
        move_entry(&stage.join(&file.path), &target, exists)?;
        progress(InstallProgress {
            phase: "applying",
            completed: index + 1,
            total: undo.files.len(),
        });
    }
    FolderKind::Runtime.validate(runtime)?;
    if runtime_version(runtime).as_deref() != Some(build) {
        return Err("Cannot verify the installed runtime build.".into());
    }
    for file in &undo.files {
        let path = runtime.join(&file.path);
        if !regular_file(&path)? || digest(&path)? != file.new_hash {
            return Err("Cannot verify installed runtime files.".into());
        }
    }
    sessions.require_idle(runtime)?;
    // A durable rename of the journal is the commit point. Recovery then only removes the transaction.
    move_entry(
        &transaction.join("undo.json"),
        &runtime.join(CLEANUP_RECORD),
        false,
    )?;
    progress(InstallProgress {
        phase: "committed",
        completed: undo.files.len(),
        total: undo.files.len(),
    });
    cleanup(runtime, sessions, || {
        progress(InstallProgress {
            phase: "cleaning",
            completed: undo.files.len(),
            total: undo.files.len(),
        })
    })
}

fn cleanup(
    runtime: &Path,
    sessions: &SessionManager,
    removed: impl FnOnce(),
) -> Result<(), LauncherError> {
    // The record is outside the tree being removed. A failed or interrupted delete can resume.
    let transaction = runtime.join(TRANSACTION);
    if check_directory(&transaction)? {
        sessions.require_idle(runtime)?;
        fs::remove_dir_all(&transaction)?;
    }
    removed();
    sessions.require_idle(runtime)?;
    fs::remove_file(runtime.join(CLEANUP_RECORD))?;
    Ok(())
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RecoveryState {
    Ready,
    Deferred,
    Recovered,
}

pub fn recover(runtime: &Path, sessions: &SessionManager) -> Result<RecoveryState, LauncherError> {
    if !recovery_required(runtime)? {
        return Ok(RecoveryState::Ready);
    }
    if sessions.observe(runtime)? != crate::session::SessionStatus::Idle {
        return Ok(RecoveryState::Deferred);
    }
    let transaction = runtime.join(TRANSACTION);
    let cleanup_record = runtime.join(CLEANUP_RECORD);
    let committed = regular_file(&cleanup_record)?;
    let record = if committed {
        cleanup_record.clone()
    } else {
        transaction.join("undo.json")
    };
    if !regular_file(&record)? {
        return Err("The update recovery record is missing.".into());
    }
    let undo: Undo = serde_json::from_reader(File::open(&record)?)
        .map_err(|error| format!("Cannot read update recovery data. {error}"))?;
    undo.validate(runtime)?;
    if !committed {
        // Keep backups intact until every path is restored. A second interruption can repeat this loop.
        for (index, file) in undo.files.iter().enumerate().rev() {
            // A staged file still in place was never moved into the runtime.
            if regular_file(&transaction.join("payload").join(&file.path))? {
                continue;
            }
            let path = runtime.join(&file.path);
            let current = if regular_file(&path)? {
                Some(digest(&path)?)
            } else {
                None
            };
            if current == file.old_hash {
                continue;
            }
            if current
                .as_ref()
                .is_some_and(|value| *value != file.new_hash)
            {
                return Err(format!(
                    "The file changed after the interrupted update: {}",
                    path.display()
                )
                .into());
            }
            if let Some(expected) = &file.old_hash {
                let source = transaction.join("originals").join(index.to_string());
                if !regular_file(&source)? {
                    return Err("An update backup is missing.".into());
                }
                let mut copy = tempfile::NamedTempFile::new_in(&transaction)?;
                io::copy(&mut File::open(source)?, copy.as_file_mut())?;
                copy.as_file().sync_all()?;
                if &digest(copy.path())? != expected {
                    return Err("An update backup has changed.".into());
                }
                let copy = copy.into_temp_path();
                sessions.require_idle(runtime)?;
                move_entry(&copy, &path, current.is_some())?;
            } else {
                sessions.require_idle(runtime)?;
                fs::remove_file(path)?;
            }
        }
        for (index, dir) in undo.created_dirs.iter().enumerate().rev() {
            if check_directory(&transaction.join("folders").join(index.to_string()))? {
                continue;
            }
            let path = runtime.join(dir);
            if check_directory(&path)? {
                sessions.require_idle(runtime)?;
                match fs::remove_dir(path) {
                    Err(error) if error.kind() == io::ErrorKind::DirectoryNotEmpty => {}
                    result => result?,
                }
            }
        }
        FolderKind::Runtime.validate(runtime)?;
        sessions.require_idle(runtime)?;
        move_entry(&record, &cleanup_record, false)?;
    }
    cleanup(runtime, sessions, || {})?;
    Ok(RecoveryState::Recovered)
}

impl Undo {
    fn validate(&self, runtime: &Path) -> Result<(), LauncherError> {
        if self.runtime != runtime || self.files.is_empty() {
            return Err("Invalid runtime recovery record.".into());
        }
        let mut names = BTreeSet::new();
        for path in self
            .created_dirs
            .iter()
            .chain(self.files.iter().map(|file| &file.path))
        {
            validate_name(path)?;
            if protected(path) || !names.insert(path.to_uppercase()) {
                return Err("Invalid path in runtime recovery record.".into());
            }
        }
        Ok(())
    }
}
