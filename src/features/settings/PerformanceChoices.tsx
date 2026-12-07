// SPDX-License-Identifier: GPL-3.0-or-later
import { useLayoutEffect, useRef } from 'react';
import type { EditableSettings } from '../../platform/tauri/bridge';

export function Choice<T extends string | number>({
  id,
  label,
  value,
  options,
  disabled,
  save,
}: {
  id: string;
  label: string;
  value: T;
  options: readonly (readonly [value: T, label: string, footnote?: { disabled: boolean; descriptionId?: string }])[];
  disabled: boolean;
  save: (value: T) => Promise<void>;
}) {
  const restoreFocus = useRef<HTMLInputElement | null>(null);
  useLayoutEffect(() => {
    if (!disabled && restoreFocus.current) {
      if (document.activeElement === document.body) {
        restoreFocus.current.focus({ preventScroll: true });
      }
      restoreFocus.current = null;
    }
  });
  return (
    <li>
      <span
        className="grow"
        id={id + '-label'}
      >
        {label}
      </span>
      <div
        className="settings-segments"
        role="radiogroup"
        aria-labelledby={id + '-label'}
      >
        {options.map(([option, text, footnote]) => (
          <label key={option}>
            <input
              type="radio"
              aria-label={footnote ? text + ' *' : text}
              aria-describedby={footnote?.descriptionId}
              name={id}
              value={option}
              checked={value === option}
              disabled={disabled || footnote?.disabled}
              onChange={(event) => {
                if (document.activeElement === event.currentTarget) {
                  restoreFocus.current = event.currentTarget;
                }
                void save(option);
              }}
            />
            <span>
              {text}
              {footnote && <i className="preset-marker">*</i>}
            </span>
          </label>
        ))}
      </div>
    </li>
  );
}

interface PerformanceProps {
  prefix?: string;
  frameRateLabel?: string;
  settings: EditableSettings | undefined;
  disabled: boolean;
  runtimeDisabled: boolean;
  supportsPs5Pro: boolean;
  simulatesPs5Pro?: boolean;
  checkPs5Pro?: () => Promise<void>;
  save: (patch: Partial<EditableSettings>) => Promise<void>;
}

export function PerformanceChoices({
  prefix = '',
  frameRateLabel = 'Frame rate',
  settings,
  disabled,
  runtimeDisabled,
  supportsPs5Pro,
  simulatesPs5Pro,
  checkPs5Pro,
  save,
}: PerformanceProps) {
  const presetNote = simulatesPs5Pro
    ? 'Experimental graphics preset. Simulated in this preview.'
    : supportsPs5Pro
      ? 'Experimental graphics preset for the Series X base.'
      : 'Experimental graphics preset. Requires a CNF runtime that supports PS5 Pro.';
  const presetSelected = settings?.profile === 'ps5-pro';
  const noteId = presetSelected || !supportsPs5Pro ? prefix + 'ps5-pro-note' : undefined;
  return (
    <>
      <Choice
        id={prefix + 'console-profile'}
        label="Console profile"
        value={settings?.profile ?? 's'}
        options={[
          ['s', 'Series S'],
          ['x', 'Series X'],
          ['ps5-pro', 'PS5 Pro', { disabled: !supportsPs5Pro || runtimeDisabled, descriptionId: noteId }],
        ]}
        disabled={disabled}
        save={(profile) => save({ profile })}
      />
      <Choice
        id={prefix + 'frame-rate'}
        label={frameRateLabel}
        value={settings?.frameRate ?? 60}
        options={[
          [30, '30 FPS'],
          [40, '40 FPS'],
          [60, '60 FPS'],
        ]}
        disabled={runtimeDisabled}
        save={(frameRate) => save({ frameRate })}
      />
      {noteId && (
        <li className="preset-note">
          <small id={noteId}>
            <i className="preset-marker">*</i> {presetNote}
          </small>
          {!supportsPs5Pro && checkPs5Pro && (
            <button
              type="button"
              className="btn"
              disabled={runtimeDisabled}
              onClick={() => void checkPs5Pro()}
            >
              Check PS5 Pro support
            </button>
          )}
        </li>
      )}
    </>
  );
}
