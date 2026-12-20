// Where the symbols of a schematic read from a photo are first put: where they were in the photo,
// scaled to schematic units on the 10-unit grid, and moved apart where they would be on top of each
// other. The reading lays a circuit out with it (reading.ts), and the drawing finds those places
// again from what the layout keeps (SchematicLayout.seen and .scale), whichever part has been moved
// since (web/src/check/schematic.ts).

import { GENERIC_PINS } from './circuit.ts';
import type { Net, PartKind, Supply } from './circuit.ts';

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

// How far from its middle each leg of a two-legged symbol ends, drawn along +x before it is turned
// (the first of its legs, GENERIC_PINS in circuit.ts, at minus this): the longer symbols reach 30.
export const legReach = (kind: string): number => (kind === 'resistor' || kind === 'inductor' || kind === 'photoresistor' || kind === 'thermistor' ? 30 : 20);

// A two-legged symbol among the pieces: its legs as named in the nets, first the one at -reach before
// it is turned, and how it is turned (clockwise).
export interface Legs {
  ids: readonly [string, string];
  rot: number;
  reach: number;
}

// The legs of a part, if it has two, turned so.
export function legsOf(ref: string, kind: PartKind, rot: number | undefined): Legs | undefined {
  const names = GENERIC_PINS[kind];
  return names && kind !== 'ic' ? { ids: [`${ref}.${names[0]}`, `${ref}.${names[1]}`], rot: rot ?? 0, reach: legReach(kind) } : undefined;
}

// The legs on each wire that isn't a supply.
export const wiresOf = (nets: readonly Net[], supplies: readonly Supply[]): string[][] => nets.filter((n) => !supplies.some((s) => s.net === n.name)).map((n) => n.pins);

// Pieces that nearly line up move this far at most to line up (two grid steps and a bit, for the
// places a reading gives, which are a little off).
export const STRAIGHTEN_MOST = 40;

