use std::fs;

use cnf_launcher::settings::{self, optimize};
use serde_json::json;

#[test]
fn optimization_saves_the_effective_settings_and_changes_only_graphics() {
    let fixture = tempfile::tempdir().unwrap();
    let runtime = fixture.path().join("CNF Próbá");
    let app_data = fixture.path().join("launcher");
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::create_dir(&app_data).unwrap();
    fs::write(runtime.join("bin/larp.exe"), b"fixture").unwrap();
    let options = runtime.join("options.ini");
    let controls = runtime.join("controls.ini");
    let launcher = app_data.join("launcher.json");
    fs::write(
        &options,
        b"frame_rate = 40\r\nstream_budget = 4200\r\n; keep\r\n",
    )
    .unwrap();
    fs::write(&controls, b"enabled = 1\r\n; keep\r\n").unwrap();
    fs::write(
        &launcher,
        serde_json::to_vec(&json!({
            "larp_dir": runtime, "profile": "x", "frame_rate": "30",
            "mouse_camera": "stick", "skip_intro": false, "auto_backup": false,
            "background": "my picture.png", "unknown": "keep"
        }))
        .unwrap(),
    )
    .unwrap();

    let original = settings::load(&app_data).unwrap();
    let optimized = optimize(&original, 12000).unwrap();
    assert_eq!(
        (
            optimized.profile.as_str(),
            optimized.frame_rate,
            optimized.stream_budget.as_str()
        ),
        ("s", 60, "3000")
    );
    let snapshot: serde_json::Value =
        serde_json::from_slice(&fs::read(app_data.join("pre-optimize.json")).unwrap()).unwrap();
    assert_eq!(snapshot["profile"], "x");
    assert_eq!(snapshot["frame_rate"], "40");
    assert_eq!(snapshot["stream_budget"], "4200");
    assert_eq!(fs::read(&controls).unwrap(), b"enabled = 1\r\n; keep\r\n");
    assert_eq!(
        fs::read(&options).unwrap(),
        b"frame_rate = 60\r\nstream_budget = 3000\r\n; keep\r\n"
    );
    let saved: serde_json::Value = serde_json::from_slice(&fs::read(&launcher).unwrap()).unwrap();
    assert_eq!(saved["unknown"], "keep");
    assert_eq!(saved["mouse_camera"], "stick");
    assert_eq!(saved["skip_intro"], false);
    assert_eq!(saved["auto_backup"], false);
    assert_eq!(saved["background"], "my picture.png");
}

#[test]
fn detects_a_controller_in_each_xinput_slot() {
    use cnf_launcher::hardware::any_controller_connected;

    for connected in 0..4 {
        assert!(any_controller_connected(|slot| slot == connected));
    }
    assert!(!any_controller_connected(|_| false));
}

use std::cell::Cell;
use std::path::Path;

use cnf_launcher::hardware::{NvidiaProbe, probe_with, set_profile_with};
use cnf_launcher::settings::LauncherError;

struct NvidiaFixture {
    gpu: Option<&'static str>,
    profile: Cell<&'static str>,
    reads: Cell<u32>,
    writes: Cell<u32>,
    cancel: bool,
}

impl NvidiaFixture {
    fn new(gpu: Option<&'static str>, profile: &'static str) -> Self {
        Self {
            gpu,
            profile: Cell::new(profile),
            reads: Cell::new(0),
            writes: Cell::new(0),
            cancel: false,
        }
    }
}

impl NvidiaProbe for NvidiaFixture {
    fn gpu_output(&self) -> Option<String> {
        self.gpu.map(str::to_owned)
    }

    fn profile_output(&self, _: &Path) -> Option<String> {
        self.reads.set(self.reads.get() + 1);
        Some(self.profile.get().into())
    }

    fn write_profile(&self, _: &Path, _: u32) -> Result<bool, LauncherError> {
        self.writes.set(self.writes.get() + 1);
        if !self.cancel {
            self.profile.set("Larp (shader heap): 2048 MiB");
        }
        Ok(!self.cancel)
    }
}

#[test]
fn graphics_probe_handles_missing_tools_bad_output_and_recommendation_boundary() {
    let runtime = Path::new("fixture runtime");
    for output in [
        None,
        Some("NVIDIA driver not ready"),
        Some("Fixture RTX, wrong, 610.0"),
    ] {
        let state = probe_with(&NvidiaFixture::new(output, "profile unset"), runtime);
        assert!(state.gpu.is_none());
        assert_eq!(state.profile_mb, None);
    }
    for (output, vram, recommendation) in [
        ("Fixture RTX, 11999, 610.0", 11999, 1024),
        ("Fixture RTX, 12000, 610.0", 12000, 2048),
    ] {
        let state = probe_with(
            &NvidiaFixture::new(Some(output), "shader heap set to 512 MiB"),
            runtime,
        );
        let gpu = state.gpu.unwrap();
        assert_eq!(
            (gpu.name.as_str(), gpu.driver.as_str()),
            ("Fixture RTX", "610.0")
        );
        assert_eq!((gpu.vram_mb, gpu.recommended_mb), (vram, recommendation));
        assert_eq!(state.profile_mb, Some(512));
    }
}

