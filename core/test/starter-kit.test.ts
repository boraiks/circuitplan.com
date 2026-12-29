// The modules of starter kits added on 29 December 2026: where each wire goes on every board, which boards refuse
// one and in what words, and what the student is asked first.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labelOn } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { placeCircuit } from '../src/place.ts';
import { buildSteps } from '../src/steps.ts';
import { rearrange } from '../src/connect.ts';
import type { ConnectResult } from '../src/connect.ts';
import { asked, BOARDS, builds, catalog, connect, holds, isWired, setsOf, short, wiresOf } from './connected.ts';

const NEW = ['SOIL-CAPACITIVE', 'MQ-2', 'DS1307', 'DS18B20', 'KY-004', 'KY-010', 'KY-018', 'KY-021', 'KY-024', 'KY-025', 'KY-028', 'KY-036'];
const go = (board: string, part: string, set?: string) => connect(asked(board, [part], [set]), catalog);
const rows = (r: ConnectResult) => r.wires[0].rows.map((x) => `${x.label} ${x.at}`).join(', ');
const said = (r: ConnectResult) => r.problems.map((p) => p.message);

// In the order of BOARDS: Uno, Nano, ESP32-DevKitC V4, ESP32 DevKit V1, Pico.
const three = (pins: string[]) => pins.map((p, i) => `no label ${i < 2 ? '5V' : '3V3'}, - GND, S ${p}`);
const four = [['A0', '7'], ['A0', 'D7'], ['34', '27'], ['D34', 'D27'], ['GP26', 'GP2']].map(([ao, d], i) => `+ ${i < 2 ? '5V' : '3V3'}, G GND, AO ${ao}, DO ${d}`);
const plain = three(['7', 'D7', '27', 'D27', 'GP2']);
const WIRES: Record<string, string[]> = {
  'KY-004': plain, 'KY-010': plain, 'KY-021': plain, DS18B20: plain,
  'KY-018': three(['A0', 'A0', '34', 'D34', 'GP26']),
  'KY-024': four, 'KY-028': four, 'KY-036': four,
  'KY-025': four.map((x) => x.replace(/ AO \w+,/, '')),
  'SOIL-CAPACITIVE': ['A0', 'A0', '34', 'D34', 'GP26'].map((p, i) => `VCC ${i < 2 ? '5V' : '3V3'}, GND GND, AUOT ${p}`),
};

test('each goes to the voltage the pins of the board work at, and its signals to pins that can read them', () => {
  for (const [part, is] of Object.entries(WIRES)) {
    // The order of the rows is that of the board's pins in the catalog, which says nothing: they are compared sorted.
    const sorted = (x: string) => x.split(', ').sort().join(', ');
    assert.deepEqual(BOARDS.map((b) => sorted(rows(go(b, part)))), is.map(sorted), part);
  }
});

test('they build on every board that takes them, with each set of labels, and those labels are what is said', () => {
  for (const part of NEW) for (const board of BOARDS) for (const set of setsOf(part)) {
    const what = `${board} ${part} ${set ?? ''}`;
    const ask = asked(board, [part], [set]);
    const r = connect(ask, catalog);
    holds(ask, r, what);
    if (!isWired(r)) {
      assert.equal(r.problems.length, 1, what);
      continue;
    }
    builds(r, what);
    assert.deepEqual(electricalChecks(r.circuit, catalog), [], what);
    const steps = buildSteps(r.circuit, catalog, placeCircuit(r.circuit, catalog)).map((s) => s.title);
    const entry = catalog.entry(part, set)!;
    for (const x of r.wires[0].rows) {
      const label = labelOn(entry, x.pin, set);
      const end = label === 'no label' ? 'pin with no label' : part === 'SOIL-CAPACITIVE' ? ` ${label}` : `pin ${label}`;
      assert.ok(steps.some((s) => s.startsWith('Wire ') && s.endsWith(end)), `${what}: ${label}: ${steps.join('; ')}`);
    }
  }
});

