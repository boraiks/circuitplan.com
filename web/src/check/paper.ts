// The sheet a circuit is drawn on. It is as big as its place on the screen, and grows when the
// drawing does, so that nothing shifts while there is room.

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { VIEW_MARGIN } from './schematic.ts';
import type { Box, Drawing, Pt } from './schematic.ts';

export interface Paper {
  // The place on the paper that is at this place on the screen, if it is on it.
  at: (x: number, y: number) => Pt | undefined;
  // A leg, or one on the wire that is there.
  legAt: (x: number, y: number) => string | undefined;
  // What can be seen of it, between the buttons at its top and the line at its bottom.
  shown: () => Box;
}

export const distanceTo = (b: Box, p: Pt): number => Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minY - p.y, 0, p.y - b.maxY));
const around = (a: Box, b: Box): Box => ({ minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY) });
const same = (a: Box, b: Box) => a.minX === b.minX && a.maxX === b.maxX && a.minY === b.minY && a.maxY === b.maxY;

// The buttons over the top of the paper (as tall as a finger needs) and the line at its bottom, in
// pixels.
export const UNDER_BUTTONS = 64;
export const OVER_LINE = 30;

// The paper for a drawing: the room there is on the screen, and the drawing with room above and
// below it for the buttons and the line, so that nothing in it is under them however small it is
// shown. It is shown at least as big as `scale` (pixels for each unit), so the room in units is at
// least that many pixels. The drawing already has VIEW_MARGIN around it, but names and supplies are
// written in most of that.
export function sheetFor(view: Box, room: Box, size: { w: number; h: number }): Box {
  const plain = around(room, view);
  const scale = Math.min(size.w / (plain.maxX - plain.minX), Math.max(1, size.h - UNDER_BUTTONS - OVER_LINE) / (plain.maxY - plain.minY));
  const free = VIEW_MARGIN - 36;
  return around(room, { ...view, minY: view.minY - Math.max(0, UNDER_BUTTONS / scale - free), maxY: view.maxY + Math.max(0, OVER_LINE / scale - free) });
}

const GROW_MS = 240;

export function usePaper(svg: RefObject<SVGSVGElement | null>, drawing: Drawing, on: boolean, still: boolean): Box | undefined {
  const [size, setSize] = useState<{ w: number; h: number }>();
  useEffect(() => {
    if (!on) return;
    const el = svg.current!;
    const watch = new ResizeObserver(() => el.clientWidth && setSize({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, [on, svg]);

  const unit = size && size.w < 560 ? 1.1 : 1.6;
  // A drawing that is opened again lies in the middle.
  const [middle] = useState(() => (drawing.parts.length ? { x: Math.round((drawing.view.minX + drawing.view.maxX) / 20) * 10, y: Math.round((drawing.view.minY + drawing.view.maxY) / 20) * 10 } : { x: 0, y: 0 }));
  const [w, h] = size ? [size.w / unit / 2, size.h / unit / 2] : [320, 220];
  const room: Box = { minX: middle.x - w, maxX: middle.x + w, minY: middle.y - h, maxY: middle.y + h };
  const wanted = drawing.parts.length ? (size ? sheetFor(drawing.view, room, size) : around(room, drawing.view)) : room;
  // Only the drawing makes it move, not a window that changes.
  const [shown, setShown] = useState(wanted);
  const last = useRef({ size, shown });
  last.current.shown = shown;
  useEffect(() => {
    if (!on || still || same(wanted, last.current.shown)) return;
    const from = last.current.shown;
    if (last.current.size !== size || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      last.current.size = size;
      return setShown(wanted);
    }
    const began = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - began) / GROW_MS);
      const k = 1 - (1 - t) ** 3;
      const mix = (a: number, b: number) => a + (b - a) * k;
      setShown(t === 1 ? wanted : { minX: mix(from.minX, wanted.minX), maxX: mix(from.maxX, wanted.maxX), minY: mix(from.minY, wanted.minY), maxY: mix(from.maxY, wanted.maxY) });
      if (t < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [on, still, size, wanted.minX, wanted.maxX, wanted.minY, wanted.maxY]);
  return on ? shown : undefined;
}
