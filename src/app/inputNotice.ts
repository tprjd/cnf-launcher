// SPDX-License-Identifier: GPL-3.0-or-later
import type { LauncherState } from '../platform/tauri/bridge';

const storageKey = 'cnf-launcher.pending-input.v1';
let pending: string | null = null;
let storageAvailable = true;

function store(value: string | null) {
  pending = value;
  if (storageAvailable) {
    try {
      if (value === null) {
        localStorage.removeItem(storageKey);
      } else {
        localStorage.setItem(storageKey, value);
      }
    } catch {
      storageAvailable = false;
    }
  }
}

export function clearPendingInputNotice() {
  store(null);
}

export function hasPendingInputNotice(state: LauncherState, saved: boolean) {
  if (state.mode !== 'live') {
    return false;
  }
  if (storageAvailable) {
    try {
      pending = localStorage.getItem(storageKey);
    } catch {
      storageAvailable = false;
    }
  }
  const folder = state.runtimeFolder?.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();
  const identity = folder ? JSON.stringify([folder, state.settings.kbEnabled]) : null;
  if (state.gameSession === 'launcherStarted' || state.gameSession === 'external') {
    if (pending !== null) {
      clearPendingInputNotice();
    }
  } else if (saved && identity) {
    store(identity);
  } else if (pending !== null && pending !== identity) {
    clearPendingInputNotice();
  }
  return pending !== null;
}
