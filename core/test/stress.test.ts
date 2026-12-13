import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { lineCrosses, partFootprint } from '../src/bodies.ts';
import { rowY } from '../src/board.ts';
import type { Point } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit, PlacementError } from '../src/place.ts';
import { buildSteps } from '../src/steps.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

// Circuits that crowd the board on purpose: several parts on the same pins, a busy chip
// pin, parts straight across the supply, two chips. The debug page shows the same ones.
const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const dir = new URL('../../fixtures/stress/', import.meta.url);
const load = (file: string): Circuit => JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

// The most wires each board has needed so far. A placer change that needs more is a step
// back; one that needs fewer should lower the number here.
const WIRE_BUDGET: Record<string, number> = {
  'busy-chip-pin.json': 13,
  // Four of these join the two halves of its rails.
  'clock-module.json': 45,
  'crowded-node.json': 5,
  'decoupled-chips.json': 14,
  'decoupling.json': 10,
  'parallel-resistors.json': 2,
  'rc-same-pins.json': 3,
  'series-chain.json': 2,
  'seven-segment-counter.json': 24,
  'two-chips.json': 16,
};

for (const file of files.filter((f) => f !== 'shorted-part.json')) {
  test(`stress: ${file} is laid out and the independent check finds nothing`, () => {
    const circuit = load(file);
    assert.deepEqual(validateCircuit(circuit, catalog), []);
    const placement = placeCircuit(circuit, catalog);
    assert.deepEqual(verifyPlacement(circuit, catalog, placement), []);
    const steps = buildSteps(circuit, catalog, placement);
    const placed = steps.filter((s) => s.item).length;
    assert.equal(placed, circuit.parts.length + placement.jumpers.length, 'every part and wire gets a step');
    assert.deepEqual(placeCircuit(circuit, catalog), placement, 'the same circuit always gives the same board');
    assert.ok(file in WIRE_BUDGET, `${file} needs a wire budget`);
    assert.ok(placement.jumpers.length <= WIRE_BUDGET[file], `${placement.jumpers.length} wires, budget ${WIRE_BUDGET[file]}`);

    // No wire runs over a standing LED or capacitor: it would have to loop high over it.
    const RAIL_Y = { 'top+': -3, 'top-': -2, 'bottom+': 13, 'bottom-': 14 };
    const y = (p: Point) => (p.kind === 'hole' ? rowY(p.row) : RAIL_Y[p.rail]);
    const standing = placement.parts.flatMap((x) => partFootprint(x.kind, x.legs[0].hole, x.legs[1].hole) ?? []).filter((f) => f.shape === 'circle');
    for (const j of placement.jumpers) {
      assert.ok(!standing.some((f) => lineCrosses(f, j.from.col, y(j.from), j.to.col, y(j.to))), `${j.id} runs over a standing part`);
    }
  });
}

test('stress: a row of chips too long for the board closes up, each switch beside its chip', () => {
  // Three 555s, three logic chips, a trimmer, a button and a slide switch: three columns apart
  // they need more than the board's 63. Closed up, two columns lie between their outermost legs,
  // and each part with fixed feet sits after the chip it is wired to, so flat wires find a way too.
  // The chips go in the order that keeps those wired together close: the AND chip (U5) that the
  // three 555s and the other two logic chips all feed sits in the middle, not at the far end.
  const placement = placeCircuit(load('clock-module.json'), catalog);
  assert.deepEqual(
    placement.ics.map((ic) => ic.ref),
    ['U1', 'RV1', 'U2', 'SW1', 'U6', 'U5', 'U4', 'U3', 'SW2'],
  );
  const legs = placement.ics.map((ic) => ic.pins.map((p) => p.hole.col));
  const gaps = legs.slice(1).map((cols, i) => Math.min(...cols) - Math.max(...legs[i]) - 1);
  assert.deepEqual(gaps, [2, 2, 2, 2, 2, 2, 2, 2]);
});

test('a line passes over a body only where it really does', () => {
  const box = { shape: 'box', minX: 0, maxX: 2, minZ: 0, maxZ: 1 } as const;
  const circle = { shape: 'circle', x: 5, z: 5, r: 1 } as const;
  assert.equal(lineCrosses(box, -1, 0.5, 3, 0.5), true);
  assert.equal(lineCrosses(box, -1, -1, 3, -0.2), false);
  assert.equal(lineCrosses(box, -1, 2, 1, -1), true, 'diagonally through a corner');
  assert.equal(lineCrosses(circle, 3, 5.5, 7, 5.5), true);
  assert.equal(lineCrosses(circle, 3, 3, 7, 3.5), false);
  assert.equal(lineCrosses(circle, 3, 3, 4, 3), false, 'stops short');
  assert.equal(lineCrosses(circle, 5, 3.9, 6, 3.9, 0.2), true, 'margin widens the body');
});

test('stress: a part with both legs on one wire is stopped at Check, not at the board', () => {
  const circuit = load('shorted-part.json');
  const issues = validateCircuit(circuit, catalog);
  assert.deepEqual(issues.map((i) => [i.code, i.ref]), [['SHORTED_PART', 'R2']]);
  assert.throws(() => placeCircuit(circuit, catalog), (e: unknown) => e instanceof PlacementError && e.code === 'INVALID_CIRCUIT');
});
