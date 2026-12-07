# 06: Check runtime releases and verify packages

Status: resolved
Blocked by: 01

## What to build

Check runtime releases and verify packages.

[Parent spec](../spec.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-07-cnf-launcher.md)

## Acceptance criteria

- [x] Stable FULL and UPDATE releases are selected, with patch notes and shader-cache impact shown in the update modal.
- [x] Download & Verify exposes progress and errors while leaving runtime files untouched.
- [x] Require the published SHA-256 and reject missing, mismatched, or changed archive bytes.

## Verification

Integrated `bb4e6e8`. Rust workspace tests, rustfmt, Clippy, and frontend checks passed. Synthetic release and archive tests covered selection, missing or incorrect hashes, changed bytes, and Windows write exclusion. A browser fixture with mocked Tauri commands covered progress, failure, retry, and dismissal. No real runtime files were used.
