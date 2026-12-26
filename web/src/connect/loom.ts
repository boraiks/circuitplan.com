// The wires of the bench as lines with round corners, in lanes beside the board and never over it, as in a tidy
// loom. All that go to one pin from one side share a lane, so the ground wires of five modules are one line that
// branches, not five. A wire takes the lanes where it is short and crosses few others; one whose label is above the
// board or below it goes straight over to its pin.

export interface Pt {
  x: number;
  y: number;
}
export type Side = 'left' | 'right';
// An end at a tile: which side of the board the tile is on.
export interface ChipEnd extends Pt {
  side: Side;
}
export interface PinEnd extends Pt {
  pin: string;
  row: 'top' | 'bottom';
}
export interface Strand {
  key: string;
  from: ChipEnd;
  to: ChipEnd | PinEnd;
}
// The board on the bench, and the room there is around it for lanes.
export interface Room {
  board: { x0: number; y0: number; x1: number; y1: number };
  // Between the board and the tiles.
  left: [number, number];
  right: [number, number];
  // Above the board, and under it.
  above: [number, number];
  below: [number, number];
}

const stepsOf = (line: Pt[]): number[] => line.slice(2, -1).map((b, i) => Math.abs(b.x - line[i + 1].x) + Math.abs(b.y - line[i + 1].y));
const kinksOf = (line: Pt[]): number => stepsOf(line).filter((d) => d < BEND - 0.01).length;
const smallOf = (line: Pt[]): number => stepsOf(line).reduce((n, d) => n + Math.max(0, STEP_UP - d), 0);
const isPin = (e: ChipEnd | PinEnd): e is PinEnd => 'pin' in e;
// The nearest a lane is to the board or a tile, how far apart two of them are, and how close two lines that go the
// same way may come end to end.
export const EDGE = 9;
export const STEP = 8;
const APART = 10;
// Where there is no other way a lane is this near.
const NEAR = 6;
// Closer together where a wire that goes straight over needs the room.
const STEPS = [STEP, 6.5, 5.5];
// Each as so many pixels of wire: a crossing, a corner, two wires on one line, and two closer than lanes are.
const CROSSING = 90;
const CORNER = 12;
const ON_ONE = 5000;
const CLOSE = 60;
// The least there is between two corners of a wire. Closer they look like a kink: then the lane is moved to where its
// label or pin is, and there is no corner, or as far as this from it.
export const BEND = 12;
const KINK = 20000;
// Up to here it is a small step, which is better level too, but not for one more crossing.
const STEP_UP = 22;
const SMALL = 6;

