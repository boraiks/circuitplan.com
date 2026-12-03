import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CatalogError, createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading } from '../src/reading.ts';
import { buildSteps } from '../src/steps.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const entries = loadCatalogEntries();
// Chips still waiting for their second review count here, so their data is tested too.
const catalog = createCatalog(entries, { minReviews: 1 });

// Pin names in order, from a second reading of the datasheet pages made without seeing the
// catalog. A change here needs the datasheet open, not just a passing test.
const PINS: Record<string, string> = {
  LM358P: 'OUT1 IN1- IN1+ V- IN2+ IN2- OUT2 V+',
  SN74LS00N: '1A 1B 1Y 2A 2B 2Y GND 3Y 3B 3A 4Y 4B 4A VCC',
  SN74LS02N: '1Y 1A 1B 2Y 2A 2B GND 3A 3B 3Y 4A 4B 4Y VCC',
  SN74LS04N: '1A 1Y 2A 2Y 3A 3Y GND 4Y 4A 5Y 5A 6Y 6A VCC',
  SN74LS08N: '1A 1B 1Y 2A 2B 2Y GND 3Y 3A 3B 4Y 4A 4B VCC',
  SN74LS32N: '1A 1B 1Y 2A 2B 2Y GND 3Y 3A 3B 4Y 4A 4B VCC',
  SN74LS47N: "B C LT' BI'/RBO' RBI' D A GND e d c b a g f VCC",
  SN74LS74AN: "1CLR' 1D 1CLK 1PRE' 1Q 1Q' GND 2Q' 2Q 2PRE' 2CLK 2D 2CLR' VCC",
  SN74LS86AN: '1A 1B 1Y 2A 2B 2Y GND 3Y 3A 3B 4Y 4A 4B VCC',
  SN74LS90N: 'CKB R0(1) R0(2) NC VCC R9(1) R9(2) QC QB GND QD QA NC CKA',
  SN74LS138N: "A B C G2A' G2B' G1 Y7 GND Y6 Y5 Y4 Y3 Y2 Y1 Y0 VCC",
  SN74LS153N: "1G' B 1C3 1C2 1C1 1C0 1Y GND 2Y 2C0 2C1 2C2 2C3 A 2G' VCC",
  UA741CP: 'NC IN- IN+ VCC- NC OUT VCC+ NC',
  '2N3904': 'E B C',
  BC547: 'C B E',
  '3296W': '1 W 3',
  'B3F-1000': '1 2 3 4',
  'AI-1223-TWT-5V-2-R': '+ -',
  'SA56-11EWA': 'e d COM c dp b a COM2 f g',
  'SC56-11EWA': 'e d COM c dp b a COM2 f g',
};

for (const [id, pins] of Object.entries(PINS)) {
  test(`${id} pins match the second reading of its datasheet`, () => {
    const entry = catalog.entry(id)!;
    assert.equal([...entry.pins].sort((a, b) => a.number - b.number).map((p) => p.name).join(' '), pins);
  });
}

test('LM741CN pins match the second reading of its datasheet', () => {
  const names = catalog.entry('LM741CN')!.pins.map((p) => p.name);
  assert.deepEqual(names, ['OFFSET NULL 1', 'IN-', 'IN+', 'V-', 'OFFSET NULL 2', 'OUT', 'V+', 'NC']);
});

