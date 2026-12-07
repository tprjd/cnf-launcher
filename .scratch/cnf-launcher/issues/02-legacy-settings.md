# 02: Connect existing installations and keep settings compatible

Status: resolved
Blocked by: 01

## What to build

Connect existing installations and keep settings compatible.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [x] Setup detects and browses both folder types, validates markers, and uses an explicit choice.
- [x] Legacy JSON and INIs keep their ownership rules and original values. An edit preserves unrelated entries and text.
- [x] Setup shows the runtime version and detects missing setup.

## Verification

Integrated `20e4ac8`. Rust workspace tests, Clippy, and frontend format, lint, type, and build checks passed. The desktop app found and selected both folders in an isolated legacy fixture. The version badge, JSON and INI precedence, preservation of unrelated settings, game path mirror, and reload all passed. Native Browse path entry is part of the final Windows smoke test.
