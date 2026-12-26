// A chip made for soldering, on a small adapter board.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { columnsOf, coveredHoles, pinHole } from '../src/packages.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading } from '../src/reading.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { missingChips, needsAdapter, swapChip } from '../src/stand-in.ts';
import { buildSteps } from '../src/steps.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// The capacitance multiplier from a lab sheet, as read: both op-amps in one chip.
const multiplier = (volts: number): Reading => ({
  parts: [
    { ref: 'R1', kind: 'resistor', value: '1k', x: 468, y: 155, rotation: 0 },
    { ref: 'R2', kind: 'resistor', value: '10k', x: 612, y: 155, rotation: 0 },
    { ref: 'R3', kind: 'resistor', value: '2k', x: 612, y: 424, rotation: 0 },
    { ref: 'C1', kind: 'capacitor', value: '100n', x: 435, y: 812, rotation: 0 },
    { ref: 'C2', kind: 'capacitor', value: '10p', x: 684, y: 290, rotation: 90 },
    { ref: 'G1', kind: 'gate', gate: 'opamp', partNumber: 'TLV9062', x: 298, y: 484 },
    { ref: 'G2', kind: 'gate', gate: 'opamp', partNumber: 'TLV9062', x: 781, y: 484 },
  ],
  nets: [
    { label: 'Cout', pins: [{ ref: 'G1', label: '+' }, { ref: 'C1' }] },
    { pins: [{ ref: 'G1', label: '-' }, { ref: 'G1', label: 'out' }, { ref: 'R1' }] },
    { pins: [{ ref: 'R1' }, { ref: 'R2' }, { ref: 'R3' }] },
    { pins: [{ ref: 'R2' }, { ref: 'C2' }, { ref: 'G2', label: 'out' }, { ref: 'C1' }] },
    { pins: [{ ref: 'R3' }, { ref: 'C2' }, { ref: 'G2', label: '-' }] },
    { label: 'GND', pins: [{ ref: 'G2', label: '+' }] },
    { label: 'VEE', pins: [{ ref: 'G1', label: 'V-' }, { ref: 'G2', label: 'V-' }] },
    { label: 'VCC', pins: [{ ref: 'G1', label: 'V+' }, { ref: 'G2', label: 'V+' }] },
  ],
  supplies: [
    { label: 'VEE', volts: -volts },
    { label: 'VCC', volts },
    { label: 'GND', volts: 0 },
  ],
});
const read = (volts: number) => checkReading(multiplier(volts), catalog).circuit;

test('the adapter goes in like a DIP, and covers no hole but its own', () => {
  const pack = { type: 'SOIC', pins: 8 } as const;
  const at = (n: number) => {
    const h = pinHole(pack, n, 10);
    return `${h.row}${h.col}`;
  };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(at), ['f10', 'f11', 'f12', 'f13', 'e13', 'e12', 'e11', 'e10']);
  assert.equal(columnsOf(pack), 4);
  assert.deepEqual(coveredHoles(pack, 10), []);
});

test('two drawn op-amps are one chip on one adapter, and it is built', () => {
  const c = read(2.5);
  assert.deepEqual(c.parts.filter((p) => p.kind === 'ic').map((p) => p.part), ['TLV9062IDR']);
  assert.deepEqual(missingChips(c, catalog), []);
  assert.deepEqual(validateCircuit(c, catalog), []);
  assert.deepEqual(electricalChecks(c, catalog), []);
  const placement = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, placement), []);
  const steps = buildSteps(c, catalog, placement);
  const step = steps.find((s) => s.group === 'Chips')!;
  assert.ok(steps[0].kit?.some((k) => k.kind === 'adapter' && k.label === 'TLV9062IDR on an adapter board'));
  assert.equal(step.detail, 'Two op-amps, 8-pin chip on an adapter board');
  assert.equal(step.need?.kind, 'adapter');
  assert.match(step.notes.join(' '), /^Pin 1, with a 1 or a square pad, goes in f\d+\.$/);
});

test('more than 6 V between its power pins is a danger', () => {
  const codes = (volts: number) => electricalChecks(read(volts), catalog).filter((x) => x.code === 'CHIP_OVERVOLTAGE').map((x) => x.severity);
  assert.deepEqual(codes(2.5), []);
  assert.deepEqual(codes(2.9), ['warning']);
  assert.deepEqual(codes(5), ['danger']);
  assert.deepEqual(codes(12), ['danger']);
});

test('without an adapter, a chip with the same pins takes its place', () => {
  const c = read(2.5);
  const [a] = needsAdapter(c, catalog);
  assert.deepEqual([a.chip.id, a.refs, a.choices.map((e) => e.id)], ['TLV9062IDR', ['U1'], ['LM358P', 'LM2904P']]);
  const swapped = swapChip(c, a.refs, 'LM358P');
  assert.deepEqual(swapped.nets, c.nets);
  assert.deepEqual(needsAdapter(swapped, catalog), []);
  assert.deepEqual(validateCircuit(swapped, catalog), []);
  assert.deepEqual(verifyPlacement(swapped, catalog, placeCircuit(swapped, catalog)), []);
  // Nothing that fits runs on 2 V.
  assert.deepEqual(needsAdapter(read(1), catalog)[0].choices, []);
});

test('it can be shared', async () => {
  const c = read(2.5);
  const back = await fromShareCode(await toShareCode(c), catalog);
  assert.deepEqual(back.parts, c.parts);
});
