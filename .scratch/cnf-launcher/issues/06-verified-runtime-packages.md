# 06: Check runtime releases and verify packages

Status: ready-for-agent
Blocked by: 01

## What to build

Check runtime releases and verify packages.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [ ] Stable FULL and UPDATE releases are selected, with patch notes and shader-cache impact shown in the update modal.
- [ ] Download & Verify exposes progress and errors while leaving runtime files untouched.
- [ ] Require the published SHA-256 and reject missing, mismatched, or changed archive bytes.
