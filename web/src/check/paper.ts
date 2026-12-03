// The sheet a circuit is drawn on. It is as big as its place on the screen, and grows when the
// drawing does, so that nothing shifts while there is room.

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Box, Drawing, PartGeo, Pt } from './schematic.ts';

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
  const wanted = drawing.parts.length ? around(room, drawing.view) : room;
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

// A part with its legs, the room its wires start in and its name.
function roomOf(g: PartGeo): Box {
  const b = g.pins.reduce<Box>((all, p) => around(all, { minX: p.at.x, maxX: p.at.x, minY: p.at.y, maxY: p.at.y }), g.box);
  const upright = !g.chip && g.rot % 180 === 90;
  const beside = upright || g.symbol === 'npn' || g.symbol === 'pnp';
  return { minX: b.minX - 24, maxX: b.maxX + (beside ? 56 : 24), minY: b.minY - (g.chip || upright ? 32 : 44), maxY: b.maxY + 32 };
}

// Where a new part goes: the nearest free place to the one before it, rather beside it than
// above or below it, and where the paper needs to grow least. `added` is the part drawn at (0, 0).
export function freePlace(drawing: Drawing, added: PartGeo, shown: Box, near: Pt | undefined): Pt {
  const mine = roomOf(added);
  const taken = drawing.parts.map(roomOf);
  const [w, h] = [shown.maxX - shown.minX, shown.maxY - shown.minY];
  const start = near ?? { x: Math.round((shown.minX + w * 0.3) / 10) * 10, y: Math.round((shown.minY + h / 2) / 10) * 10 };
  let best: { at: Pt; cost: number } | undefined;
  for (let x = Math.ceil((shown.minX - w) / 10) * 10; x <= shown.maxX + w; x += 10) {
    for (let y = Math.ceil((shown.minY - h) / 10) * 10; y <= shown.maxY + h; y += 10) {
      const [dx, dy] = [x - start.x, y - start.y];
      const here: Box = { minX: x + mine.minX, maxX: x + mine.maxX, minY: y + mine.minY, maxY: y + mine.maxY };
      const all = around(shown, here);
      const grown = Math.max((all.maxX - all.minX) / w, (all.maxY - all.minY) / h) - 1;
      const cost = Math.abs(dx) + Math.abs(dy) * 1.7 + (dx < 0 ? 60 : 0) + grown * 3000;
      if (best && cost >= best.cost) continue;
      if (taken.some((t) => t.maxX > here.minX && t.minX < here.maxX && t.maxY > here.minY && t.minY < here.maxY)) continue;
      best = { at: { x, y }, cost };
    }
  }
  return best?.at ?? start;
}
