# Use Rust and Tauri for the Windows launcher

Use Rust and Tauri 2 so the launcher can reuse the existing web interface and communicate directly with its backend. Ship a launcher installer for Windows 11 x64 to give the first release one test target. The installer contains the launcher, and the launcher helps the player locate the game folder and locate or install the CNF runtime.

Keep the existing Play, Setup, Settings, and Profiles flows in the first release. Players upgrade the launcher by running a new setup file. The in-app update flow installs CNF runtime packages.

`--no-run` is the only legacy command-line flag in the first release. It opens a read-only desktop preview that can show the launch command. Preview mode leaves the game, settings, saves, and runtime files untouched.
