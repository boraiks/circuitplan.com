// The open screen is in the address, after the #. So the browser's Back button goes one screen
// back, a refresh stays where it was, and every part has a link of its own.

import { useCallback, useEffect, useState } from 'react';

export type Screen = 'start' | 'parts' | 'part' | 'review' | 'community' | 'snap' | 'paste' | 'check' | 'draw' | 'connect' | 'build' | 'shared';

export interface Route {
  screen: Screen;
  part?: string;
  // A circuit someone sent, written in the address itself.
  code?: string;
  // The sender's board has flat wires: the link ends in /flat.
  flat?: boolean;
  // What to start Connect with, or to add there: ids of a board and modules, as in connect?have=ARDUINO-UNO,SG90.
  have?: string[];
}

const PATHS: Record<Exclude<Screen, 'part' | 'shared'>, string> = {
  start: '',
  parts: 'parts',
  review: 'review',
  community: 'community',
  snap: 'photo',
  paste: 'photo/chat',
  check: 'check',
  draw: 'draw',
  connect: 'connect',
  build: 'build',
};

export const hashOf = (r: Route): string => {
  const path = r.screen === 'part' ? `parts/${encodeURIComponent(r.part ?? '')}` : r.screen === 'shared' ? `c/${r.code ?? ''}${r.flat ? '/flat' : ''}` : PATHS[r.screen] + (r.screen === 'connect' && r.have?.length ? `?have=${r.have.map(encodeURIComponent).join(',')}` : '');
  return path ? `#/${path}` : '';
};

export function routeOf(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const part = /^parts\/(.+)$/.exec(path)?.[1];
  if (part) {
    try {
      return { screen: 'part', part: decodeURIComponent(part) };
    } catch {
      return { screen: 'parts' };
    }
  }
  // Links to a checked schematic used to end in /check: they open like any other.
  const shared = /^c\/(.*?)(\/flat)?(?:\/check)?$/.exec(path);
  if (shared) return { screen: 'shared', code: shared[1], ...(shared[2] ? { flat: true } : {}) };
  const have = /^connect\?have=(.*)$/.exec(path)?.[1];
  if (have !== undefined) {
    try {
      const ids = have.split(',').map(decodeURIComponent).filter(Boolean);
      return { screen: 'connect', ...(ids.length ? { have: ids } : {}) };
    } catch {
      return { screen: 'connect' };
    }
  }
  const found = Object.entries(PATHS).find(([, p]) => p === path);
  return { screen: found ? (found[0] as Screen) : 'start' };
}

export const currentRoute = (): Route => routeOf(window.location.hash);

// The link that opens a circuit. Nothing after the # is ever sent to a server.
export const linkTo = (code: string): string => `${window.location.origin}${window.location.pathname}${hashOf({ screen: 'shared', code })}`;

// Kept with every entry of the history: the screen it was opened from, and how far down it is
// scrolled.
interface Entry {
  from?: string;
  y?: number;
}
const entry = (): Entry => (window.history.state as Entry | null) ?? {};

// The entry keeps up with the page, a moment after it stops scrolling and when the page is left,
// so coming back to it finds the page where it is now, not where it was the last time another
// screen was opened from it.
let saving = 0;
const keepScroll = () => window.history.replaceState({ ...entry(), y: window.scrollY }, '');
const keepScrollSoon = () => {
  clearTimeout(saving);
  saving = window.setTimeout(keepScroll, 200);
};

export const scrolledTo = (): number => entry().y ?? 0;

// A reload always starts at the top of the page.
const reloaded = (performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload';
if (reloaded) window.history.replaceState({ ...entry(), y: 0 }, '');

export function useRoute() {
  const [route, setRoute] = useState(currentRoute);

  useEffect(() => {
    window.history.scrollRestoration = 'manual';
    // A save still waiting belongs to the page that was there before.
    const moved = () => {
      clearTimeout(saving);
      setRoute(currentRoute());
    };
    window.addEventListener('popstate', moved);
    window.addEventListener('scroll', keepScrollSoon, { passive: true });
    window.addEventListener('pagehide', keepScroll);
    return () => {
      clearTimeout(saving);
      window.removeEventListener('popstate', moved);
      window.removeEventListener('scroll', keepScrollSoon);
      window.removeEventListener('pagehide', keepScroll);
    };
  }, []);

  const go = useCallback((to: Route, replace = false) => {
    const { pathname, search } = window.location;
    const from = hashOf(currentRoute());
    const next = hashOf(to);
    if (next !== from) {
      clearTimeout(saving);
      const address = pathname + search + next;
      if (replace) window.history.replaceState(entry(), '', address);
      else {
        window.history.replaceState({ ...entry(), y: window.scrollY }, '');
        window.history.pushState({ from }, '', address);
      }
    }
    setRoute(to);
  }, []);

  // For a page's own "back" link: one step back if that is where it was opened from.
  const goBack = useCallback(
    (to: Route) => {
      if (entry().from === hashOf(to)) window.history.back();
      else go(to);
    },
    [go],
  );

  return { route, go, goBack };
}
