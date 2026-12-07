# 03: Manage player profiles and save snapshots

Status: resolved
Blocked by: 02

## What to build

Manage player profiles and save snapshots.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [x] Default and named player profiles retain separate legacy save paths and support the picture choices and switcher.
- [x] Save snapshots preserve both directories and support manual backup, archive, unarchive, and newest-20 unarchived automatic retention.
- [x] Restore captures the active save pair before changes and recovers both directories after a failed restore.

## Verification

Integrated `80fdf60`. Ten Rust integration tests, Clippy, and frontend checks passed. The desktop smoke test used two profiles with distinct fixture saves. Backup, archive, unarchive, confirmed restore with a pre-restore snapshot, the switcher, picture presets, and profile removal confirmation passed. Preview denied writes and left the fixture files untouched.
