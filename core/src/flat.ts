// Flat wires: wires cut to length that lie flat on the breadboard, as on breadboard computers,
// running along the rows and columns with square bends. This finds the way for one, around what
// is already on the board: it never lies over a hole with something in it, over a part or a chip,
// or along another flat wire, and it crosses one only where it has to.
//
// Parts that lie flat (resistors, diodes) go in after the wires, over them: a flat wire may pass
// under one, straight across it, but not along it, bend there or cross another wire there.
//
// A flat wire lies on the board's own grid (the scale of rowY, in hole pitches): along a row or a
// column of holes, which it then covers, or in a lane with no holes, between the rails and the
// rows or down the middle of the center channel. Its ends go into holes, or into a rail, which it
// comes straight out of.

import { lineCrosses } from './bodies.ts';
import type { Footprint } from './bodies.ts';
import { hole, isRailHoleColumn, railHalf, railHole, railY } from './board.ts';
import type { BoardProfile, Corner, Hole, Point, RailName, RowLetter } from './board.ts';

// The levels a flat wire lies along: the lane between the top rails and row a, rows a-e, the
// middle of the channel, rows f-j, and the lane above the bottom rails.
export const LANES: readonly number[] = [-1, 0, 1, 2, 3, 4, 5.5, 7, 8, 9, 10, 11, 12];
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

// What a way costs, in pitches of wire: a bend as much as three pitches, since it has to be
// bent and lies less neatly, and crossing another wire most, since one then lies on the other.
// Lying over a hole costs what the placer says (nothing can go into it after).
const BEND = 3;
const CROSS = 4;
// Passing under a lying part: the part then sits on the wire, so a short way round is better.
const UNDER = 2;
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

export interface FlatRoute {
  // The bends between the two ends, in order from `from`.
  corners: Corner[];
  // The whole length lying on the board, ends to ends, in pitches.
  length: number;
  bends: number;
  crossings: number;
  // Holes under the wire, and a rail's hole it passes over to reach its own rail: nothing can go
  // into them afterwards.
  under: Point[];
  cost: number;
  // The grid nodes it goes through, for laying it down, and which of its ends are in a rail.
  nodes: number[];
  railEnds: [boolean, boolean];
}

