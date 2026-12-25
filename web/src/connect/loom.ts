// The wires of the bench as lines with round corners, in lanes beside the board and never over it, as in a tidy
// loom. All that go to one pin from one side share a lane, so the ground wires of five modules are one line that
// branches, not five.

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
// The nearest a lane is to the board or a tile, and the most room between two of them.
const EDGE = 9;
const STEP = 8;

// So many lanes from one end of the room to the other, the first at `from`.
function lanes(ids: string[], from: number, to: number): Map<string, number> {
  const way = Math.sign(to - from);
  const step = ids.length > 1 ? Math.min(STEP, Math.max(0, Math.abs(to - from) - 2 * EDGE) / (ids.length - 1)) : 0;
  return new Map(ids.map((id, i) => [id, from + way * (EDGE + i * step)]));
}
const unique = (ids: string[]): string[] => [...new Set(ids)];
const inOrder = <T>(items: T[], id: (t: T) => string, by: (t: T) => number): string[] => unique([...items].sort((a, b) => by(a) - by(b)).map(id));

export function loom(strands: Strand[], room: Room): Map<string, Pt[]> {
  const { board } = room;
  const mid = (board.x0 + board.x1) / 2;
  const row = strands.some((s) => s.from.side === 'row');
  // Which edge of the board a wire goes past.
  const past = (s: Strand): 'left' | 'right' => (s.from.side !== 'row' ? s.from.side : s.to.x < mid ? 'left' : 'right');
  // How far along the board its pin is from that edge: the nearer, the closer to the board its lane.
  const reach = (s: Strand): number => (past(s) === 'left' ? s.to.x - board.x0 : board.x1 - s.to.x);
  const toPin = strands.filter((s) => isPin(s.to));
  const toChip = strands.filter((s) => !isPin(s.to));
  const id = (s: Strand): string => (isPin(s.to) ? `${past(s)} ${s.to.pin}` : `${s.from.side} ${s.to.x} ${s.to.y}`);
  // To a tile on the other side of the board, and on which side a wire between tiles is.
  const across = (s: Strand): boolean => !isPin(s.to) && s.to.side !== s.from.side;
  const touches = (s: Strand, side: Side): boolean => s.from.side === side || (!isPin(s.to) && s.to.side === side);

  const top = toPin.filter((s) => (s.to as PinEnd).row === 'top');
  const bottom = toPin.filter((s) => (s.to as PinEnd).row === 'bottom');
  const above = lanes(inOrder(top, id, reach), room.above[1], room.above[0]);
  const sides = Object.fromEntries((['left', 'right'] as const).map((side) => {
    const pins = inOrder((row ? top : toPin).filter((s) => past(s) === side), id, reach);
    const chips = unique(toChip.filter((s) => touches(s, side)).map(id));
    return [side, lanes([...pins, ...chips], ...(side === 'left' ? ([room.left[1], room.left[0]] as const) : ([room.right[0], room.right[1]] as const)))];
  })) as Record<'left' | 'right', Map<string, number>>;
  const below = lanes(row ? unique([...inOrder(bottom, id, reach), ...inOrder(top, id, (s) => -reach(s)), ...toChip.map(id)]) : unique([...inOrder(bottom, id, reach), ...toChip.filter(across).map(id)]), room.below[0], room.below[1]);

  return new Map(strands.map((s): [string, Pt[]] => {
    const { from, to } = s;
    const key = id(s);
    const points: Pt[] = [from];
    if (row) {
      const y = below.get(key)!;
      points.push({ x: from.x, y });
      if (isPin(to) && to.row === 'top') {
        const [x, y2] = [sides[past(s)].get(key)!, above.get(key)!];
        points.push({ x, y }, { x, y: y2 }, { x: to.x, y: y2 });
      } else points.push({ x: to.x, y });
    } else {
      const x = sides[from.side as 'left' | 'right'].get(key)!;
      points.push({ x, y: from.y });
      if (isPin(to)) {
        const y = (to.row === 'top' ? above : below).get(key)!;
        points.push({ x, y }, { x: to.x, y });
      } else if (across(s)) {
        const [y, x2] = [below.get(key)!, sides[to.side as 'left' | 'right'].get(key)!];
        points.push({ x, y }, { x: x2, y }, { x: x2, y: to.y });
      } else points.push({ x, y: to.y });
    }
    points.push({ x: to.x, y: to.y });
    return [s.key, points];
  }));
}

const round = (n: number): number => Math.round(n * 10) / 10;

// A line through them with its corners rounded.
export function pathOf(points: Pt[], radius = 9): string {
  const line = points.filter((p, i) => !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 0.5);
  let d = `M${round(line[0].x)} ${round(line[0].y)}`;
  for (let i = 1; i < line.length - 1; i++) {
    const [a, b, c] = [line[i - 1], line[i], line[i + 1]];
    const [ab, bc] = [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - b.x, c.y - b.y)];
    const r = Math.min(radius, ab / 2, bc / 2);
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

// The names of the pins on the board, each beside its pin and none over another: how many rows further in it is.
export function rowsOf(names: { key: string; x: number; wide: number }[]): Map<string, number> {
  const ends: number[] = [];
  return new Map([...names].sort((a, b) => a.x - b.x).map(({ key, x, wide }): [string, number] => {
    let n = ends.findIndex((end) => x - wide / 2 >= end + 1);
    if (n < 0) n = ends.length;
    ends[n] = x + wide / 2;
    return [key, n];
  }));
}
