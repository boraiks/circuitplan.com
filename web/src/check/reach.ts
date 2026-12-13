// Which legs a finger may have meant. A fingertip is wider than the space between the legs of a
// chip drawn small, so a tap between two of them could be either: then the student is asked.

import type { Pt } from './schematic.ts';

// Legs no more than this many pixels further from the tap than the nearest one are as likely.
export const ALIKE_PX = 10;
// At most so many are offered.
export const MOST_LEGS = 4;

interface Leg {
  id: string;
  at: Pt;
}

// The legs a tap may have meant, nearest first: those within reach (in pixels) that are about as
// near as the nearest. Legs on one wire are one choice, as either does the same. `scale` is pixels
// for each unit of the drawing.
export function legsNear(legs: Leg[], tap: Pt, scale: number, reach: number, netOf: (id: string) => string | undefined = () => undefined): string[] {
  const far = (l: Leg) => Math.hypot(l.at.x - tap.x, l.at.y - tap.y) * scale;
  const near = legs.filter((l) => far(l) <= reach).sort((a, b) => far(a) - far(b));
  if (!near.length) return [];
  const nearest = far(near[0]);
  const nets = new Set<string>();
  return near
    .filter((l) => far(l) - nearest <= ALIKE_PX)
    .filter((l) => {
      const net = netOf(l.id);
      if (net === undefined) return true;
      if (nets.has(net)) return false;
      nets.add(net);
      return true;
    })
    .slice(0, MOST_LEGS)
    .map((l) => l.id);
}

// The legs as they are on the screen, from the top and then from the left, for the buttons that
// name them to be in the same order.
export const inPlace = (legs: Leg[], ids: string[]): string[] => {
  const at = (id: string) => legs.find((l) => l.id === id)?.at ?? { x: 0, y: 0 };
  return [...ids].sort((a, b) => at(a).y - at(b).y || at(a).x - at(b).x);
};

// How far up the drawing has to move, in its units, so that what is being changed is above the
// panel that rose over the bottom of it: no further than that, and not so far that its top goes
// under the buttons over the drawing. `lift` is how far it is moved now; `top` and `bottom` are
// where that thing is on the screen now, `low` is the lowest its bottom may be (above the panel)
// and `high` the highest its top may be, in pixels. Never down.
export const liftOver = ({ lift, top, bottom, low, high, scale }: { lift: number; top: number; bottom: number; low: number; high: number; scale: number }): number =>
  Math.max(0, Math.min(lift + (bottom - low) / scale, lift + (top - high) / scale));
