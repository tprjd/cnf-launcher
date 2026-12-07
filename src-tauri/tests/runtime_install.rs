use std::fs;
use std::io::{Cursor, Write};
use std::path::Path;

use cnf_launcher::runtime::{PackageKind, VerifiedPackage, install, release};
use cnf_launcher::session::SessionManager;
use serde_json::json;
use sha2::{Digest, Sha256};
use zip::{ZipWriter, write::SimpleFileOptions};

fn package(folder: &Path, kind: PackageKind, files: &[(&str, &[u8])]) -> VerifiedPackage {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, data) in files {
        zip.start_file(*name, SimpleFileOptions::default()).unwrap();
        zip.write_all(data).unwrap();
    }
    let bytes = zip.finish().unwrap().into_inner();
    let suffix = if kind == PackageKind::Full {
        "FULL"
    } else {
        "UPDATE"
    };
    let metadata = json!({"id": 81,"tag_name":"v2.0.0","draft": false,"prerelease": false,"assets":[{
        "id": 4, "name":format!("cnf-Windows-{suffix}.zip"), "size":bytes.len(),
        "digest":format!("sha256:{}", hex::encode(Sha256::digest(&bytes))),
        "browser_download_url":"https://github.com/gamingwithhomie/larp/releases/download/v2.0.0/test.zip"
    }]});
    let asset = release::select(&metadata.to_string(), kind).unwrap();
    release::stage_verified(&asset, folder, &bytes[..], |_| {}).unwrap()
}
const FILES: &[(&str, &[u8])] = &[
    ("Larp/bin/larp.exe", b"fixture"),
    ("Larp/BUILD.txt", b"CNF v2.0.0"),
];

#[test]
fn full_install_checks_destination() {
    let temp = tempfile::tempdir().unwrap();
    let package = package(temp.path(), PackageKind::Full, FILES);
    let sessions = SessionManager::default();
    for new in [true, false] {
        let runtime = temp.path().join(if new { "New Été" } else { "Empty" });
        if !new {
            fs::create_dir(&runtime).unwrap();
        }
        install::apply(&runtime, &package, &sessions).unwrap();
        assert_eq!(fs::read(runtime.join("bin/larp.exe")).unwrap(), b"fixture");
        assert_eq!(fs::read(runtime.join("BUILD.txt")).unwrap(), b"CNF v2.0.0");
        let error = install::apply(&runtime, &package, &sessions).unwrap_err();
        assert_eq!(
            serde_json::to_value(error).unwrap()["code"],
            "existingRuntime"
        );
    }
    let runtime = temp.path().join("unrelated");
    fs::create_dir(&runtime).unwrap();
    fs::write(runtime.join("keep"), b"mine").unwrap();
    assert!(install::apply(&runtime, &package, &sessions).is_err());
    assert_eq!(fs::read_dir(runtime).unwrap().count(), 1);
}

#[test]
fn update_keeps_protected_files() {
    let temp = tempfile::tempdir().unwrap();
    let runtime = temp.path().join("runtime");
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::write(runtime.join("bin/larp.exe"), b"previous").unwrap();
    let protected = [
        "options.ini",
        "Controls.ini",
        "game-dir.txt",
        "data/saves/save",
        "profiles/p1/data/storage/a",
        "save-snapshots/old/save",
        "cache/file",
        "Logs/play.log",
        "debug.log",
    ];
    let mut files = FILES.to_vec();
    for path in protected {
        let target = runtime.join(path);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(target, b"player bytes").unwrap();
        files.push((path, b"replaced"));
    }
    files.push(("new/child/file", b"installed"));
    let update = package(temp.path(), PackageKind::Update, &files);
    install::apply(&runtime, &update, &SessionManager::default()).unwrap();
    for path in protected {
        assert_eq!(fs::read(runtime.join(path)).unwrap(), b"player bytes");
    }
    assert_eq!(fs::read(runtime.join("bin/larp.exe")).unwrap(), b"fixture");
    assert_eq!(
        fs::read(runtime.join("new/child/file")).unwrap(),
        b"installed"
    );
    assert_eq!(fs::read(runtime.join("BUILD.txt")).unwrap(), b"CNF v2.0.0");
}

