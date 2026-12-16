import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CatalogError, createCatalog, drawnAs } from '../src/catalog.ts';
import { unitsOf } from '../src/chip-units.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading } from '../src/reading.ts';
import { buildSteps } from '../src/steps.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';
import { SECOND_READING } from './second-reading.ts';

const entries = loadCatalogEntries();
const catalog = createCatalog(entries, { minReviews: 2 });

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
  '2N3906': 'E B C',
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

test('the pins of the parts added later match the second reading of their datasheets', () => {
  for (const [id, pins] of Object.entries(SECOND_READING)) {
    const entry = catalog.entry(id)!;
    assert.deepEqual([...entry.pins].sort((a, b) => a.number - b.number).map((p) => p.name.replaceAll(' ', '_')), pins.split(' '), id);
  }
});

test('LM741CN pins match the second reading of its datasheet', () => {
  const names = catalog.entry('LM741CN')!.pins.map((p) => p.name);
  assert.deepEqual(names, ['OFFSET NULL 1', 'IN-', 'IN+', 'V-', 'OFFSET NULL 2', 'OUT', 'V+', 'NC']);
});

// Two grounds (analog and digital), a ground and a negative supply, two supplies, or no supply at
// all: as their datasheets have them.
const OTHER_POWER: Record<string, [number, number]> = {
  ADC0804LCN: [1, 2],
  // Pins 3, 4, 5, 10, 11 and 12 are the heat sink, and pin 7 the ground of the inputs.
  LM380N: [1, 7],
  DAC0808LCN: [1, 2],
  '4N35': [0, 0],
  PC817XNNSZ1B: [0, 0],
  '4N25': [0, 0],
  '4N33': [0, 0],
  'CNY17-3': [0, 0],
  H11AA1: [0, 0],
  // A linear optocoupler: the LED and two photodiodes.
  IL300: [0, 0],
  // Triac-output optocouplers: the LED and the triac, no supply.
  MOC3021: [0, 0],
  MOC3041: [0, 0],
  MOC3063: [0, 0],
  MOC3052: [0, 0],
  // Analog multiplexers: a negative supply for the signals as well as the logic ground.
  CD4051BE: [1, 2],
  CD4052BE: [1, 2],
  CD4053BE: [1, 2],
  CD74HC4051E: [1, 2],
  CD74HC4052E: [1, 2],
  CD74HC4053E: [1, 2],
  // One supply for its logic and one for the motors, and four grounds that also cool it.
  L293DNE: [2, 4],
  SN754410NE: [2, 4],
  // Darlington arrays: the load brings its own supply.
  ULN2003AN: [0, 1],
  ULN2004AN: [0, 1],
  ULN2803A: [0, 1],
  TBD62083APG: [0, 1],
  // A power shift register: three grounds for the current of its eight outputs.
  TPIC6B595N: [1, 3],
  // A modulator: the positive supply reaches it through the resistors on its pins.
  MC1496P: [0, 1],
  // A meter chip that drives LEDs: their ground as well as the negative supply.
  ICL7107CPLZ: [1, 2],
  // PWM controllers and gate drivers: a separate supply for the outputs, and on the IR2110 a
  // separate ground for the logic.
  SG3525AN: [2, 1],
  IR2110PBF: [2, 2],
  // Two op-amps with a supply pin each, joined inside.
  LM747CN: [2, 1],
};
// Pins whose names look like outputs: the multiplier's X and Y inputs, and the analog switch's
// ends, which pass signals both ways.
const NOT_OUTPUTS = new Set(['AD633JNZ Y1', 'AD633JNZ Y2', 'CD74HC4066E 1Y', 'CD74HC4066E 2Y', 'CD74HC4066E 3Y', 'CD74HC4066E 4Y']);
// Their pieces have letters instead of numbers in the pin names.
const LETTERED = /^CD4\d|^LF353|^LM747|^LM833|^MCP6002|^OPA2134/;

