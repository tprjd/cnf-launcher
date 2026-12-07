// SPDX-License-Identifier: GPL-3.0-or-later
import type { ReactNode } from 'react';
import type { Navigation } from '../../app/navigation/navigation';
import { PageBackLink } from '../../app/navigation/PageBackLink';
import './about.css';

interface Props {
  navigation: Navigation;
  updateAction: ReactNode;
  runtimeVersion?: string | null;
}

export function About({ navigation, updateAction, runtimeVersion }: Props) {
  return (
    <>
      <header className="page-head">
        <PageBackLink
          navigation={navigation}
          fallback="settings"
        />
        <h1>About</h1>
      </header>
      <section
        className="about-product"
        aria-labelledby="about-product-title"
      >
        <header className="about-identity">
          <h2 id="about-product-title">CNF Launcher</h2>
          <p>Open your own copy of the game with the CNF runtime.</p>
        </header>
        <div className="about-runtime">
          <div>
            <h3>CNF runtime</h3>
            <p>{runtimeVersion ? `Installed version ${runtimeVersion}` : 'Installed version unavailable'}</p>
          </div>
          {updateAction}
        </div>
      </section>
      <div className="about-details">
        <section aria-labelledby="about-credits">
          <h2 id="about-credits">Credits</h2>
          <dl>
            <div>
              <dt>CNF/larp</dt>
              <dd>gamingwithhomie and contributors</dd>
            </div>
            <div>
              <dt>CNF Launcher</dt>
              <dd>dexifried and contributors</dd>
            </div>
            <div>
              <dt>Mandy (Leonida)</dt>
              <dd>ProjectLeonida</dd>
            </div>
          </dl>
        </section>
        <section aria-labelledby="about-license">
          <h2 id="about-license">Launcher license</h2>
          <p>GPL-3.0-or-later</p>
        </section>
      </div>
    </>
  );
}
