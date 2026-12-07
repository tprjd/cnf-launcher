// SPDX-License-Identifier: GPL-3.0-or-later
import type { Channel } from '@tauri-apps/api/core';
import type {
  changeProfile,
  changeSaves,
  EditableSettings,
  FolderKind,
  GraphicsChoice,
  HardwareState,
  LauncherState,
  SaveSnapshot,
  SavedPictures,
  SessionView,
} from '../src/platform/tauri/bridge';
import type { DownloadProgress, InstallProgress, PackageKind, PackageState } from '../src/platform/tauri/runtime-bridge';
import { createPreviewStore } from './storage';

type Graphics = Pick<EditableSettings, 'profile' | 'frameRate' | 'streamBudget'>;
type Demo = {
  folders: Record<FolderKind, string | null>;
  settings: LauncherState['settings'];
  version: string;
  previousGraphics: Graphics | null;
  snapshots: Record<string, SaveSnapshot[]>;
  avatars: Record<string, string>;
  profileMb: number;
};

const folders = { game: 'C:\\CNF Browser Demo\\Game', runtime: 'C:\\CNF Browser Demo\\Larp' };
const releaseTag = 'v1.2.3';
const previewBackgrounds = import.meta.glob<string>('../target/browser-preview/play-background.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});
const graphics = {
  recommended: { profile: 's', frameRate: 60, streamBudget: '2500' },
  lightest: { profile: 's', frameRate: 30, streamBudget: '1500' },
  bestPicture: { profile: 'x', frameRate: 60, streamBudget: 'default' },
  optimize: { profile: 'x', frameRate: 60, streamBudget: '4500' },
  defaults: { profile: 's', frameRate: 60, streamBudget: 'default', kbEnabled: false, mouseCamera: 'direct', skipIntro: true },
} satisfies Record<Exclude<GraphicsChoice, 'previous'>, Graphics & Partial<EditableSettings>>;

let sessionId: number | null = null;
let nextSession = 0;
let log = '';
let watcher: Channel<SessionView> | undefined;
let displayedProfile: string | undefined;
let operation: LauncherState['runtimeOperation'] = 'idle';
let packageState: PackageState | undefined;

const preview = createPreviewStore<Demo>(
  {
    folders: { ...folders },
    settings: {
      ...graphics.defaults,
      autoBackup: true,
      activeProfile: 'default',
      profiles: [
        { id: 'default', name: 'Player 1', avatar: 'preset:jason' },
        { id: 'guest', name: 'Guest', avatar: 'preset:lucia' },
      ],
      background: '',
    },
    version: 'v1.2.2',
    previousGraphics: null,
    snapshots: { default: [{ id: 'manual-20261206-180000', kind: 'manual', stamp: '20261206-180000', archived: false }] },
    avatars: {},
    profileMb: 1024,
  },
  (demo) => {
    // Early previews reused timestamp IDs after reload. Keep each saved row addressable.
    for (const rows of Object.values(demo.snapshots)) {
      const seen = new Set<string>();
      for (const [index, row] of rows.entries()) {
        if (seen.has(row.id)) {
          row.id += '#' + index;
        }
        seen.add(row.id);
      }
    }
    return demo;
  },
);

export const resetDemo = preview.reset;

function session(demo: Demo): SessionView {
  return {
    gameSession: sessionId === null ? 'idle' : 'launcherStarted',
    sessionId,
    error: null,
    runtimeFolder: demo.folders.runtime,
    runtimeOperation: operation,
    log,
  };
}

function publish() {
  watcher?.onmessage(session(preview.read()));
}

function launchCommand(demo: Demo) {
  const { game, runtime } = demo.folders;
  if (!game || !runtime) {
    return null;
  }
  const { profile, streamBudget, skipIntro } = demo.settings;
  const quote = (path: string) => "'" + path.replaceAll("'", "''") + "'";
  const args = ['&', quote(runtime + '\\bin\\larp.exe'), 'run', quote(game + '\\game_scarlett_master.exe'), '--execute'];
  if (profile === 's') {
    args.push('--console', 'series-s');
  } else if (profile === 'ps5-pro') {
    args.push('--preset', 'ps5-pro');
  }
  if (streamBudget !== 'default') {
    args.push('--stream-budget', streamBudget);
  }
  args.push('--');
  if (skipIntro) {
    args.push('-skipToIIS');
  }
  return args.join(' ');
}

function state(demo: Demo): LauncherState {
  const { game, runtime } = demo.folders;
  const profile = demo.settings.activeProfile;
  displayedProfile = profile;
  const data = profile === 'default' ? 'data' : `profiles\\${profile}\\data`;
  return {
    mode: 'live',
    gameFolder: demo.folders.game,
    runtimeFolder: demo.folders.runtime,
    gameReady: Boolean(game),
    runtimeReady: Boolean(runtime),
    simulatesPs5Pro: Boolean(runtime),
    runtimeVersion: runtime ? demo.version : null,
    profileDataPath: runtime ? `${runtime}\\${data}` : null,
    profileDataStatus: runtime ? 'present' : 'unavailable',
    runtimeCachePath: runtime ? `${runtime}\\cache` : null,
    runtimeCacheStatus: runtime ? 'present' : 'unavailable',
    settings: structuredClone(demo.settings),
    gameSession: session(demo).gameSession,
    sessionId,
    sessionError: null,
    runtimeOperation: operation,
    hasPreviousGraphics: demo.previousGraphics !== null,
    launchCommand: launchCommand(demo),
  };
}

function pictures(demo: Demo): SavedPictures {
  return {
    avatars: Object.entries(demo.avatars),
    background: demo.settings.background || Object.values(previewBackgrounds)[0] || null,
  };
}

function demoPicture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createLinearGradient(0, 0, 256, 256);
    gradient.addColorStop(0, '#f5ae74');
    gradient.addColorStop(1, '#28284b');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  return canvas.toDataURL();
}

