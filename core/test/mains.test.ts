// Mains and voltages too high to touch: told from what a schematic says, whichever way it came in.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit } from '../src/circuit.ts';
import { isMainsNote } from '../src/files.ts';
import { importSchematic } from '../src/import.ts';
import { powerIn, powerOf, powerWarning } from '../src/mains.ts';
import { placeCircuit } from '../src/place.ts';
import { readSchematic } from '../src/read-flow.ts';
import { checkReading } from '../src/reading.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { buildSteps } from '../src/steps.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

const is = (text: string) => powerIn(text)?.is;

test('mains is known however it is written', () => {
  for (const text of ['230V AC', '220 VAC', '110-240 V~', '110/220V', '100V to 300V AC', '100V TO 300V AC source', 'AC 230V', '230V', '~230V', '230 V 50 Hz', '120Vrms', '0.23 kV AC', '230 AC', '240V AC MAINS', 'mains', 'Mains input', 'AC line', 'AC LINE IN', 'AC plug', 'wall socket', 'Netzspannung', 'transformerless power supply', 'Transfomerless power supply', 'Transformer 230V/12V', '230/12V', '230V AC to 12V DC'])
    assert.equal(is(text), 'mains', text);
});

test('a low AC voltage, an adapter and an ordinary name are not mains', () => {
  for (const text of ['9V AC wall adapter', '12 VAC', '12VAC secondary', '24V AC', '1 V AC', 'AC in', 'AC IN 1', 'AC', 'AC source', '40Hz', '50Hz', 'U~', 'V~', 'LINE IN', 'LINE OUT', 'plug', '3.5mm plug', 'mains hum filter', '50 Hz mains notch filter', '9V mains adapter', 'no mains', 'Output transformerless amplifier', 'transformerless audio amp', 'domains', '+9V', '5V to 15V', '-12V', 'VDD', 'V230', 'N1', 'R220', '1N4007', '220', '120k', '100Vpp', '1.230V', '3V-15V DC input 12V output converter', 'Main supply'])
    assert.equal(is(text), undefined, text);
});

test('a voltage over 60 V DC or 30 V AC is too high to touch', () => {
  for (const text of ['+300V', '300 V DC', '61V', '1kV', '48V AC', '230V DC', '+120V']) assert.equal(is(text), 'high', text);
  for (const text of ['60V', '48V', '+48 V DC', '30V AC', '24VAC', '-60V']) assert.equal(is(text), undefined, text);
});

const circuit = (over: Partial<Circuit> = {}): Circuit => ({
  format: CIRCUIT_FORMAT,
  title: 'My circuit',
  supplies: [{ net: 'VCC', volts: 9 }, { net: 'GND', volts: 0 }],
  parts: [{ ref: 'R1', kind: 'resistor', value: '1k' }, { ref: 'R2', kind: 'resistor', value: '1k' }],
  nets: [{ name: 'VCC', pins: ['R1.1'] }, { name: 'MID', pins: ['R1.2', 'R2.1'] }, { name: 'GND', pins: ['R2.2'] }],
  ...over,
});
const named = (...names: string[]) => circuit({ terminals: names.map((name, i) => ({ name, pin: ['R1.1', 'R1.2', 'R2.2'][i % 3] })) });

