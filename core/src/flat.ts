// Flat wires: hook-up wire cut to length that lies flat on the breadboard, as on breadboard
// computers, running along the rows and columns with square bends, around the chips. This finds the
// way for one, from anywhere a net is on the board to anywhere it has to reach: never over a hole
// with something in it, over a part or a chip, or along another flat wire. It crosses one only where
// there is no other way, or only a much longer one: it then lies on top of it.
//
// Parts that lie flat (resistors, diodes) go in after the wires, over them: a flat wire may pass
// under one, straight across it, but not along it, bend there or cross another wire there. A part
// sits better on the board than on a wire, so that is a last resort too.
//
// A flat wire lies on the board's own grid (the scale of rowY, in hole pitches): along a row or a
// column of holes, which it then covers, or in a lane with no holes, between the rails and the
// rows or down the middle of the center channel. Its ends go into holes, or into a rail, which it
// comes straight out of.

import { lineCrosses } from './bodies.ts';
import type { Footprint } from './bodies.ts';
import { BOTTOM_ROWS, TOP_ROWS, hole, isRailHoleColumn, railHalf, railHole, railY, stripKey } from './board.ts';
import type { BoardProfile, Corner, Hole, Point, RailHole, RailName, RowLetter } from './board.ts';

// The levels a flat wire lies along: the lane between the top rails and row a, rows a-e, the
// middle of the channel, rows f-j, and the lane above the bottom rails.
const LANES: readonly number[] = [-1, 0, 1, 2, 3, 4, 5.5, 7, 8, 9, 10, 11, 12];
const ROW_AT = new Map<number, RowLetter>([
  [0, 'a'],
  [1, 'b'],
  [2, 'c'],
  [3, 'd'],
  [4, 'e'],
  [7, 'f'],
  [8, 'g'],
  [9, 'h'],
  [10, 'i'],
  [11, 'j'],
]);
const TOP_LANE = 0;
const BOTTOM_LANE = LANES.length - 1;

// What a way costs, in pitches of wire: a bend as much as three pitches, since it has to be bent
// and lies less neatly. Crossing another wire costs as much as a long way round, since one then lies
// on the other, and passing under a lying part, which then sits on the wire, half of that. Lying over
// a hole costs what the placer says (nothing can go into it after).
const BEND = 3;
const CROSS = 30;
const UNDER = 15;
// No wire bends more often than this: it would be hard to bend to shape and to follow.
export const MOST_BENDS = 4;
// Half a wire's thickness and a little room, for keeping off bodies.
const MARGIN = 0.2;
// Between two grid nodes a wire is looked at as the second check looks at it (verify.ts): every
// tenth of a pitch along it, with a little room round a body. An end in a hole may be under the
// rim of a standing part, but half a pitch from that hole the wire is out from under it.
const ALONG = { step: 0.1, margin: 0.05 + 1e-6, end: 0.5 - 1e-6 };
// A stretch between two nodes that lies under a body: anywhere along it, further than that from
// its first node, from its second, or from both.
const UNDER_ANY = 1;
const UNDER_PAST_FIRST = 2;
const UNDER_PAST_SECOND = 4;
const UNDER_PAST_BOTH = 8;

// What a wire's end is in: a strip, by its key, or a rail, by its name.
export const placeOf = (p: Hole | RailHole): string => (p.kind === 'hole' ? stripKey(p) : p.rail);
export const isStrip = (place: string): boolean => place.includes(':');

export interface FlatRoute {
  from: Hole | RailHole;
  to: Hole | RailHole;
  // The bends between the two ends, in order from `from`.
  corners: Corner[];
  crossings: number;
  // Holes under the wire, and a rail's hole it passes over to reach its own rail: nothing can go
  // into them afterwards.
  under: Point[];
  cost: number;
  // The grid nodes it goes through, for laying it down.
  nodes: number[];
}

