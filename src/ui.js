// SPDX-License-Identifier: GPL-3.0-or-later

import './styles.css';
import { browseFolder, discoverFolders, launcherState, selectFolder, updateSettings, playGame, stopGame, watchSession } from './bridge.js';
import { setupProfiles } from './profiles-ui.js';
import { setupHardware } from './hardware-ui.js';
import { recoveryMessage, setRuntimeContext, setupRuntimeInstall } from './runtime.js';

const screens = document.querySelectorAll('[data-screen]');
const navigation = document.querySelectorAll('#nav a');
const browseButtons = document.querySelectorAll('button[data-browse]');
const copyButtons = document.querySelectorAll('button[data-copy-command]');
const startOptions = document.querySelector('details.start-options');

/** @type {import('./bridge.js').LauncherState | undefined} */
let state;
/** @type {Array<[string, keyof import('./bridge.js').EditableSettings]>} */
const settingsFields = [
  ['console-profile', 'profile'],
  ['frame-rate', 'frameRate'],
  ['stream-budget', 'streamBudget'],
  ['keyboard-enabled', 'kbEnabled'],
  ['mouse-camera', 'mouseCamera'],
  ['skip-intro', 'skipIntro'],
  ['auto-backup', 'autoBackup'],
];

const runtimeFields = new Set(['frameRate', 'streamBudget', 'kbEnabled']);
let busy = false;
let sessionRevision = 0;
const hardware = setupHardware({
  element,
  getState: () => state,
  setState: (next) => {
    state = next;
  },
  runAction: runSettingsAction,
  showStatus,
});
const profiles = setupProfiles({
  element,
  getState: () => state,
  setState: (next) => {
    state = next;
  },
  runAction: runSettingsAction,
  showStatus,
});
setupRuntimeInstall({
  runAction: runSettingsAction,
  setState: (next) => {
    state = next;
  },
});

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
  profiles.close();
  if (state && page === 'settings') {
    void refreshLaunchCommand().catch(showError);
  }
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
  setRuntimeContext(state);
  element('preview-note').hidden = !preview;
  renderSession();
  element('settings-where').textContent = preview ? 'Read-only settings.' : '';
  element('settings-where').hidden = !preview;
  element('runtime-version').textContent = state.runtimeReady ? (state.runtimeVersion ?? 'Unknown version') : 'Choose the runtime folder.';

  const directoryLabels = {
    present: 'Folder found.',
    missing: 'The launcher creates this folder at first start.',
    unavailable: 'Cannot inspect this folder.',
  };
  element('profile-data-status').textContent = state.runtimeReady ? directoryLabels[state.profileDataStatus] : 'Choose the runtime folder.';
  element('runtime-cache-status').textContent = state.runtimeReady
    ? directoryLabels[state.runtimeCacheStatus]
    : 'Choose the runtime folder.';

  for (const label of document.querySelectorAll('[data-folder-label]')) {
    const isGame = label.getAttribute('data-folder-label') === 'game';
    const path = isGame ? state.gameFolder : state.runtimeFolder;
    const ready = isGame ? state.gameReady : state.runtimeReady;
    const marker = isGame ? 'game_scarlett_master.exe' : 'bin\\larp.exe';
    label.textContent = path
      ? ready
        ? path
        : `${path} is unavailable. Choose a folder with ${marker}.`
      : `Choose the folder with ${marker} in it.`;
  }

  for (const [id, key] of settingsFields) {
    const field = settingsField(id);
    const value = state.settings[key];
    if (field instanceof HTMLInputElement && field.type === 'checkbox') {
      field.checked = Boolean(value);
    } else {
      field.value = String(value);
    }
  }
  element('cmd').textContent = state.launchCommand ?? 'Choose a game folder and runtime folder to see the command.';
  for (const button of copyButtons) {
    button.toggleAttribute('disabled', !state.launchCommand);
  }
  profiles.render(state);
  hardware.render(state);
}

/** @param {string} id */
function settingsField(id) {
  const field = element(id);
  if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) {
    throw new Error('Unsupported settings field.');
  }
  return field;
}

