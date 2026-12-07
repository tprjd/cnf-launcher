# CNF Launcher Rust rewrite

Status: ready-for-agent

## Problem Statement

Players use CNF Launcher to find the game and CNF runtime, manage settings and saves, and start play from one window. The current launcher needs Python and opens its interface in a separate browser window. Players need a simpler Windows installation that preserves the workflows and files they already depend on.

## Solution

Ship a Rust and Tauri 2 desktop launcher for Windows 11 x64 with a React and TypeScript interface. Keep the current Play, Setup, Settings, and Profiles flows. A player can link existing folders or install a verified CNF runtime, launch and monitor a game, manage player profiles and save snapshots, and apply runtime updates with recovery.

## User Stories

### Install and setup

1. As a Windows 11 x64 player, I want one launcher installer, so that I can start the app without installing Python or setting up a separate browser window.
2. As a returning player, I want to select my existing game folder and runtime folder, so that I can use the launcher without moving or converting my files.
3. As a player, I want Setup to find candidate game folders and runtime folders, so that I can choose a valid installation even when I do not remember its location.
4. As a player, I want to browse for a folder and see whether it is valid, so that I can resolve a missing or incorrect selection before I press Play.
5. As a player, I want Setup to show the selected folders, runtime version, and save and cache status, so that I can tell what is ready.
6. As a new player, I want to install a verified full CNF runtime in an empty folder, so that I can complete setup without overwriting existing files.
7. As a player who selects a populated folder, I want to use an existing valid runtime or choose another folder, so that the full install does not replace unrelated files.
8. As a returning player, I want to install a new launcher version with a new setup file, so that I can upgrade without changing the game, runtime, or save data.

### Play and game sessions

9. As a player, I want Play to use the selected game folder, runtime, and active profile, so that the game opens with the settings and saves I expect.
10. As a player, I want to choose Recommended, Lightest, or Best picture, so that I can select a practical setup without adjusting every setting.
11. As a player diagnosing a launch, I want to copy the launch command, so that I can inspect the executable and arguments.
12. As a player diagnosing a failure, I want a live log drawer and a saved play log, so that I can read the output during and after a game session.
13. As a player, I want Stop to confirm before it ends a launcher-started session and its child processes, so that I can stop the full session deliberately.
14. As a player, I want the game and its play log to continue when I close the launcher window, so that closing the window does not interrupt play.
15. As a player, I want to reopen the launcher during the same launcher-started session, so that I can see the live log and use Stop again.
16. As a player who starts the game with an original script, I want the launcher to show an external session as running, so that I know why another launch, profile changes, save restore, and runtime installation are blocked.
17. As a player in an external session, I want Stop to be unavailable, so that the launcher cannot terminate a session another program started.
18. As a tester, I want `--no-run` to open a read-only preview and show the launch command, so that I can inspect the UI while my current installation and any live session stay untouched.

### Settings, input, and graphics

19. As a returning player, I want my existing settings to appear in the launcher, so that I can continue with the same configuration.
20. As a player who also uses the original scripts, I want the launcher and scripts to use the same settings files, so that I can switch between them.
21. As a player, I want to choose Series S or Series X, a 30, 40, or 60 FPS cap, and a texture budget, so that I can tune the runtime for my PC.
22. As a player, I want to change keyboard and mouse mode, mouse camera mode, and skip intro, so that I can use my preferred controls and start sequence.
23. As a controller player, I want the input indicator to update when I plug or unplug an XInput controller, so that I know whether the launcher detects it.
24. As a player changing input mode, I want a restart confirmation and a block while a game runs, so that I know when the change takes effect.
25. As a controller player, I want the runtime to show Xbox prompts when keyboard and mouse mode is off and the launcher detects my controller, so that the prompts match my input.
26. As a player with an NVIDIA card, I want to see GPU memory and the current and recommended NVIDIA profile values, so that I can tell if a change is needed.
27. As a player, I want an admin prompt only after I request an NVIDIA profile change, so that the launcher and the game can run with standard privileges.
28. As a player who accepts or cancels an NVIDIA profile change, I want the launcher to read the current value again, so that the card shows the actual result.
29. As a player tuning graphics, I want auto-optimize to save my current graphics settings and suggest settings for my GPU, so that I can try the change and undo it.
30. As a player using Reset, I want to restore my saved settings or choose the detected defaults, so that I can recover the setup I prefer.
31. As a player, I want to select a local background image, so that I can personalize the Play screen.

