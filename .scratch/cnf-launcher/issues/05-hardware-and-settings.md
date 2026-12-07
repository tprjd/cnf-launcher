# 05: Restore controller and graphics controls

Status: ready-for-agent
Blocked by: 02, 04

## What to build

Restore controller and graphics controls.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [ ] Input status updates from XInput. The mode switch persists with a restart confirmation and is unavailable while running.
- [ ] NVIDIA profile status is read unelevated. The confirmed profile write is the only elevated action and is followed by readback.
- [ ] Restore the three setup presets, optimization, and both reset choices.
