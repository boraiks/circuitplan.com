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
import type { ModuleBoard, Spots } from './module-board.ts';

export const PACKAGES = {
  // A chip with two rows of legs, 7.62 mm apart; a wide one (Package.wide) has them 15.24 mm apart.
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
  // A small round metal can, 5.8 mm across, with a tab at its rim. Its three legs come out on a
  // circle; they are bent into a line with the leg that lies between the other two round the
  // circle in the middle, and the tab towards the left end of the board. Pins 1, 2, 3 are the
  // legs from left to right then, not the maker's lead numbers: pin 1 is the outer leg on the
  // tab's side.
  'TO-18': { pins: 3 },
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
  // A relay, 20.3 x 9.9 mm, over the channel: two rows 7.62 mm apart, with pins only where a 16-pin
  // DIP has its pins 1, 4, 6, 8, 9, 11, 13 and 16, and numbered like them. The end with pins 1 and
  // 16, the coil, is on the left; there the pins are 7.62 mm apart, and 5.08 mm further on.
  RELAY: { pins: 8 },
  // A round speaker, 15 mm across, its two pins 7.6 mm apart. They go in either side of the
  // channel, either way round.
  SPEAKER: { pins: 2 },
  // A DIP switch over the channel: a row of slide switches, 9.78 mm wide, its two rows of pins
  // 7.62 mm apart and numbered like a DIP (its datasheet only numbers the switches). The side
  // marked ON is away from you, so switch 1 is on the left and joins pin 1 to the pin across the
  // channel from it, the last one. 12.34 mm long with four switches, 22.50 mm with eight.
  DIPSW4: { pins: 8 },
  DIPSW8: { pins: 16 },
  // An Arduino Nano, 43.2 x 18 mm: two rows of fifteen pins, 15.24 mm apart, numbered like a
  // DIP seen from the top. USB socket on the left, so pin 1 (D1/TX) is at the top right.
  NANO: { pins: 30 },
  // A Raspberry Pi Pico, 51 x 21 mm: two rows of twenty pins, 17.78 mm apart, numbered down one
  // side from the USB end and back up the other. USB socket on the left, so pin 1 (GP0) is at
  // the bottom left and pin 40 (VBUS) above it.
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
  // A module: a little board from a starter kit, such as an HC-SR04. It lies flat beside the
  // breadboard with its row of pins towards it, and a wire goes from each pin. How big it is, its
  // catalog entry says (Package.board). Which pin is which, only the labels printed on it say.
  MODULE: { pins: undefined },
} as const;

export type PackageType = keyof typeof PACKAGES;

export interface Package {
  type: PackageType;
  pins: number;
  // A DIP whose two rows are 15.24 mm (0.6 inch) apart, as most chips with 24 or more pins are.
  // It still goes over the channel, its legs in rows c and g.
  wide?: true;
  // A module only.
  board?: ModuleBoard;
  // Where its pins are, for a module with more than a header: worked out from its board (catalog.ts), never
  // in its file.
  spots?: Spots;
}

// The numbers its pins have: 1 to the count, except where the maker left some out.
const NUMBERS: Partial<Record<PackageType, readonly number[]>> = { RELAY: [1, 4, 6, 8, 9, 11, 13, 16] };
export const pinNumbers = (p: Package): number[] => [...(NUMBERS[p.type] ?? Array.from({ length: p.pins }, (_, i) => i + 1))];

interface Shape {
  columns: number;
  at: (pin: number) => { column: number; row: RowLetter };
  body: (startCol: number) => Footprint;
}

const F = rowY('f');
const MIDDLE = (rowY('e') + rowY('f')) / 2;

// Chips, whichever way they get into the board: over the channel, pins numbered as in dip.ts.
export const isChip = (p: Package): boolean => p.type === 'DIP' || p.type === 'SOIC';

// What doesn't go on the breadboard at all, but beside it: a microcontroller board to its left, and
// modules above and below it (beside.ts).
export type BoardPackage = 'UNO' | 'DEVKITC' | 'DEVKIT-V1';
export type BesidePackage = BoardPackage | 'MODULE';
export const isBoard = (type: PackageType): type is BoardPackage => type === 'UNO' || type === 'DEVKITC' || type === 'DEVKIT-V1';
export const isBeside = (type: PackageType): type is BesidePackage => type === 'MODULE' || isBoard(type);
export const isModule = (type: PackageType): boolean => type === 'MODULE';
export type BesidePack = Package & { type: BesidePackage };

// The others, each with a body of its own on the breadboard.
export type DevicePackage = Exclude<PackageType, 'DIP' | 'SOIC' | BesidePackage>;
export const isDevice = (type: PackageType): type is DevicePackage => type !== 'DIP' && type !== 'SOIC' && !isBeside(type);

const notOnTheBoard = (p: Package): never => {
  throw new RangeError(`A ${p.type} doesn't go on the breadboard`);
};

const ADAPTER = { length: 11 / 2.54, width: 10 / 2.54 };

