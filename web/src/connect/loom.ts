// The wires of the bench as lines with round corners, in lanes beside the board and never over it, as in a tidy
// loom. All that go to one pin from one side share a lane, so the ground wires of five modules are one line that
// branches, not five. A wire takes the lanes where it is short and crosses few others; one whose label is above the
// board or below it goes straight over to its pin.

export interface Pt {
  x: number;
  y: number;
}
export type Side = 'left' | 'right' | 'row';
// An end at a tile: which side of the board the tile is on, or in the row under it on a phone.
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
  // Between the board and the tiles, or the edge of the bench on a phone.
  left: [number, number];
  right: [number, number];
  // Above the board, and under it.
  above: [number, number];
  below: [number, number];
}

const isPin = (e: ChipEnd | PinEnd): e is PinEnd => 'pin' in e;
// The nearest a lane is to the board or a tile, how far apart two of them are, and how close two lines that go the
// same way may come end to end.
export const EDGE = 9;
export const STEP = 8;
const APART = 10;
// Closer together where a wire that goes straight over needs the room.
const STEPS = [STEP, 6.5, 5.5];
// Each as so many pixels of wire: a crossing, a corner, and two wires on one line.
const CROSSING = 90;
const CORNER = 12;
const ON_ONE = 5000;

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
  draw: (at: number[]) => Pt[][];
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
// What it costs that these two are both there.
function clash(mine: Piece[], theirs: Piece[]): number {
  let n = 0;
  for (const a of mine) {
    for (const b of theirs) {
      if (a.up === b.up) {
        if (Math.abs(a.at - b.at) < 3.5 && a.from < b.to + 4 && b.from < a.to + 4) n += ON_ONE;
      } else if (a.at > b.from - 1 && a.at < b.to + 1 && b.at > a.from - 1 && b.at < a.to + 1) n += CROSSING;
    }
  }
  return n;
}

