// SPDX-License-Identifier: GPL-3.0-or-later
import { useCallback, useEffect, useRef, useState } from 'react';
import { hasPendingInputNotice } from './inputNotice';
import {
  checkPs5ProSupport,
  launcherState,
  updateSettings,
  watchSession,
  type EditableSettings,
  type LauncherState,
  type SessionView,
} from '../platform/tauri/bridge';

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function useLauncher() {
  const [launcher, renderLauncher] = useState<LauncherState>();
  const current = useRef<LauncherState>(undefined);
  const revision = useRef(0);
  const reading = useRef(0);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [status, showStatus] = useState('');
  const [settingsSave, setSettingsSave] = useState<{ message: string; version: number }>();
  const [inputModeSave, setInputModeSave] = useState(0);
  const [log, setLog] = useState('');
  const observedLog = useRef<Pick<SessionView, 'runtimeFolder' | 'log'>>(undefined);
  const [unavailable, setUnavailable] = useState(false);

  function showSettingsSaved(message: string) {
    setSettingsSave((save) => ({ message, version: (save?.version ?? 0) + 1 }));
  }

  useEffect(() => {
    if (settingsSave) {
      const timer = window.setTimeout(() => {
        setSettingsSave((save) => (save === settingsSave ? undefined : save));
      }, 4000);
      return () => window.clearTimeout(timer);
    }
  }, [settingsSave]);

  const setLauncher = useCallback((next: LauncherState, inputSaved = false) => {
    const previous = current.current;
    if (previous?.runtimeFolder !== next.runtimeFolder) {
      const observed = observedLog.current;
      setLog(observed?.runtimeFolder === next.runtimeFolder ? observed.log : '');
    }
    const pending = hasPendingInputNotice(next, inputSaved);
    setInputModeSave((version) => (pending ? (inputSaved ? version + 1 : version || 1) : 0));
    current.current = next;
    revision.current++;
    renderLauncher(next);
  }, []);
  const refresh = useCallback(async () => {
    const version = revision.current;
    const request = ++reading.current;
    const next = await launcherState();
    if (version !== revision.current || request !== reading.current) {
      return null;
    }
    setLauncher(next);
    return next.launchCommand;
  }, [setLauncher]);

  const runAction = useCallback(async (action: () => Promise<void>) => {
    if (locked.current) {
      return;
    }
    locked.current = true;
    revision.current++;
    setBusy(true);
    showStatus('');
    try {
      await action();
    } catch (error) {
      setSettingsSave(undefined);
      showStatus(errorMessage(error));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }, []);

  function saveSettings(patch: Partial<EditableSettings>) {
    return runAction(async () => {
      setLauncher(await updateSettings(patch));
      showSettingsSaved('Settings saved');
    });
  }

  function checkPs5Pro() {
    return runAction(async () => {
      setLauncher(await checkPs5ProSupport());
      showSettingsSaved('The CNF runtime supports PS5 Pro.');
    });
  }

  async function saveInputMode(kbEnabled: boolean) {
    setLauncher(await updateSettings({ kbEnabled }), true);
  }

  useEffect(() => {
    let active = true;
    async function observe(view: SessionView) {
      const previous = current.current;
      if (!active || !previous) {
        return;
      }
      observedLog.current = view;
      const sameFolder = previous.runtimeFolder === view.runtimeFolder;
      const finished = previous.runtimeOperation !== 'idle' && view.runtimeOperation === 'idle';
      if (sameFolder) {
        setLog(view.log);
        const changed =
          previous.runtimeOperation !== view.runtimeOperation ||
          previous.gameSession !== view.gameSession ||
          previous.sessionId !== view.sessionId ||
          previous.sessionError !== view.error;
        if (!changed) {
          return;
        }
        setLauncher({
          ...previous,
          runtimeOperation: view.runtimeOperation,
          gameSession: view.gameSession,
          sessionId: view.sessionId,
          sessionError: view.error,
        });
      }
      // A completed full install can select a new folder. Read the host before using an event from another folder.
      if (finished) {
        try {
          await refresh();
        } catch (error) {
          if (active) {
            showStatus(errorMessage(error));
          }
        }
      }
    }
    async function start() {
      try {
        const initial = await launcherState();
        if (!active) {
          return;
        }
        setLauncher(initial);
        if (initial.mode === 'live') {
          await watchSession(observe);
        }
      } catch (error) {
        if (active) {
          setUnavailable(true);
          showStatus(errorMessage(error));
        }
      }
    }
    void start();
    return () => {
      active = false;
    };
  }, [refresh, setLauncher]);
  return {
    launcher,
    busy,
    setLauncher,
    runAction,
    showStatus,
    status,
    saveSettings,
    checkPs5Pro,
    showSettingsSaved,
    settingsSave,
    saveInputMode,
    inputModeSave,
    log,
    unavailable,
    refresh,
  };
}
