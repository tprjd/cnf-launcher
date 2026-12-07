// SPDX-License-Identifier: GPL-3.0-or-later
// Screen shell adapted from dexifried/cnf-launcher and ProjectLeonida/Mandy.
import { useEffect, useRef, useState } from 'react';
import { useLauncher } from './useLauncher';
import { useFolders } from './Setup';
import { useHardware } from './Hardware';
import { useProfiles } from './Profiles';
import { useRuntime } from './Runtime';
import { Play } from './Play';
import { Settings } from './Settings';
import { pageNames, useNavigation } from './navigation';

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
        showStatus('Command copied.');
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
            CNF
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
              {(['play', 'settings'] as const).map((link) => (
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
              {folders.setup}
              {runtime.card}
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
                background={profiles.settings}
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
              <header className="page-head">
                <h1>About</h1>
                <div className="row">
                  <a
                    className="btn quiet"
                    href={'#' + (navigation.opener ?? 'settings')}
                    onClick={(event) => navigation.back('settings', event)}
                  >
                    Back to {pageNames[navigation.opener ?? 'settings']}
                  </a>
                  {runtime.about}
                </div>
              </header>
              <div className="prose">
                <p>CNF Launcher opens your own copy of the game with the CNF runtime.</p>
                <h2 className="label">Built on the work of others</h2>
                <ul>
                  <li>CNF/larp by gamingwithhomie and contributors</li>
                  <li>CNF Launcher by dexifried and contributors</li>
                  <li>Mandy (Leonida) by ProjectLeonida</li>
                </ul>
                <p>License GPL-3.0-or-later.</p>
              </div>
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
