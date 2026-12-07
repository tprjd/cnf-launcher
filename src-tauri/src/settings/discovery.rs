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
    let mut game_libraries = FolderSearch::default();
    let mut other_folders = FolderSearch::default();
    for root in roots {
        if seen.len() == MAX_DIRS {
            break;
        }
        if local_root(root) {
            let search = if matches!(kind, FolderKind::Game)
                && root
                    .iter()
                    .any(|component| component.eq_ignore_ascii_case("Games"))
            {
                &mut game_libraries
            } else {
                &mut other_folders
            };
            search.enqueue(&mut seen, root.to_path_buf(), 0);
        }
    }

    // Give each search a turn before either can spend the shared directory budget.
    loop {
        let library_work = game_libraries.step(kind, &mut seen);
        if game_libraries.found.len() == MAX_RESULTS {
            break;
        }
        let other_work = other_folders.step(kind, &mut seen);
        if !library_work && !other_work {
            break;
        }
    }
    game_libraries
        .found
        .into_iter()
        .chain(other_folders.found)
        .take(MAX_RESULTS)
        .collect()
}

#[derive(Default)]
struct FolderSearch {
    folders: VecDeque<(PathBuf, usize)>,
    children: Option<(fs::ReadDir, usize)>,
    found: Vec<PathBuf>,
}

impl FolderSearch {
    fn enqueue(&mut self, seen: &mut HashSet<String>, path: PathBuf, depth: usize) -> bool {
        let key = path
            .components()
            .collect::<PathBuf>()
            .to_string_lossy()
            .to_lowercase();
        if !seen.insert(key) {
            return false;
        }
        self.folders.push_back((path, depth));
        true
    }

    // Inspect one folder or enqueue one child. Keep the directory cursor for the next turn.
    fn step(&mut self, kind: FolderKind, seen: &mut HashSet<String>) -> bool {
        if self.found.len() == MAX_RESULTS {
            return false;
        }
        if seen.len() < MAX_DIRS
            && let Some((mut entries, depth)) = self.children.take()
        {
            for entry in entries.by_ref().flatten() {
                if entry.file_type().is_ok_and(|kind| kind.is_dir())
                    && !SKIP_DIRS.contains(
                        &entry
                            .file_name()
                            .to_string_lossy()
                            .to_ascii_lowercase()
                            .as_str(),
                    )
                    && self.enqueue(seen, entry.path(), depth)
                {
                    self.children = Some((entries, depth));
                    return true;
                }
            }
        }
        let Some((folder, depth)) = self.folders.pop_front() else {
            return false;
        };
        if fs::symlink_metadata(&folder)
            .is_ok_and(|metadata| metadata.is_dir() && !is_link(&metadata))
        {
            if kind.is_valid(&folder) {
                self.found.push(folder.clone());
            }
            if depth < MAX_DEPTH && seen.len() < MAX_DIRS {
                self.children = fs::read_dir(folder)
                    .ok()
                    .map(|entries| (entries, depth + 1));
            }
        }
        true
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
