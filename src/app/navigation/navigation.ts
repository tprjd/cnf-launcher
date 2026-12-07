// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState, type MouseEvent } from 'react';
import type { Page } from '../types';

export const pageNames: Record<Page, string> = { play: 'Play', settings: 'Settings', profiles: 'Profiles', about: 'About' };

function isPage(value: unknown): value is Page {
  return value === 'play' || value === 'settings' || value === 'profiles' || value === 'about';
}

function readTrail(): Page[] {
  const hash = window.location.hash.slice(1);
  const page = isPage(hash) ? hash : 'play';
  const stored: unknown = window.history.state?.cnfPages;
  if (Array.isArray(stored) && stored.every(isPage) && stored.at(-1) === page) {
    return stored.slice(Math.max(0, stored.lastIndexOf('play')));
  }
  return [page];
}

function handleLink(event?: MouseEvent<HTMLAnchorElement>) {
  if (event) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return false;
    }
    event.preventDefault();
  }
  return true;
}

export function useNavigation() {
  const [trail, setTrail] = useState(readTrail);
  const page = trail.at(-1) ?? 'play';

  useEffect(() => {
    const sync = () => setTrail(readTrail());
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  function go(destination: Page, event?: MouseEvent<HTMLAnchorElement>) {
    if (!handleLink(event)) {
      return false;
    }
    if (destination !== page) {
      const next = destination === 'play' ? [destination] : [...trail, destination];
      window.history.pushState({ cnfPages: next }, '', '#' + destination);
      setTrail(next);
    }
    return true;
  }

  function back(fallback: Page, event: MouseEvent<HTMLAnchorElement>) {
    if (!handleLink(event)) {
      return;
    }
    if (trail.length > 1) {
      window.history.back();
    } else {
      const next = [fallback];
      window.history.replaceState({ cnfPages: next }, '', '#' + fallback);
      setTrail(next);
    }
  }

  return { page, opener: trail.at(-2), go, back };
}

export type Navigation = ReturnType<typeof useNavigation>;
