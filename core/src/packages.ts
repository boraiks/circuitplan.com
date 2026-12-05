// Where the pins of every package sit once it is on the breadboard, and the space its body
// takes. Chips keep the rule in dip.ts; the other packages are described here, each from the
// drawing in its maker's datasheet (the catalog entry says which page).
//
// Columns count from the left end of the part. Like chips, these parts always go in the same
// way round, so one sentence can say which way that is.

import { ALL_ROWS, hole, rowY } from './board.ts';
import type { Hole, RowLetter } from './board.ts';
import { chipFootprint } from './bodies.ts';
import type { Footprint } from './bodies.ts';
import { dipPinPosition } from './dip.ts';

export const PACKAGES = {
  // A chip with two rows of legs, 7.62 mm apart.
  DIP: { pins: undefined },
  // A small chip for soldering, which doesn't fit a breadboard by itself. It sits on an adapter
  // board, 11 x 10 mm, that brings its legs out as two rows of pins 7.62 mm apart, numbered like
  // the legs: pin 1 of the adapter is leg 1. From then on it goes in like a DIP.
  SOIC: { pins: 8 },
  // A transistor: flat side towards the bottom of the board, pins 1, 2, 3 from left to right.
  // Its legs spread to 2.54 mm.
  'TO-92': { pins: 3 },
  // A power transistor or a regulator with a metal tab: front with the marking towards the
  // bottom of the board, pins 1, 2, 3 from left to right. The tab is towards the channel.
  'TO-220': { pins: 3 },
  // A small power transistor without a tab that sticks out. Same way round.
  'TO-225': { pins: 3 },
  // A trimming potentiometer, 9.5 x 4.8 mm, its three pins in line. Screw at the left end.
  TRIMMER: { pins: 3 },
  // A slide switch, 11.6 x 4 mm, its three pins in line. Either way round is the same.
  SLIDE: { pins: 3 },
  // A 6 x 6 mm push button over the channel. The two legs that face each other across the
  // channel are joined inside.
  BUTTON: { pins: 4 },
  // A 7-segment display, 12.7 x 19 mm: two rows of five pins, 15.24 mm apart, digit upright.
  DISPLAY: { pins: 10 },
  // A round buzzer, 12 mm across, its two pins 7.6 mm apart. Plus on the left.
  ROUND: { pins: 2 },
  // An Arduino Nano, 43.2 x 18 mm: two rows of fifteen pins, 15.24 mm apart, numbered like a
  // DIP seen from the top. USB socket on the right, so pin 1 (D1/TX) is at the bottom left.
  NANO: { pins: 30 },
  // A Raspberry Pi Pico, 51 x 21 mm: two rows of twenty pins, 17.78 mm apart, numbered down one
  // side from the USB end and back up the other. USB socket on the right, so pin 1 (GP0) is at
  // the top right and pin 40 (VBUS) below it.
  PICO: { pins: 40 },
  // An Arduino Uno, 68.6 x 53.3 mm: too big for the breadboard, it lies on the table beside it
  // (beside.ts). Its 32 pins are the sockets of four female headers, numbered as its user
  // manual numbers them: JANALOG 1-14 (power, then analog), then JDIGITAL 1-18 as 15-32.
  UNO: { pins: 32 },
  // An ESP32-DevKitC V4, 48.3 x 27.9 mm: too wide for one breadboard, it lies beside it like the
  // Uno. Its 38 pins point down from two rows of nineteen, 25.4 mm apart: J2 1-19 as 1-19, then
  // J3 1-19 as 20-38, numbered as its user guide numbers them.
  DEVKITC: { pins: 38 },
  // A DOIT ESP32 DevKit V1, 51 x 28 mm, beside the breadboard too: two rows of fifteen pins,
  // 25.4 mm apart, J1 1-15 as 1-15 and J2 1-15 as 16-30, numbered as its schematic numbers them.
  'DEVKIT-V1': { pins: 30 },
} as const;

