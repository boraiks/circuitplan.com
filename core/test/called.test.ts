// What parts are called: by their names where Connect made the circuit, and by their refs on every schematic. That no
// ref is left in what a student of Connect reads is tested with every two modules on every board (connected.ts).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BY_REF, fromConnect, namesFor, namesOf } from '../src/called.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit, Part } from '../src/circuit.ts';
import { netInWords, pinInFull } from '../src/describe.ts';
import { placeCircuit, PlacementError } from '../src/place.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { buildSteps } from '../src/steps.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { asked, BOARDS, catalog, connect, MODULES, pinBlock, plain, setsOf, stepsSaid } from './connected.ts';

const made = (board: string, ...parts: string[]) => connect(asked(board, parts, parts.map((p) => setsOf(p)[0])), catalog);
const texts = (c: Circuit) => buildSteps(c, catalog, placeCircuit(c, catalog)).flatMap((s) => [s.title, s.detail, ...s.at, ...s.notes, ...(s.checklist ?? []), ...(s.finish?.look ?? [])]);

const root = new URL('../../fixtures/', import.meta.url);
const fixtures = ['circuits', 'mistakes', 'stress'].flatMap((dir) => readdirSync(new URL(`${dir}/`, root)).map((file): [string, Circuit] => {
  const read = JSON.parse(readFileSync(new URL(`${dir}/${file}`, root), 'utf8'));
  return [`${dir}/${file}`, (read.circuit ?? read) as Circuit];
}));

test('no circuit from a schematic gets names: its parts keep the refs that are drawn', () => {
  assert.ok(fixtures.length > 60);
  for (const [name, c] of fixtures) {
    assert.equal(fromConnect(c, catalog), false, name);
    assert.equal(namesOf(c, catalog), BY_REF, name);
  }
  const lab = fixtures.find(([name]) => name === 'circuits/hcsr04-arduino.json')![1];
  assert.ok(texts(lab).includes('Place U2 (HC-SR04)'));
  assert.ok(texts(lab).includes('Wire U2 pin Trig'));
});

test('every circuit of Connect gets names, also after its link was opened and where the student changed it', async () => {
  for (const board of BOARDS) {
    for (const part of MODULES) {
      const { circuit } = made(board, part);
      if (circuit.nets.length) assert.ok(fromConnect(circuit, catalog), `${board} ${part}`);
    }
  }
  for (const parts of [['HC-SR04'], ['OLED-SSD1306', 'LCD1602-I2C'], ['L298N', 'TT-MOTOR', 'TT-MOTOR'], ['SG90', 'SG90']]) {
    const { circuit } = made('ARDUINO-UNO', ...parts);
    const opened = await fromShareCode(await toShareCode(circuit), catalog);
    assert.deepEqual(texts(opened), texts(circuit), parts.join());
    plain(texts(opened), Infinity, parts.join());
  }
  // A part is dragged, and a wire of a module is made anew.
  const { circuit } = made('ARDUINO-UNO', 'HC-SR04');
  assert.ok(fromConnect({ ...circuit, layout: { parts: { ...circuit.layout!.parts, U1: { x: 10, y: 20 } } } }, catalog));
  assert.ok(fromConnect({ ...circuit, nets: circuit.nets.map((n) => (n.name === 'U2_Trig' ? { ...n, name: 'N1' } : n)) }, catalog));
  // The same wires as someone would draw them, with the names of the wires that a drawing has.
  assert.equal(fromConnect({ ...circuit, nets: circuit.nets.map((n) => ({ ...n, name: n.name.replace('U2_', '') })) }, catalog), false);
});

test('two alike are numbered in the order they were picked, and one alone has no number', () => {
  const r = made('ARDUINO-UNO', 'TT-MOTOR', 'L298N', 'HC-SR04', 'TT-MOTOR', 'HC-SR04');
  assert.deepEqual(r.wires.map((g) => [g.ref, g.name]), [['M1', 'DC motor 1'], ['U2', 'L298N'], ['U3', 'HC-SR04 #1'], ['M2', 'DC motor 2'], ['U4', 'HC-SR04 #2']]);
  assert.equal(r.names.U1, 'Uno');
  // Also of a part that has no wires yet.
  assert.deepEqual(made('ARDUINO-UNO', 'TT-MOTOR', 'TT-MOTOR').problems.map((p) => p.message), ['DC motor 1 needs a motor driver, such as an L9110S.', 'DC motor 2 needs a motor driver, such as an L9110S.']);
  assert.deepEqual(made('ARDUINO-UNO', 'SG90').wires.map((g) => g.name), ['Micro servo']);
});