test('every chip has one supply pin and one ground or negative supply pin, and outputs are outputs', () => {
  for (const e of catalog.entries().filter((x) => !x.family)) {
    const [supplies, grounds] = OTHER_POWER[e.id] ?? [1, 1];
    assert.equal(e.pins.filter((p) => p.type === 'supply').length, supplies, e.id);
    assert.equal(e.pins.filter((p) => p.type === 'ground' || p.type === 'negative-supply').length, grounds, e.id);
    for (const p of e.pins.filter((x) => /^\d?(Y\d?|Q[A-H]?'?|OUT\d?)$|^[a-g]$|^OUT\d$/.test(x.name) && !NOT_OUTPUTS.has(`${e.id} ${x.name}`))) assert.equal(p.type, 'output', `${e.id} ${p.name}`);
    for (const p of e.pins.filter((x) => x.unit !== undefined)) if (!LETTERED.test(e.id)) assert.match(p.name, new RegExp(`${p.unit}`), `${e.id} ${p.name}`);
  }
});

test('the pieces of a chip are alike: the same kinds of pins', () => {
  for (const e of catalog.entries().filter((x) => !x.family && x.pins.some((p) => p.unit !== undefined))) {
    const kinds = new Map<number, string[]>();
    for (const p of e.pins) if (p.unit !== undefined) kinds.set(p.unit, [...(kinds.get(p.unit) ?? []), p.type]);
    const [first, ...rest] = [...kinds.values()].map((k) => k.sort().join(' '));
    assert.ok(rest.length > 0 && rest.every((k) => k === first), `${e.id}: ${[first, ...rest].join(' | ')}`);
  }
});

test('a gate chip has gates with one output, and op-amps and comparators a plus and a minus input', () => {
  for (const e of catalog.entries().filter((x) => x.gate)) {
    for (const [unit, pins] of unitsOf(e)) {
      assert.equal(pins.filter((p) => p.type === 'output').length, 1, `${e.id} ${unit}`);
      if (drawnAs(e.gate!) === 'opamp') assert.deepEqual(pins.filter((p) => p.type === 'input').map((p) => p.name.at(-1)).sort(), ['+', '-'], `${e.id} ${unit}`);
    }
  }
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
  // Another maker's letters in front and another package's at the end are the same chip.
  const more = {
    DM74LS00N: 'SN74LS00N', SN7400N: 'SN74LS00N', HD74LS47P: 'SN74LS47N', '74LS76': 'SN74LS76AN', '7483': 'DM74LS83AN', '74HC00': 'SN74HC00N', '74HC595': 'SN74HC595N',
    TC74HC00AP: 'SN74HC00N', TC74HC595AP: 'SN74HC595N', TC4011BP: 'CD4011BE',
    CD4011: 'CD4011BE', HEF4011BP: 'CD4011BE', '4017': 'CD4017BE', CD4007: 'CD4007UBE', TL071: 'TL071CP', TL084CN: 'TL084CN', LM324: 'LM324N', LF411: 'LF411CP', LM311N: 'LM311P', NE555N: 'NE555P',
    LM386: 'LM386N-1', '7805': 'LM7805CT', L7805CV: 'LM7805CT', LM7912: 'LM7912CT', LM317T: 'LM317KCS', '78L05': 'LM78L05ACZ', LM35: 'LM35DZ', LM723: 'UA723CN', ADC0804: 'ADC0804LCN', LM741H: 'LM741CN',
  };
  for (const [printed, id] of Object.entries(more)) assert.equal(read(printed, [{ number: 1 }]).circuit.parts[0].part, id, printed);
  // A different family is a different chip with other limits, so it is not swapped in.
  assert.equal(read('74HCT00', [{ number: 1 }]).circuit.parts[0].part, '74HCT00');
  // The letters of a transistor can mean another order of its legs.
  assert.equal(read('BC547X', [{ number: 1 }]).circuit.parts[0].part, 'BC547X');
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
