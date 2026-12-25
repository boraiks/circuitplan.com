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

// The board's edges on that scale: its long ones, and its short ones in columns (boardEnds).
export const BOARD_EDGE = { top: 5.5 - 10.25, bottom: 5.5 + 10.25 } as const;
export const boardEnds = (board: BoardProfile): { left: number; right: number } => ({ left: -0.5, right: board.columns + 1.5 });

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

// Rail holes are indexed by the column they sit next to. Not every column has one: the board says
// which do (isRailHoleColumn).
export interface RailHole {
  kind: 'rail';
  rail: RailName;
  col: number;
}

// A pin of a board that lies on the table beside the breadboard, where a wire's end goes instead
// of into a hole: a socket of an Uno's header, or a pin of an ESP32 board or a module, that a wire's
// female end goes onto. col and y say where it is on the breadboard's own scale: left of column 1,
// or above or below the rails.
export interface Socket {
  kind: 'socket';
  ref: string;
  pin: string;
  // What the board prints beside it.
  mark: string;
  col: number;
  y: number;
  // In a column of three pins under one number (module-board.ts): which of the other two it is, counted
  // out from the first.
  row?: 1 | 2;
}

export type Point = Hole | RailHole | Socket;

export const hole = (col: number, row: RowLetter): Hole => ({ kind: 'hole', col, row });
export const railHole = (rail: RailName, col: number): RailHole => ({ kind: 'rail', rail, col });

// A hole by the letter of its row here: the name it is known by in keys and links. What the
// student reads is printedHole.
export const holeName = (h: Hole): string => `${h.row}${h.col}`;
export const pointKey = (p: Point): string => (p.kind === 'hole' ? holeName(p) : p.kind === 'rail' ? `${p.rail}:${p.col}` : `${p.ref}.${p.pin}${p.row ? ` ${p.row}` : ''}`);
export const stripKey = (h: Hole): string => `${halfOf(h.row)}:${h.col}`;

export const holeDistance = (a: Hole, b: Hole): number => Math.hypot(a.col - b.col, rowY(a.row) - rowY(b.row));

export interface BoardProfile {
  id: string;
  name: string;
  columns: number;
  // Each rail is railGroups groups of five holes, with a hole's room between two groups, its first
  // hole next to column railStart.
  railStart: number;
  railGroups: number;
  // Long enough for its rails to stop halfway, as they do on many boards.
  splitRails?: boolean;
}

// 630 holes in the strips and 50 in each rail. The rails are centred along the board: their first
// hole is next to column 3 and their last next to column 61.
export const FULL_830: BoardProfile = { id: 'full-830', name: 'Full size, 830 holes', columns: 63, railStart: 3, railGroups: 10, splitRails: true };
// 300 holes in the strips and 25 in each rail, the first next to column 1.
export const HALF_400: BoardProfile = { id: 'half-400', name: 'Half size, 400 holes', columns: 30, railStart: 1, railGroups: 5 };

// The column next to a rail's last hole.
export const railEnd = (board: BoardProfile): number => board.railStart + board.railGroups * 6 - 2;

// Whether a rail has a hole next to this column: not past its ends, nor in the room after every
// fifth hole.
export const isRailHoleColumn = (board: BoardProfile, col: number): boolean =>
  Number.isInteger(col) && col >= board.railStart && col <= railEnd(board) && (col - board.railStart) % 6 !== 5;

// The columns a rail has holes next to, from left to right.
export const railColumns = (board: BoardProfile): number[] =>
  Array.from({ length: board.columns }, (_, i) => i + 1).filter((c) => isRailHoleColumn(board, c));

// The column of the nearest real rail hole.
export function railColumn(board: BoardProfile, col: number): number {
  for (let d = 0; d <= board.columns; d++) {
    if (isRailHoleColumn(board, col + d)) return col + d;
    if (isRailHoleColumn(board, col - d)) return col - d;
  }
  return col;
}

// Boards are lettered two ways. Held so that their numbers grow from left to right, some have
// rows a to e above the channel and f to j below it, as here, and some j to f above and e to a
// below. The strips are the same on both, so the layout is too, and left, right, top and bottom
// say the same: only the letter printed by each row differs.
export type Lettering = 'a-top' | 'j-top';
export const LETTERINGS: readonly Lettering[] = ['a-top', 'j-top'];

const MIRRORED: Record<RowLetter, RowLetter> = { a: 'j', b: 'i', c: 'h', d: 'g', e: 'f', f: 'e', g: 'd', h: 'c', i: 'b', j: 'a' };

// The letter the student's board prints by a row.
export const printedRow = (row: RowLetter, lettering: Lettering): RowLetter => (lettering === 'j-top' ? MIRRORED[row] : row);

// A hole by the name the student's board prints for it.
export const printedHole = (h: Hole, lettering: Lettering): string => `${printedRow(h.row, lettering)}${h.col}`;

// The middle of a rail, where it stops on the boards whose rails do: on the full-size board the room
// between its fifth and sixth groups of holes, by column 32.
export const railMiddle = (board: BoardProfile): number => board.railStart + board.railGroups * 3 - 1;

// On many long boards each rail is two, with a break halfway; on others it runs on. Where the break
// is differs by a hole or two between makers (their rails start next to column 1, 2 or 3), but next
// to these two columns there is a hole on every board, one on each side of it: on the board here in
// the fifth group (27-31) and the sixth (33-37). So a rail used on both sides gets a wire from the
// one to the other, and nothing else goes into the rails from here to there: that is right on
// either kind of board.
export const RAIL_BREAK = { left: 29, right: 34 } as const;
export const nearBreak = (board: BoardProfile, col: number): boolean => !!board.splitRails && col >= RAIL_BREAK.left && col <= RAIL_BREAK.right;
export type RailSide = 'left' | 'right';
// Which half of a rail that stops in the middle a column is in.
export const railSide = (board: BoardProfile, col: number): RailSide => (col < railMiddle(board) ? 'left' : 'right');

// The pieces of the red and blue lines printed along a rail, in columns from left to right, each
// from two holes' room before its first hole to two past its last, but never more than half a
// pitch past the outer columns: the board ends a pitch and a half past them, and the + or - printed
// past each end of a line needs the room between. On a long board each line stops in the middle, as
// on the boards whose rails do: a little past the last hole before the middle and before the first
// one after it.
const LINE_END = 2;
const LINE_MOST = 0.5;
const LINE_PAST = 0.3;
export function railLines(board: BoardProfile): [number, number][] {
  const ends: [number, number] = [Math.max(board.railStart - LINE_END, 1 - LINE_MOST), Math.min(railEnd(board) + LINE_END, board.columns + LINE_MOST)];
  if (!board.splitRails) return [ends];
  const middle = railMiddle(board);
  return [
    [ends[0], middle - 1 + LINE_PAST],
    [middle + 1 - LINE_PAST, ends[1]],
  ];
}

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
