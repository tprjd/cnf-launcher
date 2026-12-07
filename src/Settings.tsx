// SPDX-License-Identifier: GPL-3.0-or-later
import { useState, type ReactNode } from 'react';
import { updateSettings, type EditableSettings } from './bridge';
import type { FeatureProps } from './types';
import type { useHardware } from './Hardware';
import type { Navigation } from './navigation';

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={id + '-title'}
    >
      <h2
        className="label"
        id={id + '-title'}
      >
        {title}
      </h2>
      <ul className="rows">{children}</ul>
    </section>
  );
}
function Check({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <li>
      <label
        className="grow"
        id={id + '-label'}
        htmlFor={id}
      >
        {label}
      </label>
      <input
        id={id}
        aria-labelledby={id + '-label'}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </li>
  );
}

function Budget({ value, disabled, save }: { value: string; disabled: boolean; save: (value: string) => Promise<void> }) {
  const [draft, setDraft] = useState(value);
  async function commit(input: HTMLInputElement) {
    if (draft !== value && input.reportValidity()) {
      await save(draft);
      setDraft(value);
    }
  }
  return (
    <li>
      <label
        className="grow"
        id="stream-budget-label"
        htmlFor="stream-budget"
      >
        Texture memory (MiB or default)
      </label>
      <input
        className="btn"
        id="stream-budget"
        aria-labelledby="stream-budget-label"
        type="text"
        size={9}
        pattern="default|[0-9]+"
        required
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => void commit(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          }
        }}
      />
    </li>
  );
}

interface Props extends FeatureProps {
  hardware: ReturnType<typeof useHardware>;
  navigation: Navigation;
  folderRows: ReactNode;
  background: ReactNode;
  copy: () => void;
}
export function Settings({
  launcher,
  busy,
  setLauncher,
  runAction,
  showStatus,
  hardware,
  navigation,
  folderRows,
  background,
  copy,
}: Props) {
  const settings = launcher?.settings;
  const disabled = busy || launcher?.mode !== 'live';
  const runtimeDisabled = disabled || !launcher.runtimeReady || launcher.runtimeOperation !== 'idle';
  function save(patch: Partial<EditableSettings>) {
    return runAction(async () => {
      setLauncher(await updateSettings(patch));
      showStatus('Settings saved.');
    });
  }
  return (
    <>
      <header className="page-head">
        <h1>Settings</h1>
        <p
          id="settings-where"
          hidden={launcher?.mode !== 'preview'}
        >
          Read-only settings.
        </p>
        <div className="row">
          <a
            className="btn"
            href="#profiles"
            onClick={(event) => navigation.go('profiles', event)}
          >
            Profiles
          </a>
          <a
            className="btn quiet"
            href="#about"
            onClick={(event) => navigation.go('about', event)}
          >
            About this launcher
          </a>
        </div>
      </header>
      <div className="settings">
        <div
          className="groups"
          id="groups"
        >
          {hardware.optimize}
          <Section
            id="settings-folders"
            title="Folders"
          >
            {folderRows}
          </Section>
          <Section
            id="settings-performance"
            title="Performance"
          >
            <li>
              <label
                className="grow"
                htmlFor="console-profile"
              >
                Console profile
              </label>
              <select
                className="btn"
                id="console-profile"
                value={settings?.profile ?? 's'}
                disabled={disabled}
                onChange={(event) => void save({ profile: event.target.value === 'x' ? 'x' : 's' })}
              >
                <option value="s">Series S</option>
                <option value="x">Series X</option>
              </select>
            </li>
            <li>
              <label
                className="grow"
                htmlFor="frame-rate"
              >
                Frame rate
              </label>
              <select
                className="btn"
                id="frame-rate"
                value={settings?.frameRate ?? 60}
                disabled={runtimeDisabled}
                onChange={(event) => void save({ frameRate: Number(event.target.value) })}
              >
                {[30, 40, 60].map((fps) => (
                  <option
                    key={fps}
                    value={fps}
                  >
                    {fps} FPS
                  </option>
                ))}
              </select>
            </li>
            <Budget
              key={JSON.stringify([launcher?.runtimeFolder, settings?.streamBudget])}
              value={settings?.streamBudget ?? ''}
              disabled={runtimeDisabled}
              save={(streamBudget) => save({ streamBudget })}
            />
          </Section>
          {hardware.graphics}
          <Section
            id="settings-controls"
            title="Controls"
          >
            <Check
              id="keyboard-enabled"
              label="Mouse and keyboard controls"
              checked={settings?.kbEnabled ?? false}
              disabled={hardware.cannotWrite}
              onChange={hardware.changeInputMode}
            />
            <li>
              <label
                className="grow"
                htmlFor="mouse-camera"
              >
                Mouse camera
              </label>
              <select
                className="btn"
                id="mouse-camera"
                value={settings?.mouseCamera ?? 'direct'}
                disabled={disabled}
                onChange={(event) => void save({ mouseCamera: event.target.value === 'stick' ? 'stick' : 'direct' })}
              >
                <option value="direct">Direct 1:1</option>
                <option value="stick">Stick emulation</option>
              </select>
            </li>
          </Section>
          <Section
            id="settings-start"
            title="Start"
          >
            <Check
              id="skip-intro"
              label="Skip intro"
              checked={settings?.skipIntro ?? false}
              disabled={disabled}
              onChange={(skipIntro) => void save({ skipIntro })}
            />
            <Check
              id="auto-backup"
              label="Back up saves before play"
              checked={settings?.autoBackup ?? false}
              disabled={disabled}
              onChange={(autoBackup) => void save({ autoBackup })}
            />
          </Section>
          {background}
        </div>
        <aside
          className="summary"
          aria-labelledby="summary-title"
        >
          <h2
            className="label"
            id="summary-title"
          >
            This start
          </h2>
          <pre
            className="cmd"
            id="cmd"
          >
            {launcher?.launchCommand ?? 'Choose a game folder and runtime folder to see the command.'}
          </pre>
          <button
            className="btn"
            id="cmd-copy"
            type="button"
            data-copy-command=""
            disabled={!launcher?.launchCommand}
            onClick={copy}
          >
            Copy the command
          </button>
        </aside>
      </div>
    </>
  );
}
