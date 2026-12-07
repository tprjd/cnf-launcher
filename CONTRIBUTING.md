# Contributing to CNF Launcher

Run the commands from the project root in PowerShell 7. Use the Node.js and npm versions in [`package.json`](package.json).

## Open the interactive browser preview

1. Run `npm ci` to install the pinned dependencies.
2. Run `npm run preview:browser` and leave it running.
3. Open [CNF Launcher · Browser preview](http://127.0.0.1:1431/browser-preview/).

The preview loads the desktop React screens with simulated game sessions, profiles, saves, hardware, and runtime updates. Demo edits stay in browser storage. Reload to end the simulated game session. Use [Reset demo](http://127.0.0.1:1431/browser-preview/?reset=1) to restore the initial demo data.

Run `npm run test:ui -- tests/browser-preview.spec.ts` to check the preview in Microsoft Edge. Playwright starts the preview on port 1431 if it is stopped. If you add a Tauri command that the preview uses, add its simulated response in [`browser-preview/host.ts`](browser-preview/host.ts).

## Frontend checks

Run `npm ci` if you have yet to install the dependencies. Install Microsoft Edge before you run the UI tests.

```powershell
npm run format:check
npm run lint
npm run check
npm run build
npm run test:ui
```

The renderer uses React and strict TypeScript. ESLint checks React Hooks and JSX accessibility.

Run `npm run format` to apply the Prettier rules. Use LF line endings, two spaces for indentation, single quotes, semicolons, and trailing commas. Use braces for control flow and one variable per declaration. Check JavaScript and TypeScript in strict mode. To format Markdown, pass the file explicitly to Prettier.

## Rust checks

The Tauri host uses Rust edition 2024. The [toolchain file](rust-toolchain.toml) pins Rust 1.99.0, rustfmt, and Clippy. Keep the Cargo lockfile with the project. Run `npm run build` before you check the host so Tauri can find the renderer assets.

```powershell
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --workspace --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked --workspace
```

## Windows installer and desktop preview

Use a Windows 11 x64 build machine with MSVC x64 build tools, the Windows SDK, and Microsoft Edge WebView2 Runtime. Run the frontend and Rust checks first.

To include a local default picture on the Play screen, put a WebP file at `target/browser-preview/play-background.webp` before you build. The browser preview uses the same file. Git ignores this path. If the file is absent, the Play screen uses the CSS background.

To reproduce a local build with the picture, use the same WebP file. Record where it came from and its SHA-256 hash with the build details.

Set `NSIS_PATH` before the build so the installer uses the same NSIS 3.13 tools as the release notices. Tauri downloads these tools if the cache is empty.

```powershell
$env:NSIS_PATH = Join-Path $env:LOCALAPPDATA 'tauri/NSIS-3.13'
npm run tauri build -- --ci --target x86_64-pc-windows-msvc --bundles nsis -- --locked
```

The setup EXE is in `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`. It installs CNF Launcher for the current Windows user. It downloads the Microsoft WebView2 bootstrapper if the runtime is missing. In that case, setup requires internet access.

Open the read-only preview from source or from the installed application.

```powershell
npm run tauri dev -- -- --no-run
& "$env:LOCALAPPDATA\CNF Launcher\cnf-launcher.exe" --no-run
```

If the installation uses a custom path, use that path in the second command. To open a separate preview while `npm run tauri dev` is running, run `.\src-tauri\target\debug\cnf-launcher.exe --no-run` from a second PowerShell window.

Use the [Windows smoke matrix](tests/windows-smoke.md) before release. Follow the [distribution instructions](NOTICE.md#distributing-a-windows-build) to prepare the installer and matching source.

## Build a release with GitHub Actions

Open **Actions → Windows release → Run workflow** and select a branch. Select **Run workflow** to start the build. The **Build Windows x64 installer** job uses a clean checkout on a Windows Server 2022 x64 runner. It checks the renderer, runs the Edge and Rust tests, and builds the per-user NSIS installer. The hosted build uses the CSS Play background. See the [workflow file](.github/workflows/release.yml) for the full check list.

Download `cnf-launcher-windows-x64-<attempt>` from the workflow run. Extract the artifact to get the installer, the source ZIP for its full Git commit, the project license and notices, third-party notices, Windows test results, and `SHA256SUMS.txt`. To check the file hashes in PowerShell, run this command in the extracted directory.

```powershell
Get-Content SHA256SUMS.txt | ForEach-Object {
    $expected, $file = $_ -split '  ', 2
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) {
        throw "SHA-256 mismatch for $file"
    }
}
```

For a release, set the same version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, and update `src-tauri/Cargo.lock`. Push a tag with `v` followed by that version, for example `v0.1.0`. After the build passes, **Create draft release** verifies the checksums and tag commit and attaches the files to a draft. The manual workflow produces a test artifact only.

Before you publish the draft, run the [Windows smoke matrix](tests/windows-smoke.md) against that installer. Attach the manual test results with the commit ID, installer SHA-256, machine details, and any checks still open. Keep the matching source and notices attached when you publish.

To package a local build, use a clean checkout, Python 3.12, and 7-Zip with `7z.exe` on `PATH`. After the Windows x64 build and checks, run the following command with the path to your actual test results and a new output directory. The script reads installed dependency licenses and downloads the missing license texts and matching WebView2 SDK. Review the installer component versions in `tools/release_notices.py` when you update Tauri.

```powershell
py -3.12 -B tools/package_release.py --results ../windows-results.md --output target/release-assets
```

## PowerShell checks

Use four spaces for indentation. For scripts under `tools/`, run PSScriptAnalyzer 1.25.0 with the project settings.

```powershell
Import-Module PSScriptAnalyzer -RequiredVersion 1.25.0
Invoke-ScriptAnalyzer -Path tools -Recurse -Settings ./PSScriptAnalyzerSettings.psd1
```

## Dependencies and review

- Use a maintained library when it solves a specific requirement. Check its license, supported versions, and behavior on Windows. Explain why the change needs it and update the applicable lockfile.
- Give each state value one owner. Use the terms in the [glossary](GLOSSARY.md) in code, tests, and UI text.
- Test changed behavior through the interface its caller uses. Run the smallest check that covers the risk. Add a test when the existing checks miss a specific risk.
- Report which checks ran and what they exercised. Keep license notices and attribution when a package or asset changes.
