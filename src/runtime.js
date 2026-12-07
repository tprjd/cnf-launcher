// SPDX-License-Identifier: GPL-3.0-or-later

import './runtime.css';
import { Channel, invoke } from '@tauri-apps/api/core';
import { launcherState, selectFolder } from './bridge.js';

/**
 * @typedef {'full' | 'update'} PackageKind
 * @typedef {'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'verified' | 'installing' | 'installed' | 'failed'} PackageStatus
 * @typedef {{received: number, total: number}} Progress
 * @typedef {{phase: string, completed: number, total: number}} InstallProgress
 * @typedef {import('./bridge.js').LauncherState} LauncherState
 * @typedef {{
 *   tag: string,
 *   name: string,
 *   size: number,
 *   notes: {cacheImpact: string, sections: {title: string, items: string[]}[]},
 * }} Release
 * @typedef {{
 *   status: PackageStatus,
 *   kind: PackageKind | null,
 *   runtimeFolder: string | null,
 *   installedVersion: string | null,
 *   release: Release | null,
 *   progress: Progress | null,
 *   error: string | null,
 * }} PackageState
 */

/** @type {PackageState} */
const empty = {
  status: 'idle',
  kind: null,
  runtimeFolder: null,
  installedVersion: null,
  release: null,
  progress: null,
  error: null,
};

let state = empty;
let live = false;
let initialized = false;
let restoring = true;
let checkOnFolderChange = false;
let choosingDestination = false;
let installError = '';
/** @type {LauncherState['runtimeOperation']} */
let runtimeOperation = 'idle';
/** @type {LauncherState['gameSession']} */
let gameSession = 'idle';
/** @type {InstallProgress | null} */
let installProgress = null;
/** @type {string | null} */
let existingFolder = null;
/** @type {string | null} */
let runtimeFolder = null;

/**
 * @template {HTMLElement} T
 * @param {string} id
 * @param {{new (): T}} type
 * @returns {T}
 */
function element(id, type) {
  const found = document.getElementById(id);
  if (!(found instanceof type)) {
    throw new Error(`Missing element: ${id}`);
  }
  return found;
}

const card = element('runtime-card', HTMLElement);
const cardStatus = element('runtime-card-status', HTMLElement);
const check = element('runtime-check', HTMLButtonElement);
const aboutCheck = element('update-check', HTMLButtonElement);
const full = element('get-cnf-btn', HTMLButtonElement);
const details = element('runtime-details', HTMLButtonElement);
const dialog = element('runtime-dialog', HTMLDialogElement);
const title = element('runtime-dialog-title', HTMLElement);
const version = element('runtime-package-version', HTMLElement);
const cache = element('runtime-cache', HTMLElement);
const notes = element('runtime-notes', HTMLElement);
const status = element('runtime-status', HTMLElement);
const meter = element('runtime-progress', HTMLProgressElement);
const download = element('runtime-download', HTMLButtonElement);
const install = element('runtime-install', HTMLButtonElement);
const useExisting = element('runtime-use-existing', HTMLButtonElement);
const megabytesFormat = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });

/** @param {number} bytes */
function megabytes(bytes) {
  return megabytesFormat.format(bytes / 1_000_000);
}

function busy() {
  return restoring || choosingDestination || runtimeOperation !== 'idle' || hostBusy();
}

function hostBusy() {
  return state.status === 'checking' || state.status === 'downloading' || state.status === 'installing';
}

function matchesFolder() {
  return state.kind !== 'update' || state.runtimeFolder === runtimeFolder;
}

function showDialog() {
  if (!dialog.open) {
    dialog.showModal();
  }
}

/** @param {Release | null} release */
function renderNotes(release) {
  notes.replaceChildren();
  notes.hidden = !release;
  cache.hidden = !release;
  cache.textContent = release?.notes.cacheImpact || 'Shader cache impact is unavailable.';
  if (!release) {
    return;
  }
  if (release.notes.sections.length === 0) {
    notes.textContent = 'No patch notes are available.';
  }
  for (const section of release.notes.sections) {
    if (section.title) {
      const heading = document.createElement('h3');
      heading.textContent = section.title;
      notes.append(heading);
    }
    const list = document.createElement('ul');
    for (const item of section.items) {
      const entry = document.createElement('li');
      entry.textContent = item;
      list.append(entry);
    }
    notes.append(list);
  }
}

