// TEST DUMMIES, NOT EVIDENCE. Made-up parts that have what robotics parts have: screw terminals, a jumper
// that changes what a terminal is, wires known by their colour, a plug and its socket. No label, voltage or
// size here was read anywhere. The app never loads this file: real entries are in catalog/parts, each with
// the boards it was seen on.

import type { CatalogEntry } from '../src/catalog.ts';
import type { Circuit, Net, Part } from '../src/circuit.ts';

type Raw = Omit<CatalogEntry, 'pins'> & { pins: Omit<CatalogEntry['pins'][number], 'number'>[] };
const seen = ['Nobody', 'Nobody else'].map((by, i) => ({ by, url: `https://example.com/${i}`, seen: 'Nothing: a test dummy' }));
const dummy = (id: string, description: string, rest: Pick<Raw, 'module' | 'package' | 'pins'> & Partial<Raw>): Raw => ({
  id,
  kind: 'ic',
  description,
  manufacturer: 'test dummy',
  partNumber: description,
  family: 'module',
  source: {
    title: 'Test dummy', document: 'none', revision: 'none', url: 'https://example.com/', pinoutView: 'LABELS_ON_THE_BOARD', pinoutReference: 'none: a test dummy',
    ...(rest.pins.some((p) => p.optional) ? { openPinsReference: 'none: a test dummy' } : {}),
  },
  reviews: [1, 2].map(() => ({ by: 'claude', date: '2026-12-25', method: 'None: a test dummy.' })),
  ...rest,
});
const named = (names: string[]) => Object.fromEntries(names.map((n) => [n, n]));

const DRIVER_LABELS = ['OUT1', 'OUT2', 'VS', 'GND', '5V', 'ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB', 'OUT3', 'OUT4'];
const screw = (name: string, type: 'output' | 'supply' | 'ground', more: object = {}) => ({ name, type, end: 'screw' as const, labels: [name], ...more });
const input = (name: string, unit: number, more: object = {}) => ({ name, type: 'input' as const, unit, maxVolts: 5.5, labels: [name], ...more });

export const DRIVER = dummy('TEST-DRIVER', 'Test motor driver', {
  module: {
    does: 'Drives two motors.',
    facts: 'web-guide',
    sets: [{ labels: named(DRIVER_LABELS), seen }],
    jumpers: [{
      id: '5v-en',
      name: '5V-EN',
      places: [
        { id: 'on', says: 'In place', pins: { '5V': { type: 'output', volts: 5 } } },
        { id: 'off', says: 'Taken off', pins: { '5V': { type: 'supply', takes: { min: 4.5, max: 5.5 } } } },
      ],
    }],
  },
  package: {
    type: 'MODULE', pins: 13,
    board: {
      across: 43, deep: 43, colour: 'red', header: 'upright', row: 32,
      holes: [[3, 3], [40, 3], [3, 40], [40, 40]].map(([x, y]) => ({ x, y, across: 3, ring: 'metal' as const })),
      holds: [
        { shape: 'terminals', x: 4, y: 21, across: 7.6, deep: 10.2, high: 10, tone: 'blue', faces: 'left', pins: ['OUT1', 'OUT2'] },
        { shape: 'terminals', x: 39, y: 21, across: 7.6, deep: 10.2, high: 10, tone: 'blue', faces: 'right', pins: ['OUT3', 'OUT4'] },
        { shape: 'terminals', x: 14, y: 38.8, across: 15.2, deep: 7.6, high: 10, tone: 'blue', faces: 'near', pins: ['VS', 'GND', '5V'] },
        { shape: 'heatsink', x: 21.5, y: 9.5, across: 23, deep: 16, high: 25 },
        { shape: 'capacitor', x: 14, y: 26, across: 8, high: 11, tone: 'dark' },
        { shape: 'capacitor', x: 28, y: 26, across: 8, high: 11, tone: 'dark' },
        { shape: 'jumper', x: 21, y: 31.5, across: 2.4, deep: 5, high: 6 },
      ],
    },
  },
  pins: [
    screw('OUT1', 'output', { unit: 1 }), screw('OUT2', 'output', { unit: 1 }),
    screw('VS', 'supply', { takes: { min: 5, max: 12 } }), screw('GND', 'ground'), screw('5V', 'supply'),
    input('ENA', 1, { optional: true }), input('IN1', 1), input('IN2', 1), input('IN3', 2), input('IN4', 2), input('ENB', 2, { optional: true }),
    screw('OUT3', 'output', { unit: 2 }), screw('OUT4', 'output', { unit: 2 }),
  ],
});

