// Which side of the board each tile is on, in what order they are there, and in what order the labels of each are: so
// that the wires are short and few of them cross. Only the picture: where a wire goes is core's.
//
// From a label on one side the wires go out to pins all round the board. With the labels and the pins in one order
// round that side, no two of them need to cross; what is out of order is what crosses. That can be counted without
// drawing any wire, so many ways are tried.

import { labelOn, labelsPicked } from '../../../core/src/catalog.ts';
import type { CatalogEntry } from '../../../core/src/catalog.ts';
import { GROUND } from './bench.ts';
import type { Cable, Chip, Tile } from './bench.ts';

export interface PinSpot {
  // From the board's middle, in hole pitches.
  x: number;
  row: 'top' | 'bottom';
}
export type Edge = 'left' | 'right';
// Where in its column a tile is: beside the pins it goes to, where all of them are along one edge.
export type Pull = 'top' | 'middle' | 'bottom';
export interface Laid extends Tile {
  pull: Pull;
}
// The side a tile was given, and whether it had its wires by then: one that is still asked about may yet move.
export type Was = Map<string, { side: Edge; wired: boolean }>;

type Pins = ReadonlyMap<string, PinSpot>;
type Sides = Record<Edge, Tile[][]>;
const EDGES = ['right', 'left'] as const;

// The height of a tile and its labels, and of the column, as in styles.css.
const LABEL = 24;
const TILE = 112;
const GAP = 10;
const COLUMN = 476;
const BOARD = 240;
// A hole pitch, a crossing, and a place in a column, each as so many pixels of wire.
const PITCH = 13;
const CROSSING = 90;
const STRAYED = 200;

const labelsOf = (t: Tile): Chip[] => [...t.chips, ...t.places];
const highOf = (t: Tile): number => Math.max(TILE, labelsOf(t).length * LABEL + 14);

function pullOf(group: Tile[], cables: readonly Cable[], pins: Pins): Pull {
  const rows = cables.flatMap((c) => (group.some((t) => t.ref === c.refs[0]) ? [pins.get(c.to)?.row ?? []].flat() : []));
  const up = rows.filter((r) => r === 'top').length;
  return !rows.length || (up / rows.length < 0.75 && up / rows.length > 0.25) ? 'middle' : up / rows.length >= 0.75 ? 'top' : 'bottom';
}

// Where a pin comes on the way round one side, after its labels from the top down: first the lower edge from its far
// end, then the upper edge back to its far end.
const onSide = (p: PinSpot, side: Edge, half: number): number => {
  const near = ((side === 'right' ? p.x : -p.x) + half) / (2 * half);
  return p.row === 'bottom' ? 1 + near : 3 - near;
};
// On a phone the labels are under the board, from left to right. The upper edge is reached round its nearer end.
const onRow = (p: PinSpot, half: number): number => {
  const x = (p.x + half) / (2 * half);
  return p.row === 'bottom' ? 3 - x : p.x < 0 ? 3 + x : 1 + x / 2;
};

interface Chord {
  a: number;
  b: number;
  to: string;
}
const crossed = (chords: Chord[]): number => {
  let n = 0;
  for (let i = 1; i < chords.length; i++) {
    const p = chords[i];
    for (let j = 0; j < i; j++) {
      const q = chords[j];
      if (p.to !== q.to && (p.a < q.a ? q.a < p.b && p.b < q.b : p.a < q.b && q.b < p.b)) n++;
    }
  }
  return n;
};
// A label whose second resistor goes to ground is next to the ground label, so that its short wire passes no other.
const strayed = (t: Tile, split: ReadonlySet<string>): number => {
  const ground = t.chips.findIndex((c) => c.colour === GROUND);
  return ground < 0 ? 0 : t.chips.reduce((n, c, i) => n + (split.has(c.key) ? Math.abs(i - ground) - 1 : 0), 0);
};

// The labels of a tile in the order that costs least, by moving one at a time.
function settle(list: Chip[], cost: () => number): boolean {
  let best = cost();
  let changed = false;
  for (let i = 0; i < list.length; i++) {
    for (let to = 0; to < list.length; to++) {
      if (to === i) continue;
      const [it] = list.splice(i, 1);
      list.splice(to, 0, it);
      const now = cost();
      if (now < best - 0.01) {
        best = now;
        changed = true;
        break;
      }
      list.splice(to, 1);
      list.splice(i, 0, it);
    }
  }
  return changed;
}

const copies = (tiles: readonly Tile[]): Tile[] => tiles.map((t) => ({ ...t, chips: [...t.chips], places: [...t.places] }));
const halfOf = (pins: Pins): number => Math.max(1, ...[...pins.values()].map((p) => Math.abs(p.x))) + 1;