export type PackageType = keyof typeof PACKAGES;
export interface Package {
  type: PackageType;
  pins: number;
}

interface Shape {
  columns: number;
  at: (pin: number) => { column: number; row: RowLetter };
  body: (startCol: number) => Footprint;
}

const F = rowY('f');
const MIDDLE = (rowY('e') + rowY('f')) / 2;

// Chips, whichever way they get into the board: over the channel, pins numbered as in dip.ts.
export const isChip = (p: Package): boolean => p.type === 'DIP' || p.type === 'SOIC';

// Boards that don't go on the breadboard at all, but beside it.
export type BesidePackage = 'UNO' | 'DEVKITC' | 'DEVKIT-V1';
export const isBeside = (type: PackageType): type is BesidePackage => type === 'UNO' || type === 'DEVKITC' || type === 'DEVKIT-V1';

// The others, each with a body of its own on the breadboard.
export type DevicePackage = Exclude<PackageType, 'DIP' | 'SOIC' | BesidePackage>;
export const isDevice = (type: PackageType): type is DevicePackage => type !== 'DIP' && type !== 'SOIC' && !isBeside(type);

const notOnTheBoard = (p: Package): never => {
  throw new RangeError(`A ${p.type} doesn't go on the breadboard`);
};

const ADAPTER = { length: 11 / 2.54, width: 10 / 2.54 };

// Where a chip's body, or its adapter board, lies.
function chipBody(p: Package, c: number): Footprint {
  if (p.type === 'DIP') return chipFootprint(c, p.pins);
  const x = c + (p.pins / 2 - 1) / 2;
  return { shape: 'box', minX: x - ADAPTER.length / 2, maxX: x + ADAPTER.length / 2, minZ: MIDDLE - ADAPTER.width / 2, maxZ: MIDDLE + ADAPTER.width / 2 };
}

const SHAPES: Record<DevicePackage, Shape> = {
  // Body at most 5.2 x 4.19 mm, legs on the line between its flat and its round side.
  'TO-92': {
    columns: 3,
    at: (pin) => ({ column: pin - 1, row: 'f' }),
    body: (c) => ({ shape: 'box', minX: c + 1 - 1.02, maxX: c + 1 + 1.02, minZ: F - 0.95, maxZ: F + 0.6 }),
  },
  // Body at most 10.67 mm wide, legs at most 2.8 mm from its back and its front.
  'TO-220': {
    columns: 5,
    at: (pin) => ({ column: pin, row: 'f' }),
    body: (c) => ({ shape: 'box', minX: c + 2 - 2.1, maxX: c + 2 + 2.1, minZ: F - 1.1, maxZ: F + 1.1 }),
  },
  // Body at most 7.8 x 3 mm.
  'TO-225': {
    columns: 3,
    at: (pin) => ({ column: pin - 1, row: 'f' }),
    body: (c) => ({ shape: 'box', minX: c + 1 - 1.54, maxX: c + 1 + 1.54, minZ: F - 0.6, maxZ: F + 0.6 }),
  },
  SLIDE: {
    columns: 5,
    at: (pin) => ({ column: pin, row: 'f' }),
    body: (c) => ({ shape: 'box', minX: c + 2 - 2.28, maxX: c + 2 + 2.28, minZ: F - 0.79, maxZ: F + 0.79 }),
  },
  TRIMMER: {
    columns: 5,
    at: (pin) => ({ column: pin, row: 'f' }),
    body: (c) => ({ shape: 'box', minX: c + 2 - 1.88, maxX: c + 2 + 1.88, minZ: F - 0.95, maxZ: F + 0.95 }),
  },
  BUTTON: {
    columns: 3,
    at: (pin) => ({ column: pin <= 2 ? 0 : 2, row: pin % 2 === 1 ? 'f' : 'e' }),
    body: (c) => ({ shape: 'box', minX: c + 1 - 1.18, maxX: c + 1 + 1.18, minZ: MIDDLE - 1.18, maxZ: MIDDLE + 1.18 }),
  },
  DISPLAY: {
    columns: 5,
    at: (pin) => (pin <= 5 ? { column: pin - 1, row: 'g' } : { column: 10 - pin, row: 'c' }),
    body: (c) => ({ shape: 'box', minX: c + 2 - 2.5, maxX: c + 2 + 2.5, minZ: rowY('c') - 0.75, maxZ: rowY('g') + 0.75 }),
  },
  // The pins sit in the middle of the board's length, 1.5 pitches from either end, and
  // 0.54 pitches from its long edges.
  NANO: {
    columns: 15,
    at: (pin) => (pin <= 15 ? { column: pin - 1, row: 'g' } : { column: 30 - pin, row: 'c' }),
    body: (c) => ({ shape: 'box', minX: c + 7 - 8.5, maxX: c + 7 + 8.5, minZ: rowY('c') - 0.54, maxZ: rowY('g') + 0.54 }),
  },
  // Rows c and h, two holes free above and below. The end pins are 1.37 mm from the short edges,
  // the rows 1.61 mm from the long ones; the USB socket, 1.3 mm past the right end, is left out.
  PICO: {
    columns: 20,
    at: (pin) => (pin <= 20 ? { column: 20 - pin, row: 'c' } : { column: pin - 21, row: 'h' }),
    body: (c) => ({ shape: 'box', minX: c - 0.54, maxX: c + 19.54, minZ: rowY('c') - 0.634, maxZ: rowY('h') + 0.634 }),
  },
  ROUND: {
    columns: 6,
    at: (pin) => ({ column: pin === 1 ? 1 : 4, row: 'f' }),
    body: (c) => ({ shape: 'circle', x: c + 2.5, z: F, r: 2.36 }),
  },
};

