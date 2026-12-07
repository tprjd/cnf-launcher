use std::fs;
use std::io;
use std::path::Path;

use cnf_launcher::profiles;
use cnf_launcher::saves::{self, SnapshotKind};
use cnf_launcher::settings::{LauncherError, Settings};

fn write_pair(container: &Path, value: &str) -> io::Result<()> {
    for (part, file) in [("saves", "slot"), ("storage", "index")] {
        fs::create_dir_all(container.join(part))?;
        fs::write(container.join(part).join(file), value)?;
    }
    Ok(())
}

fn read_pair(container: &Path) -> io::Result<(String, String)> {
    Ok((
        fs::read_to_string(container.join("saves/slot"))?,
        fs::read_to_string(container.join("storage/index"))?,
    ))
}

#[test]
fn legacy_snapshots_and_retention() -> Result<(), Box<dyn std::error::Error>> {
    let fixture = tempfile::tempdir()?;
    let runtime = fixture.path();
    fs::create_dir(runtime.join("bin"))?;
    fs::write(runtime.join("bin/larp.exe"), b"fixture")?;
    let mut settings = Settings::default();
    settings.runtime_folder = Some(runtime.to_owned());
    settings
        .profiles
        .push(cnf_launcher::settings::PlayerProfile {
            id: "guest".into(),
            name: "Guest".into(),
            avatar: "preset:jason".into(),
        });
    assert_eq!(profiles::data_dir(&settings), runtime.join("data"));
    let default_data = profiles::checked_data_dir(&settings)?;
    let default_root = profiles::snapshot_root(&settings)?;
    assert!(default_root.ends_with("save-snapshots/default"));
    write_pair(&default_data.join("7952987A"), "original")?;
    write_pair(&default_data.join("00000001"), "wrong title")?;
    let manual = saves::snapshot(&default_data, &default_root, SnapshotKind::Manual)?;
    assert_eq!(
        read_pair(&default_root.join(&manual))?,
        ("original".into(), "original".into())
    );

    settings.active_profile = "guest".into();
    assert_eq!(
        profiles::data_dir(&settings),
        runtime.join("profiles/guest/data")
    );
    let guest_data = profiles::checked_data_dir(&settings)?;
    let guest_root = profiles::snapshot_root(&settings)?;
    write_pair(&guest_data.join("00000010"), "wrong title")?;
    write_pair(&guest_data.join("00000002"), "guest save")?;
    let archived = "auto-20210101-000000".to_owned();
    fs::create_dir_all(guest_root.join(&archived))?;
    saves::set_archived(&guest_root, &archived, true)?;
    assert!(guest_root.join(&archived).join("ARCHIVED").is_file());
    for i in 1..=20 {
        write_pair(&guest_root.join(format!("auto-20210101-0000{i:02}")), "old")?;
    }
    let latest = saves::snapshot(&guest_data, &guest_root, SnapshotKind::Auto)?;
    let snapshots = saves::list(&guest_root)?;
    assert_eq!(snapshots.len(), 21);
    assert_eq!(snapshots[0].id, archived);
    assert!(snapshots[0].archived);
    assert_eq!(snapshots[1].id, latest);
    assert!(!guest_root.join("auto-20210101-000001").exists());
    assert_eq!(
        read_pair(&guest_root.join(&latest))?,
        ("guest save".into(), "guest save".into())
    );
    saves::set_archived(&guest_root, &archived, false)?;
    assert!(!guest_root.join(archived).join("ARCHIVED").exists());
    assert_eq!(saves::list(&default_root)?.len(), 1);
    Ok(())
}

#[test]
fn restore_failure_recovers_save_pair() -> Result<(), Box<dyn std::error::Error>> {
    let fixture = tempfile::tempdir()?;
    let data = fixture.path().join("data");
    let root = fixture.path().join("save-snapshots/default");
    let live = data.join("7952987A");
    write_pair(&live, "older")?;
    let saved = saves::snapshot(&data, &root, SnapshotKind::Manual)?;
    write_pair(&live, "prior")?;

    let error = saves::restore_with_checkpoint(&data, &root, &saved, || {
        assert_eq!(read_pair(&live).unwrap(), ("older".into(), "prior".into()));
        Err(LauncherError("Fixture restore interruption".into()))
    })
    .unwrap_err();
    assert!(error.0.contains("Fixture restore interruption"));
    assert_eq!(read_pair(&live)?, ("prior".into(), "prior".into()));
    let backup = saves::list(&root)?
        .into_iter()
        .find(|snapshot| snapshot.kind == SnapshotKind::PreRestore)
        .expect("pre-restore snapshot");
    assert_eq!(
        read_pair(&root.join(backup.id))?,
        ("prior".into(), "prior".into())
    );
    saves::restore(&data, &root, &saved)?;
    assert_eq!(read_pair(&live)?, ("older".into(), "older".into()));
    Ok(())
}

#[test]
fn recreated_player_profile_cannot_inherit_retained_save_snapshots()
-> Result<(), Box<dyn std::error::Error>> {
    use cnf_launcher::app::{AppMode, AppState, FolderKind, profile_actions::ProfileAction};
    let fixture = tempfile::tempdir()?;
    let runtime = fixture.path().join("runtime");
    fs::create_dir_all(runtime.join("bin"))?;
    fs::write(runtime.join("bin/larp.exe"), b"fixture")?;
    let app = AppState::with_app_data(AppMode::Live, &fixture.path().join("app"))?;
    app.inspect_folder(FolderKind::Runtime, runtime.clone())?;
    app.change_profile(ProfileAction::Create {
        name: "Guest".into(),
    })?;
    let settings = app.launcher_state()?.settings;
    let data = profiles::checked_data_dir(&settings)?;
    let root = profiles::snapshot_root(&settings)?;
    write_pair(&data.join("7952987A"), "original guest")?;
    let id = saves::snapshot(&data, &root, SnapshotKind::Manual)?;
    app.change_profile(ProfileAction::Remove {
        id: settings.active_profile,
    })?;
    app.change_profile(ProfileAction::Create {
        name: "Guest".into(),
    })?;
    let new = app.launcher_state()?.settings;
    assert!(saves::list(&profiles::snapshot_root(&new)?)?.is_empty());
    assert_eq!(read_pair(&root.join(id))?.0, "original guest");
    Ok(())
}
