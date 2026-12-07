// SPDX-License-Identifier: GPL-3.0-or-later

import './runtime.css';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { launcherState, selectFolder } from '../../platform/tauri/bridge';
import type { SessionStatus } from '../../platform/tauri/bridge';
import {
  checkRuntimePackage,
  downloadRuntimePackage,
  installRuntimePackage,
  pickRuntimeInstallFolder,
  readRuntimePackage,
} from '../../platform/tauri/runtime-bridge';
import type { InstallProgress, PackageKind, PackageState } from '../../platform/tauri/runtime-bridge';
import type { FeatureProps } from '../../app/types';

const empty: PackageState = {
  status: 'idle',
  kind: null,
  runtimeFolder: null,
  installedVersion: null,
  release: null,
  progress: null,
  error: null,
};

const megabytesFormat = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });

function megabytes(bytes: number) {
  return megabytesFormat.format(bytes / 1_000_000);
}

export function recoveryMessage(session: SessionStatus) {
  if (session === 'external' || session === 'launcherStarted') {
    return 'Close the game to let the launcher recover the CNF runtime.';
  }
  return 'The launcher must recover the CNF runtime before you can play.';
}

function hostBusy(state: PackageState) {
  return state.status === 'checking' || state.status === 'downloading' || state.status === 'installing';
}

function matchesFolder(state: PackageState, folder: string | null) {
  return state.kind === null || state.runtimeFolder === folder;
}

function packageStatus(state: PackageState, folder: string | null, session: SessionStatus) {
  switch (state.status) {
    case 'checking':
      return 'Checking for the latest CNF runtime release…';
    case 'current':
      return state.installedVersion ? `CNF runtime ${state.installedVersion} is up to date.` : 'The CNF runtime is up to date.';
    case 'available':
      return state.kind === 'update' ? `CNF runtime update ${state.release?.tag} is available.` : 'The full CNF package is available.';
    case 'downloading': {
      const progress = state.progress;
      if (!progress || progress.total <= 0) {
        return 'Starting download…';
      }
      if (progress.received === progress.total) {
        return 'Verifying the package…';
      }
      return `Downloaded ${megabytes(progress.received)} of ${megabytes(progress.total)}.`;
    }
    case 'verified':
      if (session !== 'idle') {
        return 'Installation is available when the launcher confirms the game is closed.';
      }
      return state.kind === 'full' ? 'Choose a new or empty folder for the verified package.' : 'The runtime package is verified.';
    case 'installed':
      return state.installedVersion
        ? `CNF runtime ${state.installedVersion} is installed and up to date.`
        : 'Runtime installation complete.';
    case 'failed':
      return state.error ?? 'The runtime package operation failed.';
    default:
      return folder ? 'Update status unknown. Check for updates.' : 'Choose or install a CNF runtime.';
  }
}

function errorMessage(error: unknown) {
  return error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error);
}

type InstallFailure = { message: string; destination: string | null; folder: string | null };

