#![cfg(windows)]

use cnf_launcher::{
    app::{AppMode, AppState, FolderKind},
    session::SessionStatus,
    settings::SettingsPatch,
};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Child, Command},
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::WAIT_OBJECT_0,
    System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject},
};

fn compile_fixture(runtime: &Path, args: &[&str]) {
    fs::create_dir_all(runtime.join("bin")).unwrap();
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/session_process.rs");
    assert!(
        Command::new("rustc")
            .arg(src)
            .args(args)
            .arg("-o")
            .arg(runtime.join("bin/larp.exe"))
            .status()
            .unwrap()
            .success()
    );
}

fn setup() -> (tempfile::TempDir, PathBuf, AppState) {
    let dir = tempfile::tempdir().unwrap();
    let runtime = dir.path().join("CNF Próbá");
    let game = dir.path().join("Game folder");
    compile_fixture(&runtime, &[]);
    fs::create_dir(&game).unwrap();
    fs::write(game.join("game_scarlett_master.exe"), []).unwrap();
    let state = AppState::with_app_data(AppMode::Live, &dir.path().join("app")).unwrap();
    state.inspect_folder(FolderKind::Game, game).unwrap();
    state
        .inspect_folder(FolderKind::Runtime, runtime.clone())
        .unwrap();
    (dir, runtime, state)
}
fn until(mut check: impl FnMut() -> bool) {
    let limit = Instant::now() + Duration::from_secs(8);
    while !check() {
        assert!(Instant::now() < limit, "fixture timed out");
        std::thread::sleep(Duration::from_millis(25));
    }
}
fn process(path: PathBuf) -> OwnedHandle {
    until(|| fs::read_to_string(&path).is_ok_and(|s| s.parse::<u32>().is_ok()));
    let pid = fs::read_to_string(path).unwrap().parse().unwrap();
    // The test holds the actual process handle until after Stop, even if Windows reuses its PID.
    let handle = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) };
    assert!(!handle.is_null());
    unsafe { OwnedHandle::from_raw_handle(handle) }
}
#[test]
fn owned_tree_survives_root_exit_and_logs_until_confirmed_stop() {
    let (_dir, runtime, state) = setup();
    let data = runtime.join("data/7952987A");
    for part in ["saves", "storage"] {
        fs::create_dir_all(data.join(part)).unwrap();
        fs::write(data.join(part).join("before"), part).unwrap();
    }
    fs::write(
        runtime.join("options.ini"),
        "frame_rate=40\nstream_budget=3000\n",
    )
    .unwrap();
    state.play().unwrap();
    let root = process(runtime.join("root.pid"));
    let child = process(runtime.join("child.pid"));
    let view = state.launcher_state().unwrap();
    assert_eq!(view.game_session, SessionStatus::LauncherStarted);
    let id = view.session_id.unwrap();
    assert!(state.stop(false, id).is_err());
    assert!(state.stop(true, id + 1).is_err());
    assert!(
        fs::read_to_string(runtime.join("args.txt"))
            .unwrap()
            .contains("--stream-budget\n3000\n")
    );
    let snapshots = runtime.join("save-snapshots/default");
    let snapshot = fs::read_dir(snapshots)
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    for part in ["saves", "storage"] {
        assert_eq!(
            fs::read_to_string(snapshot.join(part).join("before")).unwrap(),
            part
        );
    }
    assert!(
        fs::read_to_string(runtime.join("args.txt"))
            .unwrap()
            .ends_with("--\n-skipToIIS")
    );
    assert_eq!(
        Path::new(&fs::read_to_string(runtime.join("data-path.txt")).unwrap()),
        runtime.join("data")
    );
    fs::write(runtime.join("root-exit"), []).unwrap();
    assert_eq!(
        unsafe { WaitForSingleObject(root.as_raw_handle(), 3000) },
        WAIT_OBJECT_0
    );
    assert_eq!(
        state.launcher_state().unwrap().game_session,
        SessionStatus::LauncherStarted
    );
    until(|| {
        state
            .session_view()
            .unwrap()
            .log
            .contains("synthetic child tick")
    });
    assert!(state.play().is_err());
    state.stop(true, id).unwrap();
    assert_eq!(
        unsafe { WaitForSingleObject(child.as_raw_handle(), 3000) },
        WAIT_OBJECT_0
    );
    assert_eq!(
        state.launcher_state().unwrap().game_session,
        SessionStatus::Idle
    );
    assert!(
        fs::read_to_string(runtime.join("logs/play.log"))
            .unwrap()
            .contains("synthetic root")
    );
}
#[test]
fn ps5_pro_requires_an_explicit_check_of_the_selected_executable() {
    let (dir, runtime, state) = setup();
    let preview = AppState::new(AppMode::Preview);
    preview
        .inspect_folder(FolderKind::Runtime, runtime.clone())
        .unwrap();
    assert!(preview.check_ps5_pro().is_err());
    let patch = || SettingsPatch {
        profile: Some("ps5-pro".into()),
        ..SettingsPatch::default()
    };
    assert!(!state.launcher_state().unwrap().supports_ps5_pro);
    assert!(state.update_settings(patch()).is_err());
    assert!(!runtime.join("ps5-help.txt").exists());
    state.check_ps5_pro().unwrap();
    assert!(runtime.join("ps5-help.txt").exists());
    assert!(state.launcher_state().unwrap().supports_ps5_pro);
    state.update_settings(patch()).unwrap();

    fs::remove_file(runtime.join("ps5-help.txt")).unwrap();
    let reopened = AppState::with_app_data(AppMode::Live, &dir.path().join("app")).unwrap();
    let view = reopened.launcher_state().unwrap();
    assert!(view.supports_ps5_pro);
    assert_eq!(view.settings.profile, "ps5-pro");
    assert!(
        view.launch_command
            .unwrap()
            .contains("--execute --preset ps5-pro -- -skipToIIS")
    );
    assert!(!runtime.join("ps5-help.txt").exists());

    reopened.play().unwrap();
    until(|| {
        fs::read_to_string(runtime.join("args.txt"))
            .is_ok_and(|args| args.contains("--execute\n--preset\nps5-pro\n--\n-skipToIIS"))
    });
    let id = reopened.launcher_state().unwrap().session_id.unwrap();
    reopened.stop(true, id).unwrap();
    until(|| reopened.launcher_state().unwrap().game_session == SessionStatus::Idle);

    let stock = dir.path().join("Stock CNF");
    compile_fixture(&stock, &["--cfg", "stock_runtime"]);
    reopened
        .inspect_folder(FolderKind::Runtime, stock.clone())
        .unwrap();
    let view = reopened.launcher_state().unwrap();
    assert!(!view.supports_ps5_pro);
    assert_eq!(view.settings.profile, "ps5-pro");
    assert!(view.launch_command.is_none());
    assert!(reopened.play().is_err());
    assert!(!stock.join("ps5-help.txt").exists());
    assert!(
        reopened
            .check_ps5_pro()
            .unwrap_err()
            .0
            .contains("does not list")
    );
    reopened
        .update_settings(SettingsPatch {
            profile: Some("x".into()),
            ..SettingsPatch::default()
        })
        .unwrap();
    assert!(reopened.launcher_state().unwrap().launch_command.is_some());
}

