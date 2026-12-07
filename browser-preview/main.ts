// SPDX-License-Identifier: GPL-3.0-or-later
import { mockIPC } from '@tauri-apps/api/mocks';
import { clearPendingInputNotice } from '../src/app/inputNotice';
import { handle, resetDemo } from './host';

const url = new URL(location.href);
if (url.searchParams.get('reset') === '1') {
  await resetDemo();
  clearPendingInputNotice();
  url.searchParams.delete('reset');
  history.replaceState(null, '', url);
}

mockIPC((command, args) => handle(command, (args ?? {}) as Record<string, unknown>));
await import('../src/main');
