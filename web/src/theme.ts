// Light, until the visitor picks dark. index.html sets it before anything is drawn, and this keeps
// it up to date.

import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

const KEY = 'circuitplan:theme';
const BAR: Record<Theme, string> = { light: '#F4F5F3', dark: '#121517' };

const listeners = new Set<() => void>();

function keptTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

let theme = keptTheme();
const shown = (): Theme => theme;

function apply(): void {
  document.documentElement.dataset.theme = theme;
  // The colour of the browser's own bar.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[theme]);
  listeners.forEach((f) => f());
}

export function switchTheme(): void {
  theme = theme === 'dark' ? 'light' : 'dark';
  try {
    if (theme === 'dark') localStorage.setItem(KEY, theme);
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked: it lasts until the page is closed.
  }
  apply();
}

apply();

export function useTheme(): Theme {
  return useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, shown);
}
