import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RAIL_ORDER, RAILS, RAIL_ORDERS, railHalf, railOrderId, railY } from '../src/board.ts';

test('every rail order keeps each rail in its own half and no two in one place', () => {
  assert.equal(new Set(RAIL_ORDERS.map(railOrderId)).size, 4);
  for (const order of RAIL_ORDERS) {
    assert.deepEqual(RAILS.map((r) => railY(r, order)).sort((a, b) => a - b), [-3, -2, 13, 14]);
    for (const r of RAILS) assert.equal(railY(r, order) < 0, railHalf(r) === 'top');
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
