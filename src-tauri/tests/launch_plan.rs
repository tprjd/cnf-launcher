use cnf_launcher::{
    launch::{self, GAME_EXE, RUNTIME_EXE},
    settings::{PlayerProfile, Settings},
};
use std::{ffi::OsString, fs};

#[test]
fn launch_argv_env_and_no_side_effects() {
    // Each test process gets its own environment. Other tests may run concurrently.
    if std::env::var_os("CNF_LAUNCH_PLAN_FIXTURE").is_none() {
        let result = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "launch_argv_env_and_no_side_effects",
                "--nocapture",
            ])
            .env("CNF_LAUNCH_PLAN_FIXTURE", "1")
            .env("lArP_stale", "must-be-removed")
            .env("LARP_PROMPTS", "wrong")
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let runtime = dir.path().join("CNF Próbá");
    let game = dir.path().join("Player's game");
    fs::create_dir(&game).unwrap();
    fs::create_dir_all(runtime.join("bin")).unwrap();
    fs::write(game.join(GAME_EXE), []).unwrap();
    fs::write(runtime.join(RUNTIME_EXE), []).unwrap();
    let mut settings = Settings::default();
    settings.game_folder = Some(game.clone());
    settings.runtime_folder = Some(runtime.clone());
    for (profile, rate, kb, pad, prompts, slot) in [
        ("s", 30, true, true, "auto", "default"),
        ("x", 40, false, true, "xbox", "guest"),
        ("x", 60, false, false, "auto", "guest"),
    ] {
        settings.profile = profile.into();
        settings.frame_rate = rate;
        settings.kb_enabled = kb;
        settings.skip_intro = kb;
        settings.stream_budget = if kb { "default" } else { "4096" }.into();
        settings.active_profile = slot.into();
        if settings.profiles.len() == 1 {
            settings.profiles.push(PlayerProfile {
                id: "guest".into(),
                name: "Guest".into(),
                avatar: String::new(),
            });
        }
        let plan = launch::plan(&settings, pad).unwrap();
        let mut args = vec![
            OsString::from("run"),
            game.join(GAME_EXE).into_os_string(),
            "--execute".into(),
        ];
        args.extend(
            if kb {
                vec!["--console", "series-s", "--", "-skipToIIS"]
            } else {
                vec!["--stream-budget", "4096", "--"]
            }
            .into_iter()
            .map(OsString::from),
        );
        assert_eq!(plan.args, args);
        assert_eq!(plan.executable, runtime.join(RUNTIME_EXE));
        assert_eq!(plan.cwd, runtime);
        assert!(plan.display().contains("Player''s game"));
        let env: std::collections::BTreeMap<_, _> = plan.environment.into_iter().collect();
        let key = |k: &str| OsString::from(k);
        assert_eq!(
            env[&key("LARP_DATA_DIR")],
            runtime
                .join(if kb { "data" } else { r"profiles\guest\data" })
                .as_os_str()
        );
        assert_eq!(
            env[&key("LARP_CACHE_DIR")],
            runtime.join("cache").as_os_str()
        );
        assert_eq!(env[&key("LARP_FRAME_RATE")], rate.to_string().as_str());
        assert_eq!(env[&key("LARP_PROMPTS")], prompts);
        assert_eq!(
            env.get(&key("LARP_MOUSE_CAMERA"))
                .map(|v| v.to_str().unwrap()),
            kb.then_some("direct")
        );
        assert!(
            env.keys()
                .all(|key| !key.eq_ignore_ascii_case("larp_stale"))
        );
        for (name, value) in [("LARP_DS_TRIGGERS", "1"), ("LARP_TRAINER", "1")] {
            assert_eq!(env[&key(name)], value);
        }
        for (name, folder) in [("LARP_DLSS_PATH", "dlss"), ("LARP_FSR_PATH", "fsr")] {
            assert_eq!(
                env[&key(name)],
                runtime.join("bin").join(folder).as_os_str()
            );
        }
        assert_eq!(env[&key("CNF_LAUNCH_PLAN_FIXTURE")], "1");
    }
    assert_eq!(fs::read_dir(runtime).unwrap().count(), 1);
}
