pub mod app;
pub mod launch;
pub mod profiles;
pub mod runtime;
pub mod saves;
pub mod settings;

use std::path::PathBuf;

use app::{AppMode, AppState};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

pub fn run() {
    let mode = AppMode::from_args(std::env::args_os().skip(1));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(runtime::RuntimePackages::default())
        .invoke_handler(tauri::generate_handler![
            app::launcher_state,
            app::profile_actions::change_profile,
            app::profile_actions::change_saves,
            app::profile_actions::list_save_snapshots,
            app::profile_actions::pick_picture,
            app::profile_actions::saved_pictures,
            app::browse_folder,
            app::discover_folders,
            app::select_folder,
            app::update_settings,
            runtime::runtime_package_state,
            runtime::check_runtime_package,
            runtime::download_runtime_package
        ])
        .setup(move |app| {
            let state = match mode {
                AppMode::Live => {
                    let app_data = std::env::var_os("APPDATA")
                        .map(PathBuf::from)
                        .filter(|path| path.is_absolute())
                        .map(Ok)
                        .unwrap_or_else(|| app.path().config_dir())?;
                    AppState::with_app_data(mode, &app_data.join("CNFLauncher"))?
                }
                AppMode::Preview => AppState::new(mode),
            };
            app.manage(state);
            let (label, title) = match mode {
                AppMode::Live => ("main", "CNF Launcher"),
                AppMode::Preview => ("preview", "CNF Launcher — Preview"),
            };
            WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
                .title(title)
                .inner_size(1120.0, 780.0)
                .min_inner_size(720.0, 540.0)
                .disable_drag_drop_handler()
                .incognito(mode == AppMode::Preview)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("cannot start CNF Launcher");
}
