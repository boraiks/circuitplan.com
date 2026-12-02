import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dipPinPosition } from '../src/dip.ts';

// The NE555 P package drawing, TI SLFS022K page 3 (top view, notch at the top),
// read side by side from top to bottom.
const NE555_TOP_VIEW = { left: [1, 2, 3, 4], right: [8, 7, 6, 5] };

test('matches the datasheet top view turned so the notch faces left', () => {
  // A quarter turn counterclockwise: the left side becomes the bottom row (left to right),
  // the right side becomes the top row (left to right).
  NE555_TOP_VIEW.left.forEach((pin, i) => assert.deepEqual(dipPinPosition(pin, 8), { row: 'bottom', column: i }));
  NE555_TOP_VIEW.right.forEach((pin, i) => assert.deepEqual(dipPinPosition(pin, 8), { row: 'top', column: i }));
});

test('pin N is always directly above pin 1, and every pair faces its partner', () => {
  for (const n of [4, 8, 14, 16, 20, 28]) {
    for (let k = 1; k <= n / 2; k++) {
      const low = dipPinPosition(k, n);
      const high = dipPinPosition(n + 1 - k, n);
      assert.equal(low.row, 'bottom');
      assert.equal(high.row, 'top');
      assert.equal(low.column, high.column, `pins ${k} and ${n + 1 - k} of a ${n}-pin DIP`);
    }
  }
});

test('every pin gets its own spot', () => {
  for (const n of [8, 14, 16]) {
    const spots = new Set(Array.from({ length: n }, (_, i) => JSON.stringify(dipPinPosition(i + 1, n))));
    assert.equal(spots.size, n);
  }
});

test('refuses pins and packages that do not exist', () => {
  assert.throws(() => dipPinPosition(0, 8), RangeError);
  assert.throws(() => dipPinPosition(9, 8), RangeError);
  assert.throws(() => dipPinPosition(1, 7), RangeError);
  assert.throws(() => dipPinPosition(1.5, 8), RangeError);
});
