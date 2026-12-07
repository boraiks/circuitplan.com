// Gates and op-amps drawn with a chip the catalog doesn't have, built with one it has.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Circuit } from '../src/circuit.ts';
import type { Reading } from '../src/reading.ts';
import { buildWith, missingChips, standIn } from '../src/stand-in.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// Two op-amps without names or pin numbers; only the supply ends say which is which.
const followers = (volts: number): Reading => ({
  parts: [
    { ref: 'G1', kind: 'gate', gate: 'opamp', partNumber: 'OPA2604', x: 300, y: 500 },
    { ref: 'G2', kind: 'gate', gate: 'opamp', partNumber: 'OPA2604', x: 700, y: 500 },
    { ref: 'R1', kind: 'resistor', value: '1k', x: 500, y: 500 },
    { ref: 'R2', kind: 'resistor', value: '100k', x: 100, y: 700 },
  ],
  nets: [
    { label: 'VIN', pins: [{ ref: 'G1', label: '+' }, { ref: 'R2' }] },
    { label: 'GND', pins: [{ ref: 'R2' }] },
    { pins: [{ ref: 'G1', label: '-' }, { ref: 'G1', label: 'out' }, { ref: 'R1' }] },
    { pins: [{ ref: 'R1' }, { ref: 'G2', label: '+' }] },
    { label: 'VOUT', pins: [{ ref: 'G2', label: '-' }, { ref: 'G2', label: 'out' }] },
    { label: `${volts} V`, pins: [{ ref: 'G1', label: 'V+' }, { ref: 'G2', label: 'V+' }] },
    { label: `-${volts} V`, pins: [{ ref: 'G1', label: 'V-' }, { ref: 'G2', label: 'V-' }] },
  ],
  supplies: [
    { label: `${volts} V`, volts },
    { label: `-${volts} V`, volts: -volts },
    { label: 'GND', volts: 0 },
  ],
});

test('supply ends without numbers are supply pins, not inputs', () => {
  const { circuit } = checkReading(followers(2.5), catalog);
  const pins = (v: number) => circuit.nets.find((n) => n.name === circuit.supplies.find((s) => s.volts === v)?.net)?.pins;
  assert.deepEqual(pins(2.5), ['G1.V+', 'G2.V+']);
  assert.deepEqual(pins(-2.5), ['G1.V-', 'G2.V-']);
  // The same with a chip that is in the catalog.
  const known = followers(2.5);
  known.parts[0].partNumber = known.parts[1].partNumber = 'LM358';
  const { circuit: c, unclear } = checkReading(known, catalog);
  assert.equal(unclear, 0);
  assert.deepEqual(c.parts.filter((p) => p.kind === 'ic').map((p) => p.part), ['LM358P']);
  assert.ok(c.nets.some((n) => n.pins.includes('U1.V+') && c.supplies.some((s) => s.net === n.name && s.volts === 2.5)));
});

test('only chips made for the voltage are offered', () => {
  assert.deepEqual(missingChips(checkReading(followers(2.5), catalog).circuit, catalog).map((m) => [m.part, m.choices.map((e) => e.id)]), [['OPA2604', ['LM358P', 'TL081CP', 'TL082CP', 'CA3130EZ']]]);
  assert.deepEqual(missingChips(checkReading(followers(12), catalog).circuit, catalog)[0].choices.map((e) => e.id).sort(), ['LM358P', 'LM741CN', 'TL081CP', 'TL082CP']);
  // On 2 V only a low-voltage op-amp runs.
  assert.deepEqual(missingChips(checkReading(followers(1), catalog).circuit, catalog).map((m) => m.choices.map((e) => e.id)), [['MCP6002-I-P']]);
});

