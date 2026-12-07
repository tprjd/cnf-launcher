// SPDX-License-Identifier: GPL-3.0-or-later

import './runtime.css';
import { Channel, invoke } from '@tauri-apps/api/core';

/**
 * @typedef {'full' | 'update'} PackageKind
 * @typedef {'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'verified' | 'failed'} PackageStatus
 * @typedef {{received: number, total: number}} Progress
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
const megabytesFormat = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });

/** @param {number} bytes */
function megabytes(bytes) {
  return megabytesFormat.format(bytes / 1_000_000);
}

function busy() {
  return restoring || hostBusy();
}

function hostBusy() {
  return state.status === 'checking' || state.status === 'downloading';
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

function statusText() {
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
      return 'The runtime package is verified.';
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
  if (applicable) {
    cardStatus.textContent = statusText();
  } else {
    cardStatus.textContent = 'The CNF runtime folder changed.';
  }
  title.textContent = state.kind === 'full' ? 'Download CNF runtime' : 'CNF runtime update';
  version.textContent = release ? `${release.tag} · ${release.name} · ${megabytes(release.size)}` : '';
  renderNotes(release);
  download.hidden = !release || !['available', 'failed', 'downloading'].includes(state.status);
  download.disabled = busy();
  updateProgress();
}

function updateProgress() {
  meter.hidden = state.status !== 'downloading';
  if (state.progress && !meter.hidden) {
    meter.max = state.progress.total;
    meter.value = state.progress.received;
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
 * @param {'live' | 'preview'} mode
 * @param {string | null} folder
 */
export function setRuntimeContext(mode, folder) {
  live = mode === 'live';
  const changed = folder !== runtimeFolder;
  runtimeFolder = folder;
  render();
  if (!live) {
    return;
  }
  if (changed) {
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
