# 04: Play, log, reopen, and stop game sessions

Status: ready-for-agent
Blocked by: 02, 03

## What to build

Play, log, reopen, and stop game sessions.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [ ] Play uses the pinned launch command semantics, optional pre-Play save snapshot, and the active profile; Copy command and preview are read-only.
- [ ] The log and owned runtime process tree continue when the window closes. Reopening restores logs and verified Stop.
- [ ] An external session is detected and blocks conflicting actions. Stop only controls launcher-started sessions.
