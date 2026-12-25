// A board seen straight from above, its USB socket on the left, as the Connect screen shows it and as it lies
// beside the breadboard in the build: how big it is, and where each pin is. In hole pitches from its middle.

import { rowY } from '../../../core/src/board.ts';
import { outlineOf, pinOn } from '../../../core/src/beside.ts';
import { isBeside, pinHole } from '../../../core/src/packages.ts';
import type { BesidePack, Package } from '../../../core/src/packages.ts';

export interface Face {
  // Half its width and half its height, with its USB socket and an antenna.
  wide: number;
  high: number;
  at: Map<number, { x: number; y: number; row: 'top' | 'bottom' }>;
}

// The Nano and the Pico stand in the breadboard: half their length with the socket, and half their depth.
const STANDS: Record<string, { wide: number; high: number }> = { NANO: { wide: 9.3, high: 3.75 }, PICO: { wide: 10.7, high: 4.3 } };

export function faceOf(pack: Package, pins: readonly { number: number }[]): Face {
  const put = (points: { n: number; x: number; y: number }[], wide: number, high: number): Face => ({ wide, high, at: new Map(points.map(({ n, x, y }) => [n, { x, y, row: y < 0 ? 'top' : 'bottom' }])) });
  if (isBeside(pack.type)) {
    const { length, width, usb, antenna } = outlineOf(pack as BesidePack);
    const points = pins.map(({ number: n }) => {
      const { u, v } = pinOn(pack as BesidePack, n);
      return { n, x: u - length / 2, y: v - width / 2 };
    });
    return put(points, length / 2 + Math.max(usb, antenna) + 0.3, width / 2 + 0.3);
  }
  const holes = pins.map(({ number: n }) => ({ n, hole: pinHole(pack, n, 0) }));
  const mid = (ns: number[]) => (Math.min(...ns) + Math.max(...ns)) / 2;
  const [cx, cy] = [mid(holes.map((h) => h.hole.col)), mid(holes.map((h) => rowY(h.hole.row)))];
  const { wide, high } = STANDS[pack.type];
  return put(holes.map(({ n, hole }) => ({ n, x: hole.col - cx, y: rowY(hole.row) - cy })), wide, high);
}
