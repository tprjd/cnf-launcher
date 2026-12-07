# 01: Open the desktop launcher and preview

Status: resolved
Blocked by: None

## What to build

Open the desktop launcher and preview.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [x] Windows Tauri host displays the Play, Setup, Settings, and Profiles flows and uses the existing frontend standards.
- [x] `--no-run` opens a read-only preview with its own state and no installation or process side effects.
- [x] Build and desktop smoke checks are documented.

## Verification

Integrated `d3207d2`. The frontend checks, Vite build, and the Rust preview fixture passed. The live window and a concurrent Preview window opened and displayed the expected screens. The native picker opened. Selecting a fixture path, checking clipboard output, and checking the fixture through the packaged app remain part of the final Windows smoke test.