test('a DS1307 is for 5 V boards alone, as its data wires are held up to the 5 V it needs', () => {
  for (const set of ['sq-ds-scl-sda-vcc-gnd-bat', 'ds-scl-sda-vcc-gnd']) {
    const all = BOARDS.map((b) => go(b, 'DS1307', set));
    for (const r of all.slice(0, 2)) assert.deepEqual([rows(r).split(', ').sort(), said(r)], [['GND GND', 'SCL A5', 'SDA A4', 'VCC 5V'], []], set);
    const back = 'The DS1307 needs 5 V, and what it sends back may be too much for this board.';
    assert.deepEqual(all.slice(2).map(said), [[back], ['The DS1307 needs 4.5 to 5.5 V. This board has no steady 5 V pin.'], [back]], set);
  }
  short(catalog.entry('DS1307')!.note!.split(/(?<=\.) /)[0], 80);
  // Beside others on those wires: what runs from 5 V too, and one that may have the same address.
  assert.deepEqual(said(connect(asked('ARDUINO-UNO', ['DS1307', 'LCD1602-I2C']), catalog)), []);
  assert.deepEqual(said(connect(asked('ARDUINO-UNO', ['DS1307', 'MPU-6050']), catalog)), ['Both may have the same address. Check first.']);
});

const FREE = 'Leave DO on the MQ-2 free, as its 5 V is too much for this board.';
test('an MQ-2 runs from 5 V: its AO goes through a divider into a 3.3 V board, and its DO is left out there', () => {
  const [uno, nano, kitc, v1, pico] = BOARDS.map((b) => go(b, 'MQ-2'));
  for (const r of [uno, nano]) assert.deepEqual([wiresOf(r).size, wiresOf(r).get('U2.VCC'), r.added, said(r)], [4, 'U1.5V', [], []]);
  for (const [r, five, pin] of [[kitc, '5V', 'GPIO34'], [pico, 'VBUS', 'GP26']] as const) {
    assert.deepEqual([...wiresOf(r)].sort(), [['U2.AO', `U1.${pin}`], ['U2.GND', 'U1.GND'], ['U2.VCC', `U1.${five}`]]);
    assert.deepEqual(r.added.map((p) => p.value), ['1k', '2k']);
    assert.deepEqual(r.circuit.nets.find((n) => n.pins.includes('U2.AO'))!.pins, ['U2.AO', 'R1.1']);
    // And that is said, beside the module.
    assert.deepEqual(r.problems, [{ code: 'LEFT_FREE', refs: ['U2'], message: FREE }]);
    short(FREE, 90);
    assert.deepEqual(rearrange(asked(r === pico ? 'RPI-PICO' : 'ESP32-DEVKITC', ['MQ-2']), catalog).problems, r.problems);
  }
  // Not before its labels are known.
  assert.deepEqual(said(connect({ board: 'RPI-PICO', parts: ['MQ-2'] }, catalog)), []);
  assert.deepEqual([wiresOf(v1).size, said(v1)], [0, ['The MQ-2 needs 5 V. This board has no steady 5 V pin.']]);
  // Its DO is held up by a resistor on its board, so with a divider it would never be high.
  assert.equal(catalog.entry('MQ-2')!.pins.find((p) => p.name === 'DO')!.divider, undefined);
  // A pin the student gave DO on an Uno is no reason to refuse it on the next board.
  const ask = { ...asked('RPI-PICO', ['MQ-2']), pins: { 'U2.DO': 'GP5' } };
  assert.deepEqual([wiresOf(connect(ask, catalog)).has('U2.DO'), said(connect(ask, catalog))], [false, [FREE]]);
});

test('which labels are on the board is asked where there are several sets, or boards with others', () => {
  const asks = Object.fromEntries(NEW.map((part) => [part, connect({ board: 'ARDUINO-UNO', parts: [part] }, catalog).questions.flatMap((q) => ('sets' in q ? q.sets.map((s) => s.labels) : []))]));
  const blank = ['S - and one blank'];
  assert.deepEqual(asks, {
    'SOIL-CAPACITIVE': ['GND VCC AUOT', 'GND VCC AOUT'],
    'MQ-2': ['VCC GND DO AO'],
    DS1307: ['SQ DS SCL SDA VCC GND BAT', 'DS SCL SDA VCC GND'],
    DS18B20: blank, 'KY-004': blank, 'KY-010': blank, 'KY-018': blank, 'KY-021': blank,
    'KY-024': [], 'KY-025': [], 'KY-028': [], 'KY-036': ['AO G + DO'],
  });
  for (const part of NEW.filter((x) => asks[x].length)) {
    assert.equal(isWired(connect({ board: 'ARDUINO-UNO', parts: [part] }, catalog)), false, part);
    const other = connect({ board: 'ARDUINO-UNO', parts: [{ part, ref: 'U2' }], answers: { U2: { labels: 'other' } } }, catalog);
    assert.deepEqual([isWired(other), other.problems.map((p) => p.code)], [false, ['OTHER_LABELS']], part);
  }
});