test('a circuit is told by its names, supplies, batteries, lamps and title', () => {
  assert.equal(powerOf(circuit()), undefined);
  assert.deepEqual(powerOf(named('230V AC')), { is: 'mains', words: '230V AC' });
  assert.equal(powerOf(circuit({ title: 'LED on 230V AC' }))?.is, 'mains');
  const supply = (...volts: number[]) => circuit({ supplies: [...volts.map((v, i) => ({ net: i ? 'MID' : 'VCC', volts: v })), { net: 'GND', volts: 0 }] });
  assert.deepEqual(powerOf(supply(300)), { is: 'high', words: '300 V' });
  assert.equal(powerOf(supply(60)), undefined);
  assert.equal(powerOf(supply(15, -15)), undefined);
  assert.deepEqual(powerOf(supply(35, -35)), { is: 'high', words: '70 V (-35 V to +35 V)' });
  const lamp = (value: string) => circuit({ parts: [{ ref: 'R1', kind: 'lamp', value }, { ref: 'R2', kind: 'resistor', value: '1k' }] });
  assert.equal(powerOf(lamp('230V 40W'))?.is, 'mains');
  assert.equal(powerOf(lamp('12V')), undefined);
  // What a part can take is not what the circuit runs from.
  assert.equal(powerOf(circuit({ parts: [{ ref: 'R1', kind: 'capacitor', value: '470n 250V' }, { ref: 'R2', kind: 'zener', value: '120V' }] })), undefined);
  // Batteries in a row add up.
  const cells = (value: string) => circuit({
    supplies: [],
    parts: [{ ref: 'B1', kind: 'battery', value }, { ref: 'B2', kind: 'battery', value }, { ref: 'R1', kind: 'resistor', value: '1k' }],
    nets: [{ name: 'A', pins: ['B1.+', 'R1.1'] }, { name: 'B', pins: ['B1.-', 'B2.+'] }, { name: 'C', pins: ['B2.-', 'R1.2'] }],
  });
  assert.equal(powerOf(cells('45V'))?.is, 'high');
  assert.equal(powerOf(cells('9V')), undefined);
});

test('L and N together are the wall socket, not among the letters of a display or beside a low AC voltage', () => {
  for (const names of [['L', 'N'], ['L1', 'N'], ['LIVE', 'NEUTRAL'], ['L', 'N', '230V AC'], ['L', 'N', 'PE']]) assert.equal(powerOf(named(...names))?.is, 'mains', names.join());
  assert.equal(powerOf(named('L', 'N'))?.words, 'L and N');
  for (const names of [['L'], ['N'], ['L', 'R'], ['L', 'M', 'N'], ['L', 'N', '12V AC'], ['LINE', 'OUT']]) assert.equal(powerOf(named(...names)), undefined, names.join());
});

test('a lamp on two-way switches with no voltage looks like house wiring, until it has a battery with one', () => {
  const stairs = (battery?: string): Circuit => ({
    format: CIRCUIT_FORMAT,
    title: 'Lamp',
    supplies: [],
    parts: [{ ref: 'S1', kind: 'ic', part: 'EG1218' }, { ref: 'S2', kind: 'ic', part: 'EG1218' }, { ref: 'E1', kind: 'lamp' }, { ref: 'B1', kind: 'battery', ...(battery ? { value: battery } : {}) }],
    nets: [{ name: 'N1', pins: ['S1.1', 'S2.1'] }, { name: 'N2', pins: ['S2.COM', 'E1.1'] }, { name: 'N3', pins: ['E1.2', 'B1.-'] }, { name: 'N4', pins: ['B1.+', 'S1.COM'] }],
    layout: { parts: {}, symbols: { S1: 'switch', S2: 'switch' } },
  });
  assert.deepEqual(powerOf(stairs()), { is: 'mains', words: '' });
  assert.equal(powerWarning(powerOf(stairs())!), 'This looks like house wiring. Mains can kill.');
  assert.equal(powerOf(stairs('9V')), undefined);
});

// A capacitor, a diode and a load on a source, as a photo's reading gives it.
const reading = (over: Record<string, unknown> = {}, mark?: string) => ({
  title: 'Supply',
  parts: [
    { ref: 'C1', kind: 'capacitor', value: '470n 250V', x: 200, y: 200 },
    { ref: 'D1', kind: 'diode', value: '1N4007', x: 500, y: 200 },
    { ref: 'R1', kind: 'resistor', value: '1k', x: 700, y: 400 },
  ],
  nets: [
    { ...(mark ? { marks: [mark] } : {}), pins: [{ ref: 'C1' }] },
    { pins: [{ ref: 'C1' }, { ref: 'D1', label: 'A' }] },
    { pins: [{ ref: 'D1', label: 'K' }, { ref: 'R1' }] },
    { label: 'GND', pins: [{ ref: 'R1' }] },
  ],
  supplies: [{ label: 'GND', volts: 0 }],
  ...over,
});

