# 07: Install and recover the verified CNF runtime

Status: resolved
Blocked by: 02, 04, 06

## What to build

Install and recover the verified CNF runtime.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [x] A full install only publishes into a new or empty folder. A valid existing runtime can be selected in place.
- [x] Update paths are validated and protected files are preserved. Recovery restores a previous working runtime after interruption.
- [x] Detected external sessions defer installation or recovery. Play remains unavailable until recovery succeeds.

## Verification

Integrated `8dc77e1`. Twenty-eight Rust tests passed, including ten installer tests. Synthetic packages and Windows process fixtures verified destination checks, protected data, interrupted writes, restart cleanup, and recovery after an external session ends. Rust formatting, Clippy, frontend checks, and mocked renderer smoke passed. The installation tests simulated interruption and used no real runtime packages.
