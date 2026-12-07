// SPDX-License-Identifier: GPL-3.0-or-later

import './styles.css';
import { browseFolder, launcherState } from './bridge.js';
import { setRuntimeContext } from './runtime.js';

const screens = document.querySelectorAll('[data-screen]');
const navigation = document.querySelectorAll('#nav a, .avatar');
const browseButtons = document.querySelectorAll('button[data-browse]');
const copyButtons = document.querySelectorAll('button[data-copy-command]');
const startOptions = document.querySelector('details.start-options');

/** @type {import('./bridge.js').LauncherState | undefined} */
let state;

/**
 * @param {string} id
 * @returns {HTMLElement}
 */
function element(id) {
  const match = document.getElementById(id);
  if (!match) {
    throw new Error(`Missing element: ${id}`);
  }
  return match;
}

function showPage() {
  const requested = location.hash.slice(1);
  const page = Array.from(screens).some((screen) => screen.getAttribute('data-screen') === requested) ? requested : 'play';

  for (const screen of screens) {
    screen.toggleAttribute('hidden', screen.getAttribute('data-screen') !== page);
  }
  for (const link of navigation) {
    if (link.getAttribute('href') === `#${page}`) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }

  const main = element('main');
  main.dataset.page = page;
  main.dataset.tone = page === 'play' ? 'light' : 'dark';
  element('scroll').scrollTop = 0;
  startOptions?.removeAttribute('open');
}

/** @param {string} message */
function showStatus(message) {
  const status = element('status-message');
  status.textContent = message;
  status.hidden = !message;
}

/** @param {unknown} error */
function showError(error) {
  showStatus(error instanceof Error ? error.message : String(error));
}

function render() {
  if (!state) {
    return;
  }

  const preview = state.mode === 'preview';
  setRuntimeContext(state.mode, state.runtimeFolder);
  element('preview-note').hidden = !preview;
  element('play-status').textContent = preview ? 'Preview mode' : 'Play is unavailable in this build';
  element('play-help').textContent = state.launchCommand
    ? 'Open Settings to review the launch command.'
    : 'Choose the game folder and CNF folder.';
  element('settings-where').textContent = preview
    ? 'Read-only settings. You can inspect folders and view the command for the default settings.'
    : 'Settings changes are unavailable in this build. You can inspect folders for this window.';

  for (const label of document.querySelectorAll('[data-folder-label]')) {
    const path = label.getAttribute('data-folder-label') === 'game' ? state.gameFolder : state.runtimeFolder;
    if (path) {
      label.textContent = path;
    }
  }

  element('cmd').textContent = state.launchCommand ?? 'Choose a game folder and CNF folder to see the command.';
  for (const button of copyButtons) {
    button.toggleAttribute('disabled', !state.launchCommand);
  }
}

/** @param {boolean} disabled */
function disableBrowse(disabled) {
  for (const button of browseButtons) {
    button.toggleAttribute('disabled', disabled);
  }
}

for (const button of browseButtons) {
  const kind = button.getAttribute('data-browse');
  if (kind !== 'game' && kind !== 'runtime') {
    throw new Error('Unsupported folder kind.');
  }
  button.addEventListener('click', async () => {
    showStatus('');
    disableBrowse(true);
    try {
      state = await browseFolder(kind);
      render();
    } catch (error) {
      showError(error);
    } finally {
      disableBrowse(false);
    }
  });
}

for (const button of copyButtons) {
  button.addEventListener('click', async () => {
    if (!state?.launchCommand) {
      return;
    }
    try {
      await navigator.clipboard.writeText(state.launchCommand);
      showStatus('Command copied.');
    } catch {
      location.hash = 'settings';
      showStatus('Cannot copy the command. Select the command in Settings to copy it.');
    }
    startOptions?.removeAttribute('open');
  });
}

const railToggle = element('rail-toggle');
railToggle.addEventListener('click', () => {
  const expanded = railToggle.getAttribute('aria-expanded') === 'true';
  element('app').dataset.rail = expanded ? 'narrow' : 'wide';
  railToggle.setAttribute('aria-expanded', String(!expanded));
  railToggle.setAttribute('aria-label', expanded ? 'Show library names' : 'Hide library names');
  railToggle.textContent = expanded ? '»' : '«';
});

window.addEventListener('hashchange', showPage);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && startOptions?.hasAttribute('open')) {
    startOptions.removeAttribute('open');
    startOptions.querySelector('summary')?.focus();
  }
});
showPage();

try {
  state = await launcherState();
  render();
  disableBrowse(false);
} catch (error) {
  element('play-status').textContent = 'Launcher state is unavailable';
  showError(error);
}
