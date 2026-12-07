pub mod app;
pub mod launch;
pub mod runtime;

use app::{AppMode, AppState};
use tauri::{WebviewUrl, WebviewWindowBuilder};

pub fn run() {
    let mode = AppMode::from_args(std::env::args_os().skip(1));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new(mode))
        .manage(runtime::RuntimePackages::default())
        .invoke_handler(tauri::generate_handler![
            app::launcher_state,
            app::browse_folder,
            runtime::runtime_package_state,
            runtime::check_runtime_package,
            runtime::download_runtime_package
        ])
        .setup(move |app| {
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
