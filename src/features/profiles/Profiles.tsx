// SPDX-License-Identifier: GPL-3.0-or-later

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { changeProfile, changeSaves, launcherState, listSaveSnapshots, pickPicture, savedPictures } from '../../platform/tauri/bridge';
import type { AvatarPreset, PlayerProfile, SaveSnapshot } from '../../platform/tauri/bridge';
import type { FeatureProps } from '../../app/types';
import type { Navigation } from '../../app/navigation/navigation';
import { PageBackLink } from '../../app/navigation/PageBackLink';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PictureCropDialog, type PictureCropHandle } from './PictureCropDialog';
import './profile-pictures.css';

const playBackgrounds = import.meta.glob<string>('/target/browser-preview/play-background.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});
const defaultPlayBackground = Object.values(playBackgrounds)[0];

const picturePresets = {
  default: 'Default',
  jason: 'Jason',
  lucia: 'Lucia',
} satisfies Record<AvatarPreset, string>;

type Confirmation = {
  title: string;
  message: string;
  accept: string;
  destructive: boolean;
  resolve: (confirmed: boolean) => void;
};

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

interface SwitcherProps {
  quick?: boolean;
  navigation: Navigation;
  profiles: PlayerProfile[];
  activeProfile: PlayerProfile | undefined;
  avatars: Map<string, string> | undefined;
  canEditProfiles: boolean;
  choose: (profile: PlayerProfile) => void;
}

function ProfileSwitcher({ quick = false, navigation, profiles, activeProfile, avatars, canEditProfiles, choose }: SwitcherProps) {
  const switcher = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const picture = activeProfile && avatars?.get(activeProfile.id);
  const name = activeProfile?.name;

  function close() {
    if (switcher.current) {
      switcher.current.open = false;
    }
  }

  useLayoutEffect(close, [navigation.page]);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !switcher.current?.contains(event.target)) {
        close();
      }
    }
    const details = switcher.current;
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && details?.open) {
        close();
        summary.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    details?.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      details?.removeEventListener('keydown', dismissOnEscape);
    };
  }, []);

  return (
    <details
      className="profile-switcher"
      id={quick ? undefined : 'profile-switcher'}
      ref={switcher}
      onBlur={(event) => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
          close();
        }
      }}
    >
      <summary
        className={quick ? 'btn quick-profile-trigger' : 'avatar pmono'}
        id={quick ? undefined : 'active-profile'}
        ref={summary}
        aria-label={
          quick
            ? `Player profile, ${name ?? 'Choose profile'}`
            : name
              ? `Switch player profile. Active profile is ${name}`
              : 'Switch player profile'
        }
        title={quick ? name : 'Switch player profile'}
        data-preset={!quick && activeProfile && !picture ? avatarPreset(activeProfile.avatar) : undefined}
      >
        {quick ? <span>{name ?? 'Choose profile'}</span> : activeProfile ? avatarContent(activeProfile, picture) : 'P'}
      </summary>
      <div className="menu">
        <div
          className="profile-choices"
          id={quick ? undefined : 'profile-choices'}
        >
          {profiles.map((profile) => {
            const active = profile.id === activeProfile?.id;
            return (
              <button
                key={profile.id}
                className="btn"
                type="button"
                data-profile-action={active ? undefined : ''}
                aria-current={active ? 'true' : undefined}
                disabled={active || !canEditProfiles}
                onClick={() => {
                  close();
                  summary.current?.focus({ preventScroll: true });
                  choose(profile);
                }}
              >
                {profileBadge(profile, avatars?.get(profile.id))}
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
              close();
            }
          }}
        >
          Manage profiles
        </a>
      </div>
    </details>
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
  showSettingsSaved,
  navigation,
}: FeatureProps & { navigation: Navigation; showSettingsSaved: (message: string) => void }): {
  switcher: ReactNode;
  playerChoice: ReactNode;
  background: ReactNode;
  backgroundRow: ReactNode;
  screen: ReactNode;
  dialogs: ReactNode;
} {
  const { page } = navigation;
  const confirmRef = useRef<HTMLDialogElement>(null);
  const cropRef = useRef<PictureCropHandle>(null);
  const pictureActionRef = useRef<HTMLButtonElement>(null);
  const [profileName, setProfileName] = useState('');
  const [pictureChoicesId, setPictureChoicesId] = useState<string>();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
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
    if (canEditProfiles) {
      const button = pictureActionRef.current;
      pictureActionRef.current = null;
      const focused = document.activeElement;
      if (page === 'profiles' && (focused === document.body || focused?.closest('dialog:not([open])'))) {
        button?.focus();
      }
    }
  }, [canEditProfiles, page]);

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
    if (confirmation && confirmRef.current) {
      confirmRef.current.showModal();
    }
  }, [confirmation]);

  function confirm(title: string, message: string, accept: string, destructive = false) {
    return new Promise<boolean>((resolve) => setConfirmation({ title, message, accept, destructive, resolve }));
  }

  function chooseProfile(profile: PlayerProfile, notify = showStatus) {
    return runAction(async () => {
      setLauncher(await changeProfile({ action: 'switch', id: profile.id }));
      notify(`${profile.name} is active.`);
    });
  }

  function createProfile() {
    void runAction(async () => {
      setLauncher(await changeProfile({ action: 'create', name: profileName }));
      setProfileName('');
      showStatus('Player profile created.');
    });
  }

  function choosePicture(profile: PlayerProfile, value: AvatarPreset | 'crop', button: HTMLButtonElement) {
    const id = profile.id;
    void runAction(async () => {
      pictureActionRef.current = button;
      if (value === 'crop') {
        const result = await pickPicture('avatar');
        if (result?.kind !== 'avatar') {
          return;
        }
        const picture = await cropRef.current?.crop(result.picture);
        if (!picture) {
          return;
        }
        setLauncher(await changeProfile({ action: 'crop', id, picture }));
      } else {
        setLauncher(await changeProfile({ action: 'preset', id, preset: value }));
      }
      showStatus(`Picture saved for ${profile.name}.`);
    });
  }

  async function removeProfile(profile: PlayerProfile) {
    const confirmed = await confirm(
      `Remove ${profile.name}?`,
      'This removes the live saves and storage for this profile.',
      'Remove profile',
      true,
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

  const switcherProps = {
    navigation,
    profiles,
    activeProfile,
    avatars: pictures?.avatars,
    canEditProfiles,
  };
  const switcher = (
    <ProfileSwitcher
      {...switcherProps}
      choose={chooseProfile}
    />
  );
  const playerChoice = (
    <li>
      <span className="grow">Player profile</span>
      <ProfileSwitcher
        {...switcherProps}
        quick
        choose={(profile) => chooseProfile(profile, showSettingsSaved)}
      />
    </li>
  );

  const backgroundUrl = pictures?.background ?? defaultPlayBackground;
  const background = (
    <img
      className="play-background"
      id="play-background"
      alt=""
      src={backgroundUrl}
      hidden={!backgroundUrl}
    />
  );

  const backgroundRow = (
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
            showSettingsSaved('Default Play background restored.');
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
              showSettingsSaved('Play background updated.');
            }
          })
        }
      >
        Browse
      </button>
    </li>
  );

  const screen = (
    <>
      <header className="page-head">
        <PageBackLink
          navigation={navigation}
          fallback="settings"
        />
        <h1>Profiles</h1>
        <p>Each profile has its own saves. Your original saves stay in “Player 1”.</p>
      </header>
      <div className="profile-columns">
        <section
          id="profiles-list"
          aria-labelledby="profiles-list-title"
        >
          <h2
            className="section-heading"
            id="profiles-list-title"
          >
            Player profiles
          </h2>
          <ul
            className="profile-list"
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
              const selectedPreset = custom ? undefined : (avatarPreset(profile.avatar) ?? 'default');
              const currentPicture = selectedPreset ? `${picturePresets[selectedPreset]} picture` : 'Custom picture';
              const expanded = pictureChoicesId === profile.id;
              const choicesId = `profile-picture-${encodeURIComponent(profile.id)}`;
              const triggerId = `${choicesId}-trigger`;
              function dismissPictureChoices(event: ReactKeyboardEvent) {
                if (expanded && event.key === 'Escape') {
                  event.preventDefault();
                  setPictureChoicesId(undefined);
                  document.getElementById(triggerId)?.focus();
                }
              }
              return (
                <li
                  key={profile.id}
                  className="player-row"
                  data-active={active}
                >
                  <button
                    className="picture-trigger"
                    id={triggerId}
                    type="button"
                    data-profile-action=""
                    disabled={!canEditProfiles}
                    aria-label={`Change picture for ${profile.name}`}
                    title={`Change picture for ${profile.name}`}
                    aria-expanded={expanded}
                    aria-controls={choicesId}
                    onClick={() => setPictureChoicesId(expanded ? undefined : profile.id)}
                    onKeyDown={dismissPictureChoices}
                  >
                    {profileBadge(profile, pictures?.avatars.get(profile.id))}
                    <svg
                      className="picture-edit"
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m15.5 5.5 3 3m-14 11 4-.8 11-11a2.1 2.1 0 0 0-3-3l-11 11z" />
                    </svg>
                  </button>
                  <div
                    className="profile-picture-choices"
                    id={choicesId}
                    role="group"
                    aria-label={`Picture choices for ${profile.name}`}
                    hidden={!expanded}
                  >
                    {(['default', 'jason', 'lucia'] as const).map((preset) => (
                      <button
                        key={preset}
                        className="btn profile-picture-option"
                        type="button"
                        data-profile-action=""
                        disabled={!canEditProfiles}
                        aria-pressed={preset === selectedPreset}
                        onClick={(event) => {
                          if (preset !== selectedPreset) {
                            choosePicture(profile, preset, event.currentTarget);
                          }
                        }}
                        onKeyDown={dismissPictureChoices}
                      >
                        {profileBadge({ ...profile, avatar: preset === 'default' ? '' : `preset:${preset}` }, undefined)}
                        <span>
                          {picturePresets[preset]}
                          <span
                            className="profile-picture-current"
                            aria-hidden="true"
                          >
                            Current
                          </span>
                        </span>
                      </button>
                    ))}
                    <button
                      className="btn quiet"
                      type="button"
                      data-profile-action=""
                      disabled={!canEditProfiles}
                      onClick={(event) => choosePicture(profile, 'crop', event.currentTarget)}
                      onKeyDown={dismissPictureChoices}
                    >
                      Crop a picture…
                    </button>
                  </div>
                  <div className="profile-label">
                    <strong>{profile.name}</strong>
                    <small>{active ? `Active · ${currentPicture}` : currentPicture}</small>
                  </div>
                  <div className="player-actions">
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
                    {profile.id !== 'default' && (
                      <button
                        className="btn remove-player"
                        type="button"
                        data-profile-action=""
                        disabled={!canEditProfiles}
                        aria-label={`Remove ${profile.name}`}
                        title={`Remove ${profile.name}`}
                        onClick={() => void removeProfile(profile)}
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.65"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 3v7m4-7v7" />
                        </svg>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="player-create">
            <label
              id="profile-name-label"
              htmlFor="profile-name"
            >
              New profile name
            </label>
            <input
              type="text"
              id="profile-name"
              aria-labelledby="profile-name-label"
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
              className="btn sunset"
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
            className="section-heading"
            id="profiles-saves-title"
          >
            Save backups
          </h2>
          {activeProfile && (
            <p className="backup-owner">
              For <strong>{activeProfile.name}</strong>
            </p>
          )}
          <p
            id="snapshot-help"
            className="sample"
            hidden={!snapshotHelp}
          >
            {snapshotHelp}
          </p>
          <ul
            className="backup-list"
            id="snapshot-rows"
          >
            {!snapshots?.rows.length && <li>No save snapshots yet.</li>}
            {snapshots?.rows.map((snapshot) => {
              const kind = { auto: 'Automatic', manual: 'Manual', 'pre-restore': 'Before restore' }[snapshot.kind];
              const date = snapshotDate(snapshot.stamp);
              return (
                <li key={snapshot.id}>
                  <div className="backup-label">
                    <strong>{kind}</strong>
                    {snapshot.archived && <span className="archive-state">Archived</span>}
                    <small>{date}</small>
                  </div>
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
          <div className="backup-footer">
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
      <ConfirmDialog
        ref={confirmRef}
        id="profile-confirm"
        title={confirmation?.title ?? ''}
        message={confirmation?.message ?? ''}
        confirmLabel={confirmation?.accept ?? 'Confirm'}
        destructive={confirmation?.destructive}
        onResult={(confirmed) => {
          setConfirmation(null);
          confirmation?.resolve(confirmed);
        }}
      />
      <PictureCropDialog ref={cropRef} />
    </>
  );

  return { switcher, playerChoice, background, backgroundRow, screen, dialogs };
}