export interface FlatAsk {
  // The places it can start from and those it has to reach one of, by placeOf.
  from: ReadonlySet<string>;
  to: ReadonlySet<string>;
  // The first column it may lie in: the bridges between the rails keep those before it to themselves.
  minCol?: number;
  // What a wire from strip to strip costs more.
  offRails?: number;
  // What an end in this hole of a rail costs more.
  railCost?: (p: RailHole) => number;
  // No wire longer than this, in pitches.
  within?: number;
}

const laneOfRow = (row: RowLetter): number => LANES.findIndex((y) => ROW_AT.get(y) === row);

type Dir = 0 | 1 | 2 | 3; // along +col, -col, down (+y), up (-y)
const STEP: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
// How a wire goes through a grid node, and under a lying part: along a row, across it, or ends,
// bends or is crossed there.
const H = 1;
const V = 2;
const X = 3;
const across = (d: number) => (d < 2 ? H : V);

// The other rail of the same half: a wire into the outer rail passes over the inner one's hole in
// the same column. Which one is outer depends on the student's board, so both count.
const otherRail = (rail: RailName): RailName => (rail.endsWith('+') ? (rail.replace('+', '-') as RailName) : (rail.replace('-', '+') as RailName));

// The costs and the values side by side, and the cost and value last popped.
class Heap {
  private costs: number[] = [];
  private values: number[] = [];
  cost = 0;
  value = 0;
  get size(): number {
    return this.costs.length;
  }
  private swap(i: number, k: number): void {
    const c = this.costs;
    const v = this.values;
    const ci = c[i];
    const vi = v[i];
    c[i] = c[k];
    v[i] = v[k];
    c[k] = ci;
    v[k] = vi;
  }
  push(cost: number, value: number): void {
    const c = this.costs;
    c.push(cost);
    this.values.push(value);
    let i = c.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (c[up] <= c[i]) break;
      this.swap(up, i);
      i = up;
    }
  }
  pop(): void {
    const c = this.costs;
    this.cost = c[0];
    this.value = this.values[0];
    const lastCost = c.pop()!;
    const lastValue = this.values.pop()!;
    if (c.length) {
      c[0] = lastCost;
      this.values[0] = lastValue;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < c.length && c[l] < c[m]) m = l;
        if (r < c.length && c[r] < c[m]) m = r;
        if (m === i) break;
        this.swap(m, i);
        i = m;
      }
    }
  }
}

export class FlatRouter {
  private readonly board: BoardProfile;
  private readonly cols: number;
  // Grid nodes under a body, which no wire can lie under.
  private readonly underBody: Uint8Array;
  // For each node, the stretch from it to the next column (even) and to the next lane (odd): where
  // it lies under a body, as UNDER_ANY and the rest say.
  private readonly stretchUnder: Uint8Array;
  // How a laid wire goes through a node: 'h' along it, 'v' across it, 'x' where it ends, bends or
  // is crossed already: nothing more can go through there.
  private readonly used: Uint8Array;
  // Grid nodes under a lying part, between its legs, and which way the part lies: 'h' along a
  // row, so a wire crosses it down the column; 'v' across the channel.
  private readonly underPart: Uint8Array;

  // Whether a wire's end can go into a hole.
  private readonly free: (p: Point) => boolean;
  // What lying over a hole or a rail's hole costs, or undefined if nothing can lie over it:
  // something is in it, or a body lies over it, or it is a hole that a wire still needs.
  private readonly over: (p: Point) => number | undefined;
  // What it said for each hole of the grid, until something on the board changes (forget): NaN not
  // asked yet, -1 nothing can lie over it.
  private readonly overHole: Float64Array;
  // For each way of being at a node, the least cost there so far and where from, in the search that
  // set it last (searched): kept from one search to the next.
  private readonly best: Float64Array;
  private readonly came: Int32Array;
  private readonly searched: Uint32Array;
  private search = 0;

