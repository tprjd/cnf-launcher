use std::fs;

use cnf_launcher::settings::{self, SettingsPatch};

#[test]
fn legacy_settings_round_trip() {
    let fixture = tempfile::tempdir().unwrap();
    let game = fixture.path().join("My Játék");
    let runtime = fixture.path().join("CNF Próba");
    let app_data = fixture.path().join("CNFLauncher");
    fs::create_dir(&game).unwrap();
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::create_dir(&app_data).unwrap();
    fs::write(game.join("game_scarlett_master.exe"), b"fixture").unwrap();
    fs::write(runtime.join("bin/larp.exe"), b"fixture").unwrap();
    fs::write(runtime.join("BUILD.txt"), "\u{feff}CNF runtime v1.2.3\r\n").unwrap();
    fs::write(
        runtime.join("game-dir.txt"),
        format!("\u{feff}{}\r\n", game.display()),
    )
    .unwrap();
    let options = include_bytes!("../../tests/fixtures/legacy/options.ini");
    let controls = include_bytes!("../../tests/fixtures/legacy/controls.ini");
    fs::write(runtime.join("options.ini"), options).unwrap();
    fs::write(runtime.join("controls.ini"), controls).unwrap();
    let mut json: serde_json::Value =
        serde_json::from_str(include_str!("../../tests/fixtures/legacy/launcher.json")).unwrap();
    json["larp_dir"] = serde_json::json!(runtime);
    fs::write(app_data.join("launcher.json"), json.to_string()).unwrap();

    let current = settings::load(&app_data).unwrap();
    assert_eq!(current.game_folder.as_deref(), Some(game.as_path()));
    assert_eq!(current.runtime_version.as_deref(), Some("v1.2.3"));
    assert_eq!(current.profile, "x");
    assert_eq!(current.frame_rate, 40);
    assert_eq!(current.stream_budget, "6000");
    assert!(current.kb_enabled);

    let next = settings::save_patch(
        &current,
        SettingsPatch {
            frame_rate: Some(60),
            kb_enabled: Some(false),
            skip_intro: Some(false),
            game_folder: Some(game.clone()),
            ..SettingsPatch::default()
        },
    )
    .unwrap();
    assert_eq!(next.frame_rate, 60);
    assert!(!next.kb_enabled);
    assert!(!next.skip_intro);
    assert_eq!(
        fs::read_to_string(runtime.join("game-dir.txt")).unwrap(),
        format!("{}\n", game.display())
    );
    assert_eq!(
        fs::read_to_string(runtime.join("options.ini")).unwrap(),
        String::from_utf8_lossy(options).replace("40 ;", "60 ;")
    );
    assert_eq!(
        fs::read_to_string(runtime.join("controls.ini")).unwrap(),
        String::from_utf8_lossy(controls).replace("1 #", "0 #")
    );
    json["game_dir"] = serde_json::json!(game);
    json["skip_intro"] = serde_json::json!(false);
    let saved: serde_json::Value =
        serde_json::from_slice(&fs::read(app_data.join("launcher.json")).unwrap()).unwrap();
    assert_eq!(json, saved);
}

#[test]
fn game_discovery_keeps_a_nested_library_install_in_the_limited_results() {
    use cnf_launcher::app::FolderKind;

    let fixture = tempfile::tempdir().unwrap();
    let home = fixture.path().join("Home");
    let games = fixture.path().join("Games");
    let installed_game = games.join("Example/game");
    fs::create_dir_all(&installed_game).unwrap();
    fs::write(installed_game.join("game_scarlett_master.exe"), []).unwrap();
    for index in 0..12 {
        let other_game = home.join(format!("copy-{index}"));
        fs::create_dir_all(&other_game).unwrap();
        fs::write(other_game.join("game_scarlett_master.exe"), []).unwrap();
    }

    let nearby_folder = games.join("Example");
    let found = settings::discover(FolderKind::Game, &[home, games, nearby_folder]);
    assert!(found.contains(&installed_game), "{found:?}");
    assert_eq!(found.len(), 8);
}

#[test]
fn large_game_library_does_not_hide_a_game_beside_the_selected_runtime() {
    use cnf_launcher::app::FolderKind;

    let fixture = tempfile::tempdir().unwrap();
    let games = fixture.path().join("Games");
    let selected_parent = fixture.path().join("Selected");
    let runtime = selected_parent.join("Runtime");
    let game = selected_parent.join("Game");
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::write(runtime.join("bin/larp.exe"), []).unwrap();
    fs::create_dir(&game).unwrap();
    fs::write(game.join("game_scarlett_master.exe"), []).unwrap();
    for title in 0..100 {
        let title = games.join(title.to_string());
        fs::create_dir_all(&title).unwrap();
        for folder in 0..80 {
            fs::create_dir(title.join(folder.to_string())).unwrap();
        }
    }

    let found = settings::discover(FolderKind::Game, &[selected_parent, runtime, games]);
    assert_eq!(found, [game]);
}

#[test]
fn discovery_lists_markers_without_selecting_a_folder() {
    use cnf_launcher::app::{AppMode, AppState, FolderKind};

    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path();
    let game = root.join("games/Example");
    let runtime = root.join("CNF Pr\u{f3}ba");
    let ignored = root.join("node_modules/Example");
    let deep = root.join("1/2/3/4");
    let missing_marker = root.join("empty");
    for folder in [&game, &ignored, &deep] {
        fs::create_dir_all(folder).unwrap();
        fs::write(folder.join("game_scarlett_master.exe"), b"fixture").unwrap();
    }
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::write(runtime.join("bin/larp.exe"), b"fixture").unwrap();
    fs::create_dir(&missing_marker).unwrap();

    let app_data = root.join("CNFLauncher");
    let app = AppState::with_app_data(AppMode::Live, &app_data).unwrap();
    assert_eq!(
        settings::discover(FolderKind::Game, &[root.to_path_buf(), root.join("games")]),
        vec![game.clone()]
    );
    assert_eq!(
        settings::discover(FolderKind::Runtime, &[root.to_path_buf()]),
        vec![runtime.clone()]
    );
    assert!(app.launcher_state().unwrap().game_folder.is_none());
    assert!(!app_data.exists());

    app.inspect_folder(FolderKind::Runtime, runtime.clone())
        .unwrap();
    assert!(
        app.inspect_folder(FolderKind::Game, missing_marker)
            .is_err()
    );
    app.inspect_folder(FolderKind::Game, game.clone()).unwrap();
    let state = app.launcher_state().unwrap();
    assert!(state.game_ready);
    assert!(state.runtime_ready);
    assert_eq!(
        settings::load(&app_data).unwrap().game_folder,
        Some(game.clone())
    );

    fs::remove_file(game.join("game_scarlett_master.exe")).unwrap();
    let state = app.launcher_state().unwrap();
    assert!(!state.game_ready);
    assert!(state.launch_command.is_none());
    assert!(app.inspect_folder(FolderKind::Game, game).is_err());
}
