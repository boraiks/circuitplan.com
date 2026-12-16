import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_RAIL_ORDER, FULL_830, HALF_400 } from '../../core/src/board.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import { CIRCUIT_FORMAT } from '../../core/src/circuit.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { placeCircuit } from '../../core/src/place.ts';
import { buildSteps } from '../../core/src/steps.ts';
import { verifyPlacement } from '../../core/src/verify.ts';
import { loadCatalogEntries } from '../../core/test/helpers.ts';
import { readyToBuild } from '../src/readyToBuild.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

const cleanLed = (): Circuit => ({
  format: CIRCUIT_FORMAT,
  title: 'First light',
  parts: [
    { ref: 'R1', kind: 'resistor', value: '220' },
    { ref: 'D1', kind: 'led', value: 'red' },
  ],
  nets: [
    { name: 'VCC', pins: ['R1.1'] },
    { name: 'N1', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K'] },
  ],
  supplies: [
    { net: 'VCC', volts: 5 },
    { net: 'GND', volts: 0 },
  ],
});

test('a clean shared circuit goes straight to Build', () => {
  assert.equal(readyToBuild(cleanLed(), catalog), true);
});

test('anything the Check screen would ask about keeps the circuit on Check', () => {
  // No parts.
  assert.equal(readyToBuild({ ...cleanLed(), parts: [], nets: [] }, catalog), false);

  // A doubted wire.
  assert.equal(readyToBuild({ ...cleanLed(), doubts: [{ pins: ['R1.2', 'D1.A'], note: 'Not sure.' }] }, catalog), false);

  // A validation error (missing resistor value).
  const noVal = cleanLed();
  delete noVal.parts[0].value;
  assert.equal(readyToBuild(noVal, catalog), false);

  // A supply issue (no ground net for a supplied circuit).
  const noGnd: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'No ground',
    parts: [{ ref: 'R1', kind: 'resistor', value: '1k' }],
    nets: [{ name: 'VCC', pins: ['R1.1'] }, { name: 'N1', pins: ['R1.2'] }],
    supplies: [{ net: 'VCC', volts: 5 }],
  };
  assert.equal(readyToBuild(noGnd, catalog), false);

  // An unknown chip.
  const missing: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'Unknown chip',
    parts: [{ ref: 'U1', kind: 'ic', part: '74F74' }],
    nets: [{ name: 'VCC', pins: ['U1.14'] }, { name: 'GND', pins: ['U1.7'] }],
    supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  };
  assert.equal(readyToBuild(missing, catalog), false);

  // A chip that needs an adapter board (SMD).
  const smd = catalog.entries().find((e) => e.package.type === 'SOIC' || e.package.type === 'SOT-23');
  if (smd) {
    const adapter: Circuit = {
      format: CIRCUIT_FORMAT,
      title: 'Adapter chip',
      parts: [{ ref: 'U1', kind: 'ic', part: smd.id }],
      nets: smd.pins.slice(0, 2).map((p, i) => ({ name: i === 0 ? 'VCC' : 'GND', pins: [`U1.${p.name}`] })),
      supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
    };
    assert.equal(readyToBuild(adapter, catalog), false);
  }

  // Two disconnected circuits (each at least ENOUGH_PARTS = 4 parts).
  const split: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'Two circuits',
    parts: [
      { ref: 'R1', kind: 'resistor', value: '220' },
      { ref: 'R2', kind: 'resistor', value: '220' },
      { ref: 'R3', kind: 'resistor', value: '220' },
      { ref: 'D1', kind: 'led', value: 'red' },
      { ref: 'R4', kind: 'resistor', value: '220' },
      { ref: 'R5', kind: 'resistor', value: '220' },
      { ref: 'R6', kind: 'resistor', value: '220' },
      { ref: 'D2', kind: 'led', value: 'green' },
    ],
    nets: [
      { name: 'VCC', pins: ['R1.1', 'R4.1'] },
      { name: 'A1', pins: ['R1.2', 'R2.1'] },
      { name: 'A2', pins: ['R2.2', 'R3.1'] },
      { name: 'A3', pins: ['R3.2', 'D1.A'] },
      { name: 'B1', pins: ['R4.2', 'R5.1'] },
      { name: 'B2', pins: ['R5.2', 'R6.1'] },
      { name: 'B3', pins: ['R6.2', 'D2.A'] },
      { name: 'GND', pins: ['D1.K', 'D2.K'] },
    ],
    supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  };
  assert.equal(readyToBuild(split, catalog), false);

  // A danger check (LED wired straight across 5 V).
  const danger: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'Direct LED',
    parts: [{ ref: 'D1', kind: 'led', value: 'red' }],
    nets: [{ name: 'VCC', pins: ['D1.A'] }, { name: 'GND', pins: ['D1.K'] }],
    supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  };
  assert.equal(readyToBuild(danger, catalog), false);
});

test('small circuits lay out on a half-size board with either lettering, and oversized ones fall back to full size', () => {
  const small = cleanLed();
  const half = placeCircuit(small, catalog, HALF_400);
  assert.equal(half.board.id, 'half-400');
  assert.deepEqual(verifyPlacement(small, catalog, half), []);
  for (const lettering of ['a-top', 'j-top'] as const) {
    const steps = buildSteps(small, catalog, half, DEFAULT_RAIL_ORDER, lettering);
    assert.ok(steps.length > 2);
    assert.ok(steps[0].kit?.some((k) => k.label.includes('400')));
  }

  // Five 16-pin DIPs won't fit on 30 columns (half-size), so full-size takes over.
  const wide: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'Wide logic',
    parts: Array.from({ length: 5 }, (_, k) => ({ ref: `U${k + 1}`, kind: 'ic' as const, part: 'SN74LS138N' })),
    nets: [
      { name: 'VCC', pins: Array.from({ length: 5 }, (_, k) => `U${k + 1}.VCC`) },
      { name: 'GND', pins: Array.from({ length: 5 }, (_, k) => `U${k + 1}.GND`) },
      { name: 'N1', pins: ['U1.Y0', 'U2.A', 'U3.A', 'U4.A', 'U5.A'] },
    ],
    supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  };
  assert.throws(() => placeCircuit(wide, catalog, HALF_400));
  const full = placeCircuit(wide, catalog, FULL_830);
  assert.equal(full.board.id, 'full-830');
  assert.deepEqual(verifyPlacement(wide, catalog, full), []);
});