export const SERVO = dummy('TEST-SERVO', 'Test servo', {
  module: {
    does: 'Turns its arm to an angle.',
    facts: 'web-guide',
    wires: 'colours',
    sets: [
      { id: 'brown-red-orange', labels: { GND: 'brown', VCC: 'red', PWM: 'orange' }, seen },
      { id: 'black-red-white', labels: { GND: 'black', VCC: 'red', PWM: 'white' }, seen },
    ],
  },
  package: { type: 'MODULE', pins: 3, board: { across: 32, deep: 13, header: 'none', bare: true, wires: { x: 27, y: 6.5 }, holds: [{ shape: 'servo', x: 16, y: 6.5, across: 32, deep: 12, high: 23, tone: 'blue' }] } },
  limits: { supplyVolts: { min: 4.8, max: 6 } },
  pins: [
    { name: 'GND', type: 'ground', end: 'female', labels: ['brown', 'black'] },
    { name: 'VCC', type: 'supply', end: 'female', labels: ['red'] },
    { name: 'PWM', type: 'input', maxVolts: 5, end: 'female', labels: ['orange', 'white'] },
  ],
});

export const MOTOR = dummy('TEST-MOTOR', 'Test geared motor', {
  module: { does: 'Turns a wheel.', facts: 'web-guide', wires: 'alike', sets: [{ labels: {}, seen }] },
  package: { type: 'MODULE', pins: 2, board: { across: 37, deep: 65, header: 'none', bare: true, holds: [{ shape: 'gearmotor', x: 18.5, y: 32.5, across: 37, deep: 65, high: 19, tone: 'yellow' }] } },
  pins: [{ name: '1', type: 'terminal', end: 'bare' }, { name: '2', type: 'terminal', end: 'bare' }],
});

export const STEPPER_BOARD = dummy('TEST-STEPPER-BOARD', 'Test stepper board', {
  module: { does: 'Drives a stepper motor.', facts: 'web-guide', fits: 'test-5', sets: [{ labels: named(['IN1', 'IN2', 'IN3', 'IN4', '-', '+']), seen }] },
  package: {
    type: 'MODULE', pins: 11,
    board: {
      across: 35, deep: 32, colour: 'green', header: 'upright',
      holds: [
        { shape: 'socket', x: 17.5, y: 4, across: 15, deep: 6, high: 7, faces: 'far', pins: ['A', 'B', 'C', 'D', 'COM'] },
        { shape: 'chip', x: 17.5, y: 15, across: 20, deep: 7, high: 4, legs: 16 },
      ],
    },
  },
  limits: { supplyVolts: { min: 5, max: 12 } },
  pins: [
    ...['IN1', 'IN2', 'IN3', 'IN4'].map((name) => ({ name, type: 'input' as const, maxVolts: 5, labels: [name] })),
    { name: '-', type: 'ground', labels: ['-'] },
    { name: '+', type: 'supply', labels: ['+'] },
    ...['A', 'B', 'C', 'D'].map((name, i) => ({ name, type: 'output' as const, end: 'socket' as const, slot: i + 1 })),
    { name: 'COM', type: 'output', end: 'socket', slot: 5, joined: '+' },
  ],
});

export const STEPPER = dummy('TEST-STEPPER', 'Test stepper motor', {
  module: { does: 'Turns in small steps.', facts: 'web-guide', fits: 'test-5', sets: [{ labels: {}, seen }] },
  package: { type: 'MODULE', pins: 5, board: { across: 42, deep: 30, header: 'none', bare: true, holds: [{ shape: 'stepper', x: 21, y: 15, across: 28, high: 19 }] } },
  pins: ['blue', 'pink', 'yellow', 'orange', 'red'].map((name, i) => ({ name, type: 'terminal' as const, end: 'plug' as const, slot: i + 1 })),
});

export const DUMMIES: Raw[] = [DRIVER, SERVO, MOTOR, STEPPER_BOARD, STEPPER];

// --- circuits with them ---