type Axis = 'left' | 'right' | 'above' | 'below';
// The wires that share a lane, the lanes they take in turn, and how far from the board each of those is.
interface Net {
  id: string;
  // What it goes to: two nets that come from either side to one pin may touch.
  to: string;
  axes: Axis[];
  at: number[];
  // Straight over from its label: that lane is where the label is.
  straight: number[];
  // The lanes that run along labels or pins of its own, and how far from the board those are: a lane is level with
  // one, or clear of it.
  beside: { i: number; far: number[] }[];
  draw: (at: number[]) => Pt[][];
  // The same with its pieces and what it costs by itself. Kept: the same places are tried again and again.
  look: (at: number[]) => Look;
}
interface Look {
  lines: Pt[][];
  pieces: Pieces;
  length: number;
}
// Those that are level and those up and down, each as three numbers in a row: where it is, from and to. And how far all
// of them reach: two nets that are nowhere near each other need no closer look.
interface Pieces {
  level: number[];
  up: number[];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
interface Piece {
  // Up and down at `at`, or level at that height, from one end to the other.
  up: boolean;
  at: number;
  from: number;
  to: number;
}

// The points without those that are on the line between their neighbours.
export function tidy(points: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const q = out.at(-1);
    if (q && Math.abs(q.x - p.x) < 0.01 && Math.abs(q.y - p.y) < 0.01) continue;
    const o = out.at(-2);
    if (o && q && ((o.x === q.x && q.x === p.x) || (o.y === q.y && q.y === p.y))) out.pop();
    out.push(p);
  }
  return out;
}
function piecesOf(lines: Pt[][]): Piece[] {
  const all: Piece[] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const up = a.x === b.x;
      const [p, q] = up ? [a.y, b.y] : [a.x, b.x];
      if (p !== q) all.push({ up, at: up ? a.x : a.y, from: Math.min(p, q), to: Math.max(p, q) });
    }
  }
  // What several of them share is there once.
  const out: Piece[] = [];
  for (const p of all.sort((a, b) => Number(a.up) - Number(b.up) || a.at - b.at || a.from - b.from)) {
    const last = out.at(-1);
    if (last && last.up === p.up && last.at === p.at && p.from <= last.to) last.to = Math.max(last.to, p.to);
    else out.push(p);
  }
  return out;
}
function packed(all: Piece[]): Pieces {
  const out: Pieces = { level: [], up: [], x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  for (const { up, at, from, to } of all) {
    (up ? out.up : out.level).push(at, from, to);
    const [x0, x1, y0, y1] = up ? [at, at, from, to] : [from, to, at, at];
    out.x0 = Math.min(out.x0, x0);
    out.x1 = Math.max(out.x1, x1);
    out.y0 = Math.min(out.y0, y0);
    out.y1 = Math.max(out.y1, y1);
  }
  return out;
}
// What it costs that these two are both there. This runs a million times for twelve modules: hence the plain loops.
function onOne(a: number[], b: number[]): number {
  let n = 0;
  for (let i = 0; i < a.length; i += 3) for (let k = 0; k < b.length; k += 3) {
    const apart = a[i] - b[k];
    if (apart < 3.5 && apart > -3.5 && a[i + 1] < b[k + 2] + 4 && b[k + 1] < a[i + 2] + 4) n++;
  }
  return n;
}
// By how much two that run side by side are nearer than the least step between two lanes.
function closeness(a: number[], b: number[]): number {
  const least = STEPS.at(-1)!;
  let n = 0;
  for (let i = 0; i < a.length; i += 3) for (let k = 0; k < b.length; k += 3) {
    const apart = Math.abs(a[i] - b[k]);
    if (apart < least - 0.01 && a[i + 1] < b[k + 2] + 4 && b[k + 1] < a[i + 2] + 4) n += least - apart;
  }
  return n;
}
function crossings(a: number[], b: number[]): number {
  let n = 0;
  for (let i = 0; i < a.length; i += 3) for (let k = 0; k < b.length; k += 3) {
    if (a[i] > b[k + 1] - 1 && a[i] < b[k + 2] + 1 && b[k] > a[i + 1] - 1 && b[k] < a[i + 2] + 1) n++;
  }
  return n;
}
function clash(a: Pieces, b: Pieces): number {
  if (a.x0 > b.x1 + 4 || b.x0 > a.x1 + 4 || a.y0 > b.y1 + 4 || b.y0 > a.y1 + 4) return 0;
  return ON_ONE * (onOne(a.level, b.level) + onOne(a.up, b.up)) + CROSSING * (crossings(a.level, b.up) + crossings(a.up, b.level));
}

// Whatever a lane could not be moved clear of: the wire starts or ends that much further along the edge of its label.
function unbent(line: Pt[]): Pt[] {
  if (line.length < 4 || !kinksOf(line)) return line;
  const out = line.map((p) => ({ ...p }));
  const short = (i: number) => Math.abs(out[i + 1].x - out[i].x) + Math.abs(out[i + 1].y - out[i].y) < BEND - 0.01;
  const level = (from: number, to: number, on: number) => {
    const across = out[from].y === out[to].y ? 'y' : 'x';
    out[from][across] = out[to][across] = out[on][across];
  };
  if (short(1)) level(0, 1, 2);
  else if (short(out.length - 3)) level(out.length - 1, out.length - 2, out.length - 3);
  return tidy(out);
}

// How far the board moves up or down in its column, so that a label right at the height of its edge is past it and its
// wire goes straight over, level with the next ones: at that height its wire has a small step round the corner.
// `labels`: those with a wire to a pin of that edge. As little as helps, and never more than `most`.
export function liftOf(labels: { side: 'left' | 'right'; y: number; row: PinEnd['row'] }[], board: { y0: number; y1: number }, most = 12): number {
  const steps = (by: number): number => {
    let n = 0;
    for (const side of ['left', 'right'] as const) for (const row of ['top', 'bottom'] as const) {
      // How far past the edge each is.
      const far = labels.filter((l) => l.side === side && l.row === row).map((l) => (row === 'top' ? board.y0 + by - l.y : l.y - board.y1 - by)).sort((a, b) => a - b);
      const first = far.find((d) => d >= EDGE - 0.01);
      if (first === undefined) continue;
      // The others have the lanes before the first that goes straight over. With no room there, that is pushed off its height.
      far.filter((d) => d < EDGE - 0.01).reverse().forEach((d, i) => {
        const lane = first - STEP * (i + 1);
        n += lane < EDGE - 0.01 ? STEP_UP : Math.max(0, STEP_UP - lane + d);
      });
    }
    return n;
  };
  let [best, by] = [steps(0), 0];
  for (let off = 1; off <= most; off++) for (const to of [-off, off]) {
    const now = steps(to);
    if (now < best - 1) [best, by] = [now, to];
  }
  return by;
}

export function loom(strands: Strand[], room: Room): Map<string, Pt[]> {
  const { board } = room;
  const mid = { x: (board.x0 + board.x1) / 2, y: (board.y0 + board.y1) / 2 };
  // How far from the board a lane is, as a place on the bench, and the other way.
  const place = (axis: Axis, far: number): number => (axis === 'left' ? board.x0 - far : axis === 'right' ? board.x1 + far : axis === 'above' ? board.y0 - far : board.y1 + far);
  const farOf = (axis: Axis, { x, y }: Pt): number => (axis === 'left' ? board.x0 - x : axis === 'right' ? x - board.x1 : axis === 'above' ? board.y0 - y : y - board.y1);
  const wide = (axis: Axis): number => Math.max(0, room[axis][1] - room[axis][0] - 2 * EDGE);

  const nets = new Map<string, Net & { strands: Strand[] }>();
  for (const s of strands) {
    const { from, to } = s;
    const { side } = from;
    const target = isPin(to) ? to.pin : `${to.x} ${to.y}`;
    const id = `${side} ${target}`;
    const net = nets.get(id);
    if (net) {
      net.strands.push(s);
      continue;
    }
    const edge: Axis = isPin(to) ? (to.row === 'top' ? 'above' : 'below') : (from.y + to.y) / 2 < mid.y ? 'above' : 'below';
    const axes: Axis[] = isPin(to) ? [side, edge] : to.side === side ? [side] : [side, edge, to.side];
    nets.set(id, { id, to: target, axes, at: [], straight: [], beside: [], strands: [s], draw: () => [], look: () => ({ lines: [], pieces: packed([]), length: 0 }) });
  }
  for (const net of nets.values()) {
    const { axes } = net;
    net.draw = (at) => {
      const p = axes.map((a, i) => place(a, at[i]));
      // Level with it is just that, for the corners there to go.
      if (axes.length > 1) {
        const own = net.strands.flatMap(({ from, to }) => (axes.length === 2 ? [from.y] : [from.y, to.y]));
        p[1] = own.find((x) => Math.abs(x - p[1]) < 0.01) ?? p[1];
      }
      return net.strands.map(({ from, to }) => {
        const start = { x: from.x, y: from.y };
        const stop = { x: to.x, y: to.y };
        const way: Pt[] =
          // Its label is at the height of the lane: straight over.
          axes.length === 2 && from.y === p[1] ? [{ x: to.x, y: p[1] }]
          : [{ x: p[0], y: from.y }, ...(axes.length === 1 ? [{ x: p[0], y: to.y }] : axes.length === 2 ? [{ x: p[0], y: p[1] }, { x: to.x, y: p[1] }] : [{ x: p[0], y: p[1] }, { x: p[2], y: p[1] }, { x: p[2], y: to.y }])];
        return tidy([start, ...way, stop]);
      });
    };
    const seen = new Map<string, Look>();
    net.look = (at) => {
      const key = at.join();
      let known = seen.get(key);
      if (!known) {
        const lines = net.draw(at);
        const pieces = piecesOf(lines);
        known = { lines, pieces: packed(pieces), length: pieces.reduce((n, p) => n + p.to - p.from, 0) + lines.reduce((n, l) => n + CORNER * (l.length - 2), 0) };
        seen.set(key, known);
      }
      return known;
    };
    // Only a label past the board's edge, with room between, has a straight way over.
    if (axes.length === 2) net.straight = net.strands.map((s) => (axes[1] === 'above' ? board.y0 - s.from.y : s.from.y - board.y1)).filter((far) => far >= EDGE);
    if (axes.length > 1) net.beside = [{ i: 1, far: [...new Set(net.strands.flatMap(({ from, to }) => (axes.length === 3 ? [from, to] : [from]).map((e) => farOf(axes[1], e))))] }];
  }
  // The next place from there on that makes no kink.
  const clear = (net: Net, i: number, far: number): number => {
    const own = net.beside.find((b) => b.i === i)?.far ?? [];
    for (let tries = 0; tries < 9; tries++) {
      const by = own.find((x) => Math.abs(x - far) > 0.01 && Math.abs(x - far) < BEND - 0.01);
      if (by === undefined) break;
      far = far < by ? by : by + BEND;
    }
    return far;
  };
  const list = [...nets.values()];

  const drawn = new Map<Net, Pieces>();
  // Not counted on once it is `most` or more: it is not taken then.
  const costOf = (net: Net, at: number[], most = Infinity): number => costAs(net, net.look(at), most);
  const costAs = (net: Net, { pieces, length }: Look, most: number): number => {
    let n = length;
    for (const [other, theirs] of drawn) {
      if (n >= most) return Infinity;
      if (other !== net && other.to !== net.to) n += clash(pieces, theirs);
    }
    return n;
  };
  const total = (): number => {
    let n = 0;
    list.forEach((net, i) => {
      const { pieces, length } = net.look(net.at);
      n += length;
      for (const other of list.slice(0, i)) if (other.to !== net.to) n += clash(pieces, other.look(other.at).pieces);
    });
    return n;
  };
  // The places a lane may be while they are put in order; where they end up comes after.
  const slots = (axis: Axis): number[] => Array.from({ length: 14 }, (_, i) => EDGE + (i * Math.max(52, wide(axis))) / 13);

  // Every place a net with two lanes may be, drawn once for all the times it is looked for.
  const ways = new Map<Net, { at: number[]; look: Look }[][]>();
  const waysOf = (net: Net): { at: number[]; look: Look }[][] => {
    const known = ways.get(net);
    if (known) return known;
    const all = slots(net.axes[0]).map((x) => [...slots(net.axes[1]), ...net.straight].map((y) => ({ at: [x, y], look: net.look([x, y]) })));
    ways.set(net, all);
    return all;
  };
  // Where each came to be the last time, which is often where it comes to be again.
  const before = new Map<Net, number[]>();
  const search = (straight: ReadonlySet<Net>): void => {
    drawn.clear();
    // Nearest first, as the short ones go closest to the board.
    const near = (n: Net & { strands: Strand[] }) => Math.min(...n.strands.map((s) => (s.from.side === 'left' ? s.to.x - board.x0 : board.x1 - s.to.x)));
    const order = [...list].sort((a, b) => near(a) - near(b));
    for (const net of order) net.at = net.axes.map((a) => slots(a)[0]);
    // When each of them was last looked at, and moved: with no other moved since, it stays where it is.
    let turn = 0;
    const [looked, went] = [new Map<Net, number>(), new Map<Net, number>()];
    for (let pass = 0; pass < 7; pass++) {
      let moved = false;
      for (const net of order) {
        const last = looked.get(net);
        if (last !== undefined && order.every((o) => o === net || went.get(o)! < last)) continue;
        looked.set(net, ++turn);
        const had = drawn.has(net) ? costOf(net, net.at) : Infinity;
        let [best, at] = [had, net.at];
        const options = net.axes.map((a, i) => [...slots(a), ...(i === 1 && straight.has(net) ? net.straight : [])]);
        const attempt = (to: number[]) => {
          const now = costOf(net, to, best);
          if (now < best - 0.01) [best, at] = [now, to];
        };
        if (net.axes.length === 2) {
          // Nothing dearer than one of these is worth counting out.
          const was = before.get(net);
          const least = Math.min(...[[options[0][0], options[1][0]], [options[0][13], options[1][0]], ...(was && options[1].includes(was[1]) ? [was] : [])].map((to) => costOf(net, to))) + 0.05;
          for (const row of waysOf(net)) for (let k = 0; k < options[1].length; k++) {
            const now = costAs(net, row[k].look, Math.min(best, least));
            if (now < best - 0.01) [best, at] = [now, row[k].at];
          }
        } else for (let round = 0; round < 2; round++) for (const [i, some] of options.entries()) for (const x of some) attempt(at.with(i, x));
        if (best < had - 0.01) {
          net.at = at;
          moved = true;
          went.set(net, turn);
        } else if (!went.has(net)) went.set(net, turn);
        drawn.set(net, net.look(net.at).pieces);
      }
      if (!moved) break;
    }
    for (const net of order) before.set(net, net.at);
  };

  // Evenly apart from the board out, in the order they were found in. Two that don't pass each other may be at one
  // distance, unless `each` has one of its own. Those that go straight over stay; false where one is in the way of that.
  const space = (each: boolean, step: number): Net | undefined => {
    const lanes = list.flatMap((net) => net.axes.map((axis, i) => {
      const upright = axis === 'left' || axis === 'right';
      const all = net.look(net.at).pieces[upright ? 'up' : 'level'];
      const here = all.flatMap((at, k) => (k % 3 === 0 && Math.abs(at - place(axis, net.at[i])) < 0.01 ? [{ from: all[k + 1], to: all[k + 2] }] : []));
      return { net, i, axis, far: net.at[i], fixed: i === 1 && net.straight.includes(net.at[i]), from: Math.min(...here.map((p) => p.from)), to: Math.max(...here.map((p) => p.to)) };
    }));
    let inWay: Net | undefined;
    for (const axis of ['left', 'right', 'above', 'below'] as const) {
      const mine = lanes.filter((l) => l.axis === axis && l.to > l.from).sort((a, b) => a.far - b.far);
      const put = new Map<(typeof mine)[number], number>();
      for (const l of mine) {
        const inner = mine.slice(0, mine.indexOf(l)).filter((o) => o.net.to !== l.net.to && (each || (o.from < l.to + APART && l.from < o.to + APART)));
        const least = Math.max(EDGE, ...inner.map((o) => put.get(o)! + step));
        if (l.fixed && l.far < least - 0.01) inWay ??= l.net;
        put.set(l, l.fixed ? l.far : clear(l.net, l.i, least));
      }
      const loose = mine.filter((l) => !l.fixed);
      const most = Math.max(...loose.map((l) => put.get(l)!));
      const fit = EDGE + wide(axis);
      const tight = most > fit && most > EDGE ? (fit - EDGE) / (most - EDGE) : 1;
      for (const l of loose) l.net.at = l.net.at.with(l.i, EDGE + (put.get(l)! - EDGE) * tight);
    }
    return inWay;
  };

  // A lane that came out on the line of a wire straight from its label moves a little.
  const part = (): void => {
    for (const net of list) drawn.set(net, net.look(net.at).pieces);
    for (let pass = 0; pass < 3 && total() >= ON_ONE; pass++) {
      for (const net of list) {
        let best = costOf(net, net.at);
        if (best < ON_ONE) continue;
        for (const i of net.axes.keys()) {
          const was = net.at;
          for (let off = 1; off <= 14; off++) for (const far of [was[i] + off, was[i] - off]) {
            const to = was.with(i, far);
            const now = far < 5 ? Infinity : costOf(net, to, best);
            if (now < best - ON_ONE / 2) [best, net.at] = [now, to];
          }
        }
        drawn.set(net, net.look(net.at).pieces);
      }
    }
  };

  // What still has a kink, where the room was short: its lane goes where there is none, and any that is in its way then
  // moves on in turn.
  const crowd = (net: Net, at: number[], most = Infinity): number => {
    const { lines, pieces: mine, length } = net.look(at);
    let n = length + lines.reduce((sum, l) => sum + KINK * kinksOf(l) + SMALL * smallOf(l), 0);
    for (const [other, theirs] of drawn) {
      if (n >= most) return Infinity;
      if (other === net) continue;
      if (other.to === net.to) {
        // From either side to one pin: at one height, or clear of each other. All but level it looks like a kink too.
        const apart = net.axes.length > 1 && other.axes[1] === net.axes[1] ? Math.abs(at[1] - other.at[1]) : 0;
        if (apart > 0.01 && apart < BEND - 0.01) n += KINK;
        continue;
      }
      n += clash(mine, theirs);
      n += CLOSE * (closeness(mine.level, theirs.level) + closeness(mine.up, theirs.up));
    }
    return n;
  };
  const better = (net: Net, all: boolean): void => {
    let [best, at] = [crowd(net, net.at), net.at];
    // The lane along the board's edge first, and another only where that is not enough. None comes nearer to a tile.
    const order = [1, 0, 2].filter((i) => i < net.axes.length);
    for (const i of all ? order : order.filter((x) => x === 1)) {
      if (i !== 1 && best < ON_ONE) break;
      const axis = net.axes[i];
      const most = EDGE + wide(axis) + (i === 1 && axis !== 'left' && axis !== 'right' ? EDGE - 3 : 0);
      const own = net.beside.find((b) => b.i === i)?.far.filter((x) => x >= NEAR && x <= most) ?? [];
      for (const far of [...Array.from({ length: Math.max(1, Math.ceil(most - NEAR)) }, (_, k) => NEAR + k), ...own]) {
        const now = crowd(net, net.at.with(i, far), best);
        if (now < best - 0.01) [best, at] = [now, net.at.with(i, far)];
      }
    }
    net.at = at;
    drawn.set(net, net.look(at).pieces);
  };
  const unkink = (): void => {
    for (const net of list) drawn.set(net, net.look(net.at).pieces);
    const bad = (net: Net) => crowd(net, net.at) >= ON_ONE;
    // The small steps first, once, and then what is really in the way.
    for (const net of list.filter((x) => x.look(x.at).lines.some((l) => smallOf(l)))) better(net, false);
    for (let pass = 0; pass < 8 && list.some(bad); pass++) for (const net of list.filter(bad)) better(net, true);
  };

  const straight = new Set<Net>(list.filter((n) => n.straight.length));
  for (let tries = 0; tries < 6; tries++) {
    search(straight);
    const found = list.map((n) => n.at);
    const back = () => list.forEach((n, i) => (n.at = found[i]));
    let inWay: Net | undefined;
    for (const step of STEPS) {
      back();
      inWay = space(false, step);
      if (!inWay) break;
    }
    if (!inWay) part();
    if (!inWay && total() >= ON_ONE) {
      back();
      inWay = space(true, STEPS.at(-1)!);
      if (!inWay) part();
    }
    if (!inWay) break;
    straight.delete(inWay);
  }
  unkink();
  return new Map(list.flatMap((net) => net.look(net.at).lines.map((line, i): [string, Pt[]] => [net.strands[i].key, unbent(line)])));
}

// Where a wire joins another that goes to the same place: three ways meet there. `lines`: all that go to it.
export function joinsOf(lines: Pt[][]): Pt[] {
  const pieces = piecesOf(lines);
  const spots = new Map(lines.flatMap((l) => l.slice(1)).map((p) => [`${p.x} ${p.y}`, p]));
  return [...spots.values()].filter((p) => {
    const ways = new Set<string>();
    for (const { up, at, from, to } of pieces) {
      const [across, along] = up ? [p.x, p.y] : [p.y, p.x];
      if (Math.abs(at - across) > 0.01 || along < from - 0.01 || along > to + 0.01) continue;
      if (along > from + 0.01) ways.add(`${up} back`);
      if (along < to - 0.01) ways.add(`${up} on`);
    }
    return ways.size > 2;
  });
}

// The pieces of them that two or more go along.
export function sharedOf(lines: Pt[][]): [Pt, Pt][] {
  const each = lines.map((l) => piecesOf([l]));
  const found = each.flatMap((mine, i) => mine.flatMap((a) => each.slice(0, i).flat().flatMap((b): Pt[][] => {
    const [from, to] = [Math.max(a.from, b.from), Math.min(a.to, b.to)];
    if (a.up !== b.up || Math.abs(a.at - b.at) > 0.01 || to <= from) return [];
    return [a.up ? [{ x: a.at, y: from }, { x: a.at, y: to }] : [{ x: from, y: a.at }, { x: to, y: a.at }]];
  })));
  return piecesOf(found).map((p) => (p.up ? [{ x: p.at, y: p.from }, { x: p.at, y: p.to }] : [{ x: p.from, y: p.at }, { x: p.to, y: p.at }]));
}

const round = (n: number): number => Math.round(n * 10) / 10;

// A line through them with its corners rounded, but not where it joins another.
export function pathOf(points: Pt[], joins: Pt[] = [], radius = 7): string {
  const line = points.filter((p, i) => !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 0.5);
  let d = `M${round(line[0].x)} ${round(line[0].y)}`;
  for (let i = 1; i < line.length - 1; i++) {
    const [a, b, c] = [line[i - 1], line[i], line[i + 1]];
    const [ab, bc] = [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - b.x, c.y - b.y)];
    const r = joins.some((j) => j.x === b.x && j.y === b.y) ? 0 : Math.min(radius, ab / 2, bc / 2);
    const p = { x: b.x + ((a.x - b.x) / ab) * r, y: b.y + ((a.y - b.y) / ab) * r };
    const q = { x: b.x + ((c.x - b.x) / bc) * r, y: b.y + ((c.y - b.y) / bc) * r };
    d += `L${round(p.x)} ${round(p.y)}Q${round(b.x)} ${round(b.y)} ${round(q.x)} ${round(q.y)}`;
  }
  const end = line.at(-1)!;
  return `${d}L${round(end.x)} ${round(end.y)}`;
}