export function loom(strands: Strand[], room: Room): Map<string, Pt[]> {
  const { board } = room;
  const mid = { x: (board.x0 + board.x1) / 2, y: (board.y0 + board.y1) / 2 };
  // How far from the board a lane is, as a place on the bench, and the other way.
  const place = (axis: Axis, far: number): number => (axis === 'left' ? board.x0 - far : axis === 'right' ? board.x1 + far : axis === 'above' ? board.y0 - far : board.y1 + far);
  const wide = (axis: Axis): number => Math.max(0, room[axis][1] - room[axis][0] - 2 * EDGE);

  const nets = new Map<string, Net & { strands: Strand[] }>();
  for (const s of strands) {
    const { from, to } = s;
    const { side } = from;
    const target = isPin(to) ? to.pin : `${to.x} ${to.y}`;
    // Which end of the board a wire from under it goes round.
    const end: Axis = side !== 'row' ? side : to.x < mid.x ? 'left' : 'right';
    const id = `${isPin(to) && side === 'row' && to.row === 'bottom' ? '' : end} ${target}`;
    const net = nets.get(id);
    if (net) {
      net.strands.push(s);
      continue;
    }
    const edge: Axis = isPin(to) ? (to.row === 'top' ? 'above' : 'below') : (from.y + to.y) / 2 < mid.y ? 'above' : 'below';
    const axes: Axis[] =
      side === 'row' ? (isPin(to) && to.row === 'top' ? ['below', end, 'above'] : ['below'])
      : isPin(to) ? [side, edge]
      : to.side === side || to.side === 'row' ? [side]
      : [side, edge, to.side];
    nets.set(id, { id, to: target, axes, at: [], straight: [], strands: [s], draw: () => [] });
  }
  for (const net of nets.values()) {
    const { axes } = net;
    net.draw = (at) => {
      const p = axes.map((a, i) => place(a, at[i]));
      if (axes.length === 2) p[1] = net.strands.find((s) => Math.abs(s.from.y - p[1]) < 0.01)?.from.y ?? p[1];
      return net.strands.map(({ from, to }) => {
        const start = { x: from.x, y: from.y };
        const stop = { x: to.x, y: to.y };
        const way: Pt[] =
          from.side === 'row' ? [{ x: from.x, y: p[0] }, ...(axes.length > 1 ? [{ x: p[1], y: p[0] }, { x: p[1], y: p[2] }, { x: to.x, y: p[2] }] : [{ x: to.x, y: p[0] }])]
          // Its label is at the height of the lane: straight over.
          : axes.length === 2 && from.y === p[1] ? [{ x: to.x, y: p[1] }]
          : [{ x: p[0], y: from.y }, ...(axes.length === 1 ? [{ x: p[0], y: to.y }] : axes.length === 2 ? [{ x: p[0], y: p[1] }, { x: to.x, y: p[1] }] : [{ x: p[0], y: p[1] }, { x: p[2], y: p[1] }, { x: p[2], y: to.y }])];
        return tidy([start, ...way, stop]);
      });
    };
    // Only a label past the board's edge, with room between, has a straight way over.
    if (axes.length === 2) net.straight = net.strands.map((s) => (axes[1] === 'above' ? board.y0 - s.from.y : s.from.y - board.y1)).filter((far) => far >= EDGE);
  }
  const list = [...nets.values()];

  const lengthOf = (lines: Pt[][], pieces: Piece[]) => pieces.reduce((n, p) => n + p.to - p.from, 0) + lines.reduce((n, l) => n + CORNER * (l.length - 2), 0);
  const drawn = new Map<Net, Piece[]>();
  const costOf = (net: Net, at: number[]): number => {
    const lines = net.draw(at);
    const pieces = piecesOf(lines);
    let n = lengthOf(lines, pieces);
    for (const [other, theirs] of drawn) if (other !== net && other.to !== net.to) n += clash(pieces, theirs);
    return n;
  };
  const total = (): number => {
    let n = 0;
    list.forEach((net, i) => {
      const lines = net.draw(net.at);
      const pieces = piecesOf(lines);
      n += lengthOf(lines, pieces);
      for (const other of list.slice(0, i)) if (other.to !== net.to) n += clash(pieces, piecesOf(other.draw(other.at)));
    });
    return n;
  };
  // The places a lane may be while they are put in order; where they end up comes after.
  const slots = (axis: Axis): number[] => Array.from({ length: 14 }, (_, i) => EDGE + (i * Math.max(52, wide(axis))) / 13);

  const search = (straight: ReadonlySet<Net>): void => {
    drawn.clear();
    // Nearest first, as the short ones go closest to the board.
    const near = (n: Net & { strands: Strand[] }) => Math.min(...n.strands.map((s) => (s.from.side === 'left' ? s.to.x - board.x0 : board.x1 - s.to.x)));
    const order = [...list].sort((a, b) => near(a) - near(b));
    for (const net of order) net.at = net.axes.map((a) => slots(a)[0]);
    for (let pass = 0; pass < 7; pass++) {
      let moved = false;
      for (const net of order) {
        const had = drawn.has(net) ? costOf(net, net.at) : Infinity;
        let [best, at] = [had, net.at];
        const options = net.axes.map((a, i) => [...slots(a), ...(i === 1 && straight.has(net) ? net.straight : [])]);
        const attempt = (to: number[]) => {
          const now = costOf(net, to);
          if (now < best - 0.01) [best, at] = [now, to];
        };
        if (net.axes.length === 2) for (const x of options[0]) for (const y of options[1]) attempt([x, y]);
        else for (let round = 0; round < 2; round++) for (const [i, some] of options.entries()) for (const x of some) attempt(at.with(i, x));
        if (best < had - 0.01) {
          net.at = at;
          moved = true;
        }
        drawn.set(net, piecesOf(net.draw(net.at)));
      }
      if (!moved) break;
    }
  };

  // Evenly apart from the board out, in the order they were found in. Two that don't pass each other may be at one
  // distance, unless `each` has one of its own. Those that go straight over stay; false where one is in the way of that.
  const space = (each: boolean, step: number): Net | undefined => {
    const lanes = list.flatMap((net) => net.axes.map((axis, i) => {
      const upright = axis === 'left' || axis === 'right';
      const here = piecesOf(net.draw(net.at)).filter((p) => p.up === upright && Math.abs(p.at - place(axis, net.at[i])) < 0.01);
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
        put.set(l, l.fixed ? l.far : least);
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
    for (const net of list) drawn.set(net, piecesOf(net.draw(net.at)));
    for (let pass = 0; pass < 3 && total() >= ON_ONE; pass++) {
      for (const net of list) {
        let best = costOf(net, net.at);
        if (best < ON_ONE) continue;
        for (const i of net.axes.keys()) {
          const was = net.at;
          for (let off = 1; off <= 14; off++) for (const far of [was[i] + off, was[i] - off]) {
            const to = was.with(i, far);
            const now = far < 5 ? Infinity : costOf(net, to);
            if (now < best - ON_ONE / 2) [best, net.at] = [now, to];
          }
        }
        drawn.set(net, piecesOf(net.draw(net.at)));
      }
    }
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
  // One that comes out all but level with its label is level with it: no corner for two pixels.
  for (const net of list) {
    const level = net.straight.find((far) => Math.abs(far - net.at[1]) <= 2.5);
    if (level !== undefined) net.at = net.at.with(1, level);
  }
  return new Map(list.flatMap((net) => net.draw(net.at).map((line, i): [string, Pt[]] => [net.strands[i].key, line])));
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
    const row = from.side === 'row';
    const [out, along] = [from.side === 'right' ? -1 : 1, (p: Pt) => (row ? p.x : p.y)];
    const place = (far: number, side = along(from)): Pt => (row ? { x: side, y: from.y - far } : { x: from.x + out * far, y: side });
    const start = startOf(list, tile);
    const symbols: ResistorOn[] = [{ ...by[0], at: place(start + SYMBOL.reach), upright: row }];
    const mine = chips.filter((c) => c.tile === tile);
    const ground = mine.filter((c) => c.ground).sort((p, q) => Math.abs(along(p.at) - along(from)) - Math.abs(along(q.at) - along(from)))[0];
    if (!by[1] || !split || !ground) return [r.key, { symbols }];
    const n = columnsOf(list, tile, split).indexOf(r);
    const far = split === 'chip' ? CLEAR + SYMBOL.high / 2 + COLUMN * n : start + 2 * SYMBOL.reach + COLUMN / 2 + COLUMN * n;
    // In the first gap between two wires on its way there.
    const way = Math.sign(along(ground.at) - along(from));
    const next = Math.min(...mine.map((c) => (along(c.at) - along(from)) * way).filter((d) => d > 1));
    symbols.push({ ...by[1], at: place(far, along(from) + (way * next) / 2), upright: !row });
    return [r.key, { symbols, stub: [place(far), place(far, along(ground.at))] }];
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
