use std::fs;

use cnf_launcher::app::{AppMode, AppState, FolderKind};

#[test]
fn preview_shows_command_without_writing_to_the_installation() {
    let fixture = tempfile::tempdir().unwrap();
    let game = fixture.path().join("My Játék");
    let runtime = fixture.path().join("CNF Próbá");
    fs::create_dir(&game).unwrap();
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::write(game.join("game_scarlett_master.exe"), b"fixture game").unwrap();
    fs::write(runtime.join("bin/larp.exe"), b"fixture runtime").unwrap();
    fs::write(
        runtime.join("options.ini"),
        b"; leave this file untouched\r\n",
    )
    .unwrap();

    let preview = AppState::new(AppMode::from_args(["--no-run"]));
    let live = AppState::new(AppMode::from_args([] as [&str; 0]));
    preview
        .inspect_folder(FolderKind::Game, game.clone())
        .unwrap();
    preview
        .inspect_folder(FolderKind::Runtime, runtime.clone())
        .unwrap();

    assert_eq!(preview.launcher_state().unwrap().mode, AppMode::Preview);
    assert_eq!(live.launcher_state().unwrap().mode, AppMode::Live);
    assert!(live.launcher_state().unwrap().runtime_folder.is_none());
    assert!(live.require_live().is_ok());
    assert!(preview.require_live().is_err());

    let command = preview.launcher_state().unwrap().launch_command.unwrap();
    assert_eq!(
        command,
        format!(
            "& '{}\\bin\\larp.exe' run '{}\\game_scarlett_master.exe' --execute --console series-s -- -skipToIIS",
            runtime.display(),
            game.display(),
        ),
    );
    assert_eq!(
        fs::read(game.join("game_scarlett_master.exe")).unwrap(),
        b"fixture game"
    );
    assert_eq!(
        fs::read(runtime.join("bin/larp.exe")).unwrap(),
        b"fixture runtime"
    );
    assert_eq!(
        fs::read(runtime.join("options.ini")).unwrap(),
        b"; leave this file untouched\r\n"
    );
    fs::write(runtime.join("options.ini"), b"stream_budget=3000").unwrap();
    let updated = preview.launcher_state().unwrap();
    assert!(
        updated
            .launch_command
            .unwrap()
            .contains("--stream-budget 3000")
    );
    assert_eq!(
        fs::read(runtime.join("options.ini")).unwrap(),
        b"stream_budget=3000"
    );
    assert_eq!(fs::read_dir(fixture.path()).unwrap().count(), 2);
    assert_eq!(fs::read_dir(&runtime).unwrap().count(), 2);
    assert_eq!(fs::read_dir(runtime.join("bin")).unwrap().count(), 1);
    assert_eq!(fs::read_dir(&game).unwrap().count(), 1);
}

#[test]
fn setup_reports_profile_data_and_cache_without_creating_them() {
    let fixture = tempfile::tempdir().unwrap();
    let runtime = fixture.path().join("runtime");
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::write(runtime.join("bin/larp.exe"), []).unwrap();
    fs::create_dir(runtime.join("data")).unwrap();
    let state = AppState::with_app_data(AppMode::Live, &fixture.path().join("app")).unwrap();
    let report = || serde_json::to_value(state.launcher_state().unwrap()).unwrap();
    assert!(report()["profileDataPath"].is_null());
    assert!(report()["runtimeCachePath"].is_null());
    state
        .inspect_folder(FolderKind::Runtime, runtime.clone())
        .unwrap();
    assert_eq!(
        report()["profileDataPath"],
        runtime.join("data").to_str().unwrap()
    );
    assert_eq!(
        report()["runtimeCachePath"],
        runtime.join("cache").to_str().unwrap()
    );
    assert_eq!(report()["profileDataStatus"], "present");
    assert_eq!(report()["runtimeCacheStatus"], "missing");
    assert!(!runtime.join("cache").exists());
    state
        .change_profile(cnf_launcher::app::profile_actions::ProfileAction::Create {
            name: "Guest".into(),
        })
        .unwrap();
    assert_eq!(report()["profileDataStatus"], "missing");
    assert_eq!(
        report()["profileDataPath"],
        runtime
            .join("profiles")
            .join("guest")
            .join("data")
            .to_str()
            .unwrap()
    );
    fs::write(runtime.join("cache"), b"file in place of folder").unwrap();
    assert_eq!(report()["runtimeCacheStatus"], "unavailable");
}
