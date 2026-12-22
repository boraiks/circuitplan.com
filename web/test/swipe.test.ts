import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FAR, REACH, SLOP, strokeAxis, strokeShift, strokeTurns } from '../src/community/swipe.ts';

test('a stroke is sideways or up and down only once it has gone past the slop', () => {
  assert.equal(strokeAxis(SLOP - 2, 1), undefined);
  assert.equal(strokeAxis(-SLOP - 1, 4), 'side');
  assert.equal(strokeAxis(5, SLOP + 2), 'up');
  // Exactly diagonal is left to the page.
  assert.equal(strokeAxis(12, 12), 'up');
});

test('to the left turns to the board, to the right back to the schematic', () => {
  assert.equal(strokeTurns(-FAR, 400, false), true);
  assert.equal(strokeTurns(FAR, 400, true), true);
  // Toward a side there isn't, nothing turns.
  assert.equal(strokeTurns(FAR * 3, 100, false), false);
  assert.equal(strokeTurns(-FAR * 3, 100, true), false);
  assert.equal(strokeTurns(0, 100, false), false);
});

test('a short stroke turns only when quick', () => {
  const half = FAR / 2 + 2;
  assert.equal(strokeTurns(-half, 40, false), true);
  assert.equal(strokeTurns(-half, 600, false), false);
  assert.equal(strokeTurns(-(FAR / 2 - 2), 5, false), false);
});

test('the picture follows the finger toward the other side, only a little the other way, and not far', () => {
  assert.equal(strokeShift(-20, false), -12);
  assert.equal(strokeShift(20, false), 4);
  assert.equal(strokeShift(20, true), 12);
  assert.equal(strokeShift(-500, false), -REACH);
  assert.equal(strokeShift(500, true), REACH);
});