#[cfg(windows)]
#[test]
fn rollback_is_repeatable() {
    use std::{fs::OpenOptions, os::windows::fs::OpenOptionsExt, panic::catch_unwind};
    let temp = tempfile::tempdir().unwrap();
    let runtime = temp.path().join("runtime");
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::write(runtime.join("bin/larp.exe"), b"previous").unwrap();
    fs::write(runtime.join("BUILD.txt"), b"CNF v1.0.0").unwrap();
    let update = package(
        temp.path(),
        PackageKind::Update,
        &[("new/dir/a", b"new"), FILES[0], FILES[1]],
    );
    let sessions = SessionManager::default();
    let interrupted = catch_unwind(|| {
        install::apply_with_progress(&runtime, &update, &sessions, |p| {
            if p.phase == "applying" && p.completed == p.total {
                panic!("fixture interruption before commit")
            }
        })
    });
    assert!(interrupted.is_err());
    assert!(install::recovery_required(&runtime).unwrap());
    assert_eq!(fs::read(runtime.join("BUILD.txt")).unwrap(), b"CNF v2.0.0");
    let locked = OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(runtime.join("bin/larp.exe"))
        .unwrap();
    assert!(install::recover(&runtime, &sessions).is_err());
    assert!(install::recovery_required(&runtime).unwrap());
    use cnf_launcher::app::{AppMode, AppState, RuntimeOperation};
    let app_dir = temp.path().join("app");
    let game = temp.path().join("game");
    fs::create_dir(&game).unwrap();
    fs::write(game.join("game_scarlett_master.exe"), b"fixture").unwrap();
    fs::create_dir(&app_dir).unwrap();
    fs::write(
        app_dir.join("launcher.json"),
        json!({"larp_dir":runtime, "game_dir":game}).to_string(),
    )
    .unwrap();
    let app = AppState::with_app_data(AppMode::Live, &app_dir).unwrap();
    assert_eq!(
        app.launcher_state().unwrap().runtime_operation,
        RuntimeOperation::RecoveryRequired
    );
    assert!(app.play().unwrap_err().0.contains("interrupted"));
    drop(locked);
    assert_eq!(
        install::recover(&runtime, &sessions).unwrap(),
        install::RecoveryState::Recovered
    );
    assert_eq!(
        install::recover(&runtime, &sessions).unwrap(),
        install::RecoveryState::Ready
    );
    assert_eq!(fs::read(runtime.join("BUILD.txt")).unwrap(), b"CNF v1.0.0");
    assert_eq!(fs::read(runtime.join("bin/larp.exe")).unwrap(), b"previous");
    assert_eq!(fs::read_dir(runtime).unwrap().count(), 2);
}

