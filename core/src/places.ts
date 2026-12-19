// Where the symbols of a schematic read from a photo are first put: where they were in the photo,
// scaled to schematic units on the 10-unit grid, and moved apart where they would be on top of each
// other. The reading lays a circuit out with it (reading.ts), and the drawing finds those places
// again from what the layout keeps (SchematicLayout.seen and .scale), whichever part has been moved
// since (web/src/check/schematic.ts).

// The least room a symbol needs around its middle.
export const ROOM = { flat: { w: 70, h: 36 }, upright: { w: 50, h: 44 }, gate: { w: 90, h: 84 }, chip: { w: 160, h: 110 } };
export type Room = keyof typeof ROOM;

type Side = 'left' | 'right' | 'top' | 'bottom';

// A piece: where it was in the photo, the room its kind of symbol needs, and for a chip drawn as a
// box, how many pins go on each side of it.
export interface Piece {
  x: number;
  y: number;
  room: Room;
  sides?: Record<Side, number>;
}

// How many pins of a chip drawn as a box go on each side: those the reading placed where it placed
// them, the others by type, as the drawing puts them (chipGeometry in web/src/check/schematic.ts).
export function sideCounts(pins: { name: string; type: string }[], given: Partial<Record<Side, string[]>> | undefined, board = false): Record<Side, number> {
  const counts = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const p of pins) {
    if (p.type === 'nc') continue;
    const told = (Object.keys(counts) as Side[]).find((s) => given?.[s]?.includes(p.name));
    const side: Side = told ?? (p.type === 'supply' ? 'top' : p.type === 'ground' || p.type === 'negative-supply' ? 'bottom' : board ? (/^(?:D|GP|GPIO)\d+$/.test(p.name) ? 'right' : 'left') : p.type === 'output' ? 'right' : 'left');
    counts[side]++;
  }
  return counts;
}

// A chip's box grows with the pins down its sides and along its top and bottom, and it has legs
// around it.
const roomOf = (p: Piece) =>
  p.room === 'chip' && p.sides
    ? { w: Math.max(200, Math.max(p.sides.top, p.sides.bottom) * 40 + 120), h: Math.max(ROOM.chip.h, Math.max(p.sides.left, p.sides.right) * 20 + 100) }
    : ROOM[p.room];

// The share of the symbols that a drawing is spread out for.
const SPREAD_SHARE = 0.75;

// Pictures drawn small put symbols closer together than ours are big. How much wider the
// drawing must be so that most symbols are clear of the others (at most 2.2 times): one pair
// drawn close together doesn't make the whole drawing sparse; apart() moves those apart. `tall`:
// how much taller than wide the picture is, as places run from 0 to 1000 both ways.
export function spread(pieces: Piece[], tall: number): number {
  const needs = pieces.map(() => 1);
  pieces.forEach((a, i) => {
    pieces.slice(0, i).forEach((b, j) => {
      const dx = Math.abs(a.x - b.x) * 0.6;
      const dy = Math.abs(a.y - b.y) * 0.6 * tall;
      // Apart in one direction is enough; two in the same place can't be helped by more room.
      const across = dx > 12 ? (roomOf(a).w + roomOf(b).w) / 2 / dx : Infinity;
      const down = dy > 12 ? (roomOf(a).h + roomOf(b).h) / 2 / dy : Infinity;
      const need = Math.min(across, down);
      if (!Number.isFinite(need)) return;
      needs[i] = Math.max(needs[i], need);
      needs[j] = Math.max(needs[j], need);
    });
  });
  needs.sort((m, n) => m - n);
  return Math.min(MOST_SPREAD, needs[Math.floor((needs.length - 1) * SPREAD_SHARE)] ?? 1);
}

