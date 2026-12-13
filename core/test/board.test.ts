import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_ROWS, DEFAULT_RAIL_ORDER, FULL_830, HALF_400, hole, holeName, isRailHoleColumn, printedHole, printedRow, RAILS, RAIL_BREAK, RAIL_ORDERS, railColumn, railColumns, railHalf, railLines, railMiddle, railOrderId, railSide, railY, TOP_ROWS } from '../src/board.ts';
import type { BoardProfile } from '../src/board.ts';

test('every rail order keeps each rail in its own half and no two in one place', () => {
  assert.equal(new Set(RAIL_ORDERS.map(railOrderId)).size, 4);
  for (const order of RAIL_ORDERS) {
    assert.deepEqual(RAILS.map((r) => railY(r, order)).sort((a, b) => a - b), [-3, -2, 13, 14]);
    for (const r of RAILS) assert.equal(railY(r, order) < 0, railHalf(r) === 'top');
  }
});

// The holes of one rail in groups: a new group wherever a column is skipped.
const groupsOf = (board: BoardProfile): number[][] =>
  railColumns(board).reduce<number[][]>((groups, c) => {
    const last = groups.at(-1);
    if (last && c === last.at(-1)! + 1) last.push(c);
    else groups.push([c]);
    return groups;
  }, []);

test('a full-size rail has ten groups of five holes, centred along the board, and a half-size one five', () => {
  const full = groupsOf(FULL_830);
  assert.equal(railColumns(FULL_830).length, 50);
  assert.deepEqual(full.map((g) => g.length), Array(10).fill(5));
  assert.deepEqual(full.map((g) => g[0]), [3, 9, 15, 21, 27, 33, 39, 45, 51, 57]);
  assert.equal(full[9][4], 61);
  // Two columns past each end, and one between two groups.
  assert.equal(full[0][0] - 1, FULL_830.columns - full[9][4]);
  for (const c of [1, 2, 8, 14, 20, 26, 32, 38, 44, 50, 56, 62, 63]) assert.ok(!isRailHoleColumn(FULL_830, c), `column ${c}`);
  for (const c of [0, 64, 3.5]) assert.ok(!isRailHoleColumn(FULL_830, c), `column ${c}`);
  // 630 holes in the strips and 50 in each of the four rails.
  assert.equal(FULL_830.columns * 10 + 4 * railColumns(FULL_830).length, 830);

  const half = groupsOf(HALF_400);
  assert.deepEqual(half.map((g) => g[0]), [1, 7, 13, 19, 25]);
  assert.deepEqual(half.map((g) => g.length), Array(5).fill(5));
  assert.equal(HALF_400.columns * 10 + 4 * railColumns(HALF_400).length, 400);

  // A column with no hole beside it goes to the nearest one.
  assert.equal(railColumn(FULL_830, 1), 3);
  assert.equal(railColumn(FULL_830, 63), 61);
  assert.equal(railColumn(FULL_830, 14), 15);
  assert.equal(railColumn(FULL_830, 7), 7);
});

test('the wire across the middle of a rail has a hole for each end on every long board', () => {
  // Ten groups of five holes with one column between them, the break after the fifth group. Where
  // the first hole is differs: next to column 1, 2 or 3.
  for (const first of [1, 2, 3]) {
    const groups = Array.from({ length: 10 }, (_, g) => Array.from({ length: 5 }, (_, i) => first + g * 6 + i));
    assert.ok(groups.slice(0, 5).flat().includes(RAIL_BREAK.left), `left half, first hole at ${first}`);
    assert.ok(groups.slice(5).flat().includes(RAIL_BREAK.right), `right half, first hole at ${first}`);
  }
  // On the board here, in the fifth group and the sixth, on each side of the middle.
  const groups = groupsOf(FULL_830);
  assert.ok(groups[4].includes(RAIL_BREAK.left) && groups[5].includes(RAIL_BREAK.right));
  assert.equal(railMiddle(FULL_830), 32);
  assert.deepEqual(groups[4].map((c) => railSide(FULL_830, c)), Array(5).fill('left'));
  assert.deepEqual(groups[5].map((c) => railSide(FULL_830, c)), Array(5).fill('right'));
});

test('on a long board the red and blue lines stop in the middle of the rail, and run on along a short one', () => {
  assert.deepEqual(railLines(FULL_830), [
    [1, 31.3],
    [32.7, 63],
  ]);
  const [[start, from], [to, end]] = railLines(FULL_830);
  // The gap is in the middle, where the fifth group of holes ends and the sixth begins, and the
  // two lines start and end as far past the holes at their ends.
  assert.equal((from + to) / 2, 32);
  assert.equal((start + end) / 2, 32);
  const holes = railColumns(FULL_830);
  assert.equal(holes.filter((c) => c > from && c < to).length, 0);
  assert.equal(Math.max(...holes.filter((c) => c < from)), 31);
  assert.equal(Math.min(...holes.filter((c) => c > to)), 33);
  assert.ok(start < holes[0] && holes[0] - start === end - holes.at(-1)!);
  // So a wire from one end of the break to the other goes across it.
  assert.ok(RAIL_BREAK.left < from && to < RAIL_BREAK.right);
  // Wide enough to be seen, and narrower than the room between two holes.
  assert.ok(to - from >= 1.2 && to - from < 2);
  // A short board has less room past its rails: its line goes on past them as far as leaves room
  // for the + and - at the board's ends, the same at both ends of the board.
  assert.deepEqual(railLines(HALF_400), [[0.5, 30.5]]);
  for (const board of [FULL_830, HALF_400]) {
    const lines = railLines(board);
    const [first, last] = [lines[0][0], lines.at(-1)![1]];
    const holes = railColumns(board);
    assert.ok(first < holes[0] && last > holes.at(-1)!, board.id);
    assert.ok(first >= 0.5 && last <= board.columns + 0.5, board.id);
    assert.equal(first - 1, board.columns - last, board.id);
  }
});

test('a rail is where its colour is on the board', () => {
  assert.equal(railY('bottom+', DEFAULT_RAIL_ORDER), 13);
  // The board a student really had: blue nearer the holes at the bottom, red at the edge.
  const mirrored = { top: 'red-blue', bottom: 'blue-red' } as const;
  assert.equal(railY('bottom+', mirrored), 14);
  assert.equal(railY('bottom-', mirrored), 13);
  assert.equal(railY('top+', mirrored), railY('top+'));
});

test('a board with j at the top prints each row\'s letter mirrored, and the same column numbers', () => {
  assert.deepEqual(ALL_ROWS.map((r) => printedRow(r, 'j-top')), ['j', 'i', 'h', 'g', 'f', 'e', 'd', 'c', 'b', 'a']);
  assert.deepEqual(ALL_ROWS.map((r) => printedRow(r, 'a-top')), ALL_ROWS);
  // From the top down, a to e then f to j on one kind, j to f then e to a on the other.
  assert.deepEqual(TOP_ROWS.map((r) => printedRow(r, 'j-top')), ['j', 'i', 'h', 'g', 'f']);
  assert.equal(printedHole(hole(7, 'f'), 'j-top'), 'e7');
  assert.equal(printedHole(hole(7, 'a'), 'j-top'), 'j7');
  assert.equal(printedHole(hole(63, 'j'), 'j-top'), 'a63');
  assert.equal(printedHole(hole(7, 'f'), 'a-top'), 'f7');
  // The key a hole is known by doesn't change with the board's letters.
  assert.equal(holeName(hole(7, 'f')), 'f7');
});
