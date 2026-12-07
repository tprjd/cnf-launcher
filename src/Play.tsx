// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { playGame, stopGame } from './bridge';
import { recoveryMessage } from './Runtime';
import type { FeatureProps } from './types';
import type { useHardware } from './Hardware';

interface Props extends FeatureProps {
  hardware: ReturnType<typeof useHardware>;
  log: string;
  unavailable: boolean;
  options: RefObject<HTMLDetailsElement | null>;
  copy: () => void;
}
export function Play({ launcher, busy, setLauncher, runAction, hardware, log, unavailable, options, copy }: Props) {
  const confirm = useRef<HTMLDialogElement>(null);
  const captured = useRef<number | null>(null);
  const logPane = useRef<HTMLPreElement>(null);
  const following = useRef(true);
  const owned = launcher?.gameSession === 'launcherStarted';
  const external = launcher?.gameSession === 'external';
  const installing = launcher?.runtimeOperation === 'installing';
  const recovering = launcher?.runtimeOperation === 'recoveryRequired';
  const preview = launcher?.mode === 'preview';
  const disabled =
    busy || !launcher?.launchCommand || launcher.mode !== 'live' || launcher.gameSession !== 'idle' || launcher.runtimeOperation !== 'idle';
  const labels = {
    idle: launcher?.launchCommand ? 'Ready to play' : 'Setup required',
    launcherStarted: 'Game running',
    external: 'External game session',
    unavailable: 'Cannot check the game session',
  };
  const heading = unavailable
    ? 'Launcher state is unavailable'
    : !launcher
      ? 'Loading launcher state…'
      : preview
        ? 'Preview mode'
        : recovering
          ? 'CNF runtime recovery required'
          : installing
            ? 'Installing CNF runtime'
            : labels[launcher.gameSession];
  const help = !launcher
    ? ''
    : recovering
      ? recoveryMessage(launcher.gameSession)
      : installing
        ? 'Wait for installation to finish.'
        : launcher.sessionError ||
          (external
            ? 'Close the game where you started it.'
            : owned
              ? 'You can close the launcher while the game runs.'
              : launcher.launchCommand
                ? ''
                : 'Choose the game folder and runtime folder.');
  useLayoutEffect(() => {
    const pane = logPane.current;
    if (pane && following.current) {
      pane.scrollTop = pane.scrollHeight;
    }
  }, [log]);
  function closeOptions() {
    if (options.current) {
      options.current.removeAttribute('open');
      options.current.querySelector('summary')?.focus();
    }
  }
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && options.current?.open) {
        options.current.removeAttribute('open');
        options.current.querySelector('summary')?.focus();
      }
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [options]);
  return (
    <div className="title">
      <h1 className="wordmark">GTA VI</h1>
      <p className="sub">Your Xbox copy, running on this PC (CNF).</p>
      <div className="cta">
        <button
          className="play"
          id="play"
          type="button"
          disabled={disabled}
          hidden={owned}
          onClick={() => void runAction(async () => setLauncher(await playGame()))}
        >
          Play
        </button>
        <button
          className="play"
          id="stop"
          type="button"
          hidden={!owned}
          disabled={busy || !owned}
          onClick={() => {
            if (launcher?.sessionId != null) {
              captured.current = launcher.sessionId;
              confirm.current?.showModal();
            }
          }}
        >
          Stop
        </button>
        <details
          ref={options}
          className="start-options"
        >
          <summary
            className="kebab"
            aria-label="More for this start"
            title="More for this start"
          >
            <i aria-hidden="true" />
          </summary>
          <div className="menu">
            <div className="head">Setup</div>
            {(
              [
                ['recommended', 'Recommended for this PC'],
                ['lightest', 'Lightest'],
                ['bestPicture', 'Best picture'],
              ] as const
            ).map(([choice, label]) => (
              <button
                key={choice}
                type="button"
                data-graphics-choice={choice}
                disabled={hardware.cannotWrite}
                onClick={() => {
                  closeOptions();
                  void hardware.applyGraphics(choice);
                }}
              >
                {label}
              </button>
            ))}
            <hr />
            <button
              type="button"
              data-copy-command=""
              disabled={!launcher?.launchCommand}
              onClick={copy}
            >
              Copy the command
            </button>
          </div>
        </details>
      </div>
      <div
        className="status"
        role="status"
      >
        <b id="play-status">{heading}</b>
        <span id="play-help">{help}</span>
      </div>
      {hardware.input}
      <details
        id="session-drawer"
        hidden={preview || !launcher?.runtimeFolder}
      >
        <summary>Play log</summary>
        <pre
          ref={logPane}
          id="session-log"
          // Keep the scrollable log accessible to keyboard users.
          // eslint-disable-next-line react-a11y/no-noninteractive-tabindex
          tabIndex={0}
          onScroll={(event) => {
            const pane = event.currentTarget;
            following.current = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 8;
          }}
        >
          {log || 'No play log yet.'}
        </pre>
      </details>
      <dialog
        id="stop-confirm"
        ref={confirm}
        aria-labelledby="stop-title"
        aria-describedby="stop-text"
        onClose={() => {
          captured.current = null;
        }}
      >
        <form method="dialog">
          <h2 id="stop-title">Stop this game session?</h2>
          <p id="stop-text">This closes the game and its child processes. Unsaved progress can be lost.</p>
          <div className="row">
            <button
              className="btn"
              value="cancel"
            >
              Cancel
            </button>
            <button
              className="btn light"
              type="button"
              id="stop-accept"
              onClick={() => {
                const id = captured.current;
                captured.current = null;
                confirm.current?.close();
                if (id != null) {
                  void runAction(async () => setLauncher(await stopGame(id)));
                }
              }}
            >
              Stop game
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
