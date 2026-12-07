// SPDX-License-Identifier: GPL-3.0-or-later
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { browseFolder, discoverFolders, selectFolder, type DirectoryStatus, type FolderKind } from '../../platform/tauri/bridge';
import type { FeatureProps } from '../../app/types';

const directoryLabels = {
  present: 'Folder found.',
  missing: 'The launcher creates this folder at first start.',
  unavailable: 'Cannot inspect this folder.',
};
const chooseRuntime = 'Choose the runtime folder.';
const findButtonIds = { game: 'find-game-btn', runtime: 'find-larp-btn' };

function directoryLocation(path: string | null, status: DirectoryStatus) {
  if (!path) {
    return directoryLabels[status];
  }
  return (
    <>
      {path}
      {status !== 'present' && <span className="directory-status">{directoryLabels[status]}</span>}
    </>
  );
}

export function useFolders({ launcher, busy, runAction, setLauncher }: FeatureProps, download: ReactNode) {
  const [search, setSearch] = useState<{ kind: FolderKind; message: string; paths?: string[] }>();
  const gameFeedback = useRef<HTMLElement>(null);
  const runtimeFeedback = useRef<HTMLElement>(null);
  const folderLocked = !launcher || launcher.gameSession !== 'idle' || launcher.runtimeOperation !== 'idle';
  const blocked = busy || folderLocked;
  const runtimeVersion = launcher?.runtimeReady ? launcher.runtimeVersion : null;
  useLayoutEffect(() => {
    if (search) {
      const feedback = (search.kind === 'game' ? gameFeedback : runtimeFeedback).current;
      if (feedback?.parentElement?.contains(document.activeElement)) {
        const firstChoice = feedback.parentElement.querySelector('.folder-candidates button');
        (firstChoice ?? feedback).scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }
    }
  }, [search]);
  function browse(kind: FolderKind) {
    return runAction(async () => {
      setLauncher(await browseFolder(kind));
      setSearch(undefined);
    });
  }
  function find(kind: FolderKind, folderAction: string) {
    return runAction(async () => {
      setSearch({ kind, message: `Searching for the ${kind} folder…` });
      try {
        const paths = await discoverFolders(kind);
        const message = paths.length
          ? `Found ${paths.length} ${kind} ${paths.length === 1 ? 'folder.' : 'folders. Choose one to use.'}`
          : `No ${kind} folders found. Use ${folderAction} to choose one.`;
        setSearch({ kind, message, paths });
      } catch {
        setSearch({ kind, message: `Cannot search for the ${kind} folder. Use ${folderAction} to choose it.` });
      }
    });
  }
  function choose(kind: FolderKind, path: string, button: HTMLButtonElement) {
    if (blocked) {
      return;
    }
    void runAction(async () => {
      try {
        const next = await selectFolder(kind, path);
        if (document.activeElement === button) {
          const browse = button.closest('.folder-search-row')?.querySelector<HTMLButtonElement>('[data-browse]');
          requestAnimationFrame(() => (document.getElementById(findButtonIds[kind]) ?? browse)?.focus());
        }
        setLauncher(next);
        setSearch(undefined);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setSearch((current) => current && { ...current, message });
      }
    });
  }
  function folderRow(kind: FolderKind, allowFind: boolean) {
    const game = kind === 'game';
    const path = game ? launcher?.gameFolder : launcher?.runtimeFolder;
    const folderAction = path ? 'Change' : 'Browse';
    const ready = game ? launcher?.gameReady : launcher?.runtimeReady;
    const showFind = allowFind && !ready;
    const marker = game ? 'game_scarlett_master.exe' : 'bin\\larp.exe';
    const feedback = showFind && search?.kind === kind ? search : undefined;
    const label = path
      ? ready
        ? path
        : `${path} is unavailable. Choose a folder with ${marker}.`
      : `Choose the folder with ${marker} in it.`;
    return (
      <li
        key={kind}
        className={showFind ? 'folder-search-row' : undefined}
      >
        <span className="grow">
          <b>{game ? 'Game' : 'Runtime'} folder</b>
          <small data-folder-label={kind}>{label}</small>
        </span>
        <span className="folder-actions">
          {showFind && (
            <button
              className="btn"
              type="button"
              id={findButtonIds[kind]}
              aria-label={game ? 'Find my game' : 'Find my CNF'}
              disabled={!launcher}
              aria-disabled={busy || undefined}
              onClick={() => {
                if (!busy) {
                  void find(kind, folderAction);
                }
              }}
            >
              Find
            </button>
          )}
          <button
            className="btn"
            type="button"
            data-browse={kind}
            aria-label={path ? `Change the ${kind} folder` : `Browse for the ${kind} folder`}
            disabled={blocked}
            onClick={() => void browse(kind)}
          >
            {folderAction}
          </button>
        </span>
        {showFind && (
          <small
            ref={game ? gameFeedback : runtimeFeedback}
            className="folder-search-feedback"
            role="status"
          >
            {feedback?.message}
          </small>
        )}
        {!!feedback?.paths?.length && (
          <ul
            className="rows folder-candidates"
            aria-label={`Detected ${kind} folders`}
          >
            {feedback.paths.map((path) => (
              <li key={path}>
                <small className="grow">{path}</small>
                <button
                  className="btn"
                  type="button"
                  aria-label={`Use this folder, ${path}`}
                  disabled={folderLocked}
                  aria-disabled={busy || undefined}
                  onClick={(event) => choose(kind, path, event.currentTarget)}
                >
                  Use this folder
                </button>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  }
  return {
    rows: [folderRow('game', false), folderRow('runtime', false)],
    setup: (
      <aside
        className="setupcard"
        aria-labelledby="setup-title"
      >
        <header className="setup-heading">
          <h2
            className="label"
            id="setup-title"
          >
            Setup
          </h2>
          {download}
        </header>
        <ul
          className="rows"
          id="checks"
        >
          {folderRow('game', true)}
          {folderRow('runtime', true)}
          <li>
            <span className="grow">
              <b>CNF runtime version</b>
              <small
                id="runtime-version"
                className={runtimeVersion ? 'installed-version' : undefined}
              >
                {runtimeVersion || (launcher?.runtimeReady ? 'Unknown version' : chooseRuntime)}
              </small>
            </span>
          </li>
          <li>
            <span className="grow">
              <b>Player profile save data</b>
              <small id="profile-data-status">
                {launcher?.runtimeReady ? directoryLocation(launcher.profileDataPath, launcher.profileDataStatus) : chooseRuntime}
              </small>
            </span>
          </li>
          <li>
            <span className="grow">
              <b>Runtime cache</b>
              <small id="runtime-cache-status">
                {launcher?.runtimeReady ? directoryLocation(launcher.runtimeCachePath, launcher.runtimeCacheStatus) : chooseRuntime}
              </small>
            </span>
          </li>
        </ul>
      </aside>
    ),
  };
}