// `pins`: by what a wire goes to, "U1.D7".
export function arrange(tiles: readonly Tile[], cables: readonly Cable[], pins: Pins, was: Was): Record<Edge, Laid[]> {
  const half = halfOf(pins);
  const split = new Set(cables.filter((c) => c.split).map((c) => c.from));
  const all = copies(tiles);
  // One that goes with another is under that.
  const group = (t: Tile): Tile[] => [t, ...all.filter((x) => x.by === t.ref && x !== t).flatMap(group)];
  const groups = all.filter((t) => !t.by || !all.some((x) => x.ref === t.by)).map(group);
  // Two that run from one battery are on one side, as long as they fit there, and the battery is under both.
  for (const c of cables) {
    const [a, b] = [c.from, c.to].map((key) => groups.find((g) => g.some((t) => labelsOf(t).some((l) => l.key === key))));
    if (!a || !b || a === b || a.length + b.length > 4) continue;
    const both = groups.filter((g) => g === a || g === b).flat();
    groups.splice(groups.indexOf(a), 1);
    groups.splice(groups.indexOf(b), 1, [...both.filter((t) => t.part), ...both.filter((t) => !t.part)]);
  }
  const wired = (g: Tile[]) => cables.some((c) => c.refs.includes(g[0].ref));
  const pulls = new Map(groups.map((g) => [g, pullOf(g, cables, pins)]));
  const sides: Sides = { left: [], right: [] };

  // Those pulled up at the top of their column, those pulled down at its foot, and the others in between.
  const spread = (list: Tile[][]) => {
    let first = 0;
    while (first < list.length && pulls.get(list[first]) === 'top') first++;
    let last = list.length;
    while (last > first && pulls.get(list[last - 1]) === 'bottom') last--;
    return (i: number): Pull => (i < first ? 'top' : i >= last ? 'bottom' : 'middle');
  };
  const cost = (): number => {
    let sum = 0;
    const at = new Map<string, { side: Edge; n: number; y: number }>();
    const highs = { left: 0, right: 0 };
    for (const side of EDGES) {
      const list = sides[side];
      const pullAt = spread(list);
      const high = list.map((g) => g.reduce((n, t) => n + highOf(t) + GAP, 0));
      const used = high.reduce((a, b) => a + b, 0);
      highs[side] = used;
      const of = (p: Pull) => high.reduce((n, h, i) => n + (pullAt(i) === p ? h : 0), 0);
      const free = Math.max(0, COLUMN - used);
      let y = -Math.max(COLUMN, used) / 2;
      // Alone in the middle they are in the middle of the column, whatever is over and under them.
      const lead = of('middle') ? Math.min(free, Math.max(0, (COLUMN - of('middle')) / 2 - of('top'))) : free;
      let n = 0;
      list.forEach((g, i) => {
        if (pullAt(i) !== 'top' && (!i || pullAt(i - 1) === 'top')) y += pullAt(i) === 'bottom' ? free : lead;
        else if (pullAt(i) === 'bottom' && pullAt(i - 1) === 'middle') y += free - lead;
        for (const t of g) {
          const labels = labelsOf(t);
          labels.forEach((c, k) => at.set(c.key, { side, n: n++, y: y + highOf(t) / 2 + (k - (labels.length - 1) / 2) * LABEL }));
          y += highOf(t) + GAP;
          sum += STRAYED * strayed(t, split);
        }
      });
    }
    // A column higher than the stage makes the page longer.
    sum += Math.max(0, highs.left - COLUMN) * 2 + Math.max(0, highs.right - COLUMN) * 2 + Math.abs(highs.left - highs.right) * 0.15;
    const chords: Record<Edge, Chord[]> = { left: [], right: [] };
    const reach: { side: Edge; row: string; x: number; to: string }[] = [];
    for (const c of cables) {
      const from = at.get(c.from);
      if (!from) continue;
      const a = from.n / 1000;
      const pin = pins.get(c.to);
      const to = at.get(c.to);
      if (pin) {
        chords[from.side].push({ a, b: onSide(pin, from.side, half), to: c.to });
        reach.push({ side: from.side, row: pin.row, x: pin.x, to: c.to });
        sum += (half + (from.side === 'right' ? -pin.x : pin.x)) * PITCH + Math.abs(from.y - (pin.row === 'top' ? -1 : 1) * (BOARD / 2 + 20));
      } else if (to?.side === from.side) {
        chords[from.side].push({ a: Math.min(a, to.n / 1000), b: Math.max(a, to.n / 1000), to: c.to });
        sum += Math.abs(from.y - to.y);
      } else if (to) sum += half * 2 * PITCH;
    }
    let n = crossed(chords.left) + crossed(chords.right);
    // Two that come from either side and go past each other.
    for (const p of reach) if (p.side === 'left') for (const q of reach) if (q.side === 'right' && p.row === q.row && p.to !== q.to && p.x > q.x) n++;
    return sum + n * CROSSING;
  };

  // The labels in the order of their pins round that side, to start with.
  const inOrder = (g: Tile[], side: Edge) => {
    const rank = (c: Chip) => {
      const to = cables.find((x) => x.from === c.key)?.to;
      const pin = to && pins.get(to);
      return pin ? onSide(pin, side, half) : 0;
    };
    for (const t of g) t.chips.sort((p, q) => rank(q) - rank(p));
  };
  const put = (g: Tile[]) => {
    const before = was.get(g[0].ref);
    let best: { cost: number; side: Edge; i: number } | undefined;
    for (const side of EDGES) {
      if (before?.wired && before.side !== side) continue;
      inOrder(g, side);
      for (let i = 0; i <= sides[side].length; i++) {
        sides[side].splice(i, 0, g);
        const now = cost() + (before && before.side !== side ? 2 * CROSSING : 0);
        if (!best || now < best.cost - 0.01) best = { cost: now, side, i };
        sides[side].splice(i, 1);
      }
    }
    inOrder(g, best!.side);
    sides[best!.side].splice(best!.i, 0, g);
  };
  // Those that have a side already first, as they are what the others come beside.
  const known = (g: Tile[]) => (was.get(g[0].ref)?.wired ? 0 : 1);
  for (const g of [...groups].sort((a, b) => known(a) - known(b))) put(g);
  for (let pass = 0; pass < 4; pass++) {
    const before = cost();
    if (groups.length > 1) {
      for (const g of groups) {
        const side = EDGES.find((e) => sides[e].includes(g))!;
        const kept = g.map((t) => [...t.chips]);
        const [i, had] = [sides[side].indexOf(g), cost()];
        sides[side].splice(i, 1);
        put(g);
        if (cost() < had - 0.01) continue;
        for (const e of EDGES) sides[e] = sides[e].filter((x) => x !== g);
        sides[side].splice(i, 0, g);
        g.forEach((t, n) => (t.chips = kept[n]));
      }
    }
    for (const t of all) {
      settle(t.chips, cost);
      settle(t.places, cost);
    }
    // What goes with a tile, in the order that suits their wires.
    for (const g of groups) for (let i = 1; i + 1 < g.length; i++) {
      if (g[i].by !== g[i + 1].by) continue;
      const had = cost();
      [g[i], g[i + 1]] = [g[i + 1], g[i]];
      if (cost() >= had - 0.01) [g[i], g[i + 1]] = [g[i + 1], g[i]];
    }
    if (cost() >= before - 0.01) break;
  }

  for (const side of EDGES) for (const g of sides[side]) if (!was.get(g[0].ref)?.wired) was.set(g[0].ref, { side, wired: wired(g) });
  for (const ref of [...was.keys()]) if (!groups.some((g) => g[0].ref === ref)) was.delete(ref);
  const laid = (side: Edge): Laid[] => {
    const pullAt = spread(sides[side]);
    return sides[side].flatMap((g, i) => g.map((t) => ({ ...t, pull: pullAt(i) })));
  };
  return { left: laid('left'), right: laid('right') };
}

