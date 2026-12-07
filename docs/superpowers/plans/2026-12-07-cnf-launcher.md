# CNF Launcher Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a Windows 11 x64 installer for a Rust rewrite that preserves the current CNF Launcher workflows and opens existing installations in place.

**Architecture:** Bundle the existing web interface in Tauri 2 and replace browser HTTP requests with typed commands and channels. The Rust host owns settings, game sessions, save operations, and runtime installation. The renderer displays state and sends user actions to the host.

**Tech Stack:** Rust 1.99.0, Rust edition 2024, Tauri 2, Windows WebView2, React, strict TypeScript, Vite, and an NSIS x64 installer.

**Spec:** [Stack and release](../../adr/0001-use-rust-and-tauri.md), [existing installations](../../adr/0002-support-existing-installations-in-place.md), [game sessions](../../adr/0003-distinguish-launcher-and-external-game-sessions.md), and [runtime updates](../../adr/0004-verify-runtime-packages-and-recover-updates.md).

## Global Constraints

- Target Windows 11 x64. Keep the existing Play, Setup, Settings, and Profiles flows.
- Use the original game and runtime folders in place. Keep their formats readable by the original scripts. Use the user's files for a manual trial only after verifying the same operation on a copy or fixture.
- Support `--no-run` as a read-only desktop preview. Calculate the launch command without creating directories. Keep preview state in memory and leave existing settings, saves, and runtime files untouched.
- Keep the launcher unelevated. Request Windows elevation only for the explicit NVIDIA profile write. Expose purpose-specific Tauri commands to the bundled UI.
- Follow [the contribution guide](../../../CONTRIBUTING.md) and [agent instructions](../../../AGENTS.md). Use targeted tests for risks that existing checks miss. Record the dependencies and keep the lockfiles.
- Use upstream launcher commit [`e1d745e6`](https://github.com/dexifried/cnf-launcher/tree/e1d745e6b5a9b01e06fd385114bfa1d01fd4cf9a) as the parity reference. Keep its GPL-3.0-or-later notices and Mandy attribution when reusing its code. Check redistribution rights for each reused asset.
- Ship a launcher setup EXE. The in-app installer updates the CNF runtime. A new launcher version uses a new setup EXE.

## Review Focus

| Input or failure | Expected behavior | Task |
| --- | --- | --- |
| A legacy installation has a non-ASCII path and INI comments, unknown keys, and a BOM | Read the effective settings and preserve unrelated bytes when changing a setting. | 2 |
| A restore fails after the first half of a save pair is replaced | Recover both live directories from the pre-restore snapshot. | 3 |
| The player closes the window during play or starts the game outside the app | Keep owned logs and controls available on reopen. Block conflicting operations during external sessions. | 4 |
| A cached archive differs from the package verified earlier | Reject it before changing the target. | 6 |
| Windows stops during update or the original script starts a game | Keep a recovery journal. Recover after the game exits and before Play becomes available. | 7 |

## File Map

| Area | Paths | Responsibility |
| --- | --- | --- |
| Host and renderer | `src-tauri/src/lib.rs`, `src-tauri/src/app.rs`, `index.html`, `src/ui.js`, `src/bridge.js` | Desktop entry point, command routing, operation gates, screens, and UI transport. |
| Existing installs and saves | `src-tauri/src/settings.rs`, `src-tauri/src/profiles.rs`, `src-tauri/src/saves.rs` | File formats, discovery, profile entry and path rules, backup and restore. |
| Windows process and hardware | `src-tauri/src/launch.rs`, `src-tauri/src/session.rs`, `src-tauri/src/hardware.rs` | Launch command, game lifecycle and log, input and GPU queries. |
| Runtime packages | `src-tauri/src/runtime/release.rs`, `src-tauri/src/runtime/install.rs` | Release metadata, download verification, staged install, and recovery. |
| Verification and packaging | `src-tauri/tests/`, `tests/fixtures/`, `tests/windows-smoke.md`, `src-tauri/tauri.conf.json` | Synthetic installs, Windows test cases, and installer configuration. |

## Task 1. Start the desktop app and preview

**Files:** Create `index.html`, `src/ui.js`, `src/bridge.js`, `vite.config.js`, and the Tauri host under `src-tauri/`. Update `package.json` and its lockfile.

**Interfaces:** `AppMode::Live | AppMode::Preview`. `launcher_state() -> LauncherState` returns the mode, selected folders, game session, and runtime operation. The renderer calls the same command in both modes.

- [ ] Verify the pinned Node and npm versions. Verify Rust 1.99.0, the x64 MSVC build tools, Windows SDK, and WebView2 before attempting a host build. Rust and Cargo were absent from PATH during planning. Local Git initialization can occur at implementation time if the folder still has no repository.
- [ ] Bundle the upstream web screen shell and source assets approved for redistribution. Retain the current navigation and empty-state copy. Set Vite output to `dist/` and package that directory in Tauri.
- [ ] Implement startup from the normal shortcut and with `--no-run`. Route any write, network install, or game process action through a live-mode check. Preview may inspect existing files and show the command. Keep its state separate from a running live instance.
- [ ] Run `npm run build` then `npm run tauri dev`. Confirm that Play, Setup, Settings, and Profiles render in the desktop app. Repeat with the preview argument and a synthetic installation. Confirm that file hashes and directory names stay identical after opening every screen and requesting the launch command.

## Task 2. Read and write legacy settings and find installations

**Files:** Create `src-tauri/src/settings.rs`, `src-tauri/tests/legacy_settings.rs`, and synthetic INI and JSON files in `tests/fixtures/legacy/`. Extend `app.rs` and the Setup and Settings screens.

**Interfaces:** `settings::load(app_data: &Path) -> Result<Settings, LauncherError>`. `settings::discover(kind: FolderKind, roots: &[PathBuf]) -> Vec<PathBuf>`. `settings::save_patch(current: &Settings, patch: SettingsPatch) -> Result<Settings, LauncherError>`.

- [ ] Add `legacy_settings_round_trip`. Use a folder with spaces and non-ASCII characters, and INIs with a BOM, CRLF, unknown keys, and comments. Give the INI and JSON conflicting frame rates and assert that the INI wins. Assert that an edit preserves unowned INI text.
- [ ] Keep `%APPDATA%/CNFLauncher/launcher.json` for launcher choices, console profile, profile list, and active profile. Treat `options.ini` as authoritative for `frame_rate` and `stream_budget`, and `controls.ini` for `enabled`. Fall back to `game-dir.txt` when JSON has no game path and mirror an explicitly selected valid game folder there. Read the runtime version from `BUILD.txt`.
- [ ] Check the existing game and runtime markers `game_scarlett_master.exe` and `bin/larp.exe`. Port the bounded folder search and Browse flow. Return candidates and require an explicit selection. Revalidate each selection and report when the folder is no longer accessible.
- [ ] Run `cargo test --manifest-path src-tauri/Cargo.toml --test legacy_settings`. Verify that the round trip passes. Open the fixture with the desktop UI, select each folder, and check the Setup status and files read by the original scripts.

## Task 3. Preserve profiles, pictures, and save snapshots

**Files:** Create `src-tauri/src/profiles.rs`, `src-tauri/src/saves.rs`, and `src-tauri/tests/profiles_and_saves.rs`. Extend `app.rs` and the Profiles and Saves screens.

**Interfaces:** `profiles::data_dir(settings: &Settings) -> PathBuf`. `saves::snapshot(data_dir: &Path, snapshot_root: &Path, kind: SnapshotKind) -> Result<SnapshotId, LauncherError>`. `saves::restore(data_dir: &Path, snapshot_root: &Path, id: &SnapshotId) -> Result<(), LauncherError>`.

- [ ] Add `legacy_snapshots_and_retention` and `restore_failure_recovers_save_pair`. Cover the default and one named profile, both directories `saves` and `storage`, an archived automatic snapshot, and 21 unarchived automatic snapshots. Inject a failure after the first live directory changes.
- [ ] Keep the default profile in `data/`, other profiles in `profiles/<id>/data/`, and snapshots in `save-snapshots/<id>/`. Prefer title container `7952987A`, then the first sorted legacy container with a saves directory. Read legacy snapshot names and the `ARCHIVED` marker. Keep the latest 20 unarchived automatic backups.
- [ ] Port profile creation, switching, removal with confirmation, picture presets and crop/import, and background selection. Keep the default profile protected from removal. Verify the selected profile path before any deletion. Keep file access limited to the approved profile and selected picture.
- [ ] Restore both directories from a prepared copy. Take a pre-restore snapshot first and roll back both directories if half of the restore fails.
- [ ] Run `cargo test --manifest-path src-tauri/Cargo.toml --test profiles_and_saves`. Verify backup, archive, unarchive, and restore on two profiles through the UI.

## Task 4. Launch, track, and stop Windows game sessions

**Files:** Create `src-tauri/src/launch.rs`, `src-tauri/src/session.rs`, `src-tauri/tests/session_lifecycle.rs`, and a synthetic game-process fixture. Extend `app.rs`, the bridge, and the Play screen.

**Interfaces:** `launch::plan(settings: &Settings, controller_connected: bool) -> Result<LaunchPlan, LauncherError>`. `SessionManager::observe(runtime: &Path) -> Result<SessionStatus, LauncherError>`, with idle, launcher-started, and external status. `SessionManager::start(plan: &LaunchPlan)` and `stop_owned()` each return `Result<(), LauncherError>`. A failed observation blocks conflicting writes until the app can establish that the selected runtime is idle.

- [ ] Add `launch_argv_env_and_no_side_effects`. Compare the argument list, working directory, and environment with the pinned [launch code](https://github.com/dexifried/cnf-launcher/blob/e1d745e6b5a9b01e06fd385114bfa1d01fd4cf9a/cnf_core.py#L554-L595). Cover Series S and X, 30/40/60 FPS, texture settings, skip intro, stale inherited `LARP_*` values, both profile paths, and no files created by the planner.
- [ ] Implement Play from the typed plan. Make the optional automatic backup before launch and report backup failure as the legacy launcher does. Spawn directly with the selected runtime folder and capture output to `logs/play.log` and a Tauri channel. Use the same plan for Copy command and preview.
- [ ] Create an owned Windows Job Object at process creation. Keep its handles and the log writer in the host when the window closes. Use live-mode single-instance startup to reopen the window and reconnect to the existing session and log stream. Stop requires confirmation and ends the owned tree.
- [ ] Observe external sessions by the executable identity of the selected runtime. Use the same guard for Play, profile changes, save restore, and runtime installation. Show external activity without enabling Stop. Keep one host operation active at a time for the selected runtime.
- [ ] Run `cargo test --manifest-path src-tauri/Cargo.toml --test session_lifecycle`. On Windows, start the fixture with a child process. Close and reopen the window while output is written, then use Stop. Confirm both processes end. Start the fixture outside the launcher and confirm each conflicting action is blocked.

## Task 5. Restore controller, GPU, and optimization controls

**Files:** Create `src-tauri/src/hardware.rs` and `src-tauri/tests/hardware_settings.rs`. Update `launch.rs` and the Play and Settings screens.

**Interfaces:** `hardware::controller_connected() -> bool`. `hardware::probe(runtime: &Path) -> HardwareState`. `hardware::set_nvidia_profile(runtime: &Path, target_mb: u32) -> Result<HardwareState, LauncherError>`.

- [ ] Add tests for an XInput device in any of four slots, no NVIDIA tools, malformed GPU output, 11999 and 12000 MiB, and a profile already at the target. Test that optimization saves its previous settings and changes only console profile, frame-rate cap, and texture budget.
- [ ] Use XInput 1.4 for the indicator and legacy launch rules. With keyboard and mouse off, omit the mouse camera setting. Set Xbox prompts only when an XInput controller is present. Keep the restart confirmation and block the mode switch while a game runs.
- [ ] Port [NVIDIA readback and thresholds](https://github.com/dexifried/cnf-launcher/blob/e1d745e6b5a9b01e06fd385114bfa1d01fd4cf9a/cnf_core.py#L475-L527) and the [optimization and reset defaults](https://github.com/dexifried/cnf-launcher/blob/e1d745e6b5a9b01e06fd385114bfa1d01fd4cf9a/cnf_core.py#L624-L667). Keep the Recommended, Lightest, and Best picture presets. Keep the restore snapshot at `pre-optimize.json`. Request elevation only for the confirmed profile write and re-read the value after completion or cancellation.
- [ ] Run `cargo test --manifest-path src-tauri/Cargo.toml --test hardware_settings`. On Windows, plug and unplug an XInput controller. On an NVIDIA test machine, cancel the profile change and then accept it. Check the displayed value after both actions.

## Task 6. Check and verify CNF runtime packages

**Files:** Create `src-tauri/src/runtime/mod.rs`, `src-tauri/src/runtime/release.rs`, and `src-tauri/tests/runtime_packages.rs`. Extend `app.rs` and the update modal.

**Interfaces:** `release::latest(kind: PackageKind) -> Result<ReleaseAsset, LauncherError>`. `release::download_verified(asset: &ReleaseAsset, staging: &Path) -> Result<VerifiedPackage, LauncherError>`. The package binds its local ZIP path to the release, asset identity, kind, size, and SHA-256 digest. `AppState` tracks status and progress separately from the verified package.

- [ ] Add tests with recorded release metadata and local ZIP fixtures. Cover the stable Windows FULL and UPDATE assets, an absent checksum, a malformed digest, an interrupted download, a digest mismatch, and a cached ZIP changed before installation.
- [ ] Read the same upstream stable release endpoint and asset selection as the pinned launcher. Parse headed patch notes and the shader-cache impact line as text. Compare the selected release with the version in `BUILD.txt`.
- [ ] Stream the selected archive to a partial file. Require a published SHA-256 digest and verify the bytes before making the file available to Install. Recheck the staged archive when opening it for extraction. Keep the release and actual asset paired through both actions.
- [ ] Run `cargo test --manifest-path src-tauri/Cargo.toml --test runtime_packages`. Check Download & Verify, progress, notes, error status, and separate Install action using a synthetic release. Confirm a failed download never changes the runtime folder.

## Task 7. Install packages without overwriting player data

**Files:** Create `src-tauri/src/runtime/install.rs` and `src-tauri/tests/runtime_install.rs`. Extend `app.rs` and the Setup and update screens.

**Interfaces:** `install::apply(runtime: &Path, package: &VerifiedPackage, sessions: &SessionManager) -> Result<(), LauncherError>`. `install::recover(runtime: &Path, sessions: &SessionManager) -> Result<RecoveryState, LauncherError>`. The host disables Play while a runtime has an incomplete transaction.

- [ ] Add `full_install_checks_destination`, `update_keeps_protected_files`, `rollback_is_repeatable`, and `external_session_defers_recovery`. Use a small archive fixture, an existing copied runtime, and failures at file replacement and commit boundaries. Compare byte hashes, installed version, and directory names before and after each recovery.
- [ ] Validate the entire archive and destination before live writes. Handle the upstream `Larp/` wrapper. Reject paths outside the chosen folder, ambiguous Windows names, duplicate destinations, linked paths, and file/directory conflicts. For a full install, recheck that the folder is new or empty just before publishing it. Offer an existing valid runtime as a selection.
- [ ] Preserve `options.ini`, `controls.ini`, `game-dir.txt`, `data/`, `profiles/`, `save-snapshots/`, `cache/`, and existing logs during an update. Treat `BUILD.txt` as runtime metadata. Extract payloads to separate same-volume staging and validate the expected runtime files.
- [ ] Write and flush a complete undo journal before the first live replacement. Record replaced files and paths created by the transaction. Apply same-volume replacements. Verify the resulting install before committing. On restart, roll back uncommitted changes or finish cleanup for a committed update. Keep recovery data and block Play if recovery fails.
- [ ] Check for a game immediately before applying an update and at file boundaries. If an external session is detected during apply or recovery, defer further writes until it exits. Original scripts can launch between checks because they do not take the launcher lock. Recovery remains required after any detected overlap.
- [ ] Run `cargo test --manifest-path src-tauri/Cargo.toml --test runtime_install`. Verify the full-install destination matrix, hash mismatches, unchanged protected files, repeated recovery after interruption, and game-session guards.

## Task 8. Verify parity and build the Windows installer

**Files:** Complete `src-tauri/tauri.conf.json`, `tests/windows-smoke.md`, and distribution notices. Update `CONTRIBUTING.md` with working build and preview commands.

- [ ] Trace each Play, Setup, Settings, and Profiles control to a host command and test the flow in the desktop app. Verify the read-only preview, log drawer, clipboard, profile switcher and crop, version readback, and notices. Check that Later or Esc dismisses the update modal while the update card remains. Check loading, disabled controls, and errors while a game runs and after reopening.
- [ ] Run the following before building the installer. Each command must exit successfully.

  ```powershell
  npm ci
  npm run format:check
  npm run lint
  npm run check
  npm run build
  cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
  cargo clippy --manifest-path src-tauri/Cargo.toml --locked --workspace --all-targets -- -D warnings
  cargo test --manifest-path src-tauri/Cargo.toml --locked --workspace
  npm run tauri build -- --target x86_64-pc-windows-msvc --bundles nsis
  ```

- [ ] Install the setup EXE on a clean Windows 11 x64 test machine. Verify that setup handles missing WebView2 and that the installed app starts without developer tools. Check that the installer contains only launcher files and the applicable notices.
- [ ] Open a copied existing CNF installation and complete a runtime update with recovery and a save restore. Check the resulting files with the original scripts in that copy. Repeat the launch, close, reopen, and Stop smoke checks with a real game and access to a test installation. Record which checks used a fixture, a real runtime, a controller, or a physical NVIDIA GPU.
- [ ] Upgrade the launcher with a second installer and verify that the existing runtime, settings, and save files remain in place. Keep the installer and matching source with the manual release artifacts.

## Implementation Order

Start with Tasks 1 and 2. Once their command and state interfaces are stable, Tasks 3 and 6 can proceed independently in separate write areas. The orchestrator owns the shared host module and integrates each UI command. Finish Task 4 before the hardware launch integration and runtime transaction gate. Task 7 depends on Tasks 4 and 6. Task 8 verifies the integrated app.

Review and commit each verified task as a local checkpoint if Git has been initialized. Use the project's model and delegation rules for each implementation or review task.

## Task 9. Port the renderer to React and TypeScript

Complete the review fixes before migrating. Use the [renderer decision](../../adr/0005-use-react-and-typescript-for-the-renderer.md) as the technology and navigation reference. Keep the Rust APIs and CSS unless a focused change is needed for parity.

- [ ] Add the React entry point and React Vite plugin. Port the Tauri bridge to a typed TypeScript module and add React Hooks and accessibility lint rules from Stickmouse.
- [ ] Convert the launcher shell, Setup, settings, game-session controls, and hardware controls to React. Use typed local navigation. Split profile and save controls and the runtime update flow into React components with explicit props.
- [ ] Port and run the renderer regression fixtures against the React UI. Cover preview guards, external-session controls, snapshot refresh, update progress, and recovery. Remove the legacy JavaScript entry point and imperative modules after the React app covers their workflows.
- [ ] Run frontend and Rust checks. Build a new x64 NSIS release from the reviewed React commit and repeat the disposable install and packaged-app smoke. Archive matching source and notices with the new installer.
