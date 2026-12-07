// SPDX-License-Identifier: GPL-3.0-or-later

import { invoke } from '@tauri-apps/api/core';

/** @typedef {'game' | 'runtime'} FolderKind */

/**
 * @typedef {{
 *   mode: 'live' | 'preview',
 *   gameFolder: string | null,
 *   runtimeFolder: string | null,
 *   gameSession: 'idle',
 *   runtimeOperation: 'idle',
 *   launchCommand: string | null,
 * }} LauncherState
 */

/** @returns {Promise<LauncherState>} */
export function launcherState() {
  return invoke('launcher_state');
}

/**
 * @param {FolderKind} kind
 * @returns {Promise<LauncherState>}
 */
export function browseFolder(kind) {
  return invoke('browse_folder', { kind });
}
