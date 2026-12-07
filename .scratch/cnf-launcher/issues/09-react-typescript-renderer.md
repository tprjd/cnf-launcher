# 09: Port the launcher renderer to React and TypeScript

Status: ready-for-agent
Blocked by: 08 and review fixes

## What to build

Use React and strict TypeScript for the launcher UI. Keep the existing screens and behavior, and use typed local navigation modeled on Stickmouse.

[Parent spec](../spec.md) · [Renderer decision](../../../docs/adr/0005-use-react-and-typescript-for-the-renderer.md)

## Acceptance criteria

- [ ] Vite bundles a React TypeScript entry point, with strict types for the Tauri command and channel contract. The legacy imperative renderer is removed.
- [ ] Play, Setup, Settings, Profiles, Saves, About, hardware controls, update notes, downloads, install and recovery still use the existing Rust actions.
- [ ] Typed React navigation preserves screen selection and Back behavior. Dialogs preserve confirmation, focus, and Escape behavior.
- [ ] Preview, session reopen, logs, snapshot refresh, and recovery status behave as in the spec. Verify browser fixtures and a Windows desktop smoke.
- [ ] Prettier, TypeScript, React Hooks and accessibility lint, Rust checks, and the final x64 NSIS build pass.
