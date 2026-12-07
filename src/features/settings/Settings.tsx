// SPDX-License-Identifier: GPL-3.0-or-later
import { useState, type ReactNode } from 'react';
import type { EditableSettings } from '../../platform/tauri/bridge';
import type { FeatureProps } from '../../app/types';
import type { useHardware } from './Hardware';
import type { Navigation } from '../../app/navigation/navigation';
import { Choice, PerformanceChoices } from './PerformanceChoices';
import { PageBackLink } from '../../app/navigation/PageBackLink';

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
  backgroundRow: ReactNode;
  saveSettings: (patch: Partial<EditableSettings>) => Promise<void>;
  checkPs5Pro: () => Promise<void>;
  copy: () => void;
}

export function Settings({ launcher, busy, saveSettings, checkPs5Pro, hardware, navigation, folderRows, backgroundRow, copy }: Props) {
  const settings = launcher?.settings;
  const disabled = busy || launcher?.mode !== 'live';
  const runtimeDisabled = disabled || !launcher.runtimeReady || launcher.runtimeOperation !== 'idle';
  return (
    <>
      <header className="page-head">
        <PageBackLink navigation={navigation} />
        <h1>Settings</h1>
        <p
          id="settings-where"
          hidden={launcher?.mode !== 'preview'}
        >
          Read-only settings.
        </p>
      </header>
      <div className="settings">
        <div
          className="groups"
          id="groups"
        >
          <Section
            id="settings-performance"
            title="Performance"
          >
            <PerformanceChoices
              settings={settings}
              disabled={disabled}
              runtimeDisabled={runtimeDisabled}
              supportsPs5Pro={Boolean(launcher?.supportsPs5Pro)}
              simulatesPs5Pro={launcher?.simulatesPs5Pro}
              checkPs5Pro={launcher?.mode === 'live' && launcher.runtimeReady ? checkPs5Pro : undefined}
              save={saveSettings}
            />
            <Budget
              key={JSON.stringify([launcher?.runtimeFolder, settings?.streamBudget])}
              value={settings?.streamBudget ?? ''}
              disabled={runtimeDisabled}
              save={(streamBudget) => saveSettings({ streamBudget })}
            />
            <li>{hardware.optimize}</li>
          </Section>
          {hardware.graphics}
          <Section
            id="settings-folders"
            title="Folders"
          >
            {folderRows}
          </Section>
          <Section
            id="settings-controls"
            title="Controls"
          >
            <Check
              id="keyboard-enabled"
              label="Mouse and keyboard controls"
              checked={settings?.kbEnabled ?? false}
              disabled={hardware.cannotWrite}
              onChange={(checked) => hardware.changeInputMode(checked)}
            />
            <Choice
              id="mouse-camera"
              label="Mouse camera"
              value={settings?.mouseCamera ?? 'direct'}
              options={[
                ['direct', 'Direct 1:1'],
                ['stick', 'Stick emulation'],
              ]}
              disabled={disabled}
              save={(mouseCamera) => saveSettings({ mouseCamera })}
            />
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
              onChange={(skipIntro) => void saveSettings({ skipIntro })}
            />
            <Check
              id="auto-backup"
              label="Back up saves before play"
              checked={settings?.autoBackup ?? false}
              disabled={disabled}
              onChange={(autoBackup) => void saveSettings({ autoBackup })}
            />
          </Section>
          <Section
            id="settings-launcher"
            title="Launcher"
          >
            {backgroundRow}
          </Section>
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
            {launcher?.launchCommand ??
              (launcher?.gameReady && launcher.runtimeReady && launcher.settings.profile === 'ps5-pro'
                ? 'Check PS5 Pro support or select Series S or Series X.'
                : 'Choose a game folder and runtime folder to see the command.')}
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