  // bodies: what no wire lies under (chips, standing parts); lying: the legs of the parts lying
  // flat, which a wire may pass under.
  constructor(board: BoardProfile, free: (p: Point) => boolean, over: (p: Point) => number | undefined, bodies: Footprint[], lying: readonly (readonly [Hole, Hole])[] = []) {
    this.free = free;
    this.over = over;
    this.board = board;
    this.cols = board.columns;
    this.underBody = new Uint8Array(LANES.length * (this.cols + 1));
    this.stretchUnder = new Uint8Array(LANES.length * (this.cols + 1) * 2);
    this.overHole = new Float64Array(LANES.length * (this.cols + 1)).fill(NaN);
    this.used = new Uint8Array(LANES.length * (this.cols + 1));
    this.underPart = new Uint8Array(LANES.length * (this.cols + 1));
    const states = LANES.length * (this.cols + 1) * 4;
    this.best = new Float64Array(states);
    this.came = new Int32Array(states);
    this.searched = new Uint32Array(states);
    // How far each body reaches, with more room round it than any look below gives it.
    const room = 2 * MARGIN;
    const reach = bodies.map((fp) => {
      const box = fp.shape === 'circle' ? { minX: fp.x - fp.r, maxX: fp.x + fp.r, minZ: fp.z - fp.r, maxZ: fp.z + fp.r } : fp;
      return { fp, left: box.minX - room, right: box.maxX + room, top: box.minZ - room, bottom: box.maxZ + room };
    });
    for (let lane = 0; lane < LANES.length; lane++) {
      for (let col = 1; col <= this.cols; col++) {
        // Only a body near this node can be over it, or over the stretches from it.
        const [y, next] = [LANES[lane], LANES[Math.min(lane + 1, LANES.length - 1)]];
        const near = reach.filter((b) => col + 1 > b.left && col < b.right && next > b.top && y < b.bottom).map((b) => b.fp);
        if (!near.length) continue;
        if (near.some((fp) => lineCrosses(fp, col, y, col, y, MARGIN))) this.underBody[this.node(col, lane)] = 1;
        for (const down of [0, 1]) {
          if (down ? lane + 1 >= LANES.length : col + 1 > this.cols) continue;
          const length = down ? next - y : 1;
          let under = 0;
          for (let i = 0; i * ALONG.step <= length + 1e-9; i++) {
            const t = i * ALONG.step;
            const x = col + (down ? 0 : t);
            const z = y + (down ? t : 0);
            if (!near.some((fp) => lineCrosses(fp, x, z, x, z, ALONG.margin))) continue;
            const pastFirst = t >= ALONG.end;
            const pastSecond = length - t >= ALONG.end;
            under |= UNDER_ANY | (pastFirst ? UNDER_PAST_FIRST : 0) | (pastSecond ? UNDER_PAST_SECOND : 0) | (pastFirst && pastSecond ? UNDER_PAST_BOTH : 0);
          }
          this.stretchUnder[this.node(col, lane) * 2 + down] = under;
        }
      }
    }
    for (const [p, q] of lying) {
      if (p.row === q.row) {
        for (let col = Math.min(p.col, q.col) + 1; col < Math.max(p.col, q.col); col++) this.underPart[this.node(col, laneOfRow(p.row))] = H;
      } else if (p.col === q.col) {
        const [l0, l1] = [laneOfRow(p.row), laneOfRow(q.row)].sort((x, y) => x - y);
        for (let lane = l0 + 1; lane < l1; lane++) this.underPart[this.node(p.col, lane)] = V;
      }
    }
  }

  // Something went into a hole or over one: ask again.
  forget(): void {
    this.overHole.fill(NaN);
  }

  // Every wire taken up again, for another go at them.
  clear(): void {
    this.used.fill(0);
    this.forget();
  }

  private node(col: number, lane: number): number {
    return lane * (this.cols + 1) + col;
  }

