// SPDX-License-Identifier: GPL-3.0-or-later

import { Channel, invoke } from '@tauri-apps/api/core';

/** @typedef {'game' | 'runtime'} FolderKind */
/** @typedef {'idle' | 'launcherStarted' | 'external' | 'unavailable'} SessionStatus */
/** @typedef {'idle' | 'installing' | 'recoveryRequired'} RuntimeOperation */
/** @typedef {{gameSession: SessionStatus, sessionId: number | null, error: string | null, log: string, runtimeFolder: string | null, runtimeOperation: RuntimeOperation}} SessionView */
/** @typedef {{id: string, name: string, avatar: string}} PlayerProfile */
/** @typedef {'default' | 'jason' | 'lucia'} AvatarPreset */
/** @typedef {'present' | 'missing' | 'unavailable'} DirectoryStatus */
/** @typedef {{id: string, kind: 'auto' | 'manual' | 'pre-restore', stamp: string, archived: boolean}} SaveSnapshot */
/** @typedef {{background: string | null, avatars: [string, string][]}} SavedPictures */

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
 *   profileDataStatus: DirectoryStatus,
 *   runtimeCacheStatus: DirectoryStatus,
 *   settings: EditableSettings & {activeProfile: string, profiles: PlayerProfile[], background: string},
 *   gameSession: SessionStatus,
 *   hasPreviousGraphics: boolean,
 *   sessionId: number | null,
 *   sessionError: string | null,
 *   runtimeOperation: RuntimeOperation,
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

/**
 * @param {{action: 'create', name: string} | {action: 'switch' | 'remove', id: string} |
 * {action: 'preset', id: string, preset: AvatarPreset} | {action: 'crop', id: string, picture: string} |
 * {action: 'clearBackground'}} change
 * @returns {Promise<LauncherState>}
 */
export function changeProfile(change) {
  return invoke('change_profile', { change });
}

/**
 * @param {{action: 'backup'} | {action: 'archive', id: string, archived: boolean} | {action: 'restore', id: string}} change
 * @returns {Promise<void>}
 */
export function changeSaves(change) {
  return invoke('change_saves', { change });
}

/** @returns {Promise<SaveSnapshot[]>} */
export function listSaveSnapshots() {
  return invoke('list_save_snapshots');
}

/** @returns {Promise<SavedPictures>} */
export function savedPictures() {
  return invoke('saved_pictures');
}

/**
 * @param {'avatar' | 'background'} kind
 * @returns {Promise<{kind: 'avatar', picture: string} | {kind: 'background'} | null>}
 */
export function pickPicture(kind) {
  return invoke('pick_picture', { kind });
}

/** @returns {Promise<LauncherState>} */
export function playGame() {
  return invoke('play_game');
}

/** @param {number} id
 * @returns {Promise<LauncherState>} */
export function stopGame(id) {
  return invoke('stop_game', { id, confirmed: true });
}

/** @param {(view: SessionView) => void} receive
 * @returns {Promise<void>} */
export function watchSession(receive) {
  /** @type {Channel<SessionView>} */
  const events = new Channel();
  events.onmessage = receive;
  return invoke('watch_session', { events });
}

/** @typedef {{name: string, driver: string, vramMb: number, recommendedMb: number}} NvidiaGpu */
/** @typedef {{gpu: NvidiaGpu | null, profileMb: number | null, writeMessage: string | null}} HardwareState */
/** @typedef {'recommended' | 'lightest' | 'bestPicture' | 'optimize' | 'previous' | 'defaults'} GraphicsChoice */

/** @returns {Promise<boolean>} */
export function controllerConnected() {
  return invoke('controller_connected');
}

/** @returns {Promise<HardwareState>} */
export function readHardwareState() {
  return invoke('hardware_state');
}

/**
 * @param {string} runtime
 * @param {number} targetMb
 * @returns {Promise<HardwareState>}
 */
export function configureNvidiaProfile(runtime, targetMb) {
  return invoke('configure_nvidia_profile', { confirmed: true, runtime, targetMb });
}

/**
 * @param {GraphicsChoice} choice
 * @returns {Promise<LauncherState>}
 */
export function applyGraphicsChoice(choice) {
  return invoke('apply_graphics_choice', { choice });
}
