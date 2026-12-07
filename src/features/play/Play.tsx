// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { playGame, stopGame } from '../../platform/tauri/bridge';
import { recoveryMessage } from '../runtime/Runtime';
import type { FeatureProps } from '../../app/types';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import type { useHardware } from '../settings/Hardware';
import './play.css';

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
  const drawer = useRef<HTMLElement>(null);
  const logToggle = useRef<HTMLButtonElement>(null);
  const [logOpen, setLogOpen] = useState(false);
  const owned = launcher?.gameSession === 'launcherStarted';
  const external = launcher?.gameSession === 'external';
  const installing = launcher?.runtimeOperation === 'installing';
  const recovering = launcher?.runtimeOperation === 'recoveryRequired';
  const preview = launcher?.mode === 'preview';
  const presetUnavailable =
    launcher?.gameReady && launcher.runtimeReady && launcher.settings.profile === 'ps5-pro' && !launcher.supportsPs5Pro;
  const logAvailable = !preview && Boolean(launcher?.runtimeFolder);
  const disabled =
    busy || !launcher?.launchCommand || launcher.mode !== 'live' || launcher.gameSession !== 'idle' || launcher.runtimeOperation !== 'idle';
  const labels = {
    idle: presetUnavailable ? 'PS5 Pro unavailable' : launcher?.launchCommand ? 'Ready to play' : 'Setup required',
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
                : presetUnavailable
                  ? 'Check PS5 Pro support or select Series S or Series X.'
                  : 'Choose the game folder and runtime folder.');
  useLayoutEffect(() => {
    const pane = logPane.current;
    if (logOpen && pane && following.current) {
      pane.scrollTop = pane.scrollHeight;
    }
  }, [log, logOpen]);
  useLayoutEffect(() => {
    if (logOpen && logAvailable) {
      logPane.current?.focus({ preventScroll: true });
      drawer.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }, [logOpen, logAvailable]);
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
    function dismissOutside(event: Event) {
      if (options.current?.open && event.target instanceof Node && !options.current.contains(event.target)) {
        options.current.open = false;
      }
    }
    window.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    return () => {
      window.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
    };
  }, [options]);
  return (
    <>
      <div className="title">
        <h1 className="wordmark">
          <img
            src={new URL('../../assets/play-title.webp', import.meta.url).href}
            alt="Grand Theft Auto VI"
          />
        </h1>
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
            onToggle={({ currentTarget }) => {
              if (currentTarget.open) {
                currentTarget.querySelector('.menu')?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
              }
            }}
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
                onClick={() => {
                  closeOptions();
                  copy();
                }}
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
          <b
            id="play-status"
            data-ready={Boolean(launcher?.launchCommand && !disabled)}
          >
            {heading}
          </b>
          {help && <span id="play-help">{help}</span>}
        </div>
        {hardware.input}
        <button
          ref={logToggle}
          type="button"
          className="log-toggle"
          hidden={!logAvailable}
          aria-controls="session-drawer"
          aria-expanded={logOpen}
          onClick={() => setLogOpen(!logOpen)}
        >
          Play log
        </button>
      </div>
      <section
        ref={drawer}
        id="session-drawer"
        aria-labelledby="log-heading"
        hidden={!logAvailable || !logOpen}
      >
        <header>
          <h2 id="log-heading">Play log</h2>
          <button
            type="button"
            className="btn quiet"
            aria-label="Close Play log"
            onClick={() => {
              setLogOpen(false);
              logToggle.current?.focus();
            }}
          >
            Close
          </button>
        </header>
        <pre
          ref={logPane}
          id="session-log"
          aria-labelledby="log-heading"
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
      </section>
      <ConfirmDialog
        ref={confirm}
        id="stop-confirm"
        title="Stop this game session?"
        message="This closes the game and its child processes. Unsaved progress can be lost."
        confirmLabel="Stop game"
        confirmId="stop-accept"
        destructive
        onResult={(confirmed) => {
          const id = captured.current;
          captured.current = null;
          if (confirmed && id != null) {
            void runAction(async () => setLauncher(await stopGame(id)));
          }
        }}
      />
    </>
  );
}