#[test]
fn profile_write_only_runs_when_needed_and_reads_back_after_success_or_cancellation() {
    let runtime = Path::new("fixture runtime");
    let gpu = Some("Fixture RTX, 12000, 610.0");
    let unchanged = NvidiaFixture::new(gpu, "shader heap: 2048 MiB");
    let state = set_profile_with(&unchanged, runtime, 2048).unwrap();
    assert_eq!(unchanged.writes.get(), 0);
    assert_eq!(state.profile_mb, Some(2048));
    assert!(set_profile_with(&unchanged, runtime, 1024).is_err());
    assert_eq!(unchanged.writes.get(), 0);

    for cancel in [false, true] {
        let probe = NvidiaFixture {
            cancel,
            ..NvidiaFixture::new(gpu, "shader heap: 512 MiB")
        };
        let state = set_profile_with(&probe, runtime, 2048).unwrap();
        assert_eq!(probe.writes.get(), 1);
        assert_eq!(probe.reads.get(), 2);
        assert_eq!(state.profile_mb, Some(if cancel { 512 } else { 2048 }));
    }
}

#[test]
fn setup_choices_and_resets_use_the_selected_installation() {
    use cnf_launcher::app::{AppMode, AppState};
    use cnf_launcher::settings::GraphicsChoice;

    let fixture = tempfile::tempdir().unwrap();
    let runtime = fixture.path().join("Runtime");
    let game = fixture.path().join("Game");
    let app_data = fixture.path().join("launcher");
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::create_dir(&game).unwrap();
    fs::create_dir(&app_data).unwrap();
    fs::write(runtime.join("bin/larp.exe"), b"fixture").unwrap();
    fs::write(game.join("game_scarlett_master.exe"), b"fixture").unwrap();
    fs::write(
        app_data.join("launcher.json"),
        serde_json::to_vec(&json!({
            "larp_dir": runtime, "game_dir": game,
            "kb_enabled": true, "mouse_camera": "stick", "skip_intro": false,
            "auto_backup": false, "background": "current.png",
            "profiles": [
                {"id": "default", "name": "Player 1", "avatar": ""},
                {"id": "current", "name": "Current", "avatar": ""}
            ],
            "active_profile": "current"
        }))
        .unwrap(),
    )
    .unwrap();
    let app = AppState::with_app_data(AppMode::Live, &app_data).unwrap();
    assert!(!app.launcher_state().unwrap().has_previous_graphics);

    for (choice, profile, fps, budget) in [
        (GraphicsChoice::Recommended, "s", 60, "2500"),
        (GraphicsChoice::Lightest, "s", 30, "1500"),
        (GraphicsChoice::BestPicture, "x", 60, "default"),
    ] {
        app.apply_graphics(choice, None).unwrap();
        let state = app.launcher_state().unwrap();
        assert_eq!(
            (
                state.settings.profile.as_str(),
                state.settings.frame_rate,
                state.settings.stream_budget.as_str()
            ),
            (profile, fps, budget)
        );
        assert!(state.settings.kb_enabled);
    }

    fs::write(
        app_data.join("pre-optimize.json"),
        br#"{
        "larp_dir": "C:/old CNF runtime", "game_dir": "C:/old game",
        "active_profile": "default", "profile": "s", "frame_rate": "40",
        "stream_auto": false, "stream_mb": 4500, "kb_enabled": false
    }"#,
    )
    .unwrap();
    assert!(app.launcher_state().unwrap().has_previous_graphics);
    app.apply_graphics(GraphicsChoice::Previous, None).unwrap();
    let restored = app.launcher_state().unwrap().settings;
    assert_eq!(
        (
            restored.profile.as_str(),
            restored.frame_rate,
            restored.stream_budget.as_str()
        ),
        ("s", 40, "4500")
    );
    assert_eq!(restored.game_folder.as_deref(), Some(game.as_path()));
    assert_eq!(restored.runtime_folder.as_deref(), Some(runtime.as_path()));
    assert_eq!(restored.active_profile, "current");
    assert!(restored.kb_enabled);

    app.apply_graphics(GraphicsChoice::Defaults, Some(16384))
        .unwrap();
    let defaults = app.launcher_state().unwrap().settings;
    assert_eq!(
        (
            defaults.profile.as_str(),
            defaults.frame_rate,
            defaults.stream_budget.as_str()
        ),
        ("x", 60, "default")
    );
    assert!(!defaults.kb_enabled);
    assert_eq!(defaults.mouse_camera, "direct");
    assert!(defaults.skip_intro);
    assert!(!defaults.auto_backup);
    assert_eq!(defaults.background, "current.png");
    assert_eq!(defaults.active_profile, "current");
}
