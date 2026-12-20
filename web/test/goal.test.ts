import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holdsFindings } from '../src/check/goal.ts';
import type { Held } from '../src/check/goal.ts';

const reading: Held = { goal: 'check', aiRead: true, early: false, confirmed: false, allSame: false };

test('Find mistakes on a reading by AI still waits for the parts to be confirmed', () => {
  // Building, nothing is held: there are no findings to hold.
  assert.equal(holdsFindings({ ...reading, goal: 'build' }), false);
  // Turned to the check before the parts are confirmed: held, as for a check from the start.
  assert.equal(holdsFindings(reading), true);
  // Until every part is confirmed, or was once, or Check now is pressed.
  assert.equal(holdsFindings({ ...reading, allSame: true }), false);
  assert.equal(holdsFindings({ ...reading, confirmed: true }), false);
  assert.equal(holdsFindings({ ...reading, early: true }), false);
  // An example, a file, a drawing or a link was not read by AI: nothing to wait for.
  assert.equal(holdsFindings({ ...reading, aiRead: false }), false);
});