test('a stand-in takes over every wire, and is built', () => {
  const { circuit } = checkReading(followers(2.5), catalog);
  const { circuit: c } = standIn(circuit, catalog, ['G1', 'G2'], 'LM358P');
  assert.deepEqual(c.parts.map((p) => `${p.ref} ${p.part ?? p.value}`), ['R1 1k', 'R2 100k', 'U1 LM358P']);
  const joined = (a: string, b: string) => c.nets.some((n) => n.pins.includes(a) && n.pins.includes(b));
  assert.ok(joined('U1.OUT1', 'U1.IN1-') && joined('U1.OUT2', 'U1.IN2-') && c.nets.some((n) => n.pins.includes('U1.IN2+')));
  assert.deepEqual(c.nets.find((n) => n.pins.includes('U1.V+'))?.name, '2_5V');
  assert.deepEqual(c.terminals?.map((t) => `${t.name} ${t.pin}`), ['VIN U1.IN1+', 'VOUT U1.OUT2']);
  assert.deepEqual(c.layout?.units?.U1.map((u) => u.unit), [1, 2]);
  assert.deepEqual(validateCircuit(c, catalog), []);
  assert.deepEqual(missingChips(c, catalog), []);
  assert.deepEqual(electricalChecks(c, catalog).filter((x) => x.code === 'CHIP_UNPOWERED'), []);
  assert.deepEqual(verifyPlacement(c, catalog, placeCircuit(c, catalog)), []);
  // One op-amp to a chip needs two chips.
  const two = standIn(checkReading(followers(12), catalog).circuit, catalog, ['G1', 'G2'], 'LM741CN').circuit;
  assert.deepEqual(two.parts.filter((p) => p.kind === 'ic').map((p) => p.ref), ['U1', 'U2']);
});

test('a gate chip that is missing gets its power with the stand-in', () => {
  const { circuit } = checkReading(
    { parts: [{ ref: 'U1A', kind: 'gate', gate: 'nand', partNumber: 'SN74S00N', x: 500, y: 500 }], nets: [{ label: 'A', pins: [{ ref: 'U1A', label: 'in' }] }, { label: 'B', pins: [{ ref: 'U1A', label: 'in' }] }, { label: 'F', pins: [{ ref: 'U1A', label: 'out' }] }], supplies: [] },
    catalog,
  );
  const [m] = missingChips(circuit, catalog);
  assert.deepEqual(m.choices.map((e) => e.id), ['SN74LS00N', 'CD4011BE', 'CD4093BE', 'SN74HC00N']);
  const { circuit: c } = standIn(circuit, catalog, m.refs, 'SN74LS00N');
  assert.deepEqual(c.supplies, [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }]);
  assert.deepEqual(c.terminals?.map((t) => `${t.name} ${t.pin}`), ['A U1.1A', 'B U1.1B', 'F U1.1Y']);
});

test('a unit drawn with only the supply pins goes with the stand-in for the others', () => {
  // A dual op-amp drawn as U1A, U1B and U1C, the last with nothing but V+ and V-.
  const c: Circuit = {
    format: 'circuitplan/circuit@0',
    title: 'Two followers',
    supplies: [{ net: '+9V', volts: 9 }, { net: 'GND', volts: 0 }],
    parts: [
      { ref: 'U1C', kind: 'ic', part: 'NJU7032D' },
      { ref: 'U1A', kind: 'ic', part: 'NJU7032D' },
      { ref: 'U1B', kind: 'ic', part: 'NJU7032D' },
      { ref: 'R1', kind: 'resistor', value: '10k' },
    ],
    nets: [
      { name: '+9V', pins: ['U1C.V+', 'R1.1'] },
      { name: 'GND', pins: ['U1C.V-'] },
      { name: 'IN', pins: ['U1A.IN+', 'R1.2'] },
      { name: 'N1', pins: ['U1A.IN-', 'U1A.OUT', 'U1B.IN+'] },
      { name: 'OUT', pins: ['U1B.IN-', 'U1B.OUT'] },
    ],
    layout: { parts: {}, units: { U1A: [{ unit: 1, gate: 'opamp', x: 300, y: 500 }], U1B: [{ unit: 1, gate: 'opamp', x: 600, y: 500 }] } },
  };
  const [m, ...rest] = missingChips(c, catalog);
  assert.deepEqual([m.refs, m.power, rest.length], [['U1A', 'U1B'], ['U1C'], 0]);
  const built = buildWith(c, catalog, m, 'TL082CP');
  assert.deepEqual(built.parts.map((p) => `${p.ref} ${p.part ?? p.value}`), ['R1 10k', 'U1 TL082CP']);
  const net = (pin: string) => built.nets.find((n) => n.pins.includes(pin))?.name;
  assert.deepEqual([net('U1.VCC+'), net('U1.VCC-')], ['+9V', 'GND']);
  assert.deepEqual(missingChips(built, catalog), []);
  assert.deepEqual(validateCircuit(built, catalog), []);
  assert.deepEqual(electricalChecks(built, catalog).filter((x) => x.code === 'CHIP_UNPOWERED'), []);
});
