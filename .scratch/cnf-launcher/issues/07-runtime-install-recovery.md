# 07: Install and recover the verified CNF runtime

Status: ready-for-agent
Blocked by: 02, 04, 06

## What to build

Install and recover the verified CNF runtime.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [ ] A full install only publishes into a new or empty folder. A valid existing runtime can be selected in place.
- [ ] Update paths are validated and protected files are preserved. Recovery restores a previous working runtime after interruption.
- [ ] Detected external sessions defer installation or recovery. Play remains unavailable until recovery succeeds.
