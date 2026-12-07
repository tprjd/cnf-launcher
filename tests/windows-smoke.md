# Windows desktop smoke test

Use Windows 11 x64, PowerShell 7, Node.js 24.16.0, npm 11.13.0, Rust 1.99.0, MSVC x64 build tools, the Windows SDK, and Microsoft Edge WebView2 Runtime. Run the commands from the project root.

## Build and start

```powershell
npm ci
npm run format:check
npm run lint
npm run check
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --workspace --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked --workspace
npm run tauri dev
```

Open Play and check the Setup card. Open Settings and then Profiles. Open Play again. Check that Play, installation, settings changes, and profile and save actions are disabled in this build.

## Read-only preview

Leave the live dev window open. From a separate PowerShell, start a preview with the same dev server.

```powershell
& .\src-tauri\target\debug\cnf-launcher.exe --no-run
```

To start a preview on its own, close the live window and run `npm run tauri dev -- -- --no-run`.

Make a disposable fixture in another PowerShell. Use these folders in the native Browse dialogs.

```powershell
$fixture = Join-Path ([System.IO.Path]::GetTempPath()) "CNF smoke $(New-Guid)"
$gameFolder = Join-Path $fixture 'My Játék'
$runtimeFolder = Join-Path $fixture 'CNF Próbá'
New-Item -ItemType Directory -Path $gameFolder, (Join-Path $runtimeFolder 'bin') -Force | Out-Null
Set-Content -LiteralPath (Join-Path $gameFolder 'game_scarlett_master.exe') -Value 'fixture game'
Set-Content -LiteralPath (Join-Path $runtimeFolder 'bin/larp.exe') -Value 'fixture runtime'
Set-Content -LiteralPath (Join-Path $runtimeFolder 'options.ini') -Value '; keep this file'
function Get-FixtureInventory {
    Get-ChildItem -LiteralPath $fixture -Force -Recurse | Sort-Object FullName | ForEach-Object {
        if ($_.PSIsContainer) {
            "Directory $($_.FullName)"
        } else {
            "$((Get-FileHash -LiteralPath $_.FullName).Hash) $($_.FullName)"
        }
    }
}
$before = @(Get-FixtureInventory)
$gameFolder
$runtimeFolder
```

1. Check that the title is `CNF Launcher — Preview` and that the read-only message is visible.
2. Select the game folder and CNF folder in Setup. Check that both paths appear. Check that the live window did not change.
3. Open Profiles and About. Return to Settings and check that **This start** shows both fixture executables in the launch command. Use **Copy the command** and compare the clipboard text with the displayed command.
4. Check that Play and installation remain disabled. Check that no `larp.exe` process points to the fixture.
5. Close the preview and open it again. Check that both folder choices are empty.

Run `Compare-Object $before @(Get-FixtureInventory)` in the fixture PowerShell. No output means the directory inventory and all file hashes match. The `desktop_preview` Cargo test also checks the host program's file inventory, command text, and mode guard.
