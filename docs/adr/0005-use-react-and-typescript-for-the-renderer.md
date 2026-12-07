# Use React and TypeScript for the renderer

Use React and strict TypeScript for the renderer. Keep Vite, WebView2, the Rust host, and the typed Tauri command and channel boundary. Port the existing screens, controls, and styles so the change preserves the current workflows.

Use typed navigation in React state, following the pattern in Stickmouse. The launcher has local desktop screens and dialogs, so a page stack can preserve Back behavior without a URL router.