// A resistor as it is drawn: how far its leads reach to each side of its middle, half its body, and how high that is.
export const SYMBOL = { reach: 14, body: 9.5, high: 9 };
export interface ResistorOn {
  ref: string;
  value: string;
  at: Pt;
  // Along a wire that runs up and down.
  upright: boolean;
}
// A wire with one or two resistors. The second goes from it down to ground (bench.ts): by a short wire of its own
// to the ground wire of the same tile.
export interface Resisted {
  key: string;
  tile: string;
  from: ChipEnd;
  by: { ref: string; value: string }[];
  split?: 'chip' | 'pin';
}
export interface ResistorsOn {
  symbols: ResistorOn[];
  // The short wire of the second.
  stub?: [Pt, Pt];
}

// They all are beside their tile, one under the other, each on its own wire where that comes straight out of its
// chip. So they are as far apart as the chips are, however many there are, and no lane comes there. Between a chip
// and them, and past them, the short wires to ground have a column each.
const CLEAR = 6;
const COLUMN = 17;
const columnsOf = (list: Pick<Resisted, 'tile' | 'split'>[], tile: string, split: 'chip' | 'pin') => list.filter((r) => r.tile === tile && r.split === split);
const startOf = (list: Pick<Resisted, 'tile' | 'split'>[], tile: string): number => CLEAR + COLUMN * columnsOf(list, tile, 'chip').length;