  private colOf(n: number): number {
    return n % (this.cols + 1);
  }

  private laneOf(n: number): number {
    return Math.floor(n / (this.cols + 1));
  }

  private holeAt(n: number): Point | undefined {
    const row = ROW_AT.get(LANES[this.laneOf(n)]);
    return row ? hole(this.colOf(n), row) : undefined;
  }

  // Where a wire's end in a rail meets the grid: it comes straight out of the rail into the lane next
  // to it, over the other rail's hole in its column, which has to be empty.
  private railEnds(rail: RailName, minCol: number): { p: RailHole; node: number }[] {
    const top = railHalf(rail) === 'top';
    const out: { p: RailHole; node: number }[] = [];
    for (let col = minCol; col <= this.cols; col++) {
      const p = railHole(rail, col);
      const node = this.node(col, top ? TOP_LANE : BOTTOM_LANE);
      if (!isRailHoleColumn(this.board, col) || this.underBody[node] || !this.free(p) || this.over(railHole(otherRail(rail), col)) === undefined) continue;
      out.push({ p, node });
    }
    return out;
  }

  private stripEnds(strip: string): { p: Hole; node: number }[] {
    const [half, col] = strip.split(':');
    return (half === 'top' ? TOP_ROWS : BOTTOM_ROWS)
      .map((row) => ({ p: hole(Number(col), row), node: this.node(Number(col), laneOfRow(row)) }))
      .filter(({ p, node }) => !this.used[node] && this.free(p));
  }

