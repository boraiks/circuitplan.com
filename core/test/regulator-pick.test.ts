// A regulator drawn as a box with no part number, built with one from the parts list.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading } from '../src/reading.ts';
import { buildWith, missingChips } from '../src/stand-in.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// A box with three legs feeding an LED from a higher voltage.
const drawn = (legs: [string, string, string], volts: number, partNumber?: string, out?: string): Reading => ({
  parts: [
    { ref: 'U1', kind: 'ic', ...(partNumber ? { partNumber } : {}), x: 500, y: 400 },
    { ref: 'R1', kind: 'resistor', value: '330', x: 700, y: 400 },
    { ref: 'D1', kind: 'led', value: 'red', x: 800, y: 600 },
    { ref: 'C1', kind: 'capacitor', value: '100n', x: 300, y: 600 },
  ],
  nets: [
    { label: 'VIN', pins: [{ ref: 'U1', label: legs[0] }, { ref: 'C1' }] },
    { ...(out ? { label: out } : {}), pins: [{ ref: 'U1', label: legs[1] }, { ref: 'R1' }] },
    { pins: [{ ref: 'R1' }, { ref: 'D1', label: 'A' }] },
    { label: 'GND', pins: [{ ref: 'U1', label: legs[2] }, { ref: 'D1', label: 'K' }, { ref: 'C1' }] },
  ],
  supplies: [
    { label: 'VIN', volts },
    { label: 'GND', volts: 0 },
  ],
});

const legsOf = (c: { nets: { name: string; pins: string[] }[] }) => Object.fromEntries(c.nets.flatMap((n) => n.pins.filter((p) => p.startsWith('U1.')).map((p) => [p, n.name])));

test('a box with the legs of a regulator and no part number is built with the one picked', () => {
  const { circuit, notes } = checkReading(drawn(['VI', 'VO', 'GND'], 9), catalog);
  assert.ok(notes.some((n) => /^No part number was read for U1, a voltage regulator\. Pick the one you have\.$/.test(n)), notes.join('\n'));
  const [m, ...rest] = missingChips(circuit, catalog);
  assert.equal(rest.length, 0);
  assert.equal(m.regulator, true);
  assert.deepEqual(m.refs, ['U1']);
  // One for each voltage that 9 V is enough for, the lowest first, and the 7805 for 5 V.
  assert.deepEqual(m.choices.map((e) => e.outputVolts), [3.3, 5, 6]);
  assert.equal(m.choices[1].id, 'LM7805CT');

  const five = m.choices.find((e) => e.outputVolts === 5)!;
  const built = buildWith(circuit, catalog, m, five.id);
  const names = (type: string) => `U1.${five.pins.find((p) => p.type === type)!.name}`;
  assert.deepEqual(legsOf(built), { ...legsOf(built), [names('supply')]: 'VIN', [names('ground')]: 'GND' });
  assert.equal(built.nets.find((n) => n.pins.includes(names('output')))?.pins.includes('R1.1') || built.nets.find((n) => n.pins.includes(names('output')))?.pins.includes('R1.2'), true);
  assert.deepEqual(missingChips(built, catalog), []);
  assert.deepEqual(validateCircuit(built, catalog), []);
  assert.deepEqual(electricalChecks(built, catalog).filter((r) => r.severity === 'danger'), []);
  const placed = placeCircuit(built, catalog);
  assert.deepEqual(verifyPlacement(built, catalog, placed), []);
});

test('a voltage printed at the box or on its output wire leaves the regulators that make it', () => {
  for (const reading of [drawn(['IN', 'OUT', 'GND'], 12, '5V Regulator'), drawn(['Vin', 'Vout', 'GND'], 12, undefined, '+5V')]) {
    const [m] = missingChips(checkReading(reading, catalog).circuit, catalog);
    assert.ok(m.choices.length > 1);
    assert.ok(m.choices.every((e) => e.outputVolts === 5), m.choices.map((e) => e.id).join());
  }
});

test('a box set from a third leg, or fed from below ground, gets regulators of that kind', () => {
  const [set] = missingChips(checkReading(drawn(['IN', 'OUT', 'ADJ'], 12), catalog).circuit, catalog);
  assert.ok(set.choices.length > 0);
  assert.ok(set.choices.every((e) => e.outputVolts === undefined && e.pins.some((p) => p.type === 'supply')));
  const [below] = missingChips(checkReading(drawn(['IN', 'OUT', 'GND'], -12), catalog).circuit, catalog);
  assert.ok(below.choices.length > 0);
  assert.ok(below.choices.every((e) => e.outputVolts! < 0 && e.outputVolts! > -12));
});

test('a box with other legs, or with a number the parts list has, gets no regulator to pick', () => {
  assert.deepEqual(missingChips(checkReading(drawn(['A', 'B', 'GND'], 9), catalog).circuit, catalog), []);
  assert.deepEqual(missingChips(checkReading(drawn(['VI', 'VO', 'GND'], 9, '7805'), catalog).circuit, catalog), []);
});
