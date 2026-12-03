// The open screen is in the address, after the #. So the browser's Back button goes one screen
// back, a refresh stays where it was, and every part has a link of its own.

import { useCallback, useEffect, useState } from 'react';

export type Screen = 'start' | 'parts' | 'part' | 'review' | 'snap' | 'paste' | 'check' | 'draw' | 'build' | 'shared';

export interface Route {
  screen: Screen;
  part?: string;
  // A circuit someone sent, written in the address itself.
  code?: string;
}

const PATHS: Record<Exclude<Screen, 'part' | 'shared'>, string> = {
  start: '',
  parts: 'parts',
  review: 'review',
  snap: 'photo',
  paste: 'photo/chat',
  check: 'check',
  draw: 'draw',
  build: 'build',
};

const hashOf = (r: Route): string => {
  const path = r.screen === 'part' ? `parts/${encodeURIComponent(r.part ?? '')}` : r.screen === 'shared' ? `c/${r.code ?? ''}` : PATHS[r.screen];
  return path ? `#/${path}` : '';
};

function routeOf(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const part = /^parts\/(.+)$/.exec(path)?.[1];
  if (part) {
    try {
      return { screen: 'part', part: decodeURIComponent(part) };
    } catch {
      return { screen: 'parts' };
    }
  }
  const code = /^c\/(.*)$/.exec(path)?.[1];
  if (code !== undefined) return { screen: 'shared', code };
  const found = Object.entries(PATHS).find(([, p]) => p === path);
  return { screen: found ? (found[0] as Screen) : 'start' };
}

export const currentRoute = (): Route => routeOf(window.location.hash);

// The link that opens a circuit. Nothing after the # is ever sent to a server.
export const linkTo = (code: string): string => `${window.location.origin}${window.location.pathname}${hashOf({ screen: 'shared', code })}`;

// Kept with every entry of the history: the screen it was opened from, and how far down it was
// scrolled when it was left.
interface Entry {
  from?: string;
  y?: number;
}
const entry = (): Entry => (window.history.state as Entry | null) ?? {};

export const scrolledTo = (): number => entry().y ?? 0;

export function useRoute() {
  const [route, setRoute] = useState(currentRoute);

  useEffect(() => {
    window.history.scrollRestoration = 'manual';
    const moved = () => setRoute(currentRoute());
    window.addEventListener('popstate', moved);
    return () => window.removeEventListener('popstate', moved);
  }, []);

  const go = useCallback((to: Route, replace = false) => {
    const { pathname, search } = window.location;
    const from = hashOf(currentRoute());
    const next = hashOf(to);
    if (next !== from) {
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
