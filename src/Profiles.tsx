// SPDX-License-Identifier: GPL-3.0-or-later

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { changeProfile, changeSaves, launcherState, listSaveSnapshots, pickPicture, savedPictures } from './bridge';
import type { PlayerProfile, SaveSnapshot } from './bridge';
import type { FeatureProps } from './types';
import { pageNames, type Navigation } from './navigation';

type Confirmation = {
  title: string;
  message: string;
  accept: string;
  resolve: (confirmed: boolean) => void;
};

type Crop = {
  image: HTMLImageElement;
  context: CanvasRenderingContext2D;
  resolve: (confirmed: boolean) => void;
};

function showDialog(dialog: HTMLDialogElement) {
  dialog.returnValue = '';
  dialog.showModal();
  dialog.querySelector<HTMLButtonElement>('button[value="cancel"]')?.focus();
}

function avatarPreset(avatar: string) {
  switch (avatar) {
    case 'preset:jason':
      return 'jason';
    case 'preset:lucia':
      return 'lucia';
    default:
      return undefined;
  }
}

function avatarContent(profile: PlayerProfile, picture: string | undefined) {
  if (picture) {
    return (
      <img
        src={picture}
        alt=""
      />
    );
  }
  const preset = avatarPreset(profile.avatar);
  return (preset?.[0] ?? Array.from(profile.name.trim())[0])?.toUpperCase() ?? '?';
}

function profileBadge(profile: PlayerProfile, picture: string | undefined) {
  return (
    <span
      className="pmono profile-badge"
      aria-hidden="true"
      data-preset={picture ? undefined : avatarPreset(profile.avatar)}
    >
      {avatarContent(profile, picture)}
    </span>
  );
}

