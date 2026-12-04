// Light or dark: what the phone or computer is set to, until the visitor picks the other one.
// index.html sets it before anything is drawn, and this keeps it up to date.

import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

const KEY = 'circuitplan:theme';
const BAR: Record<Theme, string> = { light: '#F4F5F3', dark: '#121517' };

const system = window.matchMedia('(prefers-color-scheme: dark)');
const own = (): Theme => (system.matches ? 'dark' : 'light');
const listeners = new Set<() => void>();

function keptTheme(): Theme | undefined {
  try {
    const kept = localStorage.getItem(KEY);
    return kept === 'light' || kept === 'dark' ? kept : undefined;
  } catch {
    return undefined;
  }
}

let picked = keptTheme();
const shown = (): Theme => picked ?? own();

function apply(): void {
  document.documentElement.dataset.theme = shown();
  // The colour of the browser's own bar.
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', BAR[shown()]));
  listeners.forEach((f) => f());
}

// Back to what the device is set to counts as not having picked.
export function switchTheme(): void {
  const next: Theme = shown() === 'dark' ? 'light' : 'dark';
  picked = next === own() ? undefined : next;
  try {
    if (picked) localStorage.setItem(KEY, picked);
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked: it lasts until the page is closed.
  }
  apply();
}

system.addEventListener('change', apply);
apply();

export function useTheme(): Theme {
  return useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, shown);
}