function renderSession() {
  if (!state) {
    return;
  }
  const preview = state.mode === 'preview';
  const owned = state.gameSession === 'launcherStarted';
  const external = state.gameSession === 'external';
  const recovering = state.runtimeOperation === 'recoveryRequired';
  const installing = state.runtimeOperation === 'installing';
  const labels = {
    idle: state.launchCommand ? 'Ready to play' : 'Setup required',
    launcherStarted: 'Game running',
    external: 'External game session',
    unavailable: 'Cannot check the game session',
  };
  let heading = labels[state.gameSession];
  if (preview) {
    heading = 'Preview mode';
  } else if (recovering) {
    heading = 'CNF runtime recovery required';
  } else if (installing) {
    heading = 'Installing CNF runtime';
  }
  element('play-status').textContent = heading;
  element('play-help').textContent =
    state.sessionError ||
    (external
      ? 'Close the game where you started it.'
      : owned
        ? 'You can close the launcher while the game runs.'
        : state.launchCommand
          ? ''
          : 'Choose the game folder and runtime folder.');
  if (recovering) {
    element('play-help').textContent = recoveryMessage(state.gameSession);
  } else if (installing) {
    element('play-help').textContent = 'Wait for installation to finish.';
  }
  element('play').hidden = owned;
  element('stop').hidden = !owned;
  element('session-drawer').hidden = preview || !state.runtimeFolder;
}

function refreshControls() {
  const unavailable = busy || !state;
  const active = state?.gameSession !== 'idle';
  const changingRuntime = state?.runtimeOperation !== 'idle';
  element('play').toggleAttribute('disabled', unavailable || active || state?.mode !== 'live' || !state?.launchCommand || changingRuntime);
  element('stop').toggleAttribute('disabled', unavailable || state?.gameSession !== 'launcherStarted');
  for (const button of browseButtons) {
    button.toggleAttribute('disabled', unavailable || active || changingRuntime);
  }
  for (const id of ['find-game-btn', 'find-larp-btn']) {
    element(id).toggleAttribute('disabled', unavailable);
  }
  for (const button of element('folder-candidates').querySelectorAll('button')) {
    button.disabled = unavailable || active || changingRuntime;
  }
  for (const [id, key] of settingsFields) {
    settingsField(id).disabled =
      unavailable ||
      state?.mode === 'preview' ||
      (key === 'kbEnabled' && (active || changingRuntime)) ||
      (runtimeFields.has(key) && (!state?.runtimeReady || changingRuntime));
  }
  profiles.refreshControls(busy);
  hardware.refreshControls(busy);
}

/** @param {() => Promise<void>} action */
async function runSettingsAction(action) {
  if (busy) {
    return;
  }
  showStatus('');
  busy = true;
  refreshControls();
  try {
    await action();
  } catch (error) {
    showError(error);
  } finally {
    busy = false;
    render();
    refreshControls();
  }
}

/**
 * @param {import('./bridge.js').FolderKind} kind
 * @param {string[]} paths
 */
function showCandidates(kind, paths) {
  const list = element('folder-candidates');
  list.replaceChildren();
  list.hidden = paths.length === 0;
  for (const path of paths) {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.className = 'grow folder-candidate';
    label.textContent = path;
    const button = document.createElement('button');
    button.className = 'btn';
    button.type = 'button';
    button.textContent = 'Choose';
    button.setAttribute('aria-label', 'Choose ' + path);
    button.addEventListener('click', () =>
      runSettingsAction(async () => {
        state = await selectFolder(kind, path);
        showCandidates(kind, []);
        element(kind === 'game' ? 'find-game-btn' : 'find-larp-btn').focus();
      }),
    );
    row.append(label, button);
    list.append(row);
  }
}

for (const button of browseButtons) {
  const kind = button.getAttribute('data-browse');
  if (kind !== 'game' && kind !== 'runtime') {
    throw new Error('Unsupported folder kind.');
  }
  button.addEventListener('click', () =>
    runSettingsAction(async () => {
      state = await browseFolder(kind);
      showCandidates(kind, []);
    }),
  );
}