// Each leg's end and the way it points, from the middle of its piece.
function legEnds(l: Legs): { id: string; off: { x: number; y: number }; out: { x: number; y: number } }[] {
  const turn = (((l.rot % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  const way = turn === 0 ? { x: 1, y: 0 } : turn === 90 ? { x: 0, y: 1 } : turn === 180 ? { x: -1, y: 0 } : { x: 0, y: -1 };
  return l.ids.map((id, i) => {
    const s = i === 0 ? -1 : 1;
    return { id, off: { x: s * way.x * l.reach, y: s * way.y * l.reach }, out: { x: s * way.x, y: s * way.y } };
  });
}

// Two-legged symbols whose wire between them is nearly straight are moved, by at most
// STRAIGHTEN_MOST, so that it is: two flat ones whose legs face each other onto one row, two upright
// ones onto one column, one whose leg points at the end of a leg of the other way onto that end's
// row or column, so that it hangs straight from there, and two whose joined legs point the same way
// with their ends in line, so that the wire across them is straight. Whole rows and columns line up
// together, where the symbols with the most wires already are; one that would take a symbol
// further, or move a symbol into the room of another (as apart() keeps it), stays as it was.
// `legs`: for each piece, its legs if it is a two-legged symbol; `nets`: the legs on each wire (not
// on a supply, which is drawn as marks or a line of its own). The same pieces give the same places.
export function straighten(pieces: Piece[], places: { x: number; y: number }[], legs: (Legs | undefined)[], nets: string[][]): { x: number; y: number }[] {
  const out = places.map((p) => ({ ...p }));
  const ends = new Map<string, { i: number; off: { x: number; y: number }; out: { x: number; y: number } }>();
  legs.forEach((l, i) => l && legEnds(l).forEach((e) => ends.set(e.id, { i, off: e.off, out: e.out })));
  const wired = nets.map((net) => net.flatMap((id) => ends.get(id) ?? [])).filter((on) => on.length > 1);
  // The more wires a symbol has to others, the more it stays where it is.
  const weight = out.map(() => 1);
  for (const on of wired) for (const e of on) weight[e.i] += on.length - 1;
  const roomAt = (i: number, p: { x: number; y: number }) => {
    const r = roomOf(pieces[i]);
    return { minX: p.x - r.w / 2, maxX: p.x + r.w / 2, minY: p.y - r.h / 2, maxY: p.y + r.h / 2 };
  };
  // How much of two rooms is the same place: a move may not make it more.
  const shared = (a: ReturnType<typeof roomAt>, b: ReturnType<typeof roomAt>) => Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) * Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  for (const u of ['x', 'y'] as const) {
    const v = u === 'x' ? 'y' : 'x';
    const end = (e: { i: number; off: { x: number; y: number } }) => ({ x: out[e.i].x + e.off.x, y: out[e.i].y + e.off.y });
    // What would line up: place[b][u] = place[a][u] + off, now `d` apart, the wire `far` long.
    const ties: { a: number; b: number; off: number; d: number; far: number }[] = [];
    for (const on of wired) {
      on.forEach((p, k) => {
        for (const q of on.slice(0, k)) {
          if (p.i === q.i) continue;
          const [s, t] = [end(p), end(q)];
          // A leg that points along v, across the line being lined up.
          const across = (e: typeof p) => e.out[u] === 0;
          let tie: { a: number; b: number; off: number } | undefined;
          if (across(p) && across(q)) {
            // Facing each other.
            if (p.out[v] * (t[v] - s[v]) > 0 && q.out[v] * (s[v] - t[v]) > 0) tie = { a: p.i, b: q.i, off: p.off[u] - q.off[u] };
          } else if (across(p) !== across(q)) {
            // One points at the end of the other's leg: its middle goes in line with that end.
            const [hang, from] = across(p) ? [p, q] : [q, p];
            const [h, f] = across(p) ? [s, t] : [t, s];
            if (hang.out[v] * (f[v] - h[v]) > 0) tie = { a: from.i, b: hang.i, off: from.off[u] - hang.off[u] };
          } else if (p.out[u] === q.out[u]) {
            // Side by side, both pointing the same way: their ends in line.
            tie = { a: p.i, b: q.i, off: p.off[u] - q.off[u] };
          }
          if (!tie) continue;
          const d = Math.abs(out[tie.a][u] + tie.off - out[tie.b][u]);
          if (d > STRAIGHTEN_MOST) continue;
          ties.push({ ...tie, d, far: Math.abs(t[v] - s[v]) });
        }
      });
    }
    // The nearest first: the smallest step, then the shortest wire, then in the order of the pieces.
    ties.sort((m, n) => m.d - n.d || m.far - n.far || m.a - n.a || m.b - n.b);
    // Each group that lines up, by its first piece: each member's place along u from the group's.
    const groups = new Map<number, Map<number, number>>(out.map((_, i) => [i, new Map([[i, 0]])]));
    const owner = out.map((_, i) => i);
    // Where a group may go, best first: where one of its members is now, so that the symbols with the
    // most wires move least, and none further than STRAIGHTEN_MOST from where it was first.
    const bases = (group: Map<number, number>) => {
      const cost = (b: number) => [...group].reduce((c, [i, o]) => c + weight[i] * Math.abs(b + o - out[i][u]), 0);
      const wishes = [...new Set([...group].map(([i, o]) => out[i][u] - o))].filter((b) => [...group].every(([i, o]) => Math.abs(b + o - places[i][u]) <= STRAIGHTEN_MOST));
      return wishes.sort((m, n) => cost(m) - cost(n) || m - n);
    };
    // Two groups become one where it can go: into no more of another symbol's room than it was in.
    for (const t of ties) {
      const [ra, rb] = [owner[t.a], owner[t.b]];
      if (ra === rb) continue;
      const [ga, gb] = [groups.get(ra)!, groups.get(rb)!];
      const shift = ga.get(t.a)! + t.off - gb.get(t.b)!;
      const merged = new Map(ga);
      for (const [i, o] of gb) merged.set(i, o + shift);
      for (const b of bases(merged)) {
        const moved = new Map([...merged].map(([i, o]) => [i, { ...out[i], [u]: b + o }]));
        const clear = [...moved].every(([i, p]) => out.every((q, j) => j === i || shared(roomAt(i, p), roomAt(j, moved.get(j) ?? q)) <= shared(roomAt(i, out[i]), roomAt(j, q))));
        if (!clear) continue;
        for (const [i, p] of moved) out[i] = p;
        groups.set(ra, merged);
        groups.delete(rb);
        for (const i of gb.keys()) owner[i] = ra;
        break;
      }
    }
  }
  return out;
}