test('a photo of a mains circuit gets the danger, a photo of a low-voltage one does not', () => {
  const said = (raw: unknown) => electricalChecks(checkReading(raw, catalog).circuit, catalog).filter((x) => x.code === 'MAINS' || x.code === 'HIGH_VOLTAGE');
  const [danger, ...more] = said(reading({}, '100V to 300V AC'));
  assert.deepEqual(danger, { severity: 'danger', code: 'MAINS', message: 'Mains can kill ("100V to 300V AC"). Keep it off the breadboard.', refs: [] });
  assert.equal(more.length, 0);
  assert.deepEqual(said(reading({}, '12V AC')), []);
  assert.deepEqual(said(reading({}, 'signal generator, 1 V AC')), []);
});

test('what a reading leaves out of the circuit still counts: a plug, a transformer after a fuse', () => {
  const plus = (...parts: object[]) => checkReading({ ...reading(), parts: [...reading().parts, ...parts.map((p) => ({ x: 50, y: 50, ...p }))] }, catalog).circuit;
  assert.equal(powerOf(plus({ ref: 'J1', kind: 'connector', value: '230V AC' }))?.is, 'mains');
  assert.equal(powerOf(plus({ ref: 'J1', kind: 'connector', partNumber: 'AC PLUG' }))?.is, 'mains');
  assert.equal(powerOf(plus({ ref: 'J1', kind: 'connector', value: '24V AC' })), undefined);
  assert.equal(powerOf(plus({ ref: 'J1', kind: 'connector', value: 'DC plug 12V' })), undefined);
  assert.equal(powerOf(plus({ ref: 'F1', kind: 'ic', partNumber: 'Fuse 1A' }, { ref: 'T1', kind: 'ic', partNumber: 'Transformer' }))?.is, 'mains');
  assert.equal(powerOf(plus({ ref: 'F1', kind: 'ic', partNumber: 'Fuse 250V' })), undefined);
  assert.equal(powerOf(plus({ ref: 'F1', kind: 'ic', partNumber: 'Fuse 1A' }, { ref: 'T1', kind: 'ic', partNumber: 'Audio transformer' })), undefined);
  assert.equal(powerOf(plus({ ref: 'K1', kind: 'ic', partNumber: 'Relay 250VAC 10A' })), undefined);
});

test('mains that only one of the looks at a photo saw is still said', async () => {
  const looks = [reading({}, '230V AC'), reading()];
  for (const [first, twin] of [looks, [...looks].reverse()]) {
    const { circuit: read } = await readSchematic({ first: async () => first, twin: async () => twin }, catalog);
    assert.equal(powerOf(read)?.is, 'mains');
  }
});

const stepsOf = (c: Circuit) => buildSteps(c, catalog, placeCircuit(c, catalog));
const before = (c: Circuit) => stepsOf(c).find((s) => s.checklist)!.checklist!;

test('such a circuit still gets its build steps, with one line before the power goes on', () => {
  const plain = stepsOf(circuit());
  const mains = stepsOf(circuit({ runsOn: { is: 'mains', words: '230V AC' } }));
  assert.deepEqual(mains.map((s) => s.title), plain.map((s) => s.title));
  assert.equal(before(circuit({ runsOn: { is: 'mains', words: '230V AC' } }))[0], 'Mains can kill: never plug this board into the wall.');
  assert.equal(before(circuit({ supplies: [{ net: 'VCC', volts: 300 }, { net: 'GND', volts: 0 }] }))[0], '300 V can hurt you: never touch the board while it is on.');
  assert.ok(!before(circuit()).some((line) => /kill|hurt/.test(line)));
});