#[cfg(windows)]
#[test]
fn external_session_defers_recovery() {
    use cnf_launcher::app::{AppMode, AppState, FolderKind, RuntimeOperation};
    use std::process::Command;
    let temp = tempfile::tempdir().unwrap();
    let runtime = temp.path().join("runtime");
    let game = temp.path().join("game");
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::create_dir(&game).unwrap();
    fs::write(game.join("game_scarlett_master.exe"), b"fixture").unwrap();
    fs::write(runtime.join("BUILD.txt"), b"CNF v1.0.0").unwrap();
    let exe = runtime.join("bin/larp.exe");
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/session_process.rs");
    assert!(
        Command::new("rustc")
            .arg(source)
            .arg("-o")
            .arg(&exe)
            .status()
            .unwrap()
            .success()
    );
    let app_dir = temp.path().join("app");
    let state = AppState::with_app_data(AppMode::Live, &app_dir).unwrap();
    state.inspect_folder(FolderKind::Game, game).unwrap();
    state
        .inspect_folder(FolderKind::Runtime, runtime.clone())
        .unwrap();
    let update = package(
        temp.path(),
        PackageKind::Update,
        &[("BUILD.txt", b"CNF v2.0.0"), ("new", b"new file")],
    );
    let mut child = None;
    let fail = state.install_verified(&runtime, &update, |p| {
        if p.phase == "applying" && p.completed == 1 {
            child = Some(
                Command::new(&exe)
                    .current_dir(&runtime)
                    .arg("external")
                    .spawn()
                    .unwrap(),
            );
        }
    });
    let mut child = child.unwrap();
    let result = std::panic::catch_unwind(|| {
        assert!(fail.err().unwrap().message.contains("game session"));
        assert!(!runtime.join("new").exists());
        assert_eq!(fs::read(runtime.join("BUILD.txt")).unwrap(), b"CNF v2.0.0");
        let reopened = AppState::with_app_data(AppMode::Live, &app_dir).unwrap();
        assert_eq!(
            reopened.session_view().unwrap().runtime_operation,
            RuntimeOperation::RecoveryRequired
        );
        assert!(reopened.play().is_err());
        assert_eq!(fs::read(runtime.join("BUILD.txt")).unwrap(), b"CNF v2.0.0");
        reopened
    });
    child.kill().unwrap();
    child.wait().unwrap();
    let reopened = result.unwrap();
    assert_eq!(
        reopened.session_view().unwrap().runtime_operation,
        RuntimeOperation::Idle
    );
    let restored = reopened.launcher_state().unwrap();
    assert_eq!(restored.runtime_version.as_deref(), Some("v1.0.0"));
    assert!(restored.launch_command.is_some());
    assert_eq!(fs::read(runtime.join("BUILD.txt")).unwrap(), b"CNF v1.0.0");
}

#[test]
fn rejects_ambiguous_archive_paths_before_publishing() {
    let temp = tempfile::tempdir().unwrap();
    let runtime = temp.path().join("runtime");
    for name in [
        "../outside",
        "/absolute",
        "C:/file",
        "logs:stream",
        "stuff/CON.txt",
        "trailing.",
        "NESTED~1/file",
        "bin/LARP.exe",
        "Larp/bin",
        ".cnf-runtime-recovery/undo.json",
        "bin/larp.exe/child",
    ] {
        let mut files = FILES.to_vec();
        files.push((name, b"value"));
        let verified = package(temp.path(), PackageKind::Full, &files);
        assert!(
            install::apply(&runtime, &verified, &SessionManager::default()).is_err(),
            "{name}"
        );
        assert!(!runtime.exists());
    }
}

#[test]
fn full_install_rechecks_empty_folder_and_verified_bytes() {
    let temp = tempfile::tempdir().unwrap();
    let runtime = temp.path().join("runtime");
    fs::create_dir(&runtime).unwrap();
    let verified = package(temp.path(), PackageKind::Full, FILES);
    assert!(
        install::apply_with_progress(&runtime, &verified, &SessionManager::default(), |p| {
            if p.phase == "extracting" && p.completed == p.total {
                fs::write(runtime.join("precious"), b"mine").unwrap();
            }
        })
        .is_err()
    );
    assert_eq!(fs::read(runtime.join("precious")).unwrap(), b"mine");
    assert_eq!(fs::read_dir(&runtime).unwrap().count(), 1);
    let mut bytes = fs::read(verified.path()).unwrap();
    bytes[0] ^= 0xff;
    fs::write(verified.path(), bytes).unwrap();
    let new = temp.path().join("new");
    let error = install::apply(&new, &verified, &SessionManager::default()).unwrap_err();
    let failure = serde_json::to_value(error).unwrap();
    assert_eq!(failure["code"], "unverifiedArchive");
    assert!(failure["message"].as_str().unwrap().contains("SHA-256"));
    assert!(!new.exists());
}