function changePlayer(demo: Demo, change: Parameters<typeof changeProfile>[0]) {
  if ('id' in change && !demo.settings.profiles.some((profile) => profile.id === change.id)) {
    throw new Error('This player profile is no longer available. Reload the preview to see the current profiles.');
  }
  if (change.action === 'create') {
    const name = change.name.trim();
    if (!name || demo.settings.profiles.some((profile) => profile.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('Choose a different profile name.');
    }
    const id = crypto.randomUUID();
    demo.settings.profiles.push({ id, name, avatar: '' });
    demo.settings.activeProfile = id;
  } else if (change.action === 'switch') {
    demo.settings.activeProfile = change.id;
  } else if (change.action === 'remove') {
    if (change.id === 'default') {
      throw new Error('Keep the default profile.');
    }
    demo.settings.profiles = demo.settings.profiles.filter((profile) => profile.id !== change.id);
    if (demo.settings.activeProfile === change.id) {
      demo.settings.activeProfile = 'default';
    }
  } else if (change.action === 'clearBackground') {
    demo.settings.background = '';
  } else {
    const profile = demo.settings.profiles.find((item) => item.id === change.id);
    if (profile) {
      if (change.action === 'crop') {
        demo.avatars[profile.id] = change.picture;
        profile.avatar = `demo-avatar-${crypto.randomUUID()}.png`;
      } else if (change.action === 'preset') {
        delete demo.avatars[profile.id];
        profile.avatar = change.preset === 'default' ? '' : 'preset:' + change.preset;
      }
    }
  }
  return state(demo);
}

function requireDisplayedProfile(demo: Demo) {
  if (displayedProfile !== demo.settings.activeProfile) {
    throw new Error('The active player profile changed in another tab. Reload the preview before continuing.');
  }
}

function snapshots(demo: Demo) {
  requireDisplayedProfile(demo);
  return (demo.snapshots[demo.settings.activeProfile] ??= []);
}

function addSnapshot(demo: Demo, kind: SaveSnapshot['kind']) {
  const rows = snapshots(demo);
  const used = new Set(rows.map((row) => row.id));
  let time = Date.now();
  let stamp: string;
  let id: string;
  do {
    stamp = new Date(time).toISOString().slice(0, 19).replaceAll(/[-:]/g, '').replace('T', '-');
    id = kind + '-' + stamp;
    time += 1000;
  } while (used.has(id));
  rows.unshift({ id, kind, stamp, archived: false });
  let automatic = 0;
  demo.snapshots[demo.settings.activeProfile] = rows.filter((item) => item.kind !== 'auto' || item.archived || ++automatic <= 20);
}

function changeSnapshot(demo: Demo, change: Parameters<typeof changeSaves>[0]) {
  if (change.action === 'backup') {
    addSnapshot(demo, 'manual');
    return;
  }
  const snapshot = snapshots(demo).find((item) => item.id === change.id);
  if (!snapshot) {
    throw new Error('The demo snapshot is unavailable.');
  }
  if (change.action === 'restore') {
    addSnapshot(demo, 'pre-restore');
  } else {
    snapshot.archived = change.archived;
  }
}

function applyGraphics(demo: Demo, choice: GraphicsChoice) {
  if (choice === 'optimize') {
    const { profile, frameRate, streamBudget } = demo.settings;
    demo.previousGraphics = { profile, frameRate, streamBudget };
  }
  Object.assign(demo.settings, choice === 'previous' ? demo.previousGraphics : graphics[choice]);
  return state(demo);
}

function hardware(demo: Demo, writeMessage: string | null = null): HardwareState {
  return {
    gpu: { name: 'Demo NVIDIA GPU', vramMb: 12288, driver: 'Demo driver', recommendedMb: 2048 },
    profileMb: demo.profileMb,
    writeMessage,
  };
}

function runtimePackage(demo: Demo, kind: PackageKind | null): PackageState {
  return {
    kind,
    status: !kind ? 'idle' : kind === 'update' && demo.version === releaseTag ? 'current' : 'available',
    runtimeFolder: kind === 'update' ? demo.folders.runtime : null,
    installedVersion: kind === 'update' ? demo.version : null,
    release: !kind
      ? null
      : {
          tag: releaseTag,
          name: `cnf-demo-${kind}.zip`,
          size: 12 * 1024 * 1024,
          notes: {
            cacheImpact: 'No shader cache changes in this demo.',
            sections: [{ title: 'Preview release', items: ['Simulated download and installation.'] }],
          },
        },
    progress: null,
    error: null,
  };
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 140));

