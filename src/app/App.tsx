// SPDX-License-Identifier: GPL-3.0-or-later
// Screen shell adapted from dexifried/cnf-launcher and ProjectLeonida/Mandy.
import { useEffect, useRef, useState } from 'react';
import { useLauncher } from './useLauncher';
import { useFolders } from '../features/play/Setup';
import { useHardware } from '../features/settings/Hardware';
import { useProfiles } from '../features/profiles/Profiles';
import { useRuntime } from '../features/runtime/Runtime';
import { QuickSettings } from '../features/play/QuickSettings';
import { Play } from '../features/play/Play';
import { Settings } from '../features/settings/Settings';
import { About } from '../features/about/About';
import { pageNames, useNavigation } from './navigation/navigation';
import '../styles/dialogs.css';

export function App() {
  const navigation = useNavigation();
  const { page } = navigation;
  const [wide, setWide] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const options = useRef<HTMLDetailsElement>(null);
  const host = useLauncher();
  const { launcher, refresh, showStatus } = host;
  const initialized = !!launcher;
  const runtime = useRuntime(host);
  const profiles = useProfiles({ ...host, navigation });
  const hardware = useHardware(host);
  const folders = useFolders(host, runtime.setup);
  useEffect(() => {
    if (scroll.current) {
      scroll.current.scrollTop = 0;
    }
    if (options.current) {
      options.current.open = false;
    }
    if (initialized && page === 'settings') {
      void refresh().catch((error) => showStatus(String(error)));
    }
  }, [page, initialized, refresh, showStatus]);
  async function copy() {
    try {
      const command = await refresh();
      if (!command) {
        return;
      }
      try {
        await navigator.clipboard.writeText(command);
        host.showSettingsSaved('Command copied.');
      } catch {
        navigation.go('settings');
        showStatus('Cannot copy the command. Select the command in Settings to copy it.');
      }
      if (options.current) {
        options.current.open = false;
      }
    } catch (error) {
      showStatus(error instanceof Error ? error.message : String(error));
    }
  }
  return (
    <>
      <div
        className="app"
        id="app"
        data-rail={wide ? 'wide' : 'narrow'}
      >
        <aside className="rail">
          <a
            className="logo"
            href="#play"
            onClick={(event) => navigation.go('play', event)}
            aria-label="CNF Launcher"
          >
            <img
              src={new URL('../assets/sunset-cut.svg', import.meta.url).href}
              alt=""
              width={44}
            />
          </a>
          <nav
            className="lib"
            aria-label="Library"
          >
            <a
              className="game"
              href="#play"
              onClick={(event) => navigation.go('play', event)}
              aria-label="GTA VI through CNF"
            >
              <span
                className="tile"
                aria-hidden="true"
              >
                VI
              </span>
              <span className="name">GTA VI</span>
            </a>
          </nav>
          <button
            className="rail-toggle"
            type="button"
            id="rail-toggle"
            aria-label={wide ? 'Hide library names' : 'Show library names'}
            aria-expanded={wide}
            onClick={() => setWide(!wide)}
          >
            {wide ? '«' : '»'}
          </button>
        </aside>
        <main
          id="main"
          data-page={page}
          data-tone={page === 'play' ? 'light' : 'dark'}
        >
          {profiles.background}
          <header className="top">
            <nav
              aria-label="Sections"
              id="nav"
            >
              {(['play', 'settings', 'about'] as const).map((link) => (
                <a
                  key={link}
                  href={'#' + link}
                  onClick={(event) => navigation.go(link, event)}
                  aria-current={page === link ? 'page' : undefined}
                >
                  {pageNames[link]}
                </a>
              ))}
            </nav>
            {profiles.switcher}
          </header>
          <div
            ref={scroll}
            className="scroll"
            id="scroll"
          >
            <p
              className="sample"
              id="preview-note"
              hidden={launcher?.mode !== 'preview'}
            >
              Read-only preview. Folder choices last until you close this window.
            </p>
            <p
              className="sample"
              id="status-message"
              role="status"
              hidden={!host.status}
            >
              {host.status}
            </p>
            <div className="notice-layer">
              <div
                className="settings-notification"
                role="status"
              >
                {[
                  { id: 'input', message: 'Input mode saved for the next game start', version: host.inputModeSave },
                  { id: 'save', ...host.settingsSave },
                ].map(({ id, message, version }) =>
                  version ? (
                    <span
                      key={id}
                      className="settings-toast"
                      onAnimationEnd={(event) => {
                        if (event.target === event.currentTarget) {
                          event.currentTarget.dataset.entered = '';
                        }
                      }}
                    >
                      <span
                        className="settings-toast-body"
                        data-repeat-save={version > 1 ? '' : undefined}
                        key={version}
                      >
                        {message}
                      </span>
                    </span>
                  ) : null,
                )}
              </div>
            </div>
            <section
              id="page-play"
              data-screen="play"
              aria-label="Play"
              hidden={page !== 'play'}
            >
              <Play
                {...host}
                hardware={hardware}
                options={options}
                copy={copy}
              />
              <div className="play-cards">
                {launcher?.gameReady && launcher.runtimeReady && (
                  <QuickSettings
                    settings={launcher.settings}
                    disabled={hardware.cannotWrite}
                    supportsPs5Pro={launcher.supportsPs5Pro}
                    simulatesPs5Pro={launcher.simulatesPs5Pro}
                    checkPs5Pro={launcher.mode === 'live' ? host.checkPs5Pro : undefined}
                    save={host.saveSettings}
                    playerChoice={profiles.playerChoice}
                  />
                )}
                {folders.setup}
                {runtime.card}
              </div>
            </section>
            <section
              className="page"
              id="page-settings"
              data-screen="settings"
              hidden={page !== 'settings'}
            >
              <Settings
                {...host}
                navigation={navigation}
                hardware={hardware}
                folderRows={folders.rows}
                backgroundRow={profiles.backgroundRow}
                copy={copy}
              />
            </section>
            <section
              className="page"
              id="page-profiles"
              data-screen="profiles"
              hidden={page !== 'profiles'}
            >
              {profiles.screen}
            </section>
            <section
              className="page"
              id="page-about"
              data-screen="about"
              hidden={page !== 'about'}
            >
              <About
                navigation={navigation}
                runtimeVersion={launcher?.runtimeVersion}
                updateAction={runtime.about}
              />
            </section>
            {profiles.dialogs}
            {hardware.dialogs}
          </div>
        </main>
      </div>
      {runtime.dialogs}
    </>
  );
}