function progressText() {
  const progress = state.progress;
  if (!progress) {
    return 'Starting download…';
  }
  if (progress.received === progress.total) {
    return 'Verifying the package…';
  }
  return `Downloaded ${megabytes(progress.received)} of ${megabytes(progress.total)}.`;
}

/** @param {LauncherState['gameSession']} session */
export function recoveryMessage(session) {
  if (session === 'external' || session === 'launcherStarted') {
    return 'Close the game to let the launcher recover the CNF runtime.';
  }
  return 'The launcher must recover the CNF runtime before you can play.';
}

function statusText() {
  if (runtimeOperation === 'recoveryRequired') {
    return recoveryMessage(gameSession);
  }
  if (installError) {
    return installError;
  }
  if (runtimeOperation === 'installing' || state.status === 'installing') {
    if (installProgress?.phase === 'extracting') {
      return 'Preparing the CNF runtime files…';
    }
    return 'Installing the CNF runtime…';
  }
  switch (state.status) {
    case 'checking':
      return 'Checking for the latest CNF runtime release…';
    case 'current':
      return `CNF runtime ${state.installedVersion} is up to date.`;
    case 'available':
      return state.kind === 'update' ? `CNF runtime ${state.release?.tag} is available.` : 'The full CNF package is available.';
    case 'downloading':
      return progressText();
    case 'verified':
      if (gameSession !== 'idle') {
        return 'Installation is available when the launcher confirms the game is closed.';
      }
      return state.kind === 'full' ? 'Choose a new or empty folder for the verified package.' : 'The runtime package is verified.';
    case 'installed':
      return state.installedVersion ? `CNF runtime ${state.installedVersion} is installed.` : 'The CNF runtime is installed.';
    case 'failed':
      return state.error ?? 'The runtime package operation failed.';
    default:
      return runtimeFolder ? 'Check for a newer CNF runtime.' : 'No CNF runtime folder selected.';
  }
}

function render() {
  const applicable = matchesFolder();
  const release = applicable ? state.release : null;
  card.hidden = !live;
  check.textContent = runtimeFolder ? 'Check for updates' : 'Check for release';
  check.disabled = !live || busy();
  aboutCheck.disabled = check.disabled;
  full.disabled = check.disabled;
  details.hidden = !applicable || state.status === 'idle' || state.status === 'current';
  if (applicable || runtimeOperation !== 'idle') {
    cardStatus.textContent = statusText();
  } else {
    cardStatus.textContent = 'The CNF runtime folder changed.';
  }
  title.textContent = state.kind === 'full' ? 'Install CNF runtime' : 'CNF runtime update';
  version.textContent = release ? `${release.tag} · ${release.name} · ${megabytes(release.size)}` : '';
  renderNotes(release);
  download.hidden = !release || !['available', 'failed', 'downloading'].includes(state.status);
  download.disabled = busy();
  install.hidden = !release || !['verified', 'installing'].includes(state.status);
  install.textContent = existingFolder ? 'Choose another folder' : state.kind === 'full' ? 'Choose install folder' : 'Install update';
  install.disabled = busy() || gameSession !== 'idle';
  useExisting.hidden = !existingFolder || install.hidden;
  useExisting.disabled = install.disabled;
  updateProgress();
}

function updateProgress() {
  const applying = state.status === 'installing' || runtimeOperation === 'installing';
  const progress = applying ? installProgress : state.progress && { completed: state.progress.received, total: state.progress.total };
  meter.hidden = !applying && state.status !== 'downloading';
  if (!meter.hidden && progress && progress.total > 0) {
    meter.max = progress.total;
    meter.value = progress.completed;
  } else {
    meter.removeAttribute('value');
  }
  status.textContent = cardStatus.textContent;
}

/** @param {unknown} error */
function showFailure(error) {
  state = { ...state, status: 'failed', error: error instanceof Error ? error.message : String(error) };
}

function checkPendingFolder() {
  if (checkOnFolderChange && !busy()) {
    checkOnFolderChange = false;
    if (runtimeFolder) {
      void checkPackage('update', false);
    }
  }
}

/**
 * @param {PackageKind} kind
 * @param {boolean} manual
 */