export function useRuntime({ launcher, busy, setLauncher, runAction }: FeatureProps) {
  const live = launcher?.mode === 'live';
  const folder = launcher?.runtimeReady ? launcher.runtimeFolder : null;
  const operation = launcher?.runtimeOperation ?? 'idle';
  const session = launcher?.gameSession ?? 'idle';
  const [state, setState] = useState(empty);
  const [restoring, setRestoring] = useState(true);
  const [requestPending, setRequestPending] = useState(false);
  const [installFailure, setInstallFailure] = useState<InstallFailure | null>(null);
  const [installProgress, setInstallProgress] = useState<InstallProgress | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const later = useRef<HTMLButtonElement>(null);
  const request = useRef<symbol | null>(null);
  const context = useRef({ live: false, folder: null as string | null, operation, session, revision: 0, pendingCheck: false });
  const applicable = matchesFolder(state, folder);
  const installing = operation === 'installing' || (applicable && state.status === 'installing');
  const disabled = !live || busy || restoring || requestPending || operation !== 'idle' || hostBusy(state);
  const release = applicable ? state.release : null;
  const updateAvailable = Boolean(folder && release && state.kind === 'update' && state.status === 'available' && operation === 'idle');
  const installed = state.status === 'current' || state.status === 'installed';
  const dismissLabel = state.status === 'installed' ? 'Done' : installed ? 'Close' : 'Later';
  const failure = installFailure?.folder === folder ? installFailure : null;
  const existingFolder = failure?.destination;
  const installHidden = !release || (state.status !== 'verified' && state.status !== 'installing');
  const installDisabled = disabled || session !== 'idle';
  const downloading = applicable && state.status === 'downloading';
  const progress = installing ? installProgress : state.progress && { completed: state.progress.received, total: state.progress.total };
  const determinate = (installing || downloading) && progress && progress.total > 0 ? progress : null;
  let status = packageStatus(state, folder, session);
  if (operation === 'recoveryRequired') {
    status = recoveryMessage(session);
  } else if (failure) {
    status = failure.message;
  } else if (installing) {
    status = installProgress?.phase === 'extracting' ? 'Preparing the CNF runtime files…' : 'Installing the CNF runtime…';
  } else if (!applicable) {
    status = 'The CNF runtime folder changed.';
  }

  const showDialog = useCallback(() => {
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      later.current?.focus();
    }
  }, []);

  useLayoutEffect(() => {
    const previous = context.current;
    const changed = previous.folder !== folder || previous.live !== live;
    const installedHere = state.status === 'installed' && state.runtimeFolder === folder;
    context.current = {
      live,
      folder,
      operation,
      session,
      revision: previous.revision + Number(changed),
      pendingCheck: changed ? live && Boolean(folder) && !installedHere : previous.pendingCheck,
    };
    if (changed && !installedHere) {
      dialog.current?.close();
    }
  }, [live, folder, operation, session, state.runtimeFolder, state.status]);

  useEffect(() => {
    if (!live) {
      return;
    }
    let active = true;
    async function restore() {
      try {
        while (active) {
          const revision = context.current.revision;
          const next = await readRuntimePackage();
          if (!active) {
            return;
          }
          const current = context.current;
          const matches = revision === current.revision && matchesFolder(next, current.folder);
          if (matches) {
            setState(next);
          } else if (!hostBusy(next)) {
            setState(empty);
          }
          if (!hostBusy(next)) {
            if (matches && next.kind === 'update') {
              current.pendingCheck = false;
            }
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
      } catch (error) {
        if (active) {
          setState({ ...empty, status: 'failed', error: errorMessage(error) });
        }
      } finally {
        if (active) {
          setRestoring(false);
        }
      }
    }
    void restore();
    return () => {
      active = false;
      request.current = null;
    };
  }, [live]);

  const checkPackage = useCallback(
    async (kind: PackageKind, manual: boolean) => {
      if (disabled || request.current) {
        return;
      }
      const token = Symbol();
      request.current = token;
      const { revision } = context.current;
      const checking: PackageState = { ...empty, kind, runtimeFolder: kind === 'update' ? folder : null, status: 'checking' };
      setInstallFailure(null);
      setState(checking);
      if (manual) {
        showDialog();
      }
      let next: PackageState;
      try {
        next = await checkRuntimePackage(kind);
      } catch (error) {
        next = { ...checking, status: 'failed', error: errorMessage(error) };
      }
      if (request.current !== token) {
        return;
      }
      request.current = null;
      const accepted = revision === context.current.revision && matchesFolder(next, context.current.folder);
      setState(accepted ? next : empty);
      if (!manual && accepted && next.status === 'available') {
        showDialog();
      }
    },
    [disabled, folder, showDialog],
  );

  useEffect(() => {
    if (!disabled && context.current.pendingCheck && !request.current) {
      context.current.pendingCheck = false;
      void checkPackage('update', false);
    }
  }, [checkPackage, disabled]);

  async function downloadPackage() {
    if (!release || disabled || request.current || (state.status !== 'available' && state.status !== 'failed')) {
      return;
    }
    const token = Symbol();
    request.current = token;
    const { revision } = context.current;
    const applies = () => revision === context.current.revision;
    const starting: PackageState = { ...state, status: 'downloading', error: null, progress: { received: 0, total: release.size } };
    setInstallFailure(null);
    setState(starting);
    let next: PackageState;
    try {
      next = await downloadRuntimePackage((bytes) => {
        if (request.current === token && applies()) {
          setState({ ...starting, progress: bytes });
        }
      });
    } catch (error) {
      next = { ...starting, status: 'failed', error: errorMessage(error) };
    }
    if (request.current === token) {
      request.current = null;
      setState(applies() && matchesFolder(next, context.current.folder) ? next : empty);
    }
  }

  async function installPackage() {
    if (installDisabled || !applicable || state.status !== 'verified' || request.current) {
      return;
    }
    const token = Symbol();
    request.current = token;
    const { revision } = context.current;
    setRequestPending(true);
    try {
      await runAction(async () => {
        const destination = state.kind === 'full' ? await pickRuntimeInstallFolder() : null;
        const current = context.current;
        if (
          request.current !== token ||
          !current.live ||
          current.session !== 'idle' ||
          current.operation !== 'idle' ||
          current.revision !== revision ||
          (state.kind === 'full' && !destination)
        ) {
          return;
        }
        setInstallFailure(null);
        setState({ ...state, status: 'installing' });
        let applying = true;
        try {
          const next = await installRuntimePackage(destination, (update) => {
            if (applying && request.current === token && context.current.revision === revision) {
              setInstallProgress(update);
            }
          });
          if (request.current === token) {
            setState({ ...state, status: 'installed', runtimeFolder: next.runtimeFolder, installedVersion: next.runtimeVersion });
            setLauncher(next);
          }
        } catch (error) {
          applying = false;
          if (request.current !== token) {
            return;
          }
          const existing = error && typeof error === 'object' && 'code' in error && error.code === 'existingRuntime';
          if (revision === context.current.revision) {
            setInstallFailure({ message: errorMessage(error), destination: existing ? destination : null, folder });
          }
          try {
            const next = await readRuntimePackage();
            if (request.current === token) {
              setState(matchesFolder(next, context.current.folder) ? next : empty);
            }
          } catch (refreshError) {
            if (request.current === token) {
              setState({ ...state, status: 'failed', error: errorMessage(refreshError) });
            }
          }
          const next = await launcherState();
          if (request.current === token) {
            setLauncher(next);
          }
        } finally {
          applying = false;
          if (request.current === token) {
            setInstallProgress(null);
          }
        }
      });
    } finally {
      if (request.current === token) {
        request.current = null;
        setRequestPending(false);
      }
    }
  }

  async function selectExistingRuntime() {
    if (!existingFolder || installDisabled || request.current) {
      return;
    }
    const token = Symbol();
    request.current = token;
    setRequestPending(true);
    try {
      await runAction(async () => {
        const next = await selectFolder('runtime', existingFolder);
        if (request.current === token) {
          setInstallFailure(null);
          setLauncher(next);
          dialog.current?.close();
        }
      });
    } finally {
      if (request.current === token) {
        request.current = null;
        setRequestPending(false);
      }
    }
  }

  const checkSelected = () => void checkPackage(folder ? 'update' : 'full', true);
  return {
    card: (
      <aside
        className="setupcard runtime-card"
        id="runtime-card"
        aria-labelledby="runtime-card-title"
        hidden={!live}
      >
        <h2
          className="label"
          id="runtime-card-title"
        >
          CNF runtime packages
        </h2>
        <p
          id="runtime-card-status"
          role="status"
        >
          {status}
        </p>
        <div className="row">
          <button
            className="btn"
            type="button"
            id="runtime-check"
            hidden={updateAvailable}
            disabled={disabled}
            onClick={checkSelected}
          >
            {folder ? 'Check for updates' : 'Check for release'}
          </button>
          <button
            className={updateAvailable ? 'btn sunset' : 'btn light'}
            type="button"
            id="runtime-details"
            hidden={!release}
            onClick={showDialog}
          >
            {updateAvailable ? 'Update available' : 'View package'}
          </button>
        </div>
      </aside>
    ),
    setup: launcher && !folder && (
      <button
        className="btn light"
        type="button"
        id="get-cnf-btn"
        disabled={disabled}
        onClick={() => void checkPackage('full', true)}
      >
        Download CNF
      </button>
    ),
    about: (
      <button
        className="btn sunset"
        type="button"
        id="update-check"
        disabled={disabled}
        onClick={checkSelected}
      >
        Check for updates
      </button>
    ),
    dialogs: (
      <dialog
        className="launcher-dialog dialog-wide runtime-dialog"
        id="runtime-dialog"
        aria-labelledby="runtime-dialog-title"
        ref={dialog}
      >
        <header>
          <h2 id="runtime-dialog-title">
            {installed ? 'Runtime package details' : state.kind === 'full' ? 'Install CNF runtime' : 'CNF runtime update'}
          </h2>
          <p id="runtime-package-version">{release ? `${release.tag} · ${release.name} · ${megabytes(release.size)}` : ''}</p>
        </header>
        <p
          className="runtime-cache"
          id="runtime-cache"
          hidden={!release}
        >
          {release?.notes.cacheImpact || 'Shader cache impact is unavailable.'}
        </p>
        <section
          id="runtime-notes"
          className="runtime-notes"
          aria-label="Release notes"
          hidden={!release}
        >
          {release?.notes.sections.length === 0 && 'No patch notes are available.'}
          {release?.notes.sections.map((section, index) => (
            <Fragment key={index}>
              {section.title && <h3>{section.title}</h3>}
              <ul>
                {section.items.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </Fragment>
          ))}
        </section>
        <progress
          id="runtime-progress"
          aria-label="Runtime package progress"
          hidden={!installing && !downloading}
          max={determinate?.total}
          value={determinate?.completed}
        />
        <p
          id="runtime-status"
          role="status"
        >
          {status}
        </p>
        <form
          method="dialog"
          className="dialog-actions"
        >
          <button
            className="btn quiet"
            ref={later}
          >
            {dismissLabel}
          </button>
          <button
            className="btn sunset"
            type="button"
            id="runtime-download"
            hidden={!release || (state.status !== 'available' && state.status !== 'failed' && !downloading)}
            disabled={disabled}
            onClick={() => void downloadPackage()}
          >
            Download &amp; Verify
          </button>
          <button
            className="btn"
            type="button"
            id="runtime-use-existing"
            hidden={!existingFolder || installHidden}
            disabled={installDisabled}
            onClick={() => void selectExistingRuntime()}
          >
            Use existing runtime
          </button>
          <button
            className="btn sunset"
            type="button"
            id="runtime-install"
            hidden={installHidden}
            disabled={installDisabled}
            onClick={() => void installPackage()}
          >
            {existingFolder ? 'Choose another folder' : state.kind === 'full' ? 'Choose install folder' : 'Install update'}
          </button>
        </form>
      </dialog>
    ),
  };
}
