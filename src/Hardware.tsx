// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import {
  applyGraphicsChoice,
  configureNvidiaProfile,
  controllerConnected,
  readHardwareState,
  updateSettings,
  type GraphicsChoice,
  type HardwareState,
} from './bridge';
import type { FeatureProps } from './types';

const messages = {
  recommended: 'Recommended setup applied.',
  lightest: 'Lightest setup applied.',
  bestPicture: 'Best picture setup applied.',
  optimize: 'Graphics optimized. Reset settings can restore your previous graphics settings.',
  previous: 'Previous graphics settings restored.',
  defaults: 'CNF defaults applied for this PC.',
};
type Confirmation = { title: string; message: string; accept: string; apply: () => Promise<void> };
export function useHardware({ launcher, busy, setLauncher, runAction, showStatus }: FeatureProps) {
  const [controller, setController] = useState('Checking for a controller…');
  const [probe, setProbe] = useState<{ folder: string | null; data?: HardwareState; error?: boolean }>();
  const [probeNumber, setProbeNumber] = useState(0);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [reset, setReset] = useState(false);
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const resetDialog = useRef<HTMLDialogElement>(null);
  const live = launcher?.mode === 'live';
  const folder = launcher?.runtimeReady ? launcher.runtimeFolder : null;
  const probing = live && probe?.folder !== folder;
  const data = live && probe?.folder === folder ? probe.data : undefined;
  const gpu = data?.gpu;
  const cannotWrite = busy || !live || !launcher.runtimeReady || launcher.gameSession !== 'idle' || launcher.runtimeOperation !== 'idle';

  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      let label = 'Controller status unavailable';
      try {
        label = (await controllerConnected()) ? 'XInput controller connected' : 'No XInput controller detected';
      } catch {
        /* Retry on the next poll. */
      }
      if (active) {
        setController(label);
        timer = window.setTimeout(poll, 750);
      }
    }
    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (!live) {
      return;
    }
    let active = true;
    readHardwareState().then(
      (data) => {
        if (active) {
          setProbe({ folder, data });
        }
      },
      () => {
        if (active) {
          setProbe({ folder, error: true });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [live, folder, probeNumber]);
  useEffect(() => {
    if (confirmation) {
      confirmDialog.current?.showModal();
    }
  }, [confirmation]);
  useEffect(() => {
    if (reset) {
      resetDialog.current?.showModal();
    }
  }, [reset]);

  function changeInputMode(kbEnabled: boolean) {
    const label = kbEnabled ? 'mouse and keyboard' : 'controller';
    setConfirmation({
      title: `Use ${label}?`,
      message: 'Restart the game to use the new input mode.',
      accept: `Use ${label}`,
      apply: async () => {
        setLauncher(await updateSettings({ kbEnabled }));
        showStatus('Input mode saved for the next game start.');
      },
    });
  }
  function applyGraphics(choice: GraphicsChoice) {
    return runAction(async () => {
      const next = await applyGraphicsChoice(choice);
      setLauncher(next);
      let message = messages[choice];
      if (choice === 'recommended' || choice === 'lightest' || choice === 'bestPicture') {
        const { profile, frameRate, streamBudget } = next.settings;
        const budget = streamBudget === 'default' ? 'the default texture budget' : `a ${streamBudget} MiB texture budget`;
        message += ` Series ${profile.toUpperCase()} at ${frameRate} FPS with ${budget}.`;
      }
      showStatus(message);
    });
  }
  function changeGpu() {
    if (!folder || !gpu) {
      return;
    }
    const target = gpu.recommendedMb;
    setConfirmation({
      title: `Set the NVIDIA profile to ${target} MiB?`,
      message: `Windows will ask for administrator permission to run the NVIDIA profile command from ${folder}.`,
      accept: 'Request permission',
      apply: async () => {
        const data = await configureNvidiaProfile(folder, target);
        setProbe({ folder, data });
        showStatus(data.writeMessage ?? 'NVIDIA profile status updated.');
      },
    });
  }

  const gpuName =
    !live && launcher
      ? 'NVIDIA status is available in the live launcher.'
      : !launcher || probing
        ? 'Checking for an NVIDIA GPU…'
        : probe?.error
          ? 'Cannot check NVIDIA GPU status.'
          : (gpu?.name ?? 'No NVIDIA GPU detected.');
  const gpuInfo = gpu
    ? [
        `${gpu.vramMb} MiB VRAM`,
        `Driver ${gpu.driver}`,
        `Current profile ${data?.profileMb == null ? 'unavailable' : data.profileMb + ' MiB'}`,
        `Recommended ${gpu.recommendedMb} MiB`,
      ].join(' · ')
    : '';
  return {
    cannotWrite,
    applyGraphics,
    changeInputMode,
    input: (
      <div className="row input-row">
        <small
          id="controller-status"
          role="status"
        >
          {controller}
        </small>
        <button
          className="btn quiet"
          type="button"
          id="input-mode"
          disabled={cannotWrite}
          onClick={() => changeInputMode(!launcher?.settings.kbEnabled)}
        >
          {launcher?.settings.kbEnabled ? 'Use controller…' : 'Use mouse and keyboard…'}
        </button>
      </div>
    ),
    optimize: (
      <div className="optimize-row">
        <button
          className="btn light"
          type="button"
          id="opt-btn"
          disabled={cannotWrite || !gpu}
          onClick={() => void applyGraphics('optimize')}
        >
          Auto-optimize (experimental)
        </button>
        <button
          className="btn"
          type="button"
          id="reset-btn"
          disabled={cannotWrite}
          onClick={() => setReset(true)}
        >
          Reset settings…
        </button>
      </div>
    ),
    graphics: (
      <section aria-labelledby="nvidia-title">
        <h2
          className="label"
          id="nvidia-title"
        >
          NVIDIA graphics
        </h2>
        <ul className="rows">
          <li>
            <span className="grow">
              <b id="gpu-name">{gpuName}</b>
              <small
                id="gpu-info"
                role="status"
              >
                {gpuInfo}
              </small>
            </span>
            <button
              className="btn quiet"
              type="button"
              id="gpu-refresh"
              disabled={!live || busy || probing}
              onClick={() => {
                setProbe(undefined);
                setProbeNumber((n) => n + 1);
              }}
            >
              Refresh
            </button>
            <button
              className="btn"
              type="button"
              id="gpu-apply"
              hidden={!gpu || !folder || data?.profileMb === gpu.recommendedMb}
              disabled={cannotWrite || probing}
              onClick={changeGpu}
            >
              Set NVIDIA profile…
            </button>
          </li>
        </ul>
      </section>
    ),
    dialogs: (
      <>
        <dialog
          ref={confirmDialog}
          id="settings-confirm"
          aria-labelledby="settings-confirm-title"
          aria-describedby="settings-confirm-text"
          onClose={(event) => {
            const accepted = event.currentTarget.returnValue === 'confirm';
            event.currentTarget.returnValue = '';
            setConfirmation(undefined);
            if (accepted && !cannotWrite && confirmation) {
              void runAction(confirmation.apply);
            }
          }}
        >
          <form method="dialog">
            <h2 id="settings-confirm-title">{confirmation?.title}</h2>
            <p id="settings-confirm-text">{confirmation?.message}</p>
            <div className="row">
              <button
                className="btn"
                value="cancel"
              >
                Cancel
              </button>
              <button
                className="btn light"
                value="confirm"
                id="settings-confirm-accept"
                disabled={cannotWrite}
              >
                {confirmation?.accept}
              </button>
            </div>
          </form>
        </dialog>
        <dialog
          ref={resetDialog}
          id="reset-settings"
          aria-labelledby="reset-settings-title"
          onClose={(event) => {
            const choice = event.currentTarget.returnValue;
            event.currentTarget.returnValue = '';
            setReset(false);
            if (!cannotWrite && (choice === 'previous' || choice === 'defaults')) {
              void applyGraphics(choice);
            }
          }}
        >
          <form method="dialog">
            <h2 id="reset-settings-title">Reset settings</h2>
            <p>Restore the graphics settings from before the last Auto-optimize, or use the CNF defaults for this PC.</p>
            <div className="row">
              <button
                className="btn"
                value="cancel"
              >
                Cancel
              </button>
              <button
                className="btn"
                value="previous"
                id="reset-previous"
                disabled={cannotWrite || !launcher?.hasPreviousGraphics}
              >
                Restore previous graphics
              </button>
              <button
                className="btn light"
                value="defaults"
                disabled={cannotWrite}
              >
                Use CNF defaults
              </button>
            </div>
          </form>
        </dialog>
      </>
    ),
  };
}
