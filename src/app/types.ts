// SPDX-License-Identifier: GPL-3.0-or-later
import type { LauncherState } from '../platform/tauri/bridge';
export type Page = 'play' | 'settings' | 'profiles' | 'about';
export interface FeatureProps {
  launcher: LauncherState | undefined;
  busy: boolean;
  setLauncher: (next: LauncherState) => void;
  runAction: (action: () => Promise<void>) => Promise<void>;
  showStatus: (message: string) => void;
}