  // The best wire from one of these places to one of those, or none.
  join({ from, to, minCol = 1, offRails = 0, railCost, within = Infinity }: FlatAsk): FlatRoute | undefined {
    const search = ++this.search;
    const { searched, best, came } = this;
    const heap = new Heap();
    // Where it can end: in holes, and out of the lane next to a rail into it.
    const holes = new Map<number, Hole>();
    const rails = new Map<number, { p: RailHole; more: number }[]>();
    const cols: number[] = [];
    let anyRail = false;
    for (const place of to) {
      if (isStrip(place)) {
        for (const { p, node } of this.stripEnds(place)) holes.set(node, p);
        cols.push(Number(place.slice(place.indexOf(':') + 1)));
      } else {
        for (const { p, node } of this.railEnds(place as RailName, minCol)) rails.set(node, [...(rails.get(node) ?? []), { p, more: (railCost?.(p) ?? 0) + this.stub(p) }]);
        anyRail = true;
      }
    }
    // The least that is left: along the row to the nearest column it can end in.
    const left = Array.from({ length: this.cols + 1 }, (_, x) => (anyRail ? 0 : Math.min(...cols.map((c) => Math.abs(c - x)))));
    const starts = new Map<number, Hole | RailHole>();
    const seed = (p: Hole | RailHole, node: number, dir: Dir, cost: number) => {
      const s = node * 4 + dir;
      if (searched[s] === search && best[s] <= cost) return;
      searched[s] = search;
      best[s] = cost;
      came[s] = -1;
      starts.set(s, p);
      heap.push(cost + left[this.colOf(node)], s);
    };
    for (const place of from) {
      if (isStrip(place)) for (const { p, node } of this.stripEnds(place)) for (const d of [0, 1, 2, 3] as Dir[]) seed(p, node, d, 0);
      else for (const { p, node } of this.railEnds(place as RailName, minCol)) if (!this.used[node] || this.used[node] === H) seed(p, node, railHalf(p.rail) === 'top' ? 2 : 3, this.stub(p) + (railCost?.(p) ?? 0) + (this.used[node] ? CROSS : 0));
    }

    // The best end so far: the way there, the hole, and for one in a hole the last step into it.
    let end: { cost: number; s: number; p: Hole | RailHole; node?: number; dir: Dir } | undefined;
    while (heap.size) {
      heap.pop();
      const f = heap.cost;
      const s = heap.value;
      if (end && f >= end.cost) break;
      const n = s >> 2;
      const dir = (s & 3) as Dir;
      const g = best[s];
      if (f - left[this.colOf(n)] > g + 1e-9) continue;
      const start = came[s] === -1 ? starts.get(s) : undefined;
      const here = this.used[n];
      const fromStrip = start?.kind === 'hole';
      for (const { p, more } of rails.get(n) ?? []) {
        // On out into the rail: a bend if it came along the lane, which can't be on another wire.
        const exit: Dir = railHalf(p.rail) === 'top' ? 3 : 2;
        if (dir === (exit ^ 1) || (dir !== exit && here)) continue;
        const cost = g + more + (dir === exit ? 0 : BEND);
        if (!end || cost < end.cost) end = { cost, s, p, dir: exit };
      }
      for (let d = 0 as Dir; d < 4; d++) {
        if (d === (dir ^ 1)) continue;
        // Out of a hole it can go any way at once; each is a start of its own.
        const turning = d !== dir;
        if (turning && (fromStrip || here || this.underPart[n])) continue;
        const col = this.colOf(n) + STEP[d][0];
        const lane = this.laneOf(n) + STEP[d][1];
        if (col < minCol || col > this.cols || lane < 0 || lane >= LANES.length) continue;
        const m = this.node(col, lane);
        const forward = d === 0 || d === 2;
        const stretch = this.stretchUnder[(forward ? n : m) * 2 + (d < 2 ? 0 : 1)];
        const step = g + Math.abs(LANES[lane] - LANES[this.laneOf(n)]) + Math.abs(STEP[d][0]) + (turning ? BEND : 0);
        // Not on under a body between the two nodes, but for the half pitch next to its own end.
        const blocked = (ownN: boolean, ownM: boolean): boolean => {
          if (!stretch) return false;
          const [first, second] = forward ? [ownN, ownM] : [ownM, ownN];
          return !!(stretch & (first && second ? UNDER_PAST_BOTH : first ? UNDER_PAST_FIRST : second ? UNDER_PAST_SECOND : UNDER_ANY));
        };
        // Its own end in a hole is free, even under the rim of a standing part.
        const goal = holes.get(m);
        if (goal && !blocked(fromStrip, true)) {
          const cost = step + (this.offRail(s, starts) ? offRails : 0);
          if (!end || cost < end.cost) end = { cost, s, p: goal, node: m, dir: d as Dir };
        }
        if (blocked(fromStrip, false) || this.underBody[m]) continue;
        const use = this.used[m];
        if (use === X || use === across(d)) continue;
        // Under a lying part only straight across it, and over no other wire.
        const part = this.underPart[m];
        if (part && (part === across(d) || use)) continue;
        let extra = this.overHole[m];
        if (Number.isNaN(extra)) {
          const at = this.holeAt(m);
          extra = this.overHole[m] = at ? (this.over(at) ?? -1) : 0;
        }
        if (extra < 0) continue;
        const cost = step + extra + (part ? UNDER : 0) + (use ? CROSS : 0);
        const t = m * 4 + d;
        if (searched[t] !== search) {
          searched[t] = search;
          best[t] = Infinity;
        }
        if (cost < best[t] - 1e-9) {
          best[t] = cost;
          came[t] = s;
          heap.push(cost + left[col], t);
        }
      }
    }
    if (!end) return undefined;

    // Back from the end: the nodes and the bends.
    const path: number[] = [];
    for (let s = end.s; s >= 0; s = came[s]) path.push(s);
    path.reverse();
    const first = starts.get(path[0])!;
    const nodes = path.map((s) => s >> 2);
    const dirs = path.map((s) => (s & 3) as Dir);
    if (end.node !== undefined) nodes.push(end.node);
    dirs.push(end.dir);
    const corners: Corner[] = [];
    // The way into each node, and the way on from it: where they differ, it bends.
    for (let i = 0; i < nodes.length; i++) {
      if (i === nodes.length - 1 && end.node !== undefined) break;
      if (i === 0 && first.kind === 'hole') continue;
      if (dirs[i + 1] !== dirs[i]) corners.push({ col: this.colOf(nodes[i]), y: LANES[this.laneOf(nodes[i])] });
    }
    const crossings = nodes.filter((n) => this.used[n]).length;
    const under: Point[] = nodes.slice(first.kind === 'hole' ? 1 : 0, end.node === undefined ? undefined : -1).flatMap((n) => this.holeAt(n) ?? []);
    for (const p of [first, end.p]) if (p.kind === 'rail') under.push(railHole(otherRail(p.rail), p.col));
    const route: FlatRoute = { from: first, to: end.p, corners, crossings, under, cost: end.cost, nodes };
    return corners.length > MOST_BENDS || this.lengthOf(route) > within ? undefined : route;
  }

