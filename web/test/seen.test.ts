import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SchematicLayout } from '../../core/src/circuit.ts';
import { inPhotoOrder, seenAll, seenAt, seenNear } from '../src/check/seen.ts';

// A resistor and a chip with two gates drawn one at a time, each gate seen in its own place.
const layout: SchematicLayout = {
  parts: { R1: { x: 0, y: 0 }, U1: { x: 100, y: 0 } },
  units: {
    U1: [
      { unit: 1, gate: 'nand', x: 100, y: 0 },
      { unit: 3, gate: 'nand', x: 100, y: 80 },
    ],
  },
  seen: {
    R1: [{ x: 120, y: 300 }],
    U1: [
      { x: 500, y: 200 },
      { x: 520, y: 700 },
    ],
  },
};

test('a piece is where it was seen, and a chip drawn in pieces has a place for each', () => {
  assert.deepEqual(seenAt(layout, 'R1'), { x: 120, y: 300 });
  assert.deepEqual(seenAt(layout, 'U1/1'), { x: 500, y: 200 });
  // The second piece drawn is unit 3: the place goes by the order of the pieces, not the unit.
  assert.deepEqual(seenAt(layout, 'U1/3'), { x: 520, y: 700 });
  assert.equal(seenAll(layout, 'U1').length, 2);
});

test('a part that was never seen has no place, and nothing throws', () => {
  assert.equal(seenAt(layout, 'C1'), undefined);
  assert.deepEqual(seenAll(layout, 'C1'), []);
  assert.equal(seenAt(undefined, 'R1'), undefined);
  assert.deepEqual(seenAll(undefined, 'R1'), []);
  // A piece that is not one of the chip's, or the box with its other pins.
  assert.equal(seenAt(layout, 'U1/2'), undefined);
  assert.equal(seenAt(layout, 'U1/power'), undefined);
  // Kept from before, with places that are not places.
  const broken = { parts: {}, seen: { R1: [{ x: Number.NaN, y: 3 }], R2: 'here', R3: [null] } } as unknown as SchematicLayout;
  for (const ref of ['R1', 'R2', 'R3']) {
    assert.equal(seenAt(broken, ref), undefined);
    assert.deepEqual(seenAll(broken, ref), []);
  }
});

test('a part seen once is there whichever piece of it is asked for', () => {
  const once: SchematicLayout = { parts: {}, units: { U2: [{ unit: 1, x: 0, y: 0 }, { unit: 2, x: 0, y: 0 }] }, seen: { U2: [{ x: 10, y: 10 }] } };
  assert.deepEqual(seenAt(once, 'U2/2'), { x: 10, y: 10 });
});

test('the parts are read left to right, and down where they are above each other', () => {
  // A divider on the left, R1 over R2 though R2 is drawn a little further left, then C1 and an
  // LED to its right.
  const order = inPhotoOrder([
    { key: 'D1', at: { x: 800, y: 400 } },
    { key: 'R2', at: { x: 90, y: 600 } },
    { key: 'C1', at: { x: 400, y: 500 } },
    { key: 'R1', at: { x: 110, y: 200 } },
  ]).map((p) => p.key);
  assert.deepEqual(order, ['R1', 'R2', 'C1', 'D1']);
});

test('each piece of a chip drawn in pieces comes where it was seen, and parts never seen come last', () => {
  const order = inPhotoOrder([
    { key: 'X1' },
    { key: 'U1/2', at: { x: 700, y: 100 } },
    { key: 'R1', at: { x: 400, y: 100 } },
    { key: 'U1/1', at: { x: 200, y: 900 } },
    { key: 'C9' },
  ]);
  assert.deepEqual(
    order.map((p) => p.key),
    ['U1/1', 'R1', 'U1/2', 'X1', 'C9'],
  );
  assert.deepEqual(inPhotoOrder([]), []);
});

test('a piece further across than a column from the first one in it starts the next column', () => {
  // Each 40 across from the one before: R1 and R2 are one column, R3 the next.
  const order = inPhotoOrder([
    { key: 'R3', at: { x: 180, y: 300 } },
    { key: 'R2', at: { x: 140, y: 500 } },
    { key: 'R1', at: { x: 100, y: 400 } },
  ]).map((p) => p.key);
  assert.deepEqual(order, ['R1', 'R2', 'R3']);
});

test('a tap picks the piece seen nearest to it, if it is near enough', () => {
  const pieces = [
    { key: 'R1', at: { x: 100, y: 100 }, reach: 100 },
    { key: 'R2', at: { x: 300, y: 100 }, reach: 100 },
  ];
  // On a photo 1000 pixels square.
  assert.equal(seenNear(pieces, { x: 180, y: 110 }, 1000, 1000), 'R1');
  assert.equal(seenNear(pieces, { x: 230, y: 110 }, 1000, 1000), 'R2');
  // Far from both: nothing.
  assert.equal(seenNear(pieces, { x: 200, y: 600 }, 1000, 1000), undefined);
  assert.equal(seenNear([], { x: 200, y: 600 }, 1000, 1000), undefined);
});

test('how near is measured in the photo, whatever its shape', () => {
  // Three times as wide as it is high: 60 across is 180 pixels, 60 down only 60.
  const pieces = [
    { key: 'R1', at: { x: 500, y: 500 }, reach: 100 },
    { key: 'R2', at: { x: 500, y: 900 }, reach: 100 },
  ];
  assert.equal(seenNear(pieces, { x: 560, y: 500 }, 3000, 1000), undefined);
  assert.equal(seenNear(pieces, { x: 500, y: 560 }, 3000, 1000), 'R1');
});

test('a big part is reached from further away than a small one', () => {
  const pieces = [
    { key: 'R1', at: { x: 100, y: 100 }, reach: 100 },
    { key: 'U1', at: { x: 400, y: 100 }, reach: 170 },
  ];
  assert.equal(seenNear(pieces, { x: 180, y: 100 }, 1000, 1000), 'R1');
  // Nearer the resistor, but out of its reach, and inside the chip's.
  assert.equal(seenNear(pieces, { x: 240, y: 100 }, 1000, 1000), 'U1');
  // Out of both.
  assert.equal(seenNear(pieces, { x: 210, y: 100 }, 1000, 1000), undefined);
});