async function download(progress: Channel<DownloadProgress>) {
  const current = packageState;
  if (!current?.release || current.status !== 'available') {
    throw new Error('Check for a demo package first.');
  }
  const total = current.release.size;
  packageState = { ...current, status: 'downloading' };
  for (const fraction of [0.25, 0.5, 0.75, 1]) {
    await pause();
    const update = { received: total * fraction, total };
    packageState = { ...current, status: 'downloading', progress: update };
    progress.onmessage(update);
  }
  packageState = { ...current, status: 'verified', progress: { received: total, total } };
  return packageState;
}

async function install(destination: string | null, progress: Channel<InstallProgress>) {
  const current = packageState;
  if (current?.status !== 'verified' || sessionId !== null) {
    throw new Error('Verify the demo package and stop the demo game before installing.');
  }
  operation = 'installing';
  packageState = { ...current, status: 'installing' };
  publish();
  for (const completed of [1, 2, 3]) {
    await pause();
    progress.onmessage({ phase: completed === 1 ? 'extracting' : 'installing', completed, total: 3 });
  }
  const next = await preview.update((demo) => {
    if (destination) {
      demo.folders.runtime = destination;
    }
    demo.version = releaseTag;
    operation = 'idle';
    packageState = { ...current, runtimeFolder: demo.folders.runtime, installedVersion: demo.version, status: 'installed' };
    return state(demo);
  });
  publish();
  return next;
}

export async function handle(command: string, args: Record<string, unknown>) {
  switch (command) {
    case 'launcher_state':
      return state(preview.read());
    case 'watch_session':
      watcher = args.events as Channel<SessionView>;
      publish();
      return;
    case 'browse_folder':
    case 'select_folder': {
      const kind = args.kind as FolderKind;
      const next = await preview.update((demo) => {
        demo.folders[kind] = command === 'browse_folder' ? folders[kind] : (args.path as string);
        if (kind === 'runtime') {
          packageState = undefined;
          log = '';
        }
        return state(demo);
      });
      if (kind === 'runtime') {
        publish();
      }
      return next;
    }
    case 'discover_folders':
      return [folders[args.kind as FolderKind]];
    case 'update_settings':
      return preview.update((demo) => {
        Object.assign(demo.settings, args.patch);
        return state(demo);
      });
    case 'apply_graphics_choice':
      return preview.update((demo) => applyGraphics(demo, args.choice as GraphicsChoice));
    case 'controller_connected':
      return true;
    case 'hardware_state':
      return hardware(preview.read());
    case 'configure_nvidia_profile':
      return preview.update((demo) => {
        demo.profileMb = args.targetMb as number;
        return hardware(demo, 'Demo profile change applied.');
      });
    case 'change_profile':
      return preview.update((demo) => changePlayer(demo, args.change as Parameters<typeof changeProfile>[0]));
    case 'change_saves':
      return preview.update((demo) => changeSnapshot(demo, args.change as Parameters<typeof changeSaves>[0]));
    case 'list_save_snapshots':
      return snapshots(preview.read());
    case 'saved_pictures':
      return pictures(preview.read());
    case 'pick_picture':
      if (args.kind === 'avatar') {
        return { kind: 'avatar', picture: demoPicture() };
      }
      return preview.update((demo) => {
        demo.settings.background = demoPicture();
        return { kind: 'background' };
      });
    case 'play_game': {
      const next = await preview.update((demo) => {
        requireDisplayedProfile(demo);
        const command = launchCommand(demo);
        if (!command) {
          throw new Error('Choose a game folder and runtime folder first.');
        }
        if (demo.settings.autoBackup) {
          addSnapshot(demo, 'auto');
        }
        sessionId = ++nextSession;
        log = `Demo game started.\nThe session is simulated in this browser.\n${command}`;
        return state(demo);
      });
      publish();
      return next;
    }
    case 'stop_game': {
      const demo = preview.read();
      if (args.confirmed && args.id === sessionId) {
        sessionId = null;
        log += '\nDemo game stopped.';
        publish();
      }
      return state(demo);
    }
    case 'runtime_package_state': {
      const demo = preview.read();
      return (packageState ??= runtimePackage(demo, demo.folders.runtime ? 'update' : null));
    }
    case 'check_runtime_package':
      packageState = runtimePackage(preview.read(), args.kind as PackageKind);
      return packageState;
    case 'download_runtime_package':
      return download(args.progress as Channel<DownloadProgress>);
    case 'pick_runtime_install_folder':
      return 'C:\\CNF Browser Demo\\New runtime';
    case 'install_runtime_package':
      return install(args.destination as string | null, args.progress as Channel<InstallProgress>);
    default:
      throw new Error(`The browser preview has no reply for "${command}".`);
  }
}