test('a file, a link to it and its steps say the same', async () => {
  const text = '* Lamp dimmer, 230V AC\nV1 a 0 5\nR1 a b 1k\nR2 b 0 1k\n.end\n';
  const { circuit: read, notes } = importSchematic([{ name: 'dimmer.cir', text }], catalog);
  assert.equal(notes.filter(isMainsNote).length, 1);
  const { title: _, ...rest } = read;
  // The words are on the sheet only: nothing in the circuit itself has them.
  const sent = await fromShareCode(await toShareCode({ ...rest, title: 'Dimmer' }), catalog);
  assert.deepEqual(sent.runsOn, read.runsOn);
  assert.equal(electricalChecks(sent, catalog)[0].code, 'MAINS');
  assert.match(before(sent)[0], /^Mains can kill/);
  // Words with a tab, or a source written at length, still fit in a link.
  for (const line of ['* lamp\n* on\t230V\tAC\nV1 a 0 5', '* lamp\nV1 a 0 SIN(0.000000000000 325.000000000000 50.000000000000 0.000000000000 0.000000000000)']) {
    const { circuit: long } = importSchematic([{ name: 'lamp.cir', text: `${line}\nR1 a b 1k\nR2 b 0 1k\n.end\n` }], catalog);
    assert.equal(powerOf(await fromShareCode(await toShareCode(long), catalog))?.is, 'mains');
  }
  // A link without it is as it was. One that says nonsense is not given out, and is turned away.
  assert.equal((await toShareCode(circuit()))[0], '2');
  const odd = { ...circuit(), runsOn: { is: 'steam', words: 'x' } } as unknown as Circuit;
  await assert.rejects(toShareCode(odd));
  await assert.rejects(fromShareCode(`0${Buffer.from(JSON.stringify(odd)).toString('base64url')}`, catalog));
});

test('files: a relay that could switch mains is not mains, a high source is too high, places on the sheet are not volts', () => {
  const asc = (value: string, ...more: string[]) => importSchematic([{ name: 'a.asc', text: ['Version 4', 'SHEET 1 880 680', 'SYMBOL voltage 0 0 R0', 'SYMATTR InstName V1', `SYMATTR Value ${value}`, 'FLAG 0 16 IN', 'FLAG 0 96 0', 'SYMBOL res 184 -16 R0', 'SYMATTR InstName R1', 'SYMATTR Value 1k', 'FLAG 200 0 IN', 'FLAG 200 80 0', ...more].join('\n') }], catalog).circuit;
  assert.equal(powerOf(asc('SINE(0 325 50)'))?.is, 'mains');
  assert.equal(powerOf(asc('SINE(0 100 1k)'))?.is, 'high');
  assert.equal(powerOf(asc('PULSE(0 400 0 1n 1n 1m 2m)'))?.is, 'high');
  assert.equal(powerOf(asc('300'))?.is, 'high');
  for (const value of ['9', 'SINE(0 1 50)', 'PULSE(0 5 0 1n 1n 1m 2m)', 'AC 1']) assert.equal(powerOf(asc(value)), undefined, value);
  assert.equal(powerOf(asc('9', 'FLAG 304 240 V')), undefined);
  assert.deepEqual(powerOf(asc('9', 'TEXT 0 300 Left 2 ;230V AC')), { is: 'mains', words: '230V AC' });
  for (const text of ['relay contacts 230VAC', 'G5Q 10A 250VAC']) assert.equal(powerOf(asc('9', `TEXT 0 300 Left 2 ;${text}`)), undefined, text);
  assert.equal(powerOf(asc('9', 'TEXT 0 300 Left 2 ;AC 230V 10A'))?.is, 'mains');
  // The numbers of a netlist's nodes are not volts either.
  const net = importSchematic([{ name: 'a.cir', text: 'divider\nV1 120 0 AC 1\nR1 120 5 1k\nR2 5 0 1k\n.end\n' }], catalog).circuit;
  assert.equal(powerOf(net), undefined);
});
