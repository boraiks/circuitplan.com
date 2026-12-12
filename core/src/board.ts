// The solderless breadboard: geometry and naming.
//
// Seen from above with row a at the top:
//   top rails     top+ (red) and top- (blue), in the board's own order
//   rows a-e      each column's five holes a-e are one connected strip
//   center channel (0.3 in wide, so a DIP chip's two pin rows land in e and f)
//   rows f-j      each column's five holes f-j are one connected strip
//   bottom rails  bottom+ (red) and bottom- (blue), in the board's own order
//
// Distances are in hole pitches (0.1 in, 2.54 mm).

export type RowLetter = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j';
export type Half = 'top' | 'bottom';

export const TOP_ROWS: readonly RowLetter[] = ['a', 'b', 'c', 'd', 'e'];
export const BOTTOM_ROWS: readonly RowLetter[] = ['f', 'g', 'h', 'i', 'j'];
export const ALL_ROWS: readonly RowLetter[] = [...TOP_ROWS, ...BOTTOM_ROWS];

const ROW_Y: Record<RowLetter, number> = { a: 0, b: 1, c: 2, d: 3, e: 4, f: 7, g: 8, h: 9, i: 10, j: 11 };

export const rowY = (row: RowLetter): number => ROW_Y[row];
export const halfOf = (row: RowLetter): Half => (ROW_Y[row] <= 4 ? 'top' : 'bottom');

export type RailName = 'top+' | 'top-' | 'bottom+' | 'bottom-';
export const RAILS: readonly RailName[] = ['top+', 'top-', 'bottom+', 'bottom-'];
export const railHalf = (rail: RailName): Half => (rail.startsWith('top') ? 'top' : 'bottom');

// Boards differ in which of two rails is the red one. A rail is known by its colour, and this
// says where that colour is, read downwards. Nothing electrical depends on it: the steps name
// colours, and the drawing has to show them where the student's board has them.
export type RailColours = 'red-blue' | 'blue-red';
export type RailOrder = Record<Half, RailColours>;
export const DEFAULT_RAIL_ORDER: RailOrder = { top: 'red-blue', bottom: 'red-blue' };
export const RAIL_ORDERS: readonly RailOrder[] = [
  DEFAULT_RAIL_ORDER,
  { top: 'red-blue', bottom: 'blue-red' },
  { top: 'blue-red', bottom: 'red-blue' },
  { top: 'blue-red', bottom: 'blue-red' },
];
export const railOrderId = (o: RailOrder): string => `${o.top}/${o.bottom}`;

// How far down the board a rail lies, on the same scale as the rows.
export const railY = (rail: RailName, order: RailOrder = DEFAULT_RAIL_ORDER): number => {
  const half = railHalf(rail);
  const first = (order[half] === 'red-blue') === rail.endsWith('+');
  return (half === 'top' ? -3 : 13) + (first ? 0 : 1);
};

export interface Hole {
  kind: 'hole';
  col: number;
  row: RowLetter;
}

// Rail holes are indexed by the column they sit next to. Real rails leave a gap after every
// fifth hole; drawing them at their true positions is the renderer's job.
export interface RailHole {
  kind: 'rail';
  rail: RailName;
  col: number;
}

// A pin of a board that lies on the table beside the breadboard, where a wire's end goes instead
// of into a hole: a socket of an Uno's header, or a pin of an ESP32 board, that a wire's female
// end goes onto. col and y say where it is on the breadboard's own scale, so it is left of column 1.
export interface Socket {
  kind: 'socket';
  ref: string;
  pin: string;
  // What the board prints beside it.
  mark: string;
  col: number;
  y: number;
}

export type Point = Hole | RailHole | Socket;

// Real rails leave a gap after every fifth hole: no rail hole sits next to columns 6, 12, 18 and on.
export const isRailHoleColumn = (col: number): boolean => (col - 1) % 6 !== 5;

// The column of the nearest real rail hole.
export function railColumn(col: number): number {
  for (let d = 0; ; d++) {
    if (isRailHoleColumn(col + d)) return col + d;
    if (isRailHoleColumn(col - d)) return col - d;
  }
}

export const hole = (col: number, row: RowLetter): Hole => ({ kind: 'hole', col, row });
export const railHole = (rail: RailName, col: number): RailHole => ({ kind: 'rail', rail, col });

export const holeName = (h: Hole): string => `${h.row}${h.col}`;
export const pointKey = (p: Point): string => (p.kind === 'hole' ? holeName(p) : p.kind === 'rail' ? `${p.rail}:${p.col}` : `${p.ref}.${p.pin}`);
export const stripKey = (h: Hole): string => `${halfOf(h.row)}:${h.col}`;

export const holeDistance = (a: Hole, b: Hole): number => Math.hypot(a.col - b.col, rowY(a.row) - rowY(b.row));

export interface BoardProfile {
  id: string;
  name: string;
  columns: number;
}

export const FULL_830: BoardProfile = { id: 'full-830', name: 'Full size, 830 holes', columns: 63 };
export const HALF_400: BoardProfile = { id: 'half-400', name: 'Half size, 400 holes', columns: 30 };

// A socket is never on the breadboard.
export const inBounds = (board: BoardProfile, p: Point): boolean =>
  p.kind !== 'socket' && Number.isInteger(p.col) && p.col >= 1 && p.col <= board.columns && (p.kind === 'rail' || ALL_ROWS.includes(p.row));

// Holes strictly between two holes on a straight line (same row or same column).
// Returns undefined for a diagonal pair.
export function holesBetween(a: Hole, b: Hole): Hole[] | undefined {
  if (a.row === b.row) {
    const [lo, hi] = a.col < b.col ? [a.col, b.col] : [b.col, a.col];
    const out: Hole[] = [];
    for (let c = lo + 1; c < hi; c++) out.push(hole(c, a.row));
    return out;
  }
  if (a.col === b.col) {
    const [lo, hi] = rowY(a.row) < rowY(b.row) ? [rowY(a.row), rowY(b.row)] : [rowY(b.row), rowY(a.row)];
    return ALL_ROWS.filter((r) => rowY(r) > lo && rowY(r) < hi).map((r) => hole(a.col, r));
  }
  return undefined;
}

// A bend of a flat wire, on the rows' scale: a flat wire lies along a row or a column of holes, or
// in a lane between them (flat.ts).
export interface Corner {
  col: number;
  y: number;
}

// The line a flat wire lies along, from end to end: its ends and its bends between them. A rail's
// end is where that rail is on the student's board.
export function flatLine(from: Point, corners: readonly Corner[], to: Point, order: RailOrder = DEFAULT_RAIL_ORDER): Corner[] {
  const at = (p: Point): Corner => ({ col: p.col, y: p.kind === 'hole' ? rowY(p.row) : p.kind === 'rail' ? railY(p.rail, order) : p.y });
  return [at(from), ...corners, at(to)];
}