// Where an end meets the grid, on the rows' scale. A rail's y depends on the order of the rails on
// the student's board, so the way to a rail is worked out only to the lane next to it.
const laneY = (p: Point): number => (p.kind === 'hole' ? LANES[laneOfRow(p.row)] : p.kind === 'rail' ? LANES[railHalf(p.rail) === 'top' ? TOP_LANE : BOTTOM_LANE] : p.y);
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
  constructor(board: BoardProfile, over: (p: Point) => number | undefined, bodies: Footprint[], lying: readonly (readonly [Hole, Hole])[] = []) {
    this.over = over;
    this.board = board;
    this.cols = board.columns;
    this.underBody = new Uint8Array(LANES.length * (this.cols + 1));
    this.stretchUnder = new Uint8Array(LANES.length * (this.cols + 1) * 2);
    this.overHole = new Float64Array(LANES.length * (this.cols + 1)).fill(NaN);
    this.used = new Uint8Array(LANES.length * (this.cols + 1));
    this.underPart = new Uint8Array(LANES.length * (this.cols + 1));
    // One more way: in the rail at the far end.
    const states = LANES.length * (this.cols + 1) * 4 + 1;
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

  // Where a wire's end meets the grid, and the way it has to leave it: a rail's wire comes
  // straight out of the rail into the lane next to it.
  private endOf(p: Point): { node: number; dir?: Dir } | undefined {
    if (p.kind === 'hole') return { node: this.node(p.col, laneOfRow(p.row)) };
    if (p.kind === 'rail') {
      if (!isRailHoleColumn(this.board, p.col)) return undefined;
      return railHalf(p.rail) === 'top' ? { node: this.node(p.col, TOP_LANE), dir: 2 } : { node: this.node(p.col, BOTTOM_LANE), dir: 3 };
    }
    return undefined;
  }

  // The least a way between these ends could cost, for trying the likeliest ends first.
  bound(from: Point, to: Point): number {
    return Math.abs(from.col - to.col) + Math.abs(laneY(from) - laneY(to));
  }

  // The best way from one point to the other, or none. Wires into the first columns are only for
  // the bridges between the rails, which keep those columns to themselves: minCol keeps the rest
  // out of them.
  route(from: Point, to: Point, minCol = 1): FlatRoute | undefined {
    const a = this.endOf(from);
    const b = this.endOf(to);
    if (!a || !b || a.node === b.node) return undefined;
    // Out of a rail there is no hole of its own in the lane: nothing of it lies under a body.
    if (from.kind !== 'hole' && this.underBody[a.node]) return undefined;
    // A rail's wire passes over the other rail's hole in its column: it has to be empty.
    for (const p of [from, to]) if (p.kind === 'rail' && this.over(railHole(otherRail(p.rail), p.col)) === undefined) return undefined;
    // An end in a hole is the wire's own. One in the lane next to a rail lies across that lane,
    // over a wire lying along it if there is one, but nothing else.
    for (const [end, p] of [
      [a, from],
      [b, to],
    ] as const) {
      const use = this.used[end.node];
      if (p.kind === 'hole' ? use : use && use !== H) return undefined;
    }

    // Into a rail, the wire leaves the lane the way it came out of the rail at the other end.
    const exit = b.dir === undefined ? undefined : ((b.dir ^ 1) as Dir);
    const gx = this.colOf(b.node);
    const gy = LANES[this.laneOf(b.node)];
    const h = (n: number) => Math.abs(this.colOf(n) - gx) + Math.abs(LANES[this.laneOf(n)] - gy);
    const GOAL = this.best.length - 1;
    const search = ++this.search;
    const { searched } = this;
    const best = this.best;
    const came = this.came;
    // Not reached yet in this search: Infinity, from nowhere.
    const reach = (t: number) => {
      if (searched[t] !== search) {
        searched[t] = search;
        best[t] = Infinity;
        came[t] = -1;
      }
    };
    reach(GOAL);
    const heap = new Heap();
    const seed = (dir: Dir) => {
      const s = a.node * 4 + dir;
      reach(s);
      best[s] = 0;
      heap.push(h(a.node), s);
    };
    if (a.dir !== undefined) seed(a.dir);
    else for (const d of [0, 1, 2, 3] as Dir[]) seed(d);

    let done = false;
    while (heap.size) {
      heap.pop();
      const f = heap.cost;
      const s = heap.value;
      if (s === GOAL) {
        done = true;
        break;
      }
      const n = s >> 2;
      const dir = (s & 3) as Dir;
      const g = best[s];
      if (f - h(n) > g + 1e-9) continue;
      const here = this.used[n];
      if (n === b.node) {
        if (exit === undefined) {
          done = true;
          came[GOAL] = s;
          best[GOAL] = g;
          break;
        }
        // On out into the rail: a bend if it came along the lane, which can't be on another wire.
        if (dir === exit || !here) {
          const cost = g + (dir === exit ? 0 : BEND);
          if (cost < best[GOAL]) {
            best[GOAL] = cost;
            came[GOAL] = s;
            heap.push(cost, GOAL);
          }
        }
      }
      for (let d = 0; d < 4; d++) {
        if (d === (dir ^ 1)) continue;
        const turning = d !== dir;
        // No bend on a node another wire goes through, or under a part.
        if (turning && (here || this.underPart[n])) continue;
        const col = this.colOf(n) + STEP[d][0];
        const lane = this.laneOf(n) + STEP[d][1];
        if (col < minCol || col > this.cols || lane < 0 || lane >= LANES.length) continue;
        const m = this.node(col, lane);
        // Not on under a body between the two nodes, but for the half pitch next to its own end.
        const forward = d === 0 || d === 2;
        const stretch = this.stretchUnder[(forward ? n : m) * 2 + (d < 2 ? 0 : 1)];
        if (stretch) {
          const ownN = n === a.node && from.kind === 'hole';
          const ownM = m === b.node && to.kind === 'hole';
          const [first, second] = forward ? [ownN, ownM] : [ownM, ownN];
          if (stretch & (first && second ? UNDER_PAST_BOTH : first ? UNDER_PAST_FIRST : second ? UNDER_PAST_SECOND : UNDER_ANY)) continue;
        }
        let cost = g + Math.abs(LANES[lane] - LANES[this.laneOf(n)]) + Math.abs(STEP[d][0]) + (turning ? BEND : 0);
        // Its own end in a hole is free, even under the rim of a standing part; nothing else is.
        if (!(m === b.node && to.kind === 'hole')) {
          if (this.underBody[m]) continue;
          const use = this.used[m];
          if (use === X || use === across(d)) continue;
          // Under a lying part only straight across it, and over no other wire.
          const part = this.underPart[m];
          if (part && (part === across(d) || use)) continue;
          if (part) cost += UNDER;
          let extra = this.overHole[m];
          if (Number.isNaN(extra)) {
            const at = this.holeAt(m);
            extra = this.overHole[m] = at ? (this.over(at) ?? -1) : 0;
          }
          if (extra < 0) continue;
          cost += extra;
          if (use) cost += CROSS;
        }
        const t = m * 4 + d;
        reach(t);
        if (cost < best[t] - 1e-9) {
          best[t] = cost;
          came[t] = s;
          heap.push(cost + h(m), t);
        }
      }
    }
    if (!done) return undefined;

    // Back from the end: the nodes and the bends.
    const path: number[] = [];
    for (let s = came[GOAL]; s >= 0; s = came[s]) path.push(s);
    path.reverse();
    const nodes = path.map((s) => s >> 2);
    const dirs = path.map((s) => s & 3);
    const corners: Corner[] = [];
    const corner = (n: number) => corners.push({ col: this.colOf(n), y: LANES[this.laneOf(n)] });
    // Out of a rail it can bend at once, in the lane.
    if (a.dir !== undefined && nodes.length > 1 && dirs[1] !== a.dir) corner(nodes[0]);
    for (let i = 1; i < nodes.length - 1; i++) if (dirs[i + 1] !== dirs[i]) corner(nodes[i]);
    if (exit !== undefined && dirs[dirs.length - 1] !== exit) corner(b.node);
    // Lane nodes at a rail's end count as crossed too, if a wire lies along the lane there.
    const crossings = nodes.filter((n, i) => this.used[n] && !((i === 0 && from.kind === 'hole') || (i === nodes.length - 1 && to.kind === 'hole'))).length;
    let length = 0;
    for (let i = 1; i < nodes.length; i++) length += Math.abs(this.colOf(nodes[i]) - this.colOf(nodes[i - 1])) + Math.abs(LANES[this.laneOf(nodes[i])] - LANES[this.laneOf(nodes[i - 1])]);
    for (const [p, n] of [
      [from, nodes[0]],
      [to, nodes[nodes.length - 1]],
    ] as const) {
      if (p.kind === 'rail') length += Math.abs(railY(p.rail) - LANES[this.laneOf(n)]);
    }
    const under: Point[] = nodes.slice(1, -1).flatMap((n) => this.holeAt(n) ?? []);
    for (const p of [from, to]) if (p.kind === 'rail') under.push(railHole(otherRail(p.rail), p.col));
    return { corners, length, bends: corners.length, crossings, under, cost: best[GOAL], nodes, railEnds: [from.kind === 'rail', to.kind === 'rail'] };
  }

  // Lays a wire down: nothing can go along it or bend on it any more, and only across it. An end
  // in a hole takes its node; one out of a rail lies across the lane there.
  lay(route: FlatRoute): void {
    const { nodes, railEnds } = route;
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
