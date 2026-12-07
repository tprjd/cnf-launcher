use std::collections::{HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};

use super::{FolderKind, is_link};

const MAX_DEPTH: usize = 3;
const MAX_DIRS: usize = 8000;
const MAX_RESULTS: usize = 8;
const SKIP_DIRS: &[&str] = &[
    "appdata",
    "program files",
    "program files (x86)",
    "windows",
    "programdata",
    "node_modules",
    ".git",
    "$recycle.bin",
    "system volume information",
    ".cache",
    ".gradle",
    ".cargo",
    ".rustup",
    ".vscode",
    ".nuget",
    "packages",
    "__pycache__",
    ".venv",
    "venv",
];

pub fn discover(kind: FolderKind, roots: &[PathBuf]) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut queue = VecDeque::new();
    for root in roots {
        if local_root(root) {
            enqueue(&mut seen, &mut queue, root.to_path_buf(), 0);
        }
    }

    let mut found = Vec::new();
    while let Some((folder, depth)) = queue.pop_front() {
        if !fs::symlink_metadata(&folder)
            .is_ok_and(|metadata| metadata.is_dir() && !is_link(&metadata))
        {
            continue;
        }
        if kind.is_valid(&folder) {
            found.push(folder.clone());
            if found.len() == MAX_RESULTS {
                break;
            }
        }
        if depth == MAX_DEPTH || seen.len() == MAX_DIRS {
            continue;
        }
        let Ok(entries) = fs::read_dir(&folder) else {
            continue;
        };
        for entry in entries.flatten() {
            if seen.len() == MAX_DIRS {
                break;
            }
            if entry.file_type().is_ok_and(|kind| kind.is_dir())
                && !SKIP_DIRS.contains(
                    &entry
                        .file_name()
                        .to_string_lossy()
                        .to_ascii_lowercase()
                        .as_str(),
                )
            {
                enqueue(&mut seen, &mut queue, entry.path(), depth + 1);
            }
        }
    }
    found
}

fn enqueue(
    seen: &mut HashSet<String>,
    queue: &mut VecDeque<(PathBuf, usize)>,
    path: PathBuf,
    depth: usize,
) {
    if seen.len() >= MAX_DIRS {
        return;
    }
    let key = path
        .components()
        .collect::<PathBuf>()
        .to_string_lossy()
        .to_lowercase();
    if seen.insert(key) {
        queue.push_back((path, depth));
    }
}

#[cfg(windows)]
fn local_root(path: &Path) -> bool {
    use std::path::{Component, Prefix};
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
    use windows_sys::Win32::System::WindowsProgramming::{
        DRIVE_FIXED, DRIVE_RAMDISK, DRIVE_REMOVABLE,
    };

    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return false;
    };
    let (Prefix::Disk(drive) | Prefix::VerbatimDisk(drive)) = prefix.kind() else {
        return false;
    };
    let root = [u16::from(drive), u16::from(b':'), u16::from(b'\\'), 0];
    // GetDriveTypeW reads this null-terminated drive root during the call.
    let drive_type = unsafe { GetDriveTypeW(root.as_ptr()) };
    path.is_absolute() && matches!(drive_type, DRIVE_FIXED | DRIVE_REMOVABLE | DRIVE_RAMDISK)
}

#[cfg(not(windows))]
fn local_root(path: &Path) -> bool {
    path.is_absolute()
}
