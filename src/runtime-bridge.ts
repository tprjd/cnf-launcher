// SPDX-License-Identifier: GPL-3.0-or-later

import { Channel, invoke } from '@tauri-apps/api/core';
import type { LauncherState } from './bridge';

export type PackageKind = 'full' | 'update';
type PackageStatus = 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'verified' | 'installing' | 'installed' | 'failed';
export type DownloadProgress = { received: number; total: number };
export type InstallProgress = { phase: string; completed: number; total: number };
type Release = {
  tag: string;
  name: string;
  size: number;
  notes: { cacheImpact: string; sections: { title: string; items: string[] }[] };
};
export type PackageState = {
  status: PackageStatus;
  kind: PackageKind | null;
  runtimeFolder: string | null;
  installedVersion: string | null;
  release: Release | null;
  progress: DownloadProgress | null;
  error: string | null;
};

export function readRuntimePackage() {
  return invoke<PackageState>('runtime_package_state');
}

export function checkRuntimePackage(kind: PackageKind) {
  return invoke<PackageState>('check_runtime_package', { kind });
}

export function downloadRuntimePackage(receive: (progress: DownloadProgress) => void) {
  return invoke<PackageState>('download_runtime_package', { progress: new Channel(receive) });
}

export function pickRuntimeInstallFolder() {
  return invoke<string | null>('pick_runtime_install_folder');
}

export function installRuntimePackage(destination: string | null, receive: (progress: InstallProgress) => void) {
  return invoke<LauncherState>('install_runtime_package', { destination, progress: new Channel(receive) });
}
