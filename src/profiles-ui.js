// SPDX-License-Identifier: GPL-3.0-or-later

import { changeProfile, changeSaves, launcherState, listSaveSnapshots, pickPicture, savedPictures } from './bridge.js';

/**
 * @typedef {import('./bridge.js').LauncherState} LauncherState
 * @typedef {import('./bridge.js').PlayerProfile} PlayerProfile
 * @typedef {import('./bridge.js').SaveSnapshot} SaveSnapshot
 * @typedef {import('./bridge.js').AvatarPreset} AvatarPreset
 */

/**
 * @param {{
 *   element: (id: string) => HTMLElement,
 *   getState: () => LauncherState | undefined,
 *   setState: (state: LauncherState) => void,
 *   runAction: (action: () => Promise<void>) => Promise<void>,
 *   showStatus: (message: string) => void,
 * }} options
 */
export function setupProfiles({ element, getState, setState, runAction, showStatus }) {
  /**
   * @template {HTMLElement} T
   * @param {string} id
   * @param {new () => T} kind
   * @returns {T}
   */
  function control(id, kind) {
    const node = element(id);
    if (!(node instanceof kind)) {
      throw new Error(`Cannot open the profile control ${id}.`);
    }
    return node;
  }

  const switcher = element('profile-switcher');
  const confirmDialog = control('profile-confirm', HTMLDialogElement);
  const cropDialog = control('picture-crop', HTMLDialogElement);
  const cropPreview = control('crop-preview', HTMLCanvasElement);
  const profileName = control('profile-name', HTMLInputElement);
  const background = control('play-background', HTMLImageElement);
  /** @type {Map<string, string>} */
  let avatars = new Map();
  let pictureKey = '';
  let snapshotKey = '';
  let snapshotRequest = 0;
  let busy = false;

  /** @param {boolean} value */
  function refreshControls(value) {
    busy = value;
    const state = getState();
    const writable = !busy && state?.mode === 'live';
    const idle = state?.gameSession === 'idle';
    for (const control of document.querySelectorAll('[data-profile-action], [data-picture-action], [data-save-action]')) {
      const needsRuntime = control.hasAttribute('data-save-action');
      const needsIdle = !control.hasAttribute('data-picture-action') && !control.hasAttribute('data-archive');
      control.toggleAttribute(
        'disabled',
        !writable || state?.runtimeOperation !== 'idle' || (needsIdle && !idle) || (needsRuntime && !state?.runtimeReady),
      );
    }
  }

  /**
   * @param {string} label
   * @param {() => void} action
   * @param {'profileAction' | 'saveAction'} [group]
   */
  function button(label, action, group = 'profileAction') {
    const node = document.createElement('button');
    node.className = 'btn';
    node.type = 'button';
    node.textContent = label;
    node.dataset[group] = '';
    node.addEventListener('click', action);
    return node;
  }

  /** @param {HTMLDialogElement} dialog */
  function ask(dialog) {
    return new Promise((resolve) => {
      dialog.returnValue = '';
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
      dialog.showModal();
    });
  }

  /**
   * @param {string} title
   * @param {string} message
   * @param {string} accept
   */
  function confirm(title, message, accept) {
    element('profile-confirm-title').textContent = title;
    element('profile-confirm-text').textContent = message;
    element('profile-confirm-accept').textContent = accept;
    return ask(confirmDialog);
  }

  /** @param {string} picture */
  async function cropPicture(picture) {
    const image = new Image();
    image.src = picture;
    await image.decode();
    const canvas = cropPreview;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Cannot crop this picture.');
    }
    const sliders = ['crop-zoom', 'crop-x', 'crop-y'].map((id) => {
      const slider = control(id, HTMLInputElement);
      slider.value = slider.defaultValue;
      return slider;
    });
    const [zoom, horizontal, vertical] = sliders;
    function draw() {
      if (!context) {
        return;
      }
      const side = Math.min(image.naturalWidth, image.naturalHeight) / Number(zoom.value);
      const x = ((image.naturalWidth - side) * Number(horizontal.value)) / 100;
      const y = ((image.naturalHeight - side) * Number(vertical.value)) / 100;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, x, y, side, side, 0, 0, canvas.width, canvas.height);
    }
    draw();
    for (const slider of sliders) {
      slider.addEventListener('input', draw);
    }
    const confirmed = await ask(cropDialog);
    for (const slider of sliders) {
      slider.removeEventListener('input', draw);
    }
    return confirmed ? canvas.toDataURL('image/png') : null;
  }

  /**
   * @param {HTMLElement} node
   * @param {PlayerProfile} profile
   */
  function drawAvatar(node, profile) {
    node.removeAttribute('data-preset');
    const avatar = avatars.get(profile.id);
    if (avatar) {
      const img = document.createElement('img');
      img.src = avatar;
      img.alt = '';
      node.replaceChildren(img);
      return;
    }
    if (profile.avatar === 'preset:jason' || profile.avatar === 'preset:lucia') {
      node.dataset.preset = profile.avatar.slice(7);
      node.textContent = profile.avatar[7].toUpperCase();
    } else {
      node.textContent = Array.from(profile.name.trim())[0]?.toUpperCase() ?? '?';
    }
  }

  /** @param {PlayerProfile} profile */
  function profileBadge(profile) {
    const badge = document.createElement('span');
    badge.className = 'pmono profile-badge';
    badge.setAttribute('aria-hidden', 'true');
    drawAvatar(badge, profile);
    return badge;
  }

  /** @param {PlayerProfile} profile */
  function chooseProfile(profile) {
    switcher.removeAttribute('open');
    return runAction(async () => {
      setState(await changeProfile({ action: 'switch', id: profile.id }));
      showStatus(`${profile.name} is active.`);
    });
  }

  /** @param {LauncherState} state */
  function renderProfiles(state) {
    const list = element('profile-rows');
    const choices = element('profile-choices');
    list.replaceChildren();
    choices.replaceChildren();
    for (const profile of state.settings.profiles) {
      const active = profile.id === state.settings.activeProfile;
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'grow profile-label';
      name.textContent = profile.name;
      row.append(profileBadge(profile), name);
      const choice = button(profile.name, () => void chooseProfile(profile));
      choice.prepend(profileBadge(profile));
      if (active) {
        const indicator = document.createElement('small');
        indicator.textContent = 'Active';
        name.append(indicator);
        drawAvatar(element('active-profile'), profile);
        element('active-profile').setAttribute('aria-label', `Switch player profile. Active profile is ${profile.name}`);
        choice.setAttribute('aria-current', 'true');
        choice.removeAttribute('data-profile-action');
        choice.disabled = true;
      } else {
        const select = button('Switch', () => void chooseProfile(profile));
        select.setAttribute('aria-label', `Switch to ${profile.name}`);
        row.append(select);
      }
      choices.append(choice);

      const selectPicture = document.createElement('select');
      selectPicture.className = 'btn';
      selectPicture.dataset.profileAction = '';
      selectPicture.setAttribute('aria-label', `Picture for ${profile.name}`);
      selectPicture.append(
        new Option('Default picture', 'default'),
        new Option('Jason preset', 'jason'),
        new Option('Lucia preset', 'lucia'),
        new Option('Crop a picture…', 'browse'),
      );
      if (profile.avatar && !profile.avatar.startsWith('preset:')) {
        selectPicture.append(new Option('Custom picture', 'custom'));
        selectPicture.value = 'custom';
      } else {
        selectPicture.value = ['preset:jason', 'preset:lucia'].includes(profile.avatar) ? profile.avatar.slice(7) : 'default';
      }
      selectPicture.addEventListener('change', () => {
        const value = selectPicture.value;
        if (value === 'custom') {
          return;
        }
        void runAction(async () => {
          const id = profile.id;
          if (value === 'browse') {
            const result = await pickPicture('avatar');
            if (result?.kind !== 'avatar') {
              return;
            }
            const picture = await cropPicture(result.picture);
            if (!picture) {
              return;
            }
            setState(await changeProfile({ action: 'crop', id, picture }));
          } else {
            setState(await changeProfile({ action: 'preset', id, preset: /** @type {AvatarPreset} */ (value) }));
          }
          showStatus(`Picture saved for ${profile.name}.`);
        });
      });
      row.append(selectPicture);

      if (profile.id !== 'default') {
        const remove = button('Remove…', async () => {
          if (await confirm(`Remove ${profile.name}?`, 'This removes the live saves and storage for this profile.', 'Remove profile')) {
            await runAction(async () => {
              setState(await changeProfile({ action: 'remove', id: profile.id }));
              showStatus(`${profile.name} was removed.`);
            });
          }
        });
        remove.setAttribute('aria-label', `Remove ${profile.name}`);
        row.append(remove);
      }
      list.append(row);
    }
  }

  /** @param {SaveSnapshot[]} snapshots */
  function renderSnapshots(snapshots) {
    const list = element('snapshot-rows');
    list.replaceChildren();
    for (const snapshot of snapshots) {
      const row = document.createElement('li');
      const label = document.createElement('span');
      const stamp = snapshot.stamp;
      const kind = { auto: 'Automatic', manual: 'Manual', 'pre-restore': 'Before restore' }[snapshot.kind];
      label.className = 'grow';
      label.textContent = `${kind}${snapshot.archived ? ' · Archived' : ''}`;
      const date = document.createElement('small');
      date.textContent = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)} ${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}`;
      label.append(date);
      const archive = button(
        snapshot.archived ? 'Unarchive' : 'Archive',
        () => {
          void runAction(async () => {
            await changeSaves({ action: 'archive', id: snapshot.id, archived: !snapshot.archived });
            await refreshSnapshots();
            showStatus(snapshot.archived ? 'Backup unarchived.' : 'Backup archived.');
          });
        },
        'saveAction',
      );
      archive.dataset.archive = '';
      const restore = button(
        'Restore…',
        async () => {
          if (
            await confirm(
              'Restore this backup?',
              `The launcher will back up the current saves and storage, then restore the ${kind.toLowerCase()} backup from ${date.textContent}.`,
              'Restore backup',
            )
          ) {
            await runAction(async () => {
              await changeSaves({ action: 'restore', id: snapshot.id });
              await refreshSnapshots();
              showStatus('Saves and storage restored.');
            });
          }
        },
        'saveAction',
      );
      row.append(label, archive, restore);
      list.append(row);
    }
    if (!snapshots.length) {
      const row = document.createElement('li');
      row.textContent = 'No save snapshots yet.';
      list.append(row);
    }
    refreshControls(busy);
  }

  async function refreshSnapshots() {
    const request = ++snapshotRequest;
    const state = getState();
    const hint = element('snapshot-help');
    hint.hidden = true;
    if (state?.mode !== 'live' || !state.runtimeReady) {
      renderSnapshots([]);
      hint.textContent =
        state?.mode === 'preview' ? 'Save tools are unavailable in preview.' : 'Choose the runtime folder to manage saves.';
      hint.hidden = false;
      return;
    }
    try {
      const snapshots = await listSaveSnapshots();
      if (request === snapshotRequest) {
        renderSnapshots(snapshots);
      }
    } catch (error) {
      if (request === snapshotRequest) {
        renderSnapshots([]);
        hint.textContent = String(error);
        hint.hidden = false;
      }
    }
  }

  /** @param {LauncherState} state */
  function render(state) {
    renderProfiles(state);
    element('background-clear').hidden = !state.settings.background;
    const nextSnapshotKey = JSON.stringify([
      state.mode,
      state.runtimeFolder,
      state.runtimeReady,
      state.settings.activeProfile,
      state.gameSession,
      state.sessionId,
    ]);
    if (nextSnapshotKey !== snapshotKey) {
      snapshotKey = nextSnapshotKey;
      renderSnapshots([]);
      void refreshSnapshots();
    }

    const nextPictureKey = JSON.stringify([state.mode, state.settings.background, state.settings.profiles]);
    if (nextPictureKey !== pictureKey && state.mode === 'live') {
      pictureKey = nextPictureKey;
      void savedPictures()
        .then((pictures) => {
          if (pictureKey !== nextPictureKey) {
            return;
          }
          avatars = new Map(pictures.avatars);
          background.hidden = !pictures.background;
          if (pictures.background) {
            background.src = pictures.background;
          } else {
            background.removeAttribute('src');
          }
          renderProfiles(state);
          refreshControls(busy);
        })
        .catch(() => {
          if (pictureKey === nextPictureKey) {
            pictureKey = '';
          }
        });
    }
    refreshControls(busy);
  }

  function createProfile() {
    void runAction(async () => {
      setState(await changeProfile({ action: 'create', name: profileName.value }));
      profileName.value = '';
      showStatus('Player profile created.');
    });
  }

  element('profile-create').addEventListener('click', createProfile);
  profileName.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !profileName.disabled) {
      createProfile();
    }
  });
  element('backup-btn').addEventListener('click', () =>
    runAction(async () => {
      await changeSaves({ action: 'backup' });
      await refreshSnapshots();
      showStatus('Saves and storage backed up.');
    }),
  );
  element('background-browse').addEventListener('click', () =>
    runAction(async () => {
      if (await pickPicture('background')) {
        setState(await launcherState());
        showStatus('Play background updated.');
      }
    }),
  );
  element('background-clear').addEventListener('click', () =>
    runAction(async () => {
      setState(await changeProfile({ action: 'clearBackground' }));
      showStatus('Default Play background restored.');
    }),
  );
  document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Node && !switcher.contains(event.target)) {
      switcher.removeAttribute('open');
    }
  });
  switcher.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      switcher.removeAttribute('open');
      element('active-profile').focus();
    }
  });
  return { render, refreshControls, close: () => switcher.removeAttribute('open') };
}