#[cfg(windows)]
#[test]
fn rejects_linked_runtime_destinations() {
    use std::process::Command;
    let temp = tempfile::tempdir().unwrap();
    let runtime = temp.path().join("runtime");
    let other = temp.path().join("other");
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::write(runtime.join("bin/larp.exe"), b"old").unwrap();
    fs::create_dir(&other).unwrap();
    // Windows directory junctions work without Developer Mode or elevation.
    assert!(
        Command::new("cmd")
            .args(["/d", "/c", "mklink", "/J"])
            .arg(runtime.join("linked"))
            .arg(&other)
            .output()
            .unwrap()
            .status
            .success()
    );
    let update = package(
        temp.path(),
        PackageKind::Update,
        &[("BUILD.txt", b"CNF v2.0.0"), ("linked/target", b"new")],
    );
    assert!(install::apply(&runtime, &update, &SessionManager::default()).is_err());
    assert_eq!(fs::read_dir(other).unwrap().count(), 0);
    assert!(!runtime.join("BUILD.txt").exists());
    assert!(!install::recovery_required(&runtime).unwrap());
}

#[cfg(windows)]
#[test]
fn full_install_rejects_ambiguous_destination() {
    let temp = tempfile::tempdir().unwrap();
    let verified = package(temp.path(), PackageKind::Full, FILES);
    assert!(
        install::apply(
            &temp.path().join("new."),
            &verified,
            &SessionManager::default()
        )
        .is_err()
    );
    assert!(!temp.path().join("new").exists());
}

#[test]
fn committed_update_finishes_cleanup_at_startup() {
    use cnf_launcher::app::{AppMode, AppState, FolderKind, RuntimeOperation};
    for phase in ["committed", "cleaning"] {
        let temp = tempfile::tempdir().unwrap();
        let runtime = temp.path().join("runtime");
        fs::create_dir_all(runtime.join("bin")).unwrap();
        fs::write(runtime.join("bin/larp.exe"), b"before").unwrap();
        fs::write(runtime.join("BUILD.txt"), b"CNF v1.0.0").unwrap();
        let app_dir = temp.path().join("app");
        let app = AppState::with_app_data(AppMode::Live, &app_dir).unwrap();
        app.inspect_folder(FolderKind::Runtime, runtime.clone())
            .unwrap();
        let update = package(temp.path(), PackageKind::Update, FILES);
        assert!(
            std::panic::catch_unwind(|| install::apply_with_progress(
                &runtime,
                &update,
                &SessionManager::default(),
                |event| {
                    if event.phase == phase {
                        panic!("fixture interruption after durable commit")
                    }
                }
            ))
            .is_err()
        );
        assert!(install::recovery_required(&runtime).unwrap());
        let reopened = AppState::with_app_data(AppMode::Live, &app_dir).unwrap();
        assert_eq!(
            reopened.launcher_state().unwrap().runtime_operation,
            RuntimeOperation::Idle
        );
        assert_eq!(fs::read(runtime.join("bin/larp.exe")).unwrap(), b"fixture");
        assert_eq!(fs::read(runtime.join("BUILD.txt")).unwrap(), b"CNF v2.0.0");
        assert_eq!(fs::read_dir(runtime).unwrap().count(), 2);
    }
}

#[test]
fn rollback_leaves_files_that_appeared_before_replacement() {
    let temp = tempfile::tempdir().unwrap();
    let runtime = temp.path().join("runtime");
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::write(runtime.join("bin/larp.exe"), b"before").unwrap();
    let verified = package(
        temp.path(),
        PackageKind::Update,
        &[("BUILD.txt", b"CNF v2.0.0"), ("later", b"update")],
    );
    let sessions = SessionManager::default();
    assert!(
        install::apply_with_progress(&runtime, &verified, &sessions, |p| {
            if p.phase == "applying" && p.completed == 1 {
                fs::write(runtime.join("later"), b"player").unwrap();
            }
        })
        .is_err()
    );
    assert_eq!(
        install::recover(&runtime, &sessions).unwrap(),
        install::RecoveryState::Recovered
    );
    assert_eq!(fs::read(runtime.join("later")).unwrap(), b"player");
    assert!(!runtime.join("BUILD.txt").exists());
}
