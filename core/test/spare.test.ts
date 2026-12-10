import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRailHoleColumn } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit } from '../src/place.ts';
import { spareInputs, withSpareTied } from '../src/spare.ts';
import { buildSteps } from '../src/steps.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// One XNOR gate of a CD4077 lights an LED; the other three gates are spare.
const xnor: Circuit = {
  format: 'circuitplan/circuit@0',
  title: 'One XNOR gate',
  supplies: [{ net: '+5V', volts: 5 }, { net: 'GND', volts: 0 }],
  parts: [{ ref: 'U1', kind: 'ic', part: 'CD4077BE' }, { ref: 'R1', kind: 'resistor', value: '390' }, { ref: 'D1', kind: 'led', value: 'red' }],
  nets: [
    { name: '+5V', pins: ['U1.VDD', 'U1.A'] },
    { name: 'GND', pins: ['U1.VSS', 'U1.B', 'D1.K'] },
    { name: 'OUT', pins: ['U1.J', 'R1.1'] },
    { name: 'LED', pins: ['R1.2', 'D1.A'] },
  ],
};

test('the inputs of the spare gates of a CMOS chip are found, with its ground', () => {
  const spare = spareInputs(xnor, catalog);
  assert.equal(spare.length, 1);
  assert.equal(spare[0].ref, 'U1');
  assert.equal(spare[0].ground, 'GND');
  assert.deepEqual(spare[0].pins.map((p) => p.number), [5, 6, 8, 9, 12, 13]);
});

test('on the board they go to the ground wire, and the drawn circuit stays as it was', () => {
  const tied = withSpareTied(xnor, catalog);
  assert.deepEqual(tied.nets.find((n) => n.name === 'GND')!.pins, ['U1.VSS', 'U1.B', 'D1.K', 'U1.C', 'U1.D', 'U1.E', 'U1.F', 'U1.G', 'U1.H']);
  assert.deepEqual(tied.nets.filter((n) => n.name !== 'GND'), xnor.nets.filter((n) => n.name !== 'GND'));
  assert.equal(xnor.nets.find((n) => n.name === 'GND')!.pins.length, 3);
});

test('a TTL chip, and a CMOS chip with no ground wired, are left alone', () => {
  const ttl: Circuit = {
    ...xnor,
    parts: [{ ref: 'U1', kind: 'ic', part: 'SN74LS32N' }, ...xnor.parts.slice(1)],
    nets: [
      { name: '+5V', pins: ['U1.VCC', 'U1.1A'] },
      { name: 'GND', pins: ['U1.GND', 'U1.1B', 'D1.K'] },
      { name: 'OUT', pins: ['U1.1Y', 'R1.1'] },
      { name: 'LED', pins: ['R1.2', 'D1.A'] },
    ],
  };
  assert.deepEqual(spareInputs(ttl, catalog), []);
  const floating = { ...xnor, nets: xnor.nets.map((n) => (n.name === 'GND' ? { ...n, pins: ['U1.B', 'D1.K'] } : n)) };
  assert.deepEqual(spareInputs(floating, catalog), []);
});

test('the board wires every spare input to ground, passes its check, and the steps say why', () => {
  const placement = placeCircuit(xnor, catalog);
  assert.deepEqual(verifyPlacement(xnor, catalog, placement), []);
  const steps = buildSteps(xnor, catalog, placement);
  const chip = steps.find((s) => s.title.startsWith('Place U1'))!;
  assert.ok(chip.notes.some((n) => n.startsWith('Pins 5, 6, 8, 9, 12 and 13 are inputs nothing is drawn to.')), chip.notes.join(' | '));
  const tieWires = steps.filter((s) => s.notes.some((n) => n.startsWith('Nothing is drawn to pin')));
  assert.equal(tieWires.length, 6);
});

test('next to each other, the spare inputs still get a rail hole each, never a gap in the rail', () => {
  // Pins 5 and 6 sit by columns 11 and 12 below the chip, next to its ground pin: the rail has no
  // hole by column 12, and a wire put there used to be drawn in the hole another wire had.
  for (const wires of ['jumper', 'flat'] as const) {
    const placement = placeCircuit(xnor, catalog, undefined, { wires });
    assert.deepEqual(verifyPlacement(xnor, catalog, placement), [], wires);
    const railEnds = placement.jumpers.flatMap((j) => [j.from, j.to]).filter((p) => p.kind === 'rail');
    for (const end of railEnds) assert.ok(isRailHoleColumn(end.col), `${wires}: ${end.kind === 'rail' ? end.rail : ''} by column ${end.col}`);
  }
});