test('every chip has one supply pin and one ground or negative supply pin, and outputs are outputs', () => {
  for (const e of catalog.entries().filter((x) => !x.family)) {
    assert.equal(e.pins.filter((p) => p.type === 'supply').length, 1, e.id);
    assert.equal(e.pins.filter((p) => p.type === 'ground' || p.type === 'negative-supply').length, 1, e.id);
    for (const p of e.pins.filter((x) => /^\d?(Y\d?|Q[A-D]?'?|OUT\d?)$|^[a-g]$|^OUT\d$/.test(x.name))) assert.equal(p.type, 'output', `${e.id} ${p.name}`);
    for (const p of e.pins.filter((x) => x.unit !== undefined)) assert.match(p.name, new RegExp(`${p.unit}`), `${e.id} ${p.name}`);
  }
});

test('a chip with one review is not usable in the app', () => {
  const production = createCatalog(entries, { minReviews: 2 });
  for (const id of production.awaitingReview()) assert.equal(production.entry(id), undefined);
});

test('two chips can not share a printed name', () => {
  const copy = (id: string) => structuredClone(entries.find((e) => (e as { id: string }).id === id)) as Record<string, unknown>;
  const nor = copy('SN74LS02N');
  nor.printedAs = ['7400'];
  assert.throws(() => createCatalog([copy('SN74LS00N'), nor], { minReviews: 1 }), CatalogError);
});

test('a pin may only be marked as free to leave open with a place in the datasheet', () => {
  const lm741 = structuredClone(entries.find((e) => (e as { id: string }).id === 'LM741CN')) as { source: { openPinsReference?: string } };
  delete lm741.source.openPinsReference;
  assert.throws(() => createCatalog([lm741], { minReviews: 1 }), /openPinsReference/);
});

const read = (partNumber: string, pins: object[]): ReturnType<typeof checkReading> => {
  const reading: Reading = {
    parts: [
      { ref: 'U1', kind: 'ic', partNumber, x: 500, y: 500 },
      ...pins.map((_, i) => ({ ref: `R${i + 1}`, kind: 'resistor' as const, value: '1k', x: 100 * i, y: 0 })),
    ],
    nets: pins.map((p, i) => ({ pins: [{ ref: `R${i + 1}` }, { ref: 'U1', ...p }] })),
    supplies: [],
  };
  return checkReading(reading, catalog);
};
const joined = (r: ReturnType<typeof checkReading>) => r.circuit.nets.map((n) => n.pins.find((p) => p.startsWith('U1.')));

test('the names schematics print lead to the right chip, with a note', () => {
  const cases = { '7400': 'SN74LS00N', '74LS00': 'SN74LS00N', SN74LS00: 'SN74LS00N', '741': 'LM741CN', LM741: 'LM741CN', 'µA741': 'UA741CP', UA741: 'UA741CP', LM358: 'LM358P', '74138': 'SN74LS138N', '7447': 'SN74LS47N' };
  for (const [printed, id] of Object.entries(cases)) {
    const r = read(printed, [{ number: 1 }]);
    assert.equal(r.circuit.parts[0].part, id, printed);
    assert.ok(r.notes.some((n) => n.includes(printed) && n.includes(id)), printed);
  }
  // A different family is a different chip with other limits, so it is not swapped in.
  assert.equal(read('74HC00', [{ number: 1 }]).circuit.parts[0].part, '74HC00');
});

test('+ and - inside an op-amp are its inputs, never its supply pins', () => {
  assert.deepEqual(joined(read('LM741', [{ label: '+' }, { label: '-' }])), ['U1.IN+', 'U1.IN-']);
  assert.deepEqual(joined(read('LM741', [{ label: 'V-' }, { label: 'V+' }, { label: '−' }])), ['U1.V-', 'U1.V+', 'U1.IN-']);
  const ok = read('LM741', [{ number: 3, label: '+' }, { number: 2, label: '-' }, { number: 7, label: 'VCC' }, { number: 4, label: 'VEE' }]);
  assert.equal(ok.circuit.doubts, undefined);
  assert.equal(read('LM741', [{ number: 2, label: '+' }]).circuit.doubts?.length, 1, 'swapped inputs are a doubt');
  assert.equal(read('LM741', [{ number: 4, label: '-' }]).circuit.doubts?.length, 1, 'a minus input on the supply pin is a doubt');
  assert.deepEqual(joined(read('LM358', [{ label: '+' }])), [], 'two op-amps inside: no guess');
});

const part = (ref: string, kind: 'resistor' | 'led' | 'ic', rest: object) => ({ ref, kind, ...rest });

// A 741 inverting amplifier on +12 V and -12 V.
const inverting: Circuit = {
  format: 'circuitplan/circuit@0',
  title: 'Inverting amplifier',
  supplies: [{ net: 'VPOS', volts: 12 }, { net: 'GND', volts: 0 }, { net: 'VNEG', volts: -12 }],
  parts: [part('U1', 'ic', { part: 'LM741CN' }), part('R1', 'resistor', { value: '10k' }), part('R2', 'resistor', { value: '100k' }), part('R3', 'resistor', { value: '10k' })],
  nets: [
    { name: 'VPOS', pins: ['U1.V+'] },
    { name: 'VNEG', pins: ['U1.V-'] },
    { name: 'GND', pins: ['U1.IN+', 'R1.1', 'R3.2'] },
    { name: 'INV', pins: ['U1.IN-', 'R1.2', 'R2.1'] },
    { name: 'OUT', pins: ['U1.OUT', 'R2.2', 'R3.1'] },
  ],
};

// One gate of a 7400 as an inverter driving an LED; the other three gates are spare.
const nand: Circuit = {
  format: 'circuitplan/circuit@0',
  title: 'NAND as inverter',
  supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  parts: [part('U1', 'ic', { part: 'SN74LS00N' }), part('R1', 'resistor', { value: '10k' }), part('R2', 'resistor', { value: '330' }), part('D1', 'led', { value: 'red' })],
  nets: [
    { name: 'VCC', pins: ['U1.VCC', 'R1.1', 'D1.A'] },
    { name: 'GND', pins: ['U1.GND'] },
    { name: 'IN', pins: ['R1.2', 'U1.1A', 'U1.1B'] },
    { name: 'Y', pins: ['U1.1Y', 'R2.1'] },
    { name: 'K', pins: ['R2.2', 'D1.K'] },
  ],
};

// The widest chip so far, with most of its pins in use.
const decoder: Circuit = {
  format: 'circuitplan/circuit@0',
  title: '7447 showing a digit',
  supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  parts: [
    part('U1', 'ic', { part: 'SN74LS47N' }),
    ...[...'abcdefg'].flatMap((s, i) => [part(`R${i + 1}`, 'resistor', { value: '330' }), part(`D${i + 1}`, 'led', { value: 'red' })]),
  ],
  nets: [
    { name: 'VCC', pins: ['U1.VCC', "U1.LT'", "U1.RBI'", ...[...'abcdefg'].map((_, i) => `D${i + 1}.A`)] },
    { name: 'GND', pins: ['U1.GND', 'U1.A', 'U1.B', 'U1.C', 'U1.D'] },
    ...[...'abcdefg'].flatMap((s, i) => [
      { name: `S${i + 1}`, pins: [`U1.${s}`, `R${i + 1}.1`] },
      { name: `K${i + 1}`, pins: [`R${i + 1}.2`, `D${i + 1}.K`] },
    ]),
  ],
};

for (const circuit of [inverting, nand, decoder]) {
  test(`${circuit.title}: passes the checks and is laid out with nothing wrong`, () => {
    assert.deepEqual(validateCircuit(circuit, catalog), []);
    assert.deepEqual(electricalChecks(circuit, catalog), []);
    const placement = placeCircuit(circuit, catalog);
    assert.deepEqual(verifyPlacement(circuit, catalog, placement), []);
    const placed = buildSteps(circuit, catalog, placement).filter((s) => s.item).length;
    assert.equal(placed, circuit.parts.length + placement.jumpers.length);
  });
}

test('a used gate with an open input is a warning, spare gates are not', () => {
  const c = structuredClone(nand);
  c.nets.find((n) => n.name === 'IN')!.pins = ['R1.2', 'U1.1A'];
  const found = electricalChecks(c, catalog);
  assert.deepEqual(found.map((r) => r.code), ['INPUT_FLOATING']);
  assert.match(found[0].message, /pin 2 \(1B\)/);
});

test('an op-amp without its negative supply is a warning that says so', () => {
  const c = structuredClone(inverting);
  c.nets = c.nets.filter((n) => n.name !== 'VNEG');
  c.supplies = c.supplies.filter((s) => s.net !== 'VNEG');
  assert.match(electricalChecks(c, catalog).find((r) => r.code === 'CHIP_UNPOWERED')!.message, /pin 4 \(V-\).*negative supply/);
});

test('9 V on a 74LS chip is a danger', () => {
  const c = structuredClone(nand);
  c.supplies[0].volts = 9;
  assert.deepEqual(electricalChecks(c, catalog).map((r) => `${r.severity}:${r.code}`), ['danger:CHIP_OVERVOLTAGE']);
});