### Player profiles and saves

32. As a returning player, I want the default player profile to use my existing saves in place, so that my current progress is available on the first launch.
33. As a player sharing the installation, I want to create and switch between profiles with separate saves, so that another player cannot replace my progress.
34. As a player, I want to recognize a profile by a preset picture or a cropped local picture, so that I can select the right profile from the switcher.
35. As a player, I want to confirm removal of a non-default profile and keep the default profile protected, so that I do not remove the original save slot by mistake.
36. As a player, I want to make a manual save snapshot and enable one before each Play, so that I have a recent backup when a live save is replaced.
37. As a player, I want a save snapshot to include both the saves and companion storage, so that I can recover the complete save state.
38. As a player, I want routine pruning to keep the newest 20 unarchived automatic snapshots and leave archived snapshots available, so that disk use stays manageable and selected backups survive.
39. As a player, I want to archive and unarchive snapshots, so that I can choose which automatic backups are exempt from removal.
40. As a player, I want Restore to confirm the selection and back up the current save pair first, so that I can recover my prior progress if I chose the wrong snapshot or the restore fails.

### Runtime releases and recovery

41. As a player, I want the launcher to check for a newer stable Windows runtime on open and when I ask, so that I can decide when to update.
42. As a player, I want to review the update notes and the shader-cache impact before downloading, so that I can plan around a cache rebuild.
43. As a player, I want to dismiss the update prompt with Later or Esc and reopen it from the update card, so that I can update when I am ready.
44. As a player, I want Download & Verify and Install to be separate actions for updates, so that I control when the runtime files change.
45. As a player, I want the launcher to reject a package with a missing, invalid, or mismatched SHA-256 checksum, so that unverified bytes cannot be installed.
46. As a player reusing a downloaded package, I want the launcher to check the staged archive again at install time, so that it cannot install a file that has changed since verification.
47. As a player, I want an update to preserve existing settings, profiles, saves, snapshots, and shader cache even when the archive includes replacement files, so that I can resume my setup after updating.
48. As a player whose update was interrupted, I want the launcher to recover the previous working runtime before it enables Play, so that I do not start a partial installation.
49. As a player who starts the game with an original script during an update, I want the launcher to stop applying changes when it detects the session and recover after it ends, so that it does not continue writing while the game runs.

## Implementation Decisions

- Build the React and TypeScript interface with Vite and bundle it in WebView2. Keep the current screens and styles. Use typed React state for local navigation, following the Stickmouse desktop pattern. Use typed Tauri commands for user actions and channels for state, log output, and download progress. Use native dialogs to select local files and folders.
- Give the Rust host ownership of settings, session state, and runtime writes. Keep the formats that the current launcher and original scripts read. Preserve unowned values and use the runtime's existing values for the settings it owns. The default profile keeps its original save location.
- Keep the launch calculation read-only. Use the same launch calculation for Play, Copy command, and preview. Preview has its own in-memory state, including when a live launcher is open, and has no access to write or launch actions.
- Launch the runtime directly with the selected arguments, working directory, and a clean set of runtime environment variables. Own the process tree for a launcher-started session. Keep session ownership and logging active after the window closes. Reopening restores the same session.
- Use the selected runtime's executable identity to detect external sessions. Apply the same active-session checks to any conflicting host action.
- Use XInput for controller detection and retain the current runtime's input rules. Query NVIDIA profile values with standard privileges. Request elevation for the confirmed NVIDIA profile write and read the value again afterward.
- Retain the current profile, snapshot, archive, and retention formats. Stage restore work and back up the existing save pair before replacing it.
- Select the full package or update package from the stable upstream Windows release. Bind the release, asset identity, and published SHA-256 to the staged download. Check the same bytes again before extraction.
- Validate the archive and destination before applying files. A full install uses a new or empty runtime folder. An update protects existing settings, player profiles, save data, snapshots, and shader cache.
- Keep a durable recovery record and enough of the prior runtime to roll back an interrupted update. Recheck for a game immediately before updating and at write boundaries. If an external session is detected during the update, pause writes and recover after the session ends.
- Ship an x64 setup EXE with WebView2 setup when required. Use a new setup EXE for launcher upgrades. Keep the GPL-3.0-or-later notices and Mandy attribution for reused code. Verify redistribution rights for reused images and icons.