// Where a chip's body, or its adapter board, lies.
function chipBody(p: Package, c: number): Footprint {
  if (p.type === 'DIP') return chipFootprint(c, p.pins, p.wide);
  const x = c + (p.pins / 2 - 1) / 2;
  return { shape: 'box', minX: x - ADAPTER.length / 2, maxX: x + ADAPTER.length / 2, minZ: MIDDLE - ADAPTER.width / 2, maxZ: MIDDLE + ADAPTER.width / 2 };
}

// A DIP switch sits like a chip, its body 9.78 mm across the channel.
function dipSwitch(pins: number, length: number): Shape {
  const middle = (pins / 2 - 1) / 2;
  return {
    columns: pins / 2,
    at: (pin) => {
      const at = dipPinPosition(pin, pins);
      return { column: at.column, row: at.row === 'bottom' ? 'f' : 'e' };
    },
    body: (c) => ({ shape: 'box', minX: c + middle - length / 2.54 / 2, maxX: c + middle + length / 2.54 / 2, minZ: MIDDLE - 9.78 / 2.54 / 2, maxZ: MIDDLE + 9.78 / 2.54 / 2 }),
  };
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
  // A can 5.8 mm across over the middle leg.
  'TO-18': {
    columns: 3,
    at: (pin) => ({ column: pin - 1, row: 'f' }),
    body: (c) => ({ shape: 'circle', x: c + 1, z: F, r: 1.14 }),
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
  // 0.54 pitches from its long edges. Rows d and h leave three holes free above, where most of its
  // digital pins are, and two below.
  NANO: {
    columns: 15,
    at: (pin) => (pin <= 15 ? { column: 15 - pin, row: 'd' } : { column: pin - 16, row: 'h' }),
    body: (c) => ({ shape: 'box', minX: c + 7 - 8.5, maxX: c + 7 + 8.5, minZ: rowY('d') - 0.54, maxZ: rowY('h') + 0.54 }),
  },
  // Rows c and h, two holes free above and below. The end pins are 1.37 mm from the short edges,
  // the rows 1.61 mm from the long ones; the USB socket, 1.3 mm past the left end, is left out.
  PICO: {
    columns: 20,
    at: (pin) => (pin <= 20 ? { column: pin - 1, row: 'h' } : { column: 40 - pin, row: 'c' }),
    body: (c) => ({ shape: 'box', minX: c - 0.54, maxX: c + 19.54, minZ: rowY('c') - 0.634, maxZ: rowY('h') + 0.634 }),
  },
  ROUND: {
    columns: 6,
    at: (pin) => ({ column: pin === 1 ? 1 : 4, row: 'f' }),
    body: (c) => ({ shape: 'circle', x: c + 2.5, z: F, r: 2.36 }),
  },
  // Its pins sit 1.3 mm in from the short ends.
  RELAY: {
    columns: 8,
    at: (pin) => {
      const at = dipPinPosition(pin, 16);
      return { column: at.column, row: at.row === 'bottom' ? 'f' : 'e' };
    },
    body: (c) => ({ shape: 'box', minX: c + 3.5 - 4, maxX: c + 3.5 + 4, minZ: MIDDLE - 1.95, maxZ: MIDDLE + 1.95 }),
  },
  DIPSW4: dipSwitch(8, 12.34),
  DIPSW8: dipSwitch(16, 22.5),
  // Pins in e and f of the middle column, the body round them. Three columns on either side keep
  // its edge clear of the next part.
  SPEAKER: {
    columns: 7,
    at: (pin) => ({ column: 3, row: pin === 1 ? 'e' : 'f' }),
    body: (c) => ({ shape: 'circle', x: c + 3, z: MIDDLE, r: 2.95 }),
  },
};

export const columnsOf = (p: Package): number => (p.type === 'DIP' || p.type === 'SOIC' ? p.pins / 2 : isBeside(p.type) ? notOnTheBoard(p) : SHAPES[p.type].columns);

export function pinHole(p: Package, pin: number, startCol: number): Hole {
  if (p.type === 'DIP' || p.type === 'SOIC') {
    const at = dipPinPosition(pin, p.pins);
    if (p.wide) return hole(startCol + at.column, at.row === 'bottom' ? 'g' : 'c');
    return hole(startCol + at.column, at.row === 'bottom' ? 'f' : 'e');
  }
  if (isBeside(p.type)) return notOnTheBoard(p);
  if (!pinNumbers(p).includes(pin)) throw new RangeError(`Pin ${pin} does not exist on a ${p.type}`);
  const at = SHAPES[p.type].at(pin);
  return hole(startCol + at.column, at.row);
}

export const bodyOf = (p: Package, startCol: number): Footprint =>
  p.type === 'DIP' || p.type === 'SOIC' ? chipBody(p, startCol) : isBeside(p.type) ? notOnTheBoard(p) : SHAPES[p.type].body(startCol);

// Holes the body lies over, so nothing can be pushed in there. A chip lies over the channel,
// unless it is a wide one.
export function coveredHoles(p: Package, startCol: number): Hole[] {
  if (isChip(p) && !p.wide) return [];
  const body = bodyOf(p, startCol);
  const pins = new Set(pinNumbers(p).map((n) => key(pinHole(p, n, startCol))));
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
