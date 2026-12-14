// Where the parts of the drawing were seen in the student's photo, so that the two can be compared:
// a part picked in one is ringed or picked in the other. Places in the photo are 0 to 1000 across
// and down it (SchematicLayout.seen), one for each piece of a chip drawn piece by piece.

import type { SchematicLayout } from '../../../core/src/circuit.ts';

export interface Spot {
  x: number;
  y: number;
}

// Pieces this close across the photo (of 1000) are read as one column, from the top down.
export const COLUMN = 50;

const isSpot = (s: unknown): s is Spot => !!s && Number.isFinite((s as Spot).x) && Number.isFinite((s as Spot).y);

// Every place a part was seen, for each of its pieces. A circuit kept from before may have none,
// or ones that are not places at all.
export function seenAll(layout: SchematicLayout | undefined, ref: string): Spot[] {
  const spots = layout?.seen?.[ref];
  return Array.isArray(spots) ? spots.filter(isSpot) : [];
}

// Where one piece of the drawing was seen: `key` is the part's ref, or "U1/2" for the piece of a
// chip drawn piece by piece whose unit is 2. A part seen once is seen there whichever piece it is.
export function seenAt(layout: SchematicLayout | undefined, key: string): Spot | undefined {
  const slash = key.indexOf('/');
  const ref = slash < 0 ? key : key.slice(0, slash);
  const spots = layout?.seen?.[ref];
  if (!Array.isArray(spots) || !spots.length) return undefined;
  const units = layout?.units?.[ref];
  const at = slash < 0 || !Array.isArray(units) ? -1 : units.findIndex((u) => `${ref}/${u.unit}` === key);
  const spot = spots[at] ?? (spots.length === 1 ? spots[0] : undefined);
  return isSpot(spot) ? spot : undefined;
}

// The pieces of the drawing in the order the photo is read in: left to right, and down where they
// are above each other, as a schematic is read. Each piece of a chip drawn in pieces is where it was
// seen. Those never seen come last, in the order they are given.
export function inPhotoOrder<P extends { key: string; at?: Spot }>(pieces: P[]): P[] {
  const seen = pieces.filter((p) => isSpot(p.at)).sort((a, b) => a.at!.x - b.at!.x || a.at!.y - b.at!.y);
  const columns: P[][] = [];
  for (const p of seen) {
    const column = columns.at(-1);
    if (column && p.at!.x - column[0].at!.x <= COLUMN) column.push(p);
    else columns.push([p]);
  }
  return [...columns.flatMap((c) => c.sort((a, b) => a.at!.y - b.at!.y || a.at!.x - b.at!.x)), ...pieces.filter((p) => !isSpot(p.at))];
}

// The piece seen nearest a tap on the photo, of those near enough to it: each says how near, in
// pixels of the photo, which is `width` by `height`. Nothing when the tap is far from all of them.
export function seenNear(pieces: { key: string; at: Spot; reach: number }[], tap: Spot, width: number, height: number): string | undefined {
  const far = (s: Spot) => Math.hypot(((s.x - tap.x) / 1000) * width, ((s.y - tap.y) / 1000) * height);
  let best: { key: string; far: number } | undefined;
  for (const p of pieces) {
    if (!isSpot(p.at)) continue;
    const d = far(p.at);
    if (d <= p.reach && (!best || d < best.far)) best = { key: p.key, far: d };
  }
  return best?.key;
}

// Whether the photo and the drawing are shown bigger one above the other than side by side, in a
// place `room` big: the smaller of the two as big as can be. Shapes are width over height.
export function stackedBetter(photo: number, drawing: number, room: { w: number; h: number }): boolean {
  // How much of a w by h place a picture of that shape covers.
  const area = (shape: number, w: number, h: number) => {
    const high = Math.min(h, w / shape);
    return high * high * shape;
  };
  const both = (w: number, h: number) => Math.min(area(photo, w, h), area(drawing, w, h));
  return both(room.w, room.h / 2) > both(room.w / 2, room.h);
}