// Symbols still on top of each other once spread out are moved apart, each pair by as little as
// will do, on the grid, along the way they are already furthest apart in (down for two in the same
// spot). A chip moves away from a small part, so that a row or a column of small parts stays
// straight; two of about one size move half each.
function apart(spots: { x: number; y: number; w: number; h: number }[]): boolean {
  for (let round = 0; round < 200; round++) {
    let moved = false;
    spots.forEach((a, i) => {
      for (const b of spots.slice(0, i)) {
        const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
        const oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
        if (ox <= 0 || oy <= 0) continue;
        const across = ox < oy;
        const way = (across ? Math.sign(a.x - b.x) : Math.sign(a.y - b.y)) || 1;
        const need = Math.ceil((across ? ox : oy) / 10) * 10;
        const [size, other] = [a.w * a.h, b.w * b.h];
        const half = Math.ceil(need / 20) * 10;
        const [moveA, moveB] = size > 3 * other ? [need, 0] : other > 3 * size ? [0, need] : [half, half];
        if (across) [a.x, b.x] = [a.x + way * moveA, b.x - way * moveB];
        else [a.y, b.y] = [a.y + way * moveA, b.y - way * moveB];
        moved = true;
      }
    });
    if (!moved) return true;
  }
  return false;
}

// A place in the photo (0 to 1000 across and down) in schematic units, on the grid.
export const onGrid = (at: { x: number; y: number }, scale: { x: number; y: number }) => ({ x: Math.round((at.x * scale.x) / 10) * 10 + 100, y: Math.round((at.y * scale.y) / 10) * 10 + 100 });

// The first places of the pieces, in their order, and whether they all came clear of each other.
// Where they can't all be (a drawing too crowded for our symbols), moving some only crowds others:
// then each stays where it was in the photo, only moved down off a spot another has taken.
export function firstPlaces(pieces: Piece[], scale: { x: number; y: number }): { places: { x: number; y: number }[]; clear: boolean } {
  const spots = pieces.map((p) => ({ ...onGrid(p, scale), ...roomOf(p) }));
  if (apart(spots)) return { places: spots.map(({ x, y }) => ({ x, y })), clear: true };
  const taken = new Set<string>();
  const places = pieces.map((p) => {
    let { x, y } = onGrid(p, scale);
    while (taken.has(`${x},${y}`)) y += 30;
    taken.add(`${x},${y}`);
    return { x, y };
  });
  return { places, clear: false };
}

// How much smaller a schematic file may be drawn than its sheet, the same both ways, so that its
// symbols still have `room` past their own between them, but for the few closest pairs (`spare` of
// the symbols), which apart() then moves apart by as little as will do. At least `least`.
export function tighter(pieces: Piece[], scale: { x: number; y: number }, room: { x: number; y: number }, spare: number, least: number): number {
  const size = pieces.map((p) => roomOf(p));
  const needs: number[] = [];
  pieces.forEach((a, i) => {
    pieces.slice(0, i).forEach((b, j) => {
      const dx = Math.abs(a.x - b.x) * scale.x;
      const dy = Math.abs(a.y - b.y) * scale.y;
      const across = dx > 0 ? ((size[i].w + size[j].w) / 2 + room.x) / dx : Infinity;
      const down = dy > 0 ? ((size[i].h + size[j].h) / 2 + room.y) / dy : Infinity;
      needs.push(Math.min(across, down));
    });
  });
  needs.sort((m, n) => n - m);
  const k = Math.floor(pieces.length * spare);
  return Math.min(1, Math.max(least, needs[k] ?? least));
}

// How far a photo is spread out (spread()), and more where the pieces drawn closest together can't
// all be moved clear of each other at that, up to MOST_SPREAD.
export function scaleFor(pieces: Piece[], tall: number): { x: number; y: number } {
  let s = spread(pieces, tall);
  for (;;) {
    const scale = { x: 0.6 * s, y: 0.6 * s * tall };
    if (s >= MOST_SPREAD || firstPlaces(pieces, scale).clear) return scale;
    s = Math.min(MOST_SPREAD, s * 1.15);
  }
}
const MOST_SPREAD = 2.2;
