// Still pictures of parts for the Parts page. Each takes a moment to draw, so they are drawn one
// by one while the page has nothing better to do, and kept for the rest of the visit.

import { useEffect, useState } from 'react';
import type { Painter } from '../scene/PartScene.ts';
import type { LibraryItem } from './library.ts';

// What there is to draw: a part, or a battery in its holder.
export type Pictured = Pick<LibraryItem, 'id' | 'model'>;

export const PICTURE = { width: 300, height: 210 };

const drawn = new Map<string, string>();
const listeners = new Set<() => void>();
let queue: Pictured[] = [];
let painter: Painter | undefined;
let running = false;
// The 3D code, loaded with the first picture rather than with the page.
let createPainter: ((width: number, height: number) => Painter) | undefined;

const whenIdle = (f: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(f, { timeout: 300 }) : setTimeout(f, 40));

function drawNext(): void {
  const item = queue.shift();
  if (!item) {
    painter?.dispose();
    painter = undefined;
    running = false;
    return;
  }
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
  whenIdle(drawNext);
}

// The pictures there are so far. Those wanted now are drawn before any others.
export function usePictures(items: Pictured[]): Map<string, string> {
  const [, redraw] = useState(0);
  useEffect(() => {
    const changed = () => redraw((n) => n + 1);
    listeners.add(changed);
    const wanted = new Set(items.map((i) => i.id));
    queue = [...items.filter((i) => !drawn.has(i.id)), ...queue.filter((i) => !wanted.has(i.id))];
    if (!running && queue.length > 0) {
      running = true;
      whenIdle(drawNext);
    }
    return () => {
      listeners.delete(changed);
    };
  }, [items]);
  return drawn;
}
