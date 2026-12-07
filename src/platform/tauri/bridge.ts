// SPDX-License-Identifier: GPL-3.0-or-later

import { Channel, invoke } from '@tauri-apps/api/core';

export type FolderKind = 'game' | 'runtime';
export type SessionStatus = 'idle' | 'launcherStarted' | 'external' | 'unavailable';
export type RuntimeOperation = 'idle' | 'installing' | 'recoveryRequired';
export type SessionView = {
  gameSession: SessionStatus;
  sessionId: number | null;
  error: string | null;
  log: string;
  runtimeFolder: string | null;
  runtimeOperation: RuntimeOperation;
};
export type PlayerProfile = { id: string; name: string; avatar: string };
export type AvatarPreset = 'default' | 'jason' | 'lucia';
export type DirectoryStatus = 'present' | 'missing' | 'unavailable';
export type SaveSnapshot = { id: string; kind: 'auto' | 'manual' | 'pre-restore'; stamp: string; archived: boolean };
export type SavedPictures = { background: string | null; avatars: [string, string][] };
export type EditableSettings = {
  profile: 's' | 'x' | 'ps5-pro';
  frameRate: number;
  streamBudget: string;
  kbEnabled: boolean;
  mouseCamera: 'direct' | 'stick';
  skipIntro: boolean;
  autoBackup: boolean;
};
export type LauncherState = {
  mode: 'live' | 'preview';
  gameFolder: string | null;
  runtimeFolder: string | null;
  gameReady: boolean;
  runtimeReady: boolean;
  supportsPs5Pro: boolean;
  simulatesPs5Pro?: boolean;
  runtimeVersion: string | null;
  profileDataPath: string | null;
  profileDataStatus: DirectoryStatus;
  runtimeCachePath: string | null;
  runtimeCacheStatus: DirectoryStatus;
  settings: EditableSettings & { activeProfile: string; profiles: PlayerProfile[]; background: string };
  gameSession: SessionStatus;
  hasPreviousGraphics: boolean;
  sessionId: number | null;
  sessionError: string | null;
  runtimeOperation: RuntimeOperation;
  launchCommand: string | null;
};
export type NvidiaGpu = { name: string; driver: string; vramMb: number; recommendedMb: number };
export type HardwareState = { gpu: NvidiaGpu | null; profileMb: number | null; writeMessage: string | null };
export type GraphicsChoice = 'recommended' | 'lightest' | 'bestPicture' | 'optimize' | 'previous' | 'defaults';

type ProfileChange =
  | { action: 'create'; name: string }
  | { action: 'switch' | 'remove'; id: string }
  | { action: 'preset'; id: string; preset: AvatarPreset }
  | { action: 'crop'; id: string; picture: string }
  | { action: 'clearBackground' };
type SaveChange = { action: 'backup' } | { action: 'archive'; id: string; archived: boolean } | { action: 'restore'; id: string };
type PictureSelection = { kind: 'avatar'; picture: string } | { kind: 'background' } | null;

export function launcherState() {
  return invoke<LauncherState>('launcher_state');
}
export function browseFolder(kind: FolderKind) {
  return invoke<LauncherState>('browse_folder', { kind });
}
export function discoverFolders(kind: FolderKind) {
  return invoke<string[]>('discover_folders', { kind });
}
export function selectFolder(kind: FolderKind, path: string) {
  return invoke<LauncherState>('select_folder', { kind, path });
}
export function updateSettings(patch: Partial<EditableSettings>) {
  return invoke<LauncherState>('update_settings', { patch });
}

export function checkPs5ProSupport() {
  return invoke<LauncherState>('check_ps5_pro');
}
export function changeProfile(change: ProfileChange) {
  return invoke<LauncherState>('change_profile', { change });
}
export function changeSaves(change: SaveChange) {
  return invoke<void>('change_saves', { change });
}
export function listSaveSnapshots() {
  return invoke<SaveSnapshot[]>('list_save_snapshots');
}
export function savedPictures() {
  return invoke<SavedPictures>('saved_pictures');
}
export function pickPicture(kind: 'avatar' | 'background') {
  return invoke<PictureSelection>('pick_picture', { kind });
}
export function playGame() {
  return invoke<LauncherState>('play_game');
}
export function stopGame(id: number) {
  return invoke<LauncherState>('stop_game', { id, confirmed: true });
}
export function watchSession(receive: (view: SessionView) => void) {
  const events = new Channel<SessionView>();
  events.onmessage = receive;
  return invoke<void>('watch_session', { events });
}
export function controllerConnected() {
  return invoke<boolean>('controller_connected');
}
export function readHardwareState() {
  return invoke<HardwareState>('hardware_state');
}
export function configureNvidiaProfile(runtime: string, targetMb: number) {
  return invoke<HardwareState>('configure_nvidia_profile', { confirmed: true, runtime, targetMb });
}
export function applyGraphicsChoice(choice: GraphicsChoice) {
  return invoke<LauncherState>('apply_graphics_choice', { choice });
}
