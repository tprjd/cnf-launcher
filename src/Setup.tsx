// SPDX-License-Identifier: GPL-3.0-or-later
import { useRef, useState, type ReactNode } from 'react';
import { browseFolder, discoverFolders, selectFolder, type FolderKind } from './bridge';
import type { FeatureProps } from './types';

const directoryLabels = {
  present: 'Folder found.',
  missing: 'The launcher creates this folder at first start.',
  unavailable: 'Cannot inspect this folder.',
};
const chooseRuntime = 'Choose the runtime folder.';

export function useFolders({ launcher, busy, runAction, setLauncher, showStatus }: FeatureProps, download: ReactNode) {
  const [candidates, setCandidates] = useState<{ kind: FolderKind; paths: string[] }>({ kind: 'game', paths: [] });
  const gameFind = useRef<HTMLButtonElement>(null);
  const runtimeFind = useRef<HTMLButtonElement>(null);
  const blocked = busy || !launcher || launcher.gameSession !== 'idle' || launcher.runtimeOperation !== 'idle';
  function browse(kind: FolderKind) {
    return runAction(async () => {
      setLauncher(await browseFolder(kind));
      setCandidates({ kind, paths: [] });
    });
  }
  function find(kind: FolderKind) {
    return runAction(async () => {
      setCandidates({ kind, paths: [] });
      showStatus('Searching for folders…');
      const paths = await discoverFolders(kind);
      setCandidates({ kind, paths });
      showStatus(paths.length ? 'Choose a detected folder.' : 'No folders found. Use Browse to choose a folder.');
    });
  }
  function choose(kind: FolderKind, path: string) {
    return runAction(async () => {
      setLauncher(await selectFolder(kind, path));
      setCandidates({ kind, paths: [] });
      requestAnimationFrame(() => (kind === 'game' ? gameFind : runtimeFind).current?.focus());
    });
  }
  const rows = (['game', 'runtime'] as const).map((kind) => {
    const game = kind === 'game';
    const path = game ? launcher?.gameFolder : launcher?.runtimeFolder;
    const ready = game ? launcher?.gameReady : launcher?.runtimeReady;
    const marker = game ? 'game_scarlett_master.exe' : 'bin\\larp.exe';
    const label = path
      ? ready
        ? path
        : `${path} is unavailable. Choose a folder with ${marker}.`
      : `Choose the folder with ${marker} in it.`;
    return (
      <li key={kind}>
        <span className="grow">
          <b>{game ? 'Game' : 'Runtime'} folder</b>
          <small data-folder-label={kind}>{label}</small>
        </span>
        <button
          className="btn"
          type="button"
          data-browse={kind}
          aria-label={`Browse for the ${kind} folder`}
          disabled={blocked}
          onClick={() => void browse(kind)}
        >
          Browse
        </button>
      </li>
    );
  });
  return {
    rows,
    setup: (
      <aside
        className="setupcard"
        aria-labelledby="setup-title"
      >
        <h2
          className="label"
          id="setup-title"
        >
          Setup
        </h2>
        <ul
          className="rows"
          id="checks"
        >
          {rows}
          <li>
            <span className="grow">
              <b>CNF runtime version</b>
              <small id="runtime-version">{launcher?.runtimeReady ? (launcher.runtimeVersion ?? 'Unknown version') : chooseRuntime}</small>
            </span>
          </li>
          <li>
            <span className="grow">
              <b>Player profile save data</b>
              <small id="profile-data-status">{launcher?.runtimeReady ? directoryLabels[launcher.profileDataStatus] : chooseRuntime}</small>
            </span>
          </li>
          <li>
            <span className="grow">
              <b>Runtime cache</b>
              <small id="runtime-cache-status">
                {launcher?.runtimeReady ? directoryLabels[launcher.runtimeCacheStatus] : chooseRuntime}
              </small>
            </span>
          </li>
        </ul>
        <div className="row">
          <button
            ref={gameFind}
            className="btn"
            type="button"
            id="find-game-btn"
            disabled={busy || !launcher}
            onClick={() => void find('game')}
          >
            Find my game
          </button>
          <button
            ref={runtimeFind}
            className="btn"
            type="button"
            id="find-larp-btn"
            disabled={busy || !launcher}
            onClick={() => void find('runtime')}
          >
            Find my CNF
          </button>
          {download}
        </div>
        <ul
          className="rows"
          id="folder-candidates"
          aria-label="Detected folders"
          hidden={!candidates.paths.length}
        >
          {candidates.paths.map((path) => (
            <li key={path}>
              <span className="grow folder-candidate">{path}</span>
              <button
                className="btn"
                type="button"
                aria-label={'Choose ' + path}
                disabled={blocked}
                onClick={() => void choose(candidates.kind, path)}
              >
                Choose
              </button>
            </li>
          ))}
        </ul>
      </aside>
    ),
  };
}
