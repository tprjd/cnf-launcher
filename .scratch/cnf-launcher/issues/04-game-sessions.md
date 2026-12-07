# 04: Play, log, reopen, and stop game sessions

Status: resolved
Blocked by: 02, 03

## What to build

Play, log, reopen, and stop game sessions.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [x] Play uses the pinned launch command semantics, optional pre-Play save snapshot, and the active profile. Copy command and preview are read-only.
- [x] The log and owned runtime process tree continue when the window closes. Reopening restores logs and verified Stop.
- [x] An external session is detected and blocks conflicting actions. Stop only controls launcher-started sessions.

## Verification

Integrated `b39f54a`. Thirteen Rust tests, rustfmt, Clippy, and frontend checks passed. The Windows desktop fixture verified continued logging after close, reopening the same window and session, canceling Stop, ending both fixture processes after confirmation, and blocking conflicting actions for an externally started session. The fixture used disposable settings and saves.
