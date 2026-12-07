fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["launcher_state", "browse_folder"]),
    ))
    .expect("cannot build CNF Launcher");
}
