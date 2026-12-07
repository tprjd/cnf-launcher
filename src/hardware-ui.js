// SPDX-License-Identifier: GPL-3.0-or-later

import { applyGraphicsChoice, configureNvidiaProfile, controllerConnected, readHardwareState, updateSettings } from './bridge.js';

/** @typedef {import('./bridge.js').LauncherState} LauncherState */
/** @typedef {import('./bridge.js').HardwareState} HardwareState */
/** @typedef {import('./bridge.js').GraphicsChoice} GraphicsChoice */

const graphicsMessages = {
  recommended: 'Recommended setup applied.',
  lightest: 'Lightest setup applied.',
  bestPicture: 'Best picture setup applied.',
  optimize: 'Graphics optimized. Reset settings can restore your previous graphics settings.',
  previous: 'Previous graphics settings restored.',
  defaults: 'CNF defaults applied for this PC.',
};

/**
 * @param {{
 *   element: (id: string) => HTMLElement,
 *   getState: () => LauncherState | undefined,
 *   setState: (state: LauncherState) => void,
 *   runAction: (action: () => Promise<void>) => Promise<void>,
 *   showStatus: (message: string) => void,
 * }} options
 */
export function setupHardware({ element, getState, setState, runAction, showStatus }) {
  const confirmDialog = /** @type {HTMLDialogElement} */ (element('settings-confirm'));
  const resetDialog = /** @type {HTMLDialogElement} */ (element('reset-settings'));
  const presets = document.querySelectorAll('button[data-graphics-choice]');
  /** @type {HardwareState | undefined} */
  let hardware;
  /** @type {string | null | undefined} */
  let inspectedRuntime;
  let probeId = 0;
  let probing = false;
  let probeError = false;
  let busy = false;

  /** @param {HTMLDialogElement} dialog */
  function ask(dialog) {
    return new Promise((resolve) => {
      dialog.returnValue = '';
      dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
      dialog.showModal();
    });
  }

  /**
   * @param {string} title
   * @param {string} message
   * @param {string} accept
   */
  function confirm(title, message, accept) {
    element('settings-confirm-title').textContent = title;
    element('settings-confirm-text').textContent = message;
    element('settings-confirm-accept').textContent = accept;
    return ask(confirmDialog);
  }

  /** @param {boolean} isBusy */
  function refreshControls(isBusy) {
    busy = isBusy;
    const state = getState();
    const live = state?.mode === 'live';
    const blocked = busy || !live || state.gameSession !== 'idle' || state.runtimeOperation !== 'idle';
    const cannotWrite = blocked || !state?.runtimeReady;
    for (const button of presets) {
      button.toggleAttribute('disabled', cannotWrite);
    }
    element('input-mode').toggleAttribute('disabled', cannotWrite);
    element('opt-btn').toggleAttribute('disabled', cannotWrite || !hardware?.gpu);
    element('reset-btn').toggleAttribute('disabled', cannotWrite);
    element('reset-previous').toggleAttribute('disabled', cannotWrite || !state?.hasPreviousGraphics);
    element('gpu-refresh').toggleAttribute('disabled', !live || busy || probing);
    element('gpu-apply').toggleAttribute('disabled', cannotWrite || probing);
  }

  function renderGpu() {
    const gpu = hardware?.gpu;
    const title =
      getState()?.mode === 'preview'
        ? 'NVIDIA status is available in the live launcher.'
        : probing
          ? 'Checking for an NVIDIA GPU…'
          : probeError
            ? 'Cannot check NVIDIA GPU status.'
            : (gpu?.name ?? 'No NVIDIA GPU detected.');
    element('gpu-name').textContent = title;
    const profile = hardware?.profileMb;
    const information =
      gpu && !probing
        ? [
            `${gpu.vramMb} MiB VRAM`,
            `Driver ${gpu.driver}`,
            `Current profile ${profile == null ? 'unavailable' : `${profile} MiB`}`,
            `Recommended ${gpu.recommendedMb} MiB`,
          ]
        : [];
    element('gpu-info').textContent = information.join(' · ');
    const apply = element('gpu-apply');
    apply.hidden = !gpu || !getState()?.runtimeReady || profile === gpu.recommendedMb || probing;
    refreshControls(busy);
  }

  async function checkGpu() {
    const request = ++probeId;
    probing = true;
    probeError = false;
    hardware = undefined;
    renderGpu();
    try {
      const result = await readHardwareState();
      if (request === probeId) {
        hardware = result;
      }
    } catch {
      if (request === probeId) {
        probeError = true;
      }
    } finally {
      if (request === probeId) {
        probing = false;
        renderGpu();
      }
    }
  }

  /** @param {LauncherState} state */
  function render(state) {
    element('input-mode').textContent = state.settings.kbEnabled ? 'Use controller…' : 'Use mouse and keyboard…';
    if (state.mode === 'preview') {
      renderGpu();
      return;
    }
    const runtime = state.runtimeReady ? state.runtimeFolder : null;
    if (inspectedRuntime !== runtime) {
      inspectedRuntime = runtime;
      void checkGpu();
    }
  }

  /** @param {boolean} kbEnabled */
  async function changeInputMode(kbEnabled) {
    if (confirmDialog.open) {
      return;
    }
    const label = kbEnabled ? 'mouse and keyboard' : 'controller';
    if ((await confirm(`Use ${label}?`, 'Restart the game to use the new input mode.', `Use ${label}`)) !== 'confirm') {
      return;
    }
    await runAction(async () => {
      setState(await updateSettings({ kbEnabled }));
      showStatus('Input mode saved for the next game start.');
    });
  }

  /** @param {GraphicsChoice} choice */
  function applyGraphics(choice) {
    return runAction(async () => {
      const next = await applyGraphicsChoice(choice);
      setState(next);
      let message = graphicsMessages[choice];
      if (choice === 'recommended' || choice === 'lightest' || choice === 'bestPicture') {
        const { profile, frameRate, streamBudget } = next.settings;
        const budget = streamBudget === 'default' ? 'the default texture budget' : `a ${streamBudget} MiB texture budget`;
        message += ` Series ${profile.toUpperCase()} at ${frameRate} FPS with ${budget}.`;
      }
      showStatus(message);
    });
  }

  for (const button of presets) {
    const choice = button.getAttribute('data-graphics-choice');
    if (choice === 'recommended' || choice === 'lightest' || choice === 'bestPicture') {
      button.addEventListener('click', () => {
        button.closest('details')?.removeAttribute('open');
        button.closest('details')?.querySelector('summary')?.focus();
        void applyGraphics(choice);
      });
    }
  }

  element('input-mode').addEventListener('click', () => {
    const state = getState();
    if (state) {
      void changeInputMode(!state.settings.kbEnabled);
    }
  });
  element('opt-btn').addEventListener('click', () => applyGraphics('optimize'));
  element('reset-btn').addEventListener('click', async () => {
    const choice = await ask(resetDialog);
    if (choice === 'previous' || choice === 'defaults') {
      await applyGraphics(choice);
    }
  });
  element('gpu-refresh').addEventListener('click', checkGpu);
  element('gpu-apply').addEventListener('click', async () => {
    const runtime = getState()?.runtimeFolder;
    const target = hardware?.gpu?.recommendedMb;
    if (!runtime || target == null || confirmDialog.open) {
      return;
    }
    if (
      (await confirm(
        `Set the NVIDIA profile to ${target} MiB?`,
        `Windows will ask for administrator permission to run the NVIDIA profile command from ${runtime}.`,
        'Request permission',
      )) !== 'confirm'
    ) {
      return;
    }
    await runAction(async () => {
      hardware = await configureNvidiaProfile(runtime, target);
      renderGpu();
      showStatus(hardware.writeMessage ?? 'NVIDIA profile status updated.');
    });
  });

  async function refreshController() {
    let label = 'Controller status unavailable';
    try {
      label = (await controllerConnected()) ? 'XInput controller connected' : 'No XInput controller detected';
    } catch {
      // Retry on the next poll.
    }
    const status = element('controller-status');
    if (status.textContent !== label) {
      status.textContent = label;
    }
    window.setTimeout(refreshController, 750);
  }

  void refreshController();
  return { render, refreshControls, changeInputMode };
}
