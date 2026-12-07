pub mod app;
#[cfg(windows)]
mod command;
pub mod hardware;
pub mod launch;
pub mod profiles;
pub mod runtime;
pub mod saves;
pub mod session;
pub mod settings;

use std::path::PathBuf;

use app::{AppMode, AppState};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

pub fn run() {
    let mode = AppMode::from_args(std::env::args_os().skip(1));

    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = if mode == AppMode::Live {
        builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
    } else {
        builder
    };
    builder
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && window.label() == "main"
                && window.state::<AppState>().keep_window()
            {
                api.prevent_close();
                if window.hide().is_ok() {
                    let window = window.clone();
                    std::thread::spawn(move || {
                        while window.state::<AppState>().keep_window() {
                            if !matches!(window.is_visible(), Ok(false)) {
                                return;
                            }
                            std::thread::sleep(std::time::Duration::from_millis(250));
                        }
                        let hidden = window.clone();
                        let _ = window.run_on_main_thread(move || {
                            if matches!(hidden.is_visible(), Ok(false))
                                && !hidden.state::<AppState>().keep_window()
                            {
                                let _ = hidden.close();
                            }
                        });
                    });
                }
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .manage(runtime::RuntimePackages::default())
        .invoke_handler(tauri::generate_handler![
            app::launcher_state,
            app::session_actions::play_game,
            app::session_actions::stop_game,
            app::session_actions::watch_session,
            app::profile_actions::change_profile,
            app::profile_actions::change_saves,
            app::profile_actions::list_save_snapshots,
            app::profile_actions::pick_picture,
            app::profile_actions::saved_pictures,
            app::browse_folder,
            app::discover_folders,
            app::select_folder,
            app::update_settings,
            app::check_ps5_pro,
            app::hardware_actions::controller_connected,
            app::hardware_actions::hardware_state,
            app::hardware_actions::configure_nvidia_profile,
            app::hardware_actions::apply_graphics_choice,
            runtime::runtime_package_state,
            runtime::check_runtime_package,
            runtime::download_runtime_package,
            app::runtime_actions::pick_runtime_install_folder,
            runtime::install_runtime_package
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
