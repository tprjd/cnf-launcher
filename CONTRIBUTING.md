# Contributing to CNF Launcher

Run the checks from the project root in PowerShell 7.

## Frontend checks

Use Node.js 24.16.0 and npm 11.13.0. Install the pinned dependencies with `npm ci`.

```powershell
npm run format:check
npm run lint
npm run check
```

Run `npm run format` to apply the Prettier rules. Use LF line endings, two spaces for indentation, single quotes, semicolons, and trailing commas. Use braces for control flow and one variable per declaration. Check JavaScript and TypeScript in strict mode. To format Markdown, pass the file explicitly to Prettier.

## Rust checks

Use Rust edition 2024 for the Tauri host. The [toolchain file](rust-toolchain.toml) pins Rust 1.99.0, rustfmt, and Clippy. Keep the Cargo lockfile with the project. Build the renderer before checking the host so Tauri can find its assets.

After the Tauri host exists, run these checks.

```powershell
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --workspace --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked --workspace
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
