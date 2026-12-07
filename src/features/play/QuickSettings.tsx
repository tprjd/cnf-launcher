// SPDX-License-Identifier: GPL-3.0-or-later
import type { ReactNode } from 'react';
import { PerformanceChoices } from '../settings/PerformanceChoices';
import type { EditableSettings } from '../../platform/tauri/bridge';

interface Props {
  settings: EditableSettings;
  disabled: boolean;
  simulatesPs5Pro?: boolean;
  save: (patch: Partial<EditableSettings>) => Promise<void>;
  playerChoice: ReactNode;
}

export function QuickSettings({ settings, disabled, simulatesPs5Pro, save, playerChoice }: Props) {
  return (
    <section
      className="setupcard quick-settings"
      aria-labelledby="quick-settings-title"
    >
      <h2 id="quick-settings-title">Quick settings</h2>
      <ul className="rows">
        {playerChoice}
        <PerformanceChoices
          prefix="quick-"
          frameRateLabel="FPS limit"
          settings={settings}
          disabled={disabled}
          runtimeDisabled={disabled}
          simulatesPs5Pro={simulatesPs5Pro}
          save={save}
        />
      </ul>
    </section>
  );
}