const ic = (ref: string, part: string, more: Partial<Part> = {}): Part => ({ ref, kind: 'ic', part, ...more });
const net = (name: string, ...pins: string[]): Net => ({ name, pins });
// Drawn as on a schematic, so that the Check screen shows them apart.
const PLACES: Record<string, { x: number; y: number }> = { U1: { x: 200, y: 300 }, U2: { x: 560, y: 300 }, M1: { x: 860, y: 200 }, M2: { x: 860, y: 400 }, M3: { x: 560, y: 560 }, BT1: { x: 760, y: 80 }, Q1: { x: 480, y: 300 }, D1: { x: 480, y: 160 }, R1: { x: 380, y: 300 } };
const circuit = (title: string, parts: Part[], nets: Net[]): Circuit => ({ format: 'circuitplan/circuit@0', title, supplies: [], parts, nets, layout: { parts: Object.fromEntries(parts.map((p) => [p.ref, PLACES[p.ref]])) } });

// An Arduino with the driver, two motors on it, a battery for the motors, and a servo on the Arduino's 5 V.
export const robot = (): Circuit => circuit('Test robot', [ic('U1', 'ARDUINO-UNO'), ic('U2', 'TEST-DRIVER'), ic('M1', 'TEST-MOTOR'), ic('M2', 'TEST-MOTOR'), ic('M3', 'TEST-SERVO', { labels: 'brown-red-orange' }), { ref: 'BT1', kind: 'battery', value: '6V' }], [
  net('IN1', 'U1.D7', 'U2.IN1'), net('IN2', 'U1.D8', 'U2.IN2'), net('IN3', 'U1.D9', 'U2.IN3'), net('IN4', 'U1.D10', 'U2.IN4'),
  net('A1', 'U2.OUT1', 'M1.1'), net('A2', 'U2.OUT2', 'M1.2'), net('B1', 'U2.OUT3', 'M2.1'), net('B2', 'U2.OUT4', 'M2.2'),
  net('VM', 'BT1.+', 'U2.VS'), net('GND', 'BT1.-', 'U2.GND', 'U1.GND', 'M3.GND'),
  net('PWM', 'U1.D6', 'M3.PWM'), net('5V', 'U1.5V', 'M3.VCC'),
]);

// One motor alone on the driver, with nothing else but the battery.
export const oneMotor = (): Circuit => circuit('Test motor', [ic('U1', 'ARDUINO-UNO'), ic('U2', 'TEST-DRIVER'), ic('M1', 'TEST-MOTOR'), { ref: 'BT1', kind: 'battery', value: '6V' }], [
  net('IN1', 'U1.D7', 'U2.IN1'), net('IN2', 'U1.D8', 'U2.IN2'), net('A1', 'U2.OUT1', 'M1.1'), net('A2', 'U2.OUT2', 'M1.2'),
  net('VM', 'BT1.+', 'U2.VS'), net('GND', 'BT1.-', 'U2.GND', 'U1.GND'),
]);

// The driver's logic from the Arduino's 5 V too: whether its own regulator is on matters then.
export const withFive = (): Circuit => {
  const c = oneMotor();
  return { ...c, title: 'Test motor on 5 V', nets: [...c.nets, net('5V', 'U1.5V', 'U2.5V')] };
};

// A motor on a transistor on the breadboard: its wires go into the breadboard themselves.
export const onTransistor = (): Circuit => circuit('Test motor on a transistor', [ic('Q1', '2N7000'), ic('M1', 'TEST-MOTOR'), { ref: 'D1', kind: 'diode', value: '1N4007' }, { ref: 'R1', kind: 'resistor', value: '220' }, ic('U1', 'ARDUINO-UNO')], [
  net('5V', 'U1.5V', 'M1.1', 'D1.K'), net('SW', 'M1.2', 'Q1.D', 'D1.A'), net('GND', 'U1.GND', 'Q1.S'), net('G', 'Q1.G', 'R1.2'), net('IN', 'U1.D9', 'R1.1'),
]);

export const stepper = (): Circuit => circuit('Test stepper', [ic('U1', 'ARDUINO-UNO'), ic('U2', 'TEST-STEPPER-BOARD'), ic('M1', 'TEST-STEPPER')], [
  ...['IN1', 'IN2', 'IN3', 'IN4'].map((n, i) => net(n, `U1.D${8 + i}`, `U2.${n}`)),
  net('A', 'U2.A', 'M1.blue'), net('B', 'U2.B', 'M1.pink'), net('C', 'U2.C', 'M1.yellow'), net('D', 'U2.D', 'M1.orange'),
  net('5V', 'U1.5V', 'U2.+', 'U2.COM', 'M1.red'), net('GND', 'U1.GND', 'U2.-'),
]);
