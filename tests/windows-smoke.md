# Windows 11 x64 release smoke test

Use the [build machine requirements](../CONTRIBUTING.md#windows-installer-and-desktop-preview). Run these commands from the project root and check each exit code.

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

## Installer

1. Copy the setup EXE to a clean Windows 11 x64 test machine with a standard user account and no developer tools. To test missing WebView2, use an image that does not have the runtime. Check that setup downloads and installs WebView2 and then completes.
2. Open CNF Launcher from the Start menu. Check that it opens the Play screen and shows Setup. Open About and check the attribution. In the installation folder, compare `LICENSE` and `NOTICE.md` with the source files. Check that the installer contains only the launcher, license, notices, and uninstaller.
3. Link a disposable game folder and runtime folder. Record the paths, selected profile, settings, and hashes of the game, runtime, and save files. Close the launcher. Run a second setup EXE with a higher launcher version. Reopen the launcher and check the paths, settings, selected profile, and hashes. Check the installed executable version and the entry in Installed apps.
4. Uninstall the test installation. Check that setup removed the launcher and left the selected game folder, runtime folder, settings, and saves in place.

## Disposable installation matrix

Use folders with spaces and non-ASCII characters, such as `My Játék` and `CNF Próbá`. Use an empty marker named `game_scarlett_master.exe` in the game folder. In the runtime folder, put the synthetic runtime at `bin/larp.exe`, legacy INI files with comments and unknown values, two profiles with distinct saves and companion storage, and a `BUILD.txt` version. Compile the [synthetic runtime](../src-tauri/tests/fixtures/session_process.rs) for sessions. It starts a child process and writes process IDs and log output. Never point the fixture at a real game executable.

```powershell
$fixture = Join-Path ([System.IO.Path]::GetTempPath()) "CNF smoke $(New-Guid)"
$gameFolder = Join-Path $fixture 'My Játék'
$runtimeFolder = Join-Path $fixture 'CNF Próbá'
New-Item -ItemType Directory -Path $gameFolder, (Join-Path $runtimeFolder 'bin') -Force | Out-Null
New-Item -ItemType File -Path (Join-Path $gameFolder 'game_scarlett_master.exe') | Out-Null
rustc --edition 2024 src-tauri/tests/fixtures/session_process.rs -o (Join-Path $runtimeFolder 'bin/larp.exe')
Set-Content -LiteralPath (Join-Path $runtimeFolder 'BUILD.txt') -Value 'v999.0.0'
$env:APPDATA = Join-Path $fixture 'Roaming'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $fixture 'WebView'
```

Set these variables in the PowerShell process that starts the test launcher. Start the installed executable by its full path. Inventory the fixture game, runtime, and launcher settings separately so WebView2 cache files do not appear in the comparison. Record the relative directory names and SHA-256 of each file before and after the applicable checks.

| Area | Controls and host commands | Check |
| --- | --- | --- |
| Setup | Find, Browse, and choose folders (`discover_folders`, `browse_folder`, `select_folder`) | Leave invalid choices unselected. Select the disposable folders. Check paths, version, save and cache status, and saved selections after reopening. |
| Play | Launch and stop (`play_game`, `stop_game`, `watch_session`) | Check the copied launch command, arguments, working directory, environment, and both log streams. Close and reopen the launcher. Confirm continued logging and Stop on the same session. Cancel Stop once, then confirm and check that both processes exit. Start the same test runtime separately. Check that Stop is unavailable and that Play, profile changes, restore, and runtime installation are blocked. Check that the controls recover after that process exits. |
| Settings | Legacy and graphics controls (`update_settings`, `apply_graphics_choice`, `controller_connected`, `hardware_state`, `configure_nvidia_profile`) | Check console profile, FPS, texture budget, keyboard and mouse, mouse camera, intro, background, optimize, and reset. Compare the resulting INI and JSON files, including unowned values and comments. Only use the NVIDIA write controls on authorized test hardware. |
| Profiles | Profile switcher and crop, snapshots (`change_profile`, `pick_picture`, `saved_pictures`, `list_save_snapshots`, `change_saves`) | Check create, switch, picture crop and readback, removal confirmation, and default protection. Replace both save directories and restore the pair. Check the backup taken before restore. Use 21 automatic snapshots and an older archived snapshot to check retention. Interrupt restore between directory changes and verify recovery of the previous pair. |
| Runtime releases | Update card and modal (`check_runtime_package`, `runtime_package_state`, `download_runtime_package`, `pick_runtime_install_folder`, `install_runtime_package`) | Check release notes and cache warning. Dismiss with Later and Esc, then reopen from the card. Check loading and errors. Verify a download before you install it. Reject an absent, invalid, or mismatched checksum and a modified cached archive. Test new, empty, already valid, and unrelated populated destinations with synthetic packages. Interrupt an update and verify recovery, protected files, and blocked Play. The synthetic release and archive cases run through the `runtime_packages` and `runtime_install` integration tests. |
| Preview | `--no-run`, Setup, Copy the command and About | With the live launcher open, start the same executable with `--no-run`. Check the preview title and read-only message. Choose the fixture folders and compare the command and clipboard. Check that writes and Play are blocked and that the live window retains its selections. Restart the preview and check that its selections are empty. Compare the fixture inventory and check that the preview started no runtime process. |

## Real runtime and hardware

Perform these checks only on an authorized test machine with a copied CNF installation and its original scripts. Apply a verified runtime update and check that the scripts can read the preserved settings and restored save pair after recovery. Use the real game to verify launch, log, close, reopen, and Stop. Plug and unplug a physical XInput controller. Check the input indicator and Xbox prompts with keyboard and mouse mode off. On a physical NVIDIA GPU, check memory and current values, request a profile change, and test both cancel and accept on the elevation prompt. Check the value read back after each choice.

Record the Git commit, setup EXE SHA-256, Windows build, WebView2 version, build tool versions, and the results and limits of each fixture, clean-machine, real-runtime, and hardware check. Keep these results with the [matching source and notices](../NOTICE.md#distributing-a-windows-build).
