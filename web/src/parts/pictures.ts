// Still pictures of parts, for the Parts page and the Connect screen. Each takes a moment to draw, so they are drawn one
// by one while the page has nothing better to do, and kept for the rest of the visit.

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { Painter } from '../scene/PartScene.ts';
import type { LibraryItem } from './library.ts';

// What there is to draw: a part, or a battery in its holder.
export type Pictured = Pick<LibraryItem, 'id' | 'model'>;

export const PICTURE = { width: 300, height: 210 };

const drawn = new Map<string, string>();
// Smaller ones, drawn before the site was built (stills.ts): all the Connect screen shows, where there is one.
let ahead: Readonly<Record<string, string>> = {};
export const giveStills = (stills: typeof ahead): void => void (ahead = stills);
const listeners = new Set<() => void>();
// Those who wait for one picture alone, and are drawn again for no other.
const waiting = new Map<string, Set<() => void>>();
let queue: Pictured[] = [];
let painter: Painter | undefined;
let running = false;
let closing: ReturnType<typeof setTimeout> | undefined;
// How long the 3D code stays ready once there is nothing to draw: more may be scrolled to.
const READY_MS = 6000;
// The 3D code, loaded with the first picture rather than with the page.
let createPainter: ((width: number, height: number) => Painter) | undefined;

const whenIdle = (f: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(f, { timeout: 900 }) : setTimeout(f, 40));

function drawNext(): void {
  const item = queue.shift();
  if (!item) {
    running = false;
    closing = setTimeout(() => {
      painter?.dispose();
      painter = undefined;
    }, READY_MS);
    return;
  }
  clearTimeout(closing);
  if (!createPainter) {
    queue.unshift(item);
    import('../scene/PartScene.ts').then(
      (m) => {
        createPainter = m.createPainter;
        drawNext();
      },
      () => {
        // Offline since the page came: the names alone will do.
        queue = [];
        running = false;
      },
    );
    return;
  }
  try {
    painter ??= createPainter(PICTURE.width, PICTURE.height);
    drawn.set(item.id, painter.paint(item.model));
  } catch {
    // No 3D on this device: the names alone will do.
    queue = [];
  }
  listeners.forEach((f) => f());
  waiting.get(item.id)?.forEach((f) => f());
  whenIdle(drawNext);
}

// These before any others, in this order.
export function wantPictures(items: readonly Pictured[]): void {
  const wanted = new Set(items.map((i) => i.id));
  queue = [...items.filter((i) => !drawn.has(i.id)), ...queue.filter((i) => !wanted.has(i.id))];
  if (!running && queue.length > 0) {
    running = true;
    whenIdle(drawNext);
  }
}
// Those there is no still of.
export const wantOthers = (items: readonly Pictured[]): void => wantPictures(items.filter((i) => !ahead[i.id]));
// The large one, if it has been drawn.
export const pictureNow = (id: string): string | undefined => drawn.get(id);
// One picture for the Connect screen, once it is there. Somebody has to want it.
export function usePicture(id: string | undefined): string | undefined {
  return useSyncExternalStore(
    useCallback((f) => {
      if (id === undefined) return () => {};
      const mine = waiting.get(id) ?? new Set();
      waiting.set(id, mine.add(f));
      return () => void mine.delete(f);
    }, [id]),
    () => (id === undefined ? undefined : (ahead[id] ?? drawn.get(id))),
  );
}

// A tile of a long shelf wants its picture once it is nearly in sight.
const near = new WeakMap<Element, Pictured>();
let sight: IntersectionObserver | undefined;
export function wantInSight(el: Element, item: Pictured): () => void {
  if (ahead[item.id] || drawn.has(item.id)) return () => {};
  sight ??= new IntersectionObserver((seen) => {
    const now = seen.filter((x) => x.isIntersecting);
    now.forEach((x) => sight!.unobserve(x.target));
    if (now.length) wantPictures(now.flatMap((x) => near.get(x.target) ?? []));
  }, { rootMargin: '250px' });
  near.set(el, item);
  sight.observe(el);
  return () => sight!.unobserve(el);
}

// The pictures there are so far. Those wanted now are drawn before any others.
export function usePictures(items: Pictured[]): Map<string, string> {
  const [, redraw] = useState(0);
  useEffect(() => {
    const changed = () => redraw((n) => n + 1);
    listeners.add(changed);
    wantPictures(items);
    return () => {
      listeners.delete(changed);
    };
  }, [items]);
  return drawn;
}