test('a sentence, a title and a tag each take a name as they should', () => {
  const part = (ref: string, id: string): Part => ({ ref, kind: 'ic', part: id });
  const { in: say, of, whole } = namesFor([part('U1', 'ESP32-DEVKITC'), part('U2', 'HC-SR04'), part('U3', 'KY-026'), part('M1', 'TT-MOTOR'), part('M2', 'TT-MOTOR'), part('U12', 'LCD1602-I2C'), { ref: 'BT1', kind: 'battery', value: '7.4V' }, { ref: 'R1', kind: 'resistor', value: '1k' }], catalog);
  assert.deepEqual([of('U1'), whole('U1'), of('U12'), whole('U3'), of('BT1'), of('R1')], ['ESP32', 'ESP32-DevKitC V4', 'LCD 1602', 'flame sensor', '7.4 V battery', '1 kΩ resistor']);
  for (const [refs, names] of [
    ['U2 needs 5 V.', 'The HC-SR04 needs 5 V.'],
    ['No pin is left for U3.', 'No pin is left for the flame sensor.'],
    ['U3 AO', 'Flame sensor AO'],
    ['Wire U3 pin AO', 'Wire flame sensor pin AO'],
    ['Wire: U3 pin AO to a5.', 'Wire: Flame sensor pin AO to a5.'],
    ['U3: its plug is in.', 'Flame sensor: its plug is in.'],
    ['On U3, VCC goes to +.', 'On the flame sensor, VCC goes to +.'],
    ['If M1 or M2 is blocked, it stops.', 'If DC motor 1 or 2 is blocked, it stops.'],
    ['The red wire of BT1 goes into U12.', 'The red wire of the 7.4 V battery goes into the LCD 1602.'],
    ['U12 gets 0 V. Check U1.', 'The LCD 1602 gets 0 V. Check the ESP32.'],
    ['Net U2_Trig has fewer than two pins.', 'The wire at HC-SR04 Trig has fewer than two pins.'],
    ['An L298N and U20 stay.', 'An L298N and U20 stay.'],
  ]) {
    assert.equal(say(refs), names);
    // Said once, it has no refs left to name.
    assert.equal(say(names), names);
  }
});

test('the worst cases stay as short as every other step', () => {
  for (const [board, ...parts] of [
    ['RPI-PICO', 'SG90', 'SG90'],
    ['ESP32-DEVKITC', 'MAX7219-MATRIX'],
    ['ESP32-DEVKITC', 'WATER-LEVEL', 'WATER-LEVEL', 'KY-026'],
    ['ARDUINO-UNO', 'L9110S', 'TT-MOTOR', 'TT-MOTOR', 'SG90', 'SG90'],
    ['ARDUINO-UNO', 'PCA9685', 'SG90', 'SG90', 'SG90'],
    ['ARDUINO-NANO', 'L298N', 'TT-MOTOR', 'TT-MOTOR', 'ULN2003-BOARD', '28BYJ-48'],
  ]) {
    const what = `${board} ${parts.join()}`;
    const { circuit } = made(board, ...parts);
    for (const wires of ['jumper', 'flat'] as const) stepsSaid(buildSteps(circuit, catalog, placeCircuit(circuit, catalog, undefined, { wires })), what);
  }
});

test('what is wrong with a circuit of Connect that the student changed has names and is short too', () => {
  const kinds = new Set<string>();
  for (const [board, ...parts] of [['ARDUINO-UNO', 'HC-SR04', 'SG90'], ['ESP32-DEVKITC', 'PCA9685', 'SG90', 'SG90'], ['RPI-PICO', 'L298N', 'TT-MOTOR', 'TT-MOTOR'], ['ARDUINO-NANO', 'ULN2003-BOARD', '28BYJ-48', 'HC-05']]) {
    const { circuit } = made(board, ...parts);
    const look = (c: Circuit) => {
      const names = namesOf(c, catalog);
      if (!names.on) return;
      const found = electricalChecks(c, catalog);
      for (const x of found) kinds.add(x.code);
      plain([...[...validateCircuit(c, catalog), ...supplyIssues(c, catalog)].map((i) => names.in(i.message)), ...found.map((x) => x.message)], 90, parts.join());
    };
    for (const net of circuit.nets) {
      for (const pin of net.pins) look({ ...circuit, nets: circuit.nets.map((n) => (n === net ? { ...n, pins: n.pins.filter((p) => p !== pin) } : n)) });
      for (const to of circuit.nets) if (to !== net) look({ ...circuit, nets: circuit.nets.filter((n) => n !== net).map((n) => (n === to ? { ...n, pins: [...n.pins, ...net.pins] } : n)) });
    }
  }
  assert.ok(kinds.size > 12, [...kinds].join(' '));
});

test('pins in words, the lines for a program and why there is no board have names', () => {
  const { circuit } = made('ARDUINO-UNO', 'HC-SR04', 'HC-SR04');
  assert.equal(pinInFull(circuit, catalog, 'U3.Trig'), 'HC-SR04 #2 Trig');
  assert.deepEqual(netInWords(circuit, catalog, 'U2_Trig'), ['HC-SR04 #1 Trig', 'Uno D7']);
  assert.match(pinBlock(made('ARDUINO-UNO', 'HC-SR04', 'HC-SR04')), /^const int HC_SR04_1_TRIG_PIN = 7;$/m);
  assert.match(pinBlock(made('ARDUINO-UNO', 'SG90', 'SG90')), /^const int MICRO_SERVO_1_PIN = 9;\nconst int MICRO_SERVO_2_PIN = 10;$/m);
  // No name of a constant starts with a digit.
  for (const line of pinBlock(made('ARDUINO-UNO', 'TM1637', 'TM1637')).split('\n')) assert.match(line, /^const int [A-Z][A-Z0-9_]*_PIN = \d+;$/);
  const unsaid = { ...circuit, parts: [...circuit.parts, { ref: 'U4', kind: 'ic' as const, part: 'KY-026' }] };
  assert.throws(() => placeCircuit(unsaid, catalog), (e) => e instanceof PlacementError && !/\bU\d\b/.test(e.message));
});