export const columnsOf = (p: Package): number => (p.type === 'DIP' || p.type === 'SOIC' ? p.pins / 2 : isBeside(p.type) ? notOnTheBoard(p) : SHAPES[p.type].columns);

export function pinHole(p: Package, pin: number, startCol: number): Hole {
  if (p.type === 'DIP' || p.type === 'SOIC') {
    const at = dipPinPosition(pin, p.pins);
    return hole(startCol + at.column, at.row === 'bottom' ? 'f' : 'e');
  }
  if (isBeside(p.type)) return notOnTheBoard(p);
  const count = PACKAGES[p.type].pins;
  if (!Number.isInteger(pin) || pin < 1 || pin > count) throw new RangeError(`Pin ${pin} does not exist on a ${p.type}`);
  const at = SHAPES[p.type].at(pin);
  return hole(startCol + at.column, at.row);
}

export const bodyOf = (p: Package, startCol: number): Footprint =>
  p.type === 'DIP' || p.type === 'SOIC' ? chipBody(p, startCol) : isBeside(p.type) ? notOnTheBoard(p) : SHAPES[p.type].body(startCol);

// Holes the body lies over, so nothing can be pushed in there.
export function coveredHoles(p: Package, startCol: number): Hole[] {
  if (isChip(p)) return [];
  const body = bodyOf(p, startCol);
  const pins = new Set(Array.from({ length: p.pins }, (_, i) => key(pinHole(p, i + 1, startCol))));
  const out: Hole[] = [];
  // A hole half under the edge is no use either.
  const EDGE = 0.2;
  for (let c = startCol - 1; c <= startCol + columnsOf(p); c++) {
    for (const row of ALL_ROWS) {
      const z = rowY(row);
      const under = body.shape === 'circle' ? Math.hypot(c - body.x, z - body.z) < body.r + EDGE : c > body.minX - EDGE && c < body.maxX + EDGE && z > body.minZ - EDGE && z < body.maxZ + EDGE;
      if (under && !pins.has(`${row}${c}`)) out.push(hole(c, row));
    }
  }
  return out;
}

const key = (h: Hole) => `${h.row}${h.col}`;