// The pins of a module as its board has them in a row, each with its label: as the set the student picked lists them.
export interface PrintedPin {
  pin: string;
  label: string;
}
export function printedOn(e: CatalogEntry, picked?: string): PrintedPin[] {
  const set = labelsPicked(e, picked) ?? e.module?.sets[0];
  const names = Object.keys(set?.labels ?? {});
  // Names that are numbers come first in an object, wherever they were written: then the pins of the part say it.
  const inSet = names.some((n) => /^\d+$/.test(n)) ? [] : names;
  const all = [...inSet, ...e.pins.map((p) => p.name).filter((n) => !inSet.includes(n))];
  return all.map((pin) => ({ pin, label: labelOn(e, pin, picked) }));
}

// On a phone the labels are in a row right over the module, and read as its pins do: so they are in the order that is
// printed on it, whatever crosses then. Its places for the wires of others are where they are printed too, and those
// that are not printed as they are called come last.
export interface InRow extends Tile {
  row: (Chip & { place?: true })[];
}
export function arrangeRow(tiles: readonly Tile[], cables: readonly Cable[], pins: Pins, printed: ReadonlyMap<string, readonly PrintedPin[]>): InRow[] {
  const all = tiles.map((t): InRow => {
    const order = printed.get(t.ref) ?? [];
    const spot = (c: Chip & { place?: true }): number => {
      const n = order.findIndex((p) => (c.place ? p.label === c.label : `${t.ref}.${p.pin}` === c.key));
      return n < 0 ? order.length : n;
    };
    const row = [...t.chips, ...t.places.map((c) => ({ ...c, place: true as const }))];
    return { ...t, row: order.length ? row.sort((a, b) => spot(a) - spot(b)) : row };
  });
  // The wires of a motor are alike, so either may come first.
  const half = halfOf(pins);
  const cost = (): number => {
    const at = new Map(all.flatMap((t) => t.row).map((c, i) => [c.key, i / 1000]));
    return crossed(cables.flatMap((c): Chord[] => {
      const [a, pin] = [at.get(c.from), pins.get(c.to)];
      const b = pin ? onRow(pin, half) : at.get(c.to);
      return a === undefined || b === undefined ? [] : [{ a: Math.min(a, b), b: Math.max(a, b), to: c.to }];
    }));
  };
  for (const t of all) if (t.row.every((c) => c.label === t.row[0].label)) settle(t.row, cost);
  return all;
}
