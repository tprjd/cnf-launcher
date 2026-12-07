// SPDX-License-Identifier: GPL-3.0-or-later

import { invoke } from '@tauri-apps/api/core';

/** @typedef {'game' | 'runtime'} FolderKind */

/**
 * @typedef {{
 *   profile: 's' | 'x',
 *   frameRate: number,
 *   streamBudget: string,
 *   kbEnabled: boolean,
 *   mouseCamera: 'direct' | 'stick',
 *   skipIntro: boolean,
 *   autoBackup: boolean,
 * }} EditableSettings
 */

/**
 * @typedef {{
 *   mode: 'live' | 'preview',
 *   gameFolder: string | null,
 *   runtimeFolder: string | null,
 *   gameReady: boolean,
 *   runtimeReady: boolean,
 *   runtimeVersion: string | null,
 *   settings: EditableSettings,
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

/**
 * @param {FolderKind} kind
 * @returns {Promise<string[]>}
 */
export function discoverFolders(kind) {
  return invoke('discover_folders', { kind });
}

/**
 * @param {FolderKind} kind
 * @param {string} path
 * @returns {Promise<LauncherState>}
 */
export function selectFolder(kind, path) {
  return invoke('select_folder', { kind, path });
}

/**
 * @param {Partial<EditableSettings>} patch
 * @returns {Promise<LauncherState>}
 */
export function updateSettings(patch) {
  return invoke('update_settings', { patch });
}