## Testing Decisions

- Use the desktop UI and its public commands as the primary test boundary. Observe the screen, process state, log output, and actual files.
- Test React navigation and dialogs through their visible controls. Check that the port preserves preview restrictions, session button states, snapshot refresh, and update progress and recovery.
- Drive the packaged desktop app against a disposable legacy installation. Use a test process that records launch arguments and environment, starts a child process, and writes log messages. Use local synthetic release responses and archives for repeatable install and recovery checks.
- Verify setup, settings, and preview with paths that contain spaces and non-ASCII characters, legacy INI files with comments and unknown values, and two profiles with distinct saves. Compare file hashes and directory names to prove that preview leaves the fixture untouched.
- Verify session controls with a launcher-started process tree and a separately started process. Close and reopen the window during play. Check continued logging, the return of Stop for the owned tree, and blocked conflicting actions for the external session.
- Verify snapshots and restore with the saves and storage pair, 21 unarchived automatic snapshots, and an older archived snapshot. Interrupt a restore between the two directory changes and verify that the previous pair is recoverable.
- Verify runtime release selection, note display, cache warnings, checksum failures, changes to a cached file, and full-install folder choices. Interrupt update or recovery at a write boundary and check protected files, game-session checks, restored runtime bytes, and the disabled Play state until recovery finishes.
- Smoke-test the setup EXE and upgrade on Windows 11 x64. Use a real CNF installation copy for script interoperability, and use actual XInput and NVIDIA hardware for device detection and elevation checks.
- Use the pinned launcher as the behavior reference. The rewrite starts without an application test suite. Extend the planned tests only where they cover an observable risk that other checks miss.

## Out of Scope

- Platforms outside Windows 11 x64 for the first release.
- In-app updates to the launcher itself.
- Distribution of game files as part of the launcher installer.
- Browser-server launch modes and legacy command-line flags other than `--no-run`.
- A redesign of the current UI flows.

## Further Notes

- The original scripts can start the game between launcher process checks. The update recovery rule applies when an external session is detected.
- The [glossary](../../GLOSSARY.md) defines project terms. The [stack and release](../../docs/adr/0001-use-rust-and-tauri.md), [installation compatibility](../../docs/adr/0002-support-existing-installations-in-place.md), [game sessions](../../docs/adr/0003-distinguish-launcher-and-external-game-sessions.md), and [runtime recovery](../../docs/adr/0004-verify-runtime-packages-and-recover-updates.md) records preserve the agreed decisions.
- The [implementation plan](../../docs/superpowers/plans/2026-12-07-cnf-launcher.md) maps the work to tasks and checks. The [pinned upstream launcher](https://github.com/dexifried/cnf-launcher/tree/e1d745e6b5a9b01e06fd385114bfa1d01fd4cf9a) is the parity reference.
- The [renderer decision](../../docs/adr/0005-use-react-and-typescript-for-the-renderer.md) records the React and TypeScript stack and the local navigation pattern.