// How much room they need beside their tiles.
export function resistorRoom(list: Pick<Resisted, 'tile' | 'split'>[]): number {
  return Math.max(0, ...list.map(({ tile }) => startOf(list, tile) + 2 * SYMBOL.reach + COLUMN * columnsOf(list, tile, 'pin').length));
}

// `chips`: where the wires of each tile start, and which of them is its ground.
export function resistorsOn(list: Resisted[], chips: { tile: string; at: ChipEnd; ground: boolean }[]): Map<string, ResistorsOn> {
  return new Map(list.map((r): [string, ResistorsOn] => {
    const { from, tile, by, split } = r;
    // So far out from the chip, and so far along the edge of its tile.
    const out = from.side === 'right' ? -1 : 1;
    const place = (far: number, y = from.y): Pt => ({ x: from.x + out * far, y });
    const start = startOf(list, tile);
    const symbols: ResistorOn[] = [{ ...by[0], at: place(start + SYMBOL.reach), upright: false }];
    const mine = chips.filter((c) => c.tile === tile);
    const ground = mine.filter((c) => c.ground).sort((p, q) => Math.abs(p.at.y - from.y) - Math.abs(q.at.y - from.y))[0];
    if (!by[1] || !split || !ground) return [r.key, { symbols }];
    const n = columnsOf(list, tile, split).indexOf(r);
    const far = split === 'chip' ? CLEAR + SYMBOL.high / 2 + COLUMN * n : start + 2 * SYMBOL.reach + COLUMN / 2 + COLUMN * n;
    // In the first gap between two wires on its way there.
    const way = Math.sign(ground.at.y - from.y);
    const next = Math.min(...mine.map((c) => (c.at.y - from.y) * way).filter((d) => d > 1));
    symbols.push({ ...by[1], at: place(far, from.y + (way * next) / 2), upright: true });
    return [r.key, { symbols, stub: [place(far), place(far, ground.at.y)] }];
  }));
}

// The name at a pin, over the board's own print of it and no wider than its place between its neighbours. Where one of
// them needs more than that, or the board prints them so, they all read up the board.
export interface Tag {
  upright: boolean;
  long: number;
  high: number;
  size: number;
}
const LETTER = 0.6;
export function tagsOf(names: string[], pitch: number, printedUp: boolean): Map<string, Tag> {
  const most = Math.max(1, ...names.map((name) => name.length));
  const level = Math.min(10.5, (pitch - 2.5) / (most * LETTER));
  const upright = printedUp || level < 8.8;
  const size = upright ? Math.min(10.5, pitch) : level;
  return new Map(names.map((name) => [name, { upright, size, long: upright ? name.length * size * LETTER + 5 : Math.min(pitch - 0.5, 24), high: upright ? Math.min(17, pitch - 0.5) : 13 }]));
}