async function checkPackage(kind, manual) {
  if (!live || busy()) {
    return;
  }
  existingFolder = null;
  installError = '';
  state = { ...empty, kind, runtimeFolder: kind === 'update' ? runtimeFolder : null, status: 'checking' };
  render();
  if (manual) {
    showDialog();
  }
  try {
    state = await invoke('check_runtime_package', { kind });
    if (!manual && state.status === 'available' && matchesFolder()) {
      showDialog();
    }
  } catch (error) {
    showFailure(error);
  }
  render();
  checkPendingFolder();
}

async function restoreHostState() {
  do {
    try {
      state = await invoke('runtime_package_state');
      render();
    } catch (error) {
      showFailure(error);
      render();
      break;
    }
    if (hostBusy()) {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  } while (hostBusy());
  restoring = false;
  render();
  if (state.kind !== 'update' || !matchesFolder()) {
    checkPendingFolder();
  } else {
    checkOnFolderChange = false;
  }
}

/**
 * @param {LauncherState} launcher
 */
export function setRuntimeContext(launcher) {
  live = launcher.mode === 'live';
  const folder = launcher.runtimeReady ? launcher.runtimeFolder : null;
  const changed = folder !== runtimeFolder;
  runtimeFolder = folder;
  runtimeOperation = launcher.runtimeOperation;
  gameSession = launcher.gameSession;
  render();
  if (!live) {
    return;
  }
  if (changed && !(state.status === 'installed' && state.runtimeFolder === folder)) {
    existingFolder = null;
    installError = '';
    checkOnFolderChange = Boolean(folder);
    dialog.close();
  }
  if (!initialized) {
    initialized = true;
    void restoreHostState();
  } else {
    checkPendingFolder();
  }
}

check.addEventListener('click', () => void checkPackage(runtimeFolder ? 'update' : 'full', true));
aboutCheck.addEventListener('click', () => check.click());
full.addEventListener('click', () => void checkPackage('full', true));
details.addEventListener('click', showDialog);
download.addEventListener('click', async () => {
  if (!state.release || !matchesFolder() || busy()) {
    return;
  }
  installError = '';
  state = { ...state, status: 'downloading', error: null, progress: { received: 0, total: state.release.size } };
  render();
  /** @type {Channel<Progress>} */
  const progress = new Channel();
  progress.onmessage = (bytes) => {
    if (state.status === 'downloading') {
      state = { ...state, progress: bytes };
      cardStatus.textContent = statusText();
      updateProgress();
    }
  };
  try {
    state = await invoke('download_runtime_package', { progress });
  } catch (error) {
    showFailure(error);
  }
  render();
  checkPendingFolder();
});

/**
 * @param {{
 *   runAction: (action: () => Promise<void>) => Promise<void>,
 *   setState: (next: LauncherState) => void,
 * }} controls
 */
export function setupRuntimeInstall({ runAction, setState }) {
  install.addEventListener('click', () =>
    runAction(async () => {
      if (!live || busy() || gameSession !== 'idle' || state.status !== 'verified' || !matchesFolder()) {
        return;
      }
      let destination = null;
      if (state.kind === 'full') {
        choosingDestination = true;
        render();
        try {
          destination = await invoke('pick_runtime_install_folder');
        } finally {
          choosingDestination = false;
          render();
        }
        if (!destination) {
          return;
        }
      }
      existingFolder = null;
      installError = '';
      installProgress = null;
      state = { ...state, status: 'installing' };
      render();
      /** @type {Channel<InstallProgress>} */
      const progress = new Channel((update) => {
        if (state.status === 'installing') {
          installProgress = update;
          cardStatus.textContent = statusText();
          updateProgress();
        }
      });
      try {
        /** @type {LauncherState} */
        const next = await invoke('install_runtime_package', { destination, progress });
        state = { ...state, status: 'installed', runtimeFolder: next.runtimeFolder, installedVersion: next.runtimeVersion };
        setState(next);
      } catch (error) {
        installError = error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error);
        if (destination && error && typeof error === 'object' && 'code' in error && error.code === 'existingRuntime') {
          existingFolder = destination;
        }
        try {
          state = await invoke('runtime_package_state');
        } catch (refreshError) {
          showFailure(refreshError);
        }
        setState(await launcherState());
      } finally {
        installProgress = null;
        render();
      }
    }),
  );
  useExisting.addEventListener('click', () =>
    runAction(async () => {
      if (!existingFolder || !live || busy() || gameSession !== 'idle') {
        return;
      }
      setState(await selectFolder('runtime', existingFolder));
      existingFolder = null;
      installError = '';
      dialog.close();
    }),
  );
}
