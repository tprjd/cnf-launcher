# 09: Port the launcher renderer to React and TypeScript

Status: resolved
Blocked by: 08 and review fixes

## What to build

Use React and strict TypeScript for the launcher UI. Keep the existing screens and behavior, and use typed local navigation modeled on Stickmouse.

[Parent spec](../spec.md) · [Renderer decision](../../../docs/adr/0005-use-react-and-typescript-for-the-renderer.md)

## Acceptance criteria

- [x] Vite bundles a React TypeScript entry point, with strict types for the Tauri command and channel contract. The legacy imperative renderer is removed.
- [x] Play, Setup, Settings, Profiles, Saves, About, hardware controls, update notes, downloads, install and recovery still use the existing Rust actions.
- [x] Typed React navigation preserves screen selection and Back behavior. Dialogs preserve confirmation, focus, and Escape behavior.
- [x] Preview, session reopen, logs, snapshot refresh, and recovery status behave as in the spec. Verify browser fixtures and a Windows desktop smoke.
- [x] Prettier, TypeScript, React Hooks and accessibility lint, Rust checks, and the final x64 NSIS build pass.

## Verification

Integrated the React migration at `6e25475` and the navigation and early-log review fixes at `cf389d0`. All 24 Edge assertions, 31 Rust tests, frontend checks, and the production x64 NSIS build passed. The release executable's Windows WebView2 preview verified Unicode folder selection, the current launch command, Back, About, blocked writes, fresh preview state, and unchanged fixture file hashes. The local release artifacts match build commit `be7b383`.