  // How far a rail lies from the lane next to it.
  private stub(p: RailHole): number {
    return Math.abs(railY(p.rail) - LANES[railHalf(p.rail) === 'top' ? TOP_LANE : BOTTOM_LANE]);
  }

  // Whether this way came out of a hole, not out of a rail.
  private offRail(s: number, starts: ReadonlyMap<number, Hole | RailHole>): boolean {
    let at = s;
    while (this.came[at] >= 0) at = this.came[at];
    return starts.get(at)!.kind === 'hole';
  }

  private lengthOf({ from, to, nodes }: FlatRoute): number {
    let length = 0;
    for (let i = 1; i < nodes.length; i++) length += Math.abs(this.colOf(nodes[i]) - this.colOf(nodes[i - 1])) + Math.abs(LANES[this.laneOf(nodes[i])] - LANES[this.laneOf(nodes[i - 1])]);
    for (const p of [from, to]) if (p.kind === 'rail') length += this.stub(p);
    return length;
  }

  // The straight wire down a column from a rail of one side to one of the other, over no wire or
  // part, or none.
  bridge(from: RailHole, to: RailHole): FlatRoute | undefined {
    const nodes = LANES.map((_, lane) => this.node(from.col, lane));
    const clear = nodes.every((n) => {
      const at = this.holeAt(n);
      return !this.used[n] && !this.underBody[n] && !this.underPart[n] && !this.stretchUnder[n * 2 + 1] && (!at || this.over(at) !== undefined);
    });
    if (!clear || ![from, to].every((p) => this.free(p) && this.over(railHole(otherRail(p.rail), p.col)) !== undefined)) return undefined;
    const under: Point[] = [...nodes.flatMap((n) => this.holeAt(n) ?? []), ...[from, to].map((p) => railHole(otherRail(p.rail), p.col))];
    return { from, to, corners: [], crossings: 0, under, cost: 0, nodes: railHalf(from.rail) === 'top' ? nodes : nodes.reverse() };
  }

  // Lays a wire down: nothing can go along it or bend on it any more, and only across it. An end
  // in a hole takes its node; one out of a rail lies across the lane there.
  lay(route: FlatRoute): void {
    const { nodes } = route;
    const railEnds = [route.from.kind === 'rail', route.to.kind === 'rail'];
    const isCorner = new Set(route.corners.map((c) => this.node(c.col, LANES.indexOf(c.y))));
    nodes.forEach((n, i) => {
      const end = i === 0 || i === nodes.length - 1;
      const inHole = (i === 0 && !railEnds[0]) || (i === nodes.length - 1 && !railEnds[1]);
      const prev = nodes[Math.max(0, i - 1)];
      const next = nodes[Math.min(nodes.length - 1, i + 1)];
      const dir = end && !inHole ? V : this.laneOf(prev) === this.laneOf(next) ? H : V;
      this.used[n] = inHole || isCorner.has(n) || this.used[n] ? X : dir;
    });
  }
}
