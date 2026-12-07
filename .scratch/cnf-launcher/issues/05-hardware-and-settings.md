# 05: Restore controller and graphics controls

Status: resolved
Blocked by: 02, 04

## What to build

Restore controller and graphics controls.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [x] Input status updates from XInput. The mode switch persists with a restart confirmation and is unavailable while running.
- [x] NVIDIA profile status is read unelevated. The confirmed profile write is the only elevated action and is followed by readback.
- [x] Restore the three setup presets, optimization, and both reset choices.

## Verification

Integrated `908271d`. Eighteen Rust tests, rustfmt, Clippy, frontend checks, and the custom-protocol desktop build passed. A live NVIDIA probe read the installed GPU. Fixtures covered NVIDIA write success and cancellation, readback, settings persistence, and XInput slots. Physical controller hotplug and an actual elevated NVIDIA write remain manual checks.