function snapshotDate(stamp: string) {
  return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)} ${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}`;
}

export function useProfiles({
  launcher,
  busy,
  setLauncher,
  runAction,
  showStatus,
  navigation,
}: FeatureProps & { navigation: Navigation }): {
  switcher: ReactNode;
  background: ReactNode;
  settings: ReactNode;
  screen: ReactNode;
  dialogs: ReactNode;
} {
  const { page } = navigation;
  const switcherRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const cropRef = useRef<HTMLDialogElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const zoomRef = useRef<HTMLInputElement>(null);
  const horizontalRef = useRef<HTMLInputElement>(null);
  const verticalRef = useRef<HTMLInputElement>(null);
  const [profileName, setProfileName] = useState('');
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [crop, setCrop] = useState<Crop | null>(null);
  const mode = launcher?.mode;
  const runtimeFolder = launcher?.runtimeFolder;
  const runtimeReady = launcher?.runtimeReady;
  const session = launcher?.gameSession;
  const sessionId = launcher?.sessionId;
  const activeProfileId = launcher?.settings.activeProfile;
  const profiles = launcher?.settings.profiles ?? [];
  const activeProfile = profiles.find((profile) => profile.id === activeProfileId);
  const pictureSettings = JSON.stringify([mode, runtimeFolder, activeProfileId, launcher?.settings.background, profiles]);
  const pictureScope = useMemo(() => ({ mode, pictureSettings }), [mode, pictureSettings]);
  const [pictureResult, setPictureResult] = useState<{
    scope: typeof pictureScope;
    background: string | null;
    avatars: Map<string, string>;
  }>();
  const pictures = pictureResult?.scope === pictureScope ? pictureResult : undefined;
  const activePicture = activeProfile && pictures?.avatars.get(activeProfile.id);

  const snapshotScope = useMemo(
    () => ({ mode, runtimeFolder, runtimeReady, activeProfileId, session, sessionId }),
    [mode, runtimeFolder, runtimeReady, activeProfileId, session, sessionId],
  );
  const [snapshotResult, setSnapshotResult] = useState<{
    scope: typeof snapshotScope;
    rows: SaveSnapshot[];
    error?: string;
  }>();
  const snapshots = snapshotResult?.scope === snapshotScope ? snapshotResult : undefined;
  const snapshotRequest = useRef(0);
  const canEditPictures = !busy && mode === 'live' && launcher?.runtimeOperation === 'idle';
  const canEditProfiles = canEditPictures && session === 'idle';
  const canArchive = canEditPictures && !!runtimeReady;
  const canBackup = canEditProfiles && !!runtimeReady;
  const latest = useRef<{ snapshotScope: typeof snapshotScope; canEditProfiles: boolean; canBackup: boolean } | null>(null);

  useLayoutEffect(() => {
    latest.current = { snapshotScope, canEditProfiles, canBackup };
    return () => {
      latest.current = null;
    };
  }, [snapshotScope, canEditProfiles, canBackup]);

  useEffect(() => {
    if (launcher?.mode !== 'live' || pictureResult?.scope === pictureScope) {
      return;
    }
    let current = true;
    void savedPictures()
      .then(({ background, avatars }) => {
        if (current) {
          setPictureResult({ scope: pictureScope, background, avatars: new Map(avatars) });
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [launcher, pictureResult, pictureScope]);

  const refreshSnapshots = useCallback(() => {
    if (snapshotScope.mode !== 'live' || !snapshotScope.runtimeReady || latest.current?.snapshotScope !== snapshotScope) {
      return;
    }
    const request = ++snapshotRequest.current;
    return listSaveSnapshots().then(
      (rows) => {
        if (request === snapshotRequest.current && latest.current?.snapshotScope === snapshotScope) {
          setSnapshotResult({ scope: snapshotScope, rows });
        }
      },
      (error: unknown) => {
        if (request === snapshotRequest.current && latest.current?.snapshotScope === snapshotScope) {
          setSnapshotResult({ scope: snapshotScope, rows: [], error: String(error) });
        }
      },
    );
  }, [snapshotScope]);

  useEffect(() => {
    void refreshSnapshots();
  }, [refreshSnapshots]);

  useLayoutEffect(() => {
    if (switcherRef.current) {
      switcherRef.current.open = false;
    }
  }, [page]);

  useEffect(() => {
    const details = switcherRef.current;
    if (!details) {
      return;
    }
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !details?.contains(event.target)) {
        closeSwitcher();
      }
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closeSwitcher();
        summaryRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    details.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      details.removeEventListener('keydown', dismissOnEscape);
    };
  }, []);

  useLayoutEffect(() => {
    if (confirmation && confirmRef.current) {
      showDialog(confirmRef.current);
    }
  }, [confirmation]);

  const drawCrop = useCallback(() => {
    const zoom = zoomRef.current;
    const horizontal = horizontalRef.current;
    const vertical = verticalRef.current;
    if (!crop || !zoom || !horizontal || !vertical) {
      return;
    }
    const { image, context } = crop;
    const { width, height } = context.canvas;
    const side = Math.min(image.naturalWidth, image.naturalHeight) / zoom.valueAsNumber;
    const x = ((image.naturalWidth - side) * horizontal.valueAsNumber) / 100;
    const y = ((image.naturalHeight - side) * vertical.valueAsNumber) / 100;
    context.clearRect(0, 0, width, height);
    context.drawImage(image, x, y, side, side, 0, 0, width, height);
  }, [crop]);

  useLayoutEffect(() => {
    if (crop && cropRef.current) {
      for (const slider of [zoomRef.current, horizontalRef.current, verticalRef.current]) {
        if (slider) {
          slider.value = slider.defaultValue;
        }
      }
      drawCrop();
      showDialog(cropRef.current);
    }
  }, [crop, drawCrop]);

  function closeSwitcher() {
    if (switcherRef.current) {
      switcherRef.current.open = false;
    }
  }

  function confirm(title: string, message: string, accept: string) {
    return new Promise<boolean>((resolve) => setConfirmation({ title, message, accept, resolve }));
  }

  async function cropPicture(picture: string) {
    const image = new Image();
    image.src = picture;
    await image.decode();
    const context = previewRef.current?.getContext('2d');
    if (!context) {
      throw new Error('Cannot crop this picture.');
    }
    const confirmed = await new Promise<boolean>((resolve) => setCrop({ image, context, resolve }));
    return confirmed ? context.canvas.toDataURL('image/png') : null;
  }

  function chooseProfile(profile: PlayerProfile) {
    closeSwitcher();
    void runAction(async () => {
      setLauncher(await changeProfile({ action: 'switch', id: profile.id }));
      showStatus(`${profile.name} is active.`);
    });
  }

  function createProfile() {
    void runAction(async () => {
      setLauncher(await changeProfile({ action: 'create', name: profileName }));
      setProfileName('');
      showStatus('Player profile created.');
    });
  }

  function choosePicture(profile: PlayerProfile, value: string) {
    const id = profile.id;
    void runAction(async () => {
      if (value === 'browse') {
        const result = await pickPicture('avatar');
        if (result?.kind !== 'avatar') {
          return;
        }
        const picture = await cropPicture(result.picture);
        if (!picture) {
          return;
        }
        setLauncher(await changeProfile({ action: 'crop', id, picture }));
      } else if (value === 'default' || value === 'jason' || value === 'lucia') {
        setLauncher(await changeProfile({ action: 'preset', id, preset: value }));
      } else {
        return;
      }
      showStatus(`Picture saved for ${profile.name}.`);
    });
  }

  async function removeProfile(profile: PlayerProfile) {
    const confirmed = await confirm(
      `Remove ${profile.name}?`,
      'This removes the live saves and storage for this profile.',
      'Remove profile',
    );
    if (confirmed && latest.current?.canEditProfiles && latest.current.snapshotScope.runtimeFolder === runtimeFolder) {
      await runAction(async () => {
        setLauncher(await changeProfile({ action: 'remove', id: profile.id }));
        showStatus(`${profile.name} was removed.`);
      });
    }
  }

  function mutateSaves(change: Parameters<typeof changeSaves>[0], message: string) {
    void runAction(async () => {
      await changeSaves(change);
      await refreshSnapshots();
      showStatus(message);
    });
  }

  async function restoreSnapshot(snapshot: SaveSnapshot, kind: string, date: string) {
    const confirmed = await confirm(
      'Restore this backup?',
      `The launcher will back up the current saves and storage, then restore the ${kind.toLowerCase()} backup from ${date}.`,
      'Restore backup',
    );
    if (confirmed && latest.current?.canBackup && latest.current.snapshotScope === snapshotScope) {
      mutateSaves({ action: 'restore', id: snapshot.id }, 'Saves and storage restored.');
    }
  }

  const snapshotHelp =
    mode === 'preview'
      ? 'Save tools are unavailable in preview.'
      : mode && !runtimeReady
        ? 'Choose the runtime folder to manage saves.'
        : snapshots?.error;

  const switcher = (
    <details
      className="profile-switcher"
      id="profile-switcher"
      ref={switcherRef}
    >
      <summary
        className="avatar pmono"
        id="active-profile"
        ref={summaryRef}
        aria-label={activeProfile ? `Switch player profile. Active profile is ${activeProfile.name}` : 'Switch player profile'}
        title="Switch player profile"
        data-preset={activeProfile && !activePicture ? avatarPreset(activeProfile.avatar) : undefined}
      >
        {activeProfile ? avatarContent(activeProfile, activePicture) : 'P'}
      </summary>
      <div className="menu">
        <div id="profile-choices">
          {profiles.map((profile) => {
            const active = profile.id === activeProfileId;
            return (
              <button
                key={profile.id}
                className="btn"
                type="button"
                data-profile-action={active ? undefined : ''}
                aria-current={active ? 'true' : undefined}
                disabled={active || !canEditProfiles}
                onClick={() => chooseProfile(profile)}
              >
                {profileBadge(profile, pictures?.avatars.get(profile.id))}
                {profile.name}
              </button>
            );
          })}
        </div>
        <a
          className="btn quiet"
          href="#profiles"
          onClick={(event) => {
            if (navigation.go('profiles', event)) {
              closeSwitcher();
            }
          }}
        >
          Manage profiles
        </a>
      </div>
    </details>
  );

  const background = (
    <img
      className="play-background"
      id="play-background"
      alt=""
      src={pictures?.background ?? undefined}
      hidden={!pictures?.background}
    />
  );

  const settings = (
    <section
      id="settings-launcher"
      aria-labelledby="settings-launcher-title"
    >
      <h2
        className="label"
        id="settings-launcher-title"
      >
        Launcher
      </h2>
      <ul className="rows">
        <li>
          <span className="grow">Background picture</span>
          <button
            className="btn quiet"
            type="button"
            id="background-clear"
            data-picture-action=""
            disabled={!canEditPictures}
            hidden={!launcher?.settings.background}
            onClick={() =>
              void runAction(async () => {
                setLauncher(await changeProfile({ action: 'clearBackground' }));
                showStatus('Default Play background restored.');
              })
            }
          >
            Use default
          </button>
          <button
            className="btn"
            type="button"
            id="background-browse"
            data-picture-action=""
            disabled={!canEditPictures}
            onClick={() =>
              void runAction(async () => {
                if (await pickPicture('background')) {
                  setLauncher(await launcherState());
                  showStatus('Play background updated.');
                }
              })
            }
          >
            Browse
          </button>
        </li>
      </ul>
    </section>
  );

  const screen = (
    <>
      <header className="page-head">
        <h1>Profiles</h1>
        <p>Each profile has its own saves. Your original saves stay in “Player 1”.</p>
        <div className="row">
          <a
            className="btn quiet"
            href={'#' + (navigation.opener ?? 'settings')}
            onClick={(event) => navigation.back('settings', event)}
          >
            Back to {pageNames[navigation.opener ?? 'settings']}
          </a>
        </div>
      </header>
      <div className="groups">
        <section
          id="profiles-list"
          aria-labelledby="profiles-list-title"
        >
          <h2
            className="label"
            id="profiles-list-title"
          >
            Player profiles
          </h2>
          <ul
            className="rows"
            id="profile-rows"
          >
            {profiles.length === 0 && (
              <li>
                <span className="grow">No profiles yet.</span>
              </li>
            )}
            {profiles.map((profile) => {
              const active = profile.id === activeProfileId;
              const custom = profile.avatar !== '' && !profile.avatar.startsWith('preset:');
              return (
                <li key={profile.id}>
                  {profileBadge(profile, pictures?.avatars.get(profile.id))}
                  <span className="grow profile-label">
                    {profile.name}
                    {active && <small>Active</small>}
                  </span>
                  {!active && (
                    <button
                      className="btn"
                      type="button"
                      data-profile-action=""
                      disabled={!canEditProfiles}
                      aria-label={`Switch to ${profile.name}`}
                      onClick={() => chooseProfile(profile)}
                    >
                      Switch
                    </button>
                  )}
                  <select
                    className="btn"
                    data-profile-action=""
                    disabled={!canEditProfiles}
                    aria-label={`Picture for ${profile.name}`}
                    value={custom ? 'custom' : (avatarPreset(profile.avatar) ?? 'default')}
                    onChange={(event) => choosePicture(profile, event.currentTarget.value)}
                  >
                    <option value="default">Default picture</option>
                    <option value="jason">Jason preset</option>
                    <option value="lucia">Lucia preset</option>
                    <option value="browse">Crop a picture…</option>
                    {custom && <option value="custom">Custom picture</option>}
                  </select>
                  {profile.id !== 'default' && (
                    <button
                      className="btn"
                      type="button"
                      data-profile-action=""
                      disabled={!canEditProfiles}
                      aria-label={`Remove ${profile.name}`}
                      onClick={() => void removeProfile(profile)}
                    >
                      Remove…
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="profile-new">
            <label
              htmlFor="profile-name"
              className="visually-hidden"
            >
              New profile name
            </label>
            <input
              type="text"
              id="profile-name"
              aria-label="New profile name"
              placeholder="New profile name"
              maxLength={80}
              data-profile-action=""
              disabled={!canEditProfiles}
              value={profileName}
              onChange={(event) => setProfileName(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && canEditProfiles) {
                  createProfile();
                }
              }}
            />
            <button
              className="btn"
              type="button"
              id="profile-create"
              data-profile-action=""
              disabled={!canEditProfiles}
              onClick={createProfile}
            >
              Create profile
            </button>
          </div>
        </section>
        <section
          id="profiles-saves"
          aria-labelledby="profiles-saves-title"
        >
          <h2
            className="label"
            id="profiles-saves-title"
          >
            Saves
          </h2>
          <p
            id="snapshot-help"
            className="sample"
            hidden={!snapshotHelp}
          >
            {snapshotHelp}
          </p>
          <ul
            className="rows"
            id="snapshot-rows"
          >
            {!snapshots?.rows.length && <li>No save snapshots yet.</li>}
            {snapshots?.rows.map((snapshot) => {
              const kind = { auto: 'Automatic', manual: 'Manual', 'pre-restore': 'Before restore' }[snapshot.kind];
              const date = snapshotDate(snapshot.stamp);
              return (
                <li key={snapshot.id}>
                  <span className="grow">
                    {kind}
                    {snapshot.archived ? ' · Archived' : ''}
                    <small>{date}</small>
                  </span>
                  <button
                    className="btn"
                    type="button"
                    data-save-action=""
                    data-archive=""
                    disabled={!canArchive}
                    onClick={() =>
                      mutateSaves(
                        { action: 'archive', id: snapshot.id, archived: !snapshot.archived },
                        snapshot.archived ? 'Backup unarchived.' : 'Backup archived.',
                      )
                    }
                  >
                    {snapshot.archived ? 'Unarchive' : 'Archive'}
                  </button>
                  <button
                    className="btn"
                    type="button"
                    data-save-action=""
                    disabled={!canBackup}
                    onClick={() => void restoreSnapshot(snapshot, kind, date)}
                  >
                    Restore…
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="profile-new">
            <button
              className="btn"
              type="button"
              id="backup-btn"
              data-save-action=""
              disabled={!canBackup}
              onClick={() => mutateSaves({ action: 'backup' }, 'Saves and storage backed up.')}
            >
              Back up saves now
            </button>
          </div>
        </section>
      </div>
    </>
  );

  const dialogs = (
    <>
      <dialog
        id="profile-confirm"
        ref={confirmRef}
        aria-labelledby="profile-confirm-title"
        aria-describedby="profile-confirm-text"
        onClose={(event) => {
          const confirmed = event.currentTarget.returnValue === 'confirm';
          setConfirmation(null);
          confirmation?.resolve(confirmed);
        }}
      >
        <form method="dialog">
          <h2 id="profile-confirm-title">{confirmation?.title}</h2>
          <p id="profile-confirm-text">{confirmation?.message}</p>
          <div className="row">
            <button
              className="btn"
              type="submit"
              value="cancel"
            >
              Cancel
            </button>
            <button
              className="btn light"
              type="submit"
              value="confirm"
              id="profile-confirm-accept"
            >
              {confirmation?.accept ?? 'Confirm'}
            </button>
          </div>
        </form>
      </dialog>
      <dialog
        id="picture-crop"
        ref={cropRef}
        aria-labelledby="picture-crop-title"
        onClose={(event) => {
          const confirmed = event.currentTarget.returnValue === 'confirm';
          setCrop(null);
          crop?.resolve(confirmed);
        }}
      >
        <form method="dialog">
          <h2 id="picture-crop-title">Crop profile picture</h2>
          <canvas
            id="crop-preview"
            ref={previewRef}
            width={256}
            height={256}
            aria-label="Cropped picture preview"
          />
          <label>
            Zoom
            <input
              id="crop-zoom"
              aria-label="Zoom"
              ref={zoomRef}
              type="range"
              min="1"
              max="4"
              step="0.05"
              defaultValue="1"
              onInput={drawCrop}
            />
          </label>
          <label>
            Horizontal position
            <input
              id="crop-x"
              aria-label="Horizontal position"
              ref={horizontalRef}
              type="range"
              min="0"
              max="100"
              defaultValue="50"
              onInput={drawCrop}
            />
          </label>
          <label>
            Vertical position
            <input
              id="crop-y"
              aria-label="Vertical position"
              ref={verticalRef}
              type="range"
              min="0"
              max="100"
              defaultValue="50"
              onInput={drawCrop}
            />
          </label>
          <div className="row">
            <button
              className="btn"
              type="submit"
              value="cancel"
            >
              Cancel
            </button>
            <button
              className="btn light"
              type="submit"
              value="confirm"
            >
              Save picture
            </button>
          </div>
        </form>
      </dialog>
    </>
  );

  return { switcher, background, settings, screen, dialogs };
}
