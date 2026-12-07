fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "launcher_state",
            "browse_folder",
            "discover_folders",
            "select_folder",
            "update_settings",
        ]),
    ))
    .expect("cannot build CNF Launcher");
}
