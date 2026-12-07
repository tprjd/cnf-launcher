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
    assert_eq!(fs::read_dir(fixture.path()).unwrap().count(), 2);
    assert_eq!(fs::read_dir(&runtime).unwrap().count(), 2);
    assert_eq!(fs::read_dir(runtime.join("bin")).unwrap().count(), 1);
    assert_eq!(fs::read_dir(&game).unwrap().count(), 1);
}
