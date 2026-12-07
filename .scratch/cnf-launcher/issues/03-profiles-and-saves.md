# 03: Manage player profiles and save snapshots

Status: ready-for-agent
Blocked by: 02

## What to build

Manage player profiles and save snapshots.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [ ] Default and named player profiles retain separate legacy save paths and support the picture choices and switcher.
- [ ] Save snapshots preserve both directories and support manual backup, archive, unarchive, and newest-20 unarchived automatic retention.
- [ ] Restore captures the active save pair before changes and recovers both directories after a failed restore.
