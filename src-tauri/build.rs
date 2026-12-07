fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "launcher_state",
            "play_game",
            "stop_game",
            "watch_session",
            "change_profile",
            "change_saves",
            "list_save_snapshots",
            "pick_picture",
            "saved_pictures",
            "browse_folder",
            "discover_folders",
            "select_folder",
            "update_settings",
            "runtime_package_state",
            "check_runtime_package",
            "download_runtime_package",
            "pick_runtime_install_folder",
            "install_runtime_package",
        ]),
    ))
    .expect("cannot build CNF Launcher");
}