/** @type {Array<[string, import('./bridge.js').FolderKind]>} */
const findButtons = [
  ['find-game-btn', 'game'],
  ['find-larp-btn', 'runtime'],
];
for (const [id, kind] of findButtons) {
  element(id).addEventListener('click', () =>
    runSettingsAction(async () => {
      showCandidates(kind, []);
      showStatus('Searching for folders…');
      const paths = await discoverFolders(kind);
      showCandidates(kind, paths);
      showStatus(paths.length ? 'Choose a detected folder.' : 'No folders found. Use Browse to choose a folder.');
    }),
  );
}

for (const [id, key] of settingsFields) {
  const field = settingsField(id);
  field.addEventListener('change', () => {
    if (!field.reportValidity() || !state) {
      return;
    }
    const current = state.settings[key];
    const value =
      field instanceof HTMLInputElement && field.type === 'checkbox'
        ? field.checked
        : typeof current === 'number'
          ? Number(field.value)
          : field.value;
    if (key === 'kbEnabled' && field instanceof HTMLInputElement) {
      field.checked = Boolean(current);
      void hardware.changeInputMode(Boolean(value));
      return;
    }
    void runSettingsAction(async () => {
      state = await updateSettings({ [key]: value });
      showStatus('Settings saved.');
    });
  });
}
async function refreshLaunchCommand() {
  const current = state;
  const revision = sessionRevision;
  const next = await launcherState();
  if (state !== current || sessionRevision !== revision) {
    return null;
  }
  state = next;
  render();
  refreshControls();
  return next.launchCommand;
}

for (const button of copyButtons) {
  button.addEventListener('click', async () => {
    if (!state?.launchCommand) {
      return;
    }
    let command;
    try {
      command = await refreshLaunchCommand();
    } catch (error) {
      showError(error);
      return;
    }
    if (!command) {
      return;
    }
    try {
      await navigator.clipboard.writeText(command);
      showStatus('Command copied.');
    } catch {
      location.hash = 'settings';
      showStatus('Cannot copy the command. Select the command in Settings to copy it.');
    }
    startOptions?.removeAttribute('open');
  });
}

element('play').addEventListener('click', () =>
  runSettingsAction(async () => {
    state = await playGame();
  }),
);

const stopConfirm = /** @type {HTMLDialogElement} */ (element('stop-confirm'));
/** @type {number | null} */
let stopId = null;
element('stop').addEventListener('click', () => {
  if (state?.sessionId == null || stopConfirm.open) {
    return;
  }
  stopId = state.sessionId;
  stopConfirm.showModal();
});
element('stop-accept').addEventListener('click', () => {
  const id = stopId;
  if (!stopConfirm.open || id == null) {
    return;
  }
  stopId = null;
  stopConfirm.close();
  void runSettingsAction(async () => {
    state = await stopGame(id);
  });
});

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
  refreshControls();
  if (state.mode === 'live') {
    await watchSession(async (view) => {
      if (!state) {
        return;
      }
      const current = state;
      const sameFolder = current.runtimeFolder === view.runtimeFolder;
      const operationChanged = current.runtimeOperation !== view.runtimeOperation;
      const operationFinished = operationChanged && view.runtimeOperation === 'idle';
      if (!sameFolder && !operationFinished) {
        return;
      }
      const changed =
        operationChanged ||
        current.gameSession !== view.gameSession ||
        current.sessionId !== view.sessionId ||
        current.sessionError !== view.error;
      if (sameFolder) {
        current.gameSession = view.gameSession;
        current.sessionId = view.sessionId;
        current.sessionError = view.error;
        const log = element('session-log');
        const follow = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
        log.textContent = view.log || 'No play log yet.';
        if (follow) {
          log.scrollTop = log.scrollHeight;
        }
      }
      if (!changed) {
        return;
      }
      const revision = ++sessionRevision;
      current.runtimeOperation = view.runtimeOperation;
      setRuntimeContext(current);
      renderSession();
      profiles.render(current);
      refreshControls();
      if (operationFinished) {
        try {
          const next = await launcherState();
          if (state === current && sessionRevision === revision) {
            state = next;
            render();
            refreshControls();
          }
        } catch (error) {
          showError(error);
        }
      }
    });
  }
} catch (error) {
  element('play-status').textContent = 'Launcher state is unavailable';
  showError(error);
}
