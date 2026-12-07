# CNF Launcher

CNF Launcher is a Windows 11 x64 desktop app that starts Grand Theft Auto VI with the CNF runtime. Use it to link an existing installation, change game settings, manage player profiles and save snapshots, and install runtime updates.

## Install and start the game

1. Run the CNF Launcher setup EXE. Get it from [Releases](https://github.com/tprjd/cnf-launcher/releases) when available, or [build the installer from source](CONTRIBUTING.md#windows-installer-and-desktop-preview).
2. Open **CNF Launcher** from the Start menu. In **Setup**, select the game folder that contains `game_scarlett_master.exe`.
3. If you have the CNF runtime, select the runtime folder that contains `bin\larp.exe`. The default player profile uses your existing saves in place.
4. If you need the CNF runtime, select **Download CNF**, then **Download & Verify**. Select **Choose install folder** and choose a new or empty folder.
5. When both folders are ready, select **Play**.

Setup installs the launcher for your Windows user account. It needs internet access to install Microsoft Edge WebView2 Runtime if your PC does not have it. Supply the game files separately.

## Launcher features

- **Play** starts the game with the active player profile. Open **Play log** to see game output. The launcher can detect an external session and can stop a session that it started.
- **Settings** includes graphics and input options, hardware information, and the launch command.
- **Profiles** gives each player a separate save slot. You can create a save snapshot manually or set the launcher to make one before each start.
- Runtime updates use a published SHA-256 checksum. The launcher checks the package before it applies files and can recover the previous runtime after an interrupted update.

PS5 Pro is an experimental graphics preset for compatible CNF runtimes. If the preset is unavailable, select **Check PS5 Pro support** in Quick settings or Settings. The launcher runs the selected runtime's help command to check for the preset.

## Run from source

Use PowerShell from the project root. Install the Node.js and npm versions in [`package.json`](package.json). On Windows, desktop development also requires the Rust toolchain in [`rust-toolchain.toml`](rust-toolchain.toml), MSVC x64 build tools, the Windows SDK, and Microsoft Edge WebView2 Runtime.

```powershell
npm ci
npm run tauri dev
```

To inspect your existing installation in a read-only desktop preview, run `npm run tauri dev -- -- --no-run`.

### Open the browser preview

After `npm ci`, run `npm run preview:browser` and open the [local preview in Microsoft Edge](http://127.0.0.1:1431/browser-preview/). The preview uses simulated game sessions, profiles, saves, hardware, and runtime updates. It keeps demo changes in browser storage.

## Project documentation

- [Contributing guide](CONTRIBUTING.md) for development checks, installer builds, and releases.
- [Windows smoke tests](tests/windows-smoke.md) for desktop and installer checks.
- [Glossary](GLOSSARY.md) and [architecture decisions](docs/adr) for project terms and design decisions.

## License and credits

CNF Launcher is available under [GPL-3.0-or-later](LICENSE). This project adapts the CNF Launcher by dexifried and contributors, which builds on Mandy (Leonida) by ProjectLeonida and contributors. See the [notices](NOTICE.md) for attribution and asset licenses.
