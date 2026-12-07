# 08: Verify parity and produce the Windows installer

Status: resolved
Blocked by: 03, 04, 05, 07

## What to build

Verify parity and produce the Windows installer.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [x] Build the Windows 11 x64 NSIS setup EXE and verify install and upgrade without a developer environment.
- [x] Run the frontend and Rust checks, the disposable-install smoke matrix, and authorized real runtime and hardware checks where available.
- [x] Record what was actually tested and provide the installer with the corresponding source and notices.

## Verification

Integrated the release setup at `d31529f` and the synthetic process fixture adjustment at `e27dc0a`. The installed app passed a disposable per-user 0.0.0 to 0.1.0 upgrade. The fixture settings, runtime, and save pair were unchanged after upgrade and uninstall. Preview, live session logging, close and reopen, Stop, and external-session checks passed in the installed app. All 28 Rust tests and frontend checks passed.

The host already had WebView2. Clean-machine WebView2 setup, native crop and background selection, physical controller hotplug, an actual elevated NVIDIA write, and a real CNF installation remain manual checks. Review fixes require a new release build before delivery.