struct External(Child);
impl Drop for External {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
#[test]
fn external_session_blocks_conflicts_only_for_its_runtime() {
    let (_dir, runtime, state) = setup();
    let (_other_dir, _other_runtime, other) = setup();
    let _external = External(
        Command::new(runtime.join("bin/larp.exe"))
            .arg("external")
            .current_dir(&runtime)
            .spawn()
            .unwrap(),
    );
    assert_eq!(
        state.launcher_state().unwrap().game_session,
        SessionStatus::External
    );
    assert_eq!(
        other.launcher_state().unwrap().game_session,
        SessionStatus::Idle
    );
    assert!(state.play().is_err());
    assert!(state.stop(true, 1).is_err());
    assert!(
        state
            .with_idle_runtime::<(), cnf_launcher::settings::LauncherError>(&runtime, |_| panic!(
                "runtime write ran"
            ))
            .is_err()
    );
    assert!(
        state
            .update_settings(SettingsPatch {
                kb_enabled: Some(true),
                ..Default::default()
            })
            .is_err()
    );
    assert!(
        state
            .inspect_folder(FolderKind::Runtime, _other_runtime)
            .is_err()
    );
    assert!(
        state
            .change_profile(cnf_launcher::app::profile_actions::ProfileAction::Switch {
                id: "default".into()
            })
            .is_err()
    );
    assert!(
        state
            .change_saves(cnf_launcher::app::profile_actions::SaveAction::Restore {
                id: "manual-20261207-120000".into()
            })
            .unwrap_err()
            .0
            .contains("session")
    );
}
