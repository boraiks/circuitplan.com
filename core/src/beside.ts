// What lies on the table beside the breadboard. A microcontroller board too big for it lies to its
// left; modules, the little boards of starter kits, lie in a row above it, and what that row has no
// room for in a row below it (layModules). Every one of them is a board with pins that wires go
// from, and has a place of its own (Lies).
//
// The microcontroller boards. Each lies to the left of the
// breadboard, the right way up, its USB socket at the far left and its pins in rows along its long
// sides, so that the wires from both rows run to the right, into the breadboard. The Arduino
// starter kit lays an Uno out the same way. An ESP32 board stands on its pins, which point down;
// they are drawn going on up through it too, so that a wire can be drawn onto a pin from above,
// over the leg it goes onto, with the board's top and the names beside its pins in sight. The
// steps name a pin by what is printed beside it, its row, and its place from the USB end. On a
// breadboard it would cover every hole on one side.
//
// An Arduino Uno: sizes from its user manual A000066, the board outline on page 11 (68.6 x 53.3
// mm, the mounting holes dimensioned), and the header pins on the pinout image on page 9,
// measured against those holes. Its digital header is along the far edge, the power and analog
// headers along the near one, so the power header's 5V and GND are next to the bottom rails.
//
// An ESP32-DevKitC V4: sizes from Espressif's dimension drawing (esp32_devkitc_v4_dimensions.pdf):
// the board 48.26 x 27.94 mm, its two rows of pins 25.40 mm apart, the pins 2.54 mm apart and
// 1.29 mm from the USB end, the module's antenna 6.04 mm past the other end. Seen from the top with
// its USB socket to the left, header J2 (3V3 to 5V) is along its far edge and J3 (GND to CLK) along
// the near one, pin 1 of both at the antenna end.
//
// A DOIT ESP32 DevKit V1: no drawing is published, so measured on CIRCUITSTATE's photo of the
// board seen straight from above, against its pins 2.54 mm apart: 51.3 x 27.6 mm, the rows 25.4
// mm apart, the first pin 9.6 mm from the USB end. Seen from the top, J1 (VIN to EN) is along the
// far edge and J2 (3V3 to D23) along the near one, pin 1 of both at the USB end.
//
// A module: as big as its catalog entry says, its pins in one row along the middle of the edge
// towards the breadboard, 2.54 mm apart. They are drawn standing up, and a wire is
// pushed onto one from above (module-board.ts). Clones differ in the order of their pins, so the order here
// is only that of the drawing: the steps go by what is printed at a pin, and never say where it is.
//
// In hole pitches (2.54 mm): u along the board from its USB end, v across it from its far edge,
// both as the board is seen from the top.

import { BOARD_EDGE, boardEnds } from './board.ts';
import type { BoardProfile, Socket } from './board.ts';
import { columnsFace, isLoose, overhang, PINS_IN } from './module-board.ts';
import type { BesidePack, BesidePackage, BoardPackage } from './packages.ts';

// The board itself, and how far past its ends its USB socket and an antenna stick out.
export interface Outline {
  length: number;
  width: number;
  usb: number;
  antenna: number;
}
export const OUTLINE: Record<BoardPackage, Outline> = {
  UNO: { length: 27, width: 21, usb: 2.6, antenna: 0 },
  DEVKITC: { length: 19, width: 11, usb: 0.55, antenna: 6.04 / 2.54 },
  'DEVKIT-V1': { length: 20.2, width: 10.9, usb: 0.35, antenna: 0 },
};

export const outlineOf = (pack: BesidePack): Outline =>
  pack.type === 'MODULE' ? { length: pack.board!.across / 2.54, width: pack.board!.deep / 2.54, usb: 0, antenna: 0 } : OUTLINE[pack.type];

const PINS: Record<BoardPackage, number> = { UNO: 32, DEVKITC: 38, 'DEVKIT-V1': 30 };

// Where the board's corner at its USB end and far edge lies, on the breadboard's scale (x along
// the columns, y down the rows). The Uno's far edge is level with the breadboard's, a little past
// the top rails. An ESP32 board is narrower: its rows of pins are level with rows a and j. Between
// each board's other end, or its antenna, and the breadboard's left edge there are about 2.5
// pitches.
export const BESIDE: Record<BoardPackage, { left: number; top: number }> = {
  UNO: { left: -30, top: -5 },
  DEVKITC: { left: -24.5, top: 0 },
  'DEVKIT-V1': { left: -23.4, top: 0.05 },
};

// Where one of them lies: on which side of the breadboard, and its corner furthest left and away from
// you, on the breadboard's scale. One below the breadboard is turned round, its pins towards it.
export interface Lies {
  side: 'left' | 'above' | 'below';
  left: number;
  top: number;
}
export const boardLies = (type: BoardPackage): Lies => ({ side: 'left', ...BESIDE[type] });

// Its pins stick out of it, rather than being the sockets of female headers: a wire's female end
// goes onto a pin.
export const malePins = (type: BesidePackage): boolean => type !== 'UNO';

// Whether its pins' names are printed on its underside too. Espressif's photo of the DevKitC's
// back (ESP-IDF v4.4 user guide, esp32-devkitc-dimensions-back.jpg) shows them beside both rows;
// CIRCUITSTATE's photo of the DevKit V1's back shows only white print with DOIT's name.
export const namedOnBack = (type: BoardPackage): boolean => type !== 'DEVKIT-V1';

const DEVKITC_END = 1.29 / 2.54;
const DEVKIT_V1_END = 3.8;

// Where a pin is on the board.
// Uno: JANALOG 1-8 is the power header (NC to VIN), 9-14 the analog one (A0 to A5), 0.2 inch
// further on. JDIGITAL runs back from D0 at the board's far end: D0 to D7, then 0.16 inch further
// D8 to D13, GND, AREF, SDA and SCL.
// DevKitC: J2 runs from 3V3 at the antenna end to 5V at the USB end, J3 from GND to CLK.
// DevKit V1: J1 runs from VIN at the USB end to EN, J2 from 3V3 to D23.
export function socketAt(type: BoardPackage, pin: number): { u: number; v: number } {
  if (!Number.isInteger(pin) || pin < 1 || pin > PINS[type]) throw new RangeError(`Pin ${pin} does not exist on a ${type}`);
  if (type === 'DEVKITC') return pin <= 19 ? { u: DEVKITC_END + 19 - pin, v: 0.5 } : { u: DEVKITC_END + 38 - pin, v: 10.5 };
  if (type === 'DEVKIT-V1') return pin <= 15 ? { u: DEVKIT_V1_END + pin - 1, v: 0.45 } : { u: DEVKIT_V1_END + pin - 16, v: 10.45 };
  if (pin <= 8) return { u: 10 + pin, v: 20 };
  if (pin <= 14) return { u: 11 + pin, v: 20 };
  const n = pin - 14;
  return { u: n <= 8 ? 26 - n : 25.4 - n, v: 1 };
}

export const socketOf = (type: BoardPackage, ref: string, pin: { number: number; name: string }): Socket => socketIn({ type, pins: PINS[type] }, boardLies(type), ref, { ...pin, mark: markOf(type, pin) });

// The same for a board or a module: where a pin is on it, and where that is once it lies there.
export function pinOn(pack: BesidePack, pin: number): { u: number; v: number } {
  if (pack.type !== 'MODULE') return socketAt(pack.type, pin);
  if (!Number.isInteger(pin) || pin < 1 || pin > pack.pins) throw new RangeError(`Pin ${pin} does not exist on this module`);
  const spot = pack.spots?.pins[pin];
  if (spot) return { u: spot.x / 2.54, v: spot.y / 2.54 };
  const { length, width } = outlineOf(pack);
  return { u: length / 2 - (pack.pins - 1) / 2 + pin - 1, v: width - PINS_IN / 2.54 };
}
export function socketIn(pack: BesidePack, lies: Lies, ref: string, pin: { number: number; name: string; mark: string }): Socket {
  const { u, v } = pinOn(pack, pin.number);
  const { length, width } = outlineOf(pack);
  const [x, y] = lies.side === 'below' ? [length - u, width - v] : [u, v];
  return { kind: 'socket', ref, pin: pin.name, mark: pin.mark, col: lies.left + x, y: lies.top + y };
}

// One of the two other pins of a column, from its first (module-board.ts).
export function rowOf(first: Socket, pack: BesidePack, lies: Lies, row: 1 | 2): Socket {
  const [x, y] = columnsFace(pack.board!);
  const way = lies.side === 'below' ? -row : row;
  return { ...first, col: first.col + x * way, y: first.y + y * way, row };
}

// How far a module goes on past its board: away from the breadboard, and towards it with its own wires; and to its
// left and right, where screw terminals there need room for their wires.
const past = (pack: BesidePack): { far: number; near: number; left: number; right: number } => {
  const { far, near, left, right } = pack.spots?.room ?? { left: 0, right: 0, near: 0, far: pack.type === 'MODULE' ? overhang(pack.board!) : 0 };
  return { far: far / 2.54, near: near / 2.54, left: left / 2.54, right: right / 2.54 };
};

// The table a board takes, on the breadboard's scale: its board, USB socket and antenna, or a module's
// pins and what sticks out at its other end.
export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
export function boxOf(pack: BesidePack, { side, left, top }: Lies): Box {
  const { length, width, usb, antenna } = outlineOf(pack);
  const { far, near, left: l, right: r } = past(pack);
  const [over, under] = side === 'below' ? [near, far] : [far, near];
  const [before, after] = side === 'below' ? [r, l] : [l, r];
  return { minX: left - usb - before, maxX: left + length + antenna + after, minZ: top - over, maxZ: top + width + under };
}

// Between the breadboard's edge and what of a module comes nearest to it, and between two modules in a row.
const AWAY = 1.5;
// The board of one with a header lies further off: nearer by, the ends of the wires in the rails would stand in front
// of its labels.
const AWAY_LABELS = AWAY + 6 / 2.54;
// From a plug or the ends of a part's own wires: a jumper wire goes on straight out of there, as long as its plastic
// end, before it turns up beside the breadboard.
const AWAY_WIRES = 4.5;
const awayOf = (pack: BesidePack): number => (Object.values(pack.spots?.pins ?? {}).some((s) => isLoose(s.end)) ? AWAY_WIRES : AWAY);
const APART = 1;

export interface ModuleToLay {
  ref: string;
  pack: BesidePack;
  // How far its pins are from where its wires go, with the leftmost of them in that column: the least
  // is best.
  cost?: (leftmost: number, side: 'above' | 'below') => number;
  // The module its wires go straight to, and on which half of it, as that is seen with its pins towards
  // you: it lies next to it there. A battery lies past the first of those, and may lie past the end of the
  // breadboard: there is room there, on the far side of a microcontroller board or on the near one.
  to?: { ref: string; right: boolean; battery?: true };
}

// The pins a module is lined up by with the columns of the breadboard: those of its header, or else all.
export function linedUp(pack: BesidePack): { from: number; to: number } {
  const spots = Object.values(pack.spots?.pins ?? {});
  const header = spots.filter((s) => !s.end);
  const us = (header.length ? header : spots).map((s) => s.x / 2.54);
  return us.length ? { from: Math.min(...us), to: Math.max(...us) } : { from: (outlineOf(pack).length - (pack.pins - 1)) / 2, to: (outlineOf(pack).length + (pack.pins - 1)) / 2 };
}

// The rows of modules above and below the breadboard, each over the columns its wires go to. In the
// order given they fill the row above first, then the one below; each row is then put in the order,
// from left to right, that suits the wires. One that finds no room in either is left out.
export function layModules(board: BoardProfile, modules: readonly ModuleToLay[]): Map<string, Lies> {
  const ends = boardEnds(board);
  type Side = 'above' | 'below';
  // How far its pins are from the first to the last, and how far a module goes on past each of those, with
  // the room for wires at its sides. One below the breadboard is turned round.
  const wide = (m: ModuleToLay) => (m.pack.spots ? linedUp(m.pack).to - linedUp(m.pack).from : m.pack.pins - 1);
  const inset = (m: ModuleToLay, side: Side) => {
    if (!m.pack.spots) return (outlineOf(m.pack).length - (m.pack.pins - 1)) / 2;
    const { from, to } = linedUp(m.pack);
    return side === 'above' ? from : outlineOf(m.pack).length - to;
  };
  const before = (m: ModuleToLay, side: Side) => inset(m, side) + (m.pack.spots ? past(m.pack)[side === 'above' ? 'left' : 'right'] : 0);
  const after = (m: ModuleToLay, side: Side) => (m.pack.spots ? inset(m, side === 'above' ? 'below' : 'above') + past(m.pack)[side === 'above' ? 'right' : 'left'] : inset(m, side));
  const least = (m: ModuleToLay, side: Side) => Math.ceil(ends.left + before(m, side));
  const most = (m: ModuleToLay, side: Side) => Math.floor(ends.right - after(m, side) - wide(m));
  // From the leftmost pin of one to that of the next, in whole columns: pins are in line with holes.
  const step = (a: ModuleToLay, b: ModuleToLay, side: Side) => Math.ceil(wide(a) + after(a, side) + APART + before(b, side));
  // As far left as they go, side by side.
  const packed = (row: ModuleToLay[], side: Side) => row.reduce<number[]>((at, m, i) => [...at, i ? Math.max(least(m, side), at[i - 1] + step(row[i - 1], m, side)) : least(m, side)], []);
  const fits = (row: ModuleToLay[], side: Side) => packed(row, side).every((c, i) => c <= most(row[i], side));
  const rows: Record<Side, ModuleToLay[]> = { above: [], below: [] };
  const goes = (m: ModuleToLay) => !!m.to?.battery && modules.some((x) => x.ref === m.to!.ref);
  for (const m of modules.filter((x) => !goes(x))) {
    const side = (['above', 'below'] as const).find((s) => fits([...rows[s], m], s));
    if (side) rows[side].push(m);
  }
  const out = new Map<string, Lies>();
  const best = new Map<string, number>();
  for (const side of ['above', 'below'] as const) {
    for (const m of rows[side]) {
      // The one its wires go to is laid before it, in this row or in the one above.
      const near = m.to && best.get(m.to.ref);
      const cost = near === undefined ? m.cost : (c: number) => Math.abs(c - near);
      let at = least(m, side);
      for (let c = at; c <= most(m, side); c++) if ((cost?.(c, side) ?? 0) < (cost?.(at, side) ?? 0)) at = c;
      best.set(m.ref, at);
    }
    // By the column that suits each best; one that goes with another next to that one, on the side its
    // wires go to.
    const place = (m: ModuleToLay): [number, number, number] => {
      const host = m.to ? rows[side].findIndex((x) => x.ref === m.to!.ref) : -1;
      // One with a battery is at the end of its row that the battery lies past.
      const at = (ref: string) => (modules.some((x) => goes(x) && x.to!.ref === ref) ? (side === 'above' ? -Infinity : Infinity) : best.get(ref)!);
      return host < 0 ? [at(m.ref), rows[side].indexOf(m), 0] : [at(m.to!.ref), host, m.to!.right === (side === 'above') ? 1 : -1];
    };
    const sorted = [...rows[side]].sort((a, b) => place(a)[0] - place(b)[0] || place(a)[1] - place(b)[1] || place(a)[2] - place(b)[2]);
    const row = [...(fits(sorted, side) ? sorted : rows[side])];
    // Each where it is best, pushed right by the one before it, then back by the end of the board.
    const at = packed(row, side);
    row.forEach((m, i) => (at[i] = Math.max(place(m)[2] ? at[i] : best.get(m.ref)!, i ? at[i - 1] + step(row[i - 1], m, side) : at[i])));
    for (let i = row.length - 1; i >= 0; i--) at[i] = Math.min(at[i], i === row.length - 1 ? most(row[i], side) : at[i + 1] - step(row[i], row[i + 1], side));
    // One to the left of the module it goes with comes right up to it.
    for (let i = row.length - 2; i >= 0; i--) if (place(row[i])[2] < 0) at[i] = Math.max(at[i], at[i + 1] - step(row[i], row[i + 1], side));
    // The batteries of this row, each past the one before it.
    for (const m of modules.filter((x) => goes(x) && row.some((r) => r.ref === x.to!.ref))) {
      if (side === 'above') {
        at.unshift(at[0] - step(m, row[0], side));
        row.unshift(m);
      } else {
        at.push(at.at(-1)! + step(row.at(-1)!, m, side));
        row.push(m);
      }
    }
    row.forEach((m, i) => {
      const { width } = outlineOf(m.pack);
      const off = Math.max(awayOf(m.pack) + past(m.pack).near, m.pack.board!.header === 'none' ? 0 : AWAY_LABELS);
      out.set(m.ref, { side, left: at[i] - inset(m, side), top: side === 'above' ? BOARD_EDGE.top - off - width : BOARD_EDGE.bottom + off });
    });
  }
  return out;
}

// The modules neither row has room for: which row each goes in hangs only on their sizes and their order.
export function withoutRoom(board: BoardProfile, modules: readonly ModuleToLay[]): string[] {
  const room = layModules(board, modules);
  return modules.flatMap((m) => (room.has(m.ref) ? [] : [m.ref]));
}

// Which pin it is in its row, counted from the USB end: 1 for the first.
export function fromUsb(type: BoardPackage, pin: number): number {
  const { u, v } = socketAt(type, pin);
  let n = 1;
  for (let other = 1; other <= PINS[type]; other++) {
    const at = socketAt(type, other);
    if (at.v === v && at.u < u) n++;
  }
  return n;
}

// Where on the board a pin is, for the steps. On an Uno: which header, along which side. On an
// ESP32 board: which row, by what is printed beside the pins at its ends, the one at the USB end
// first.
export function whereOn(type: BoardPackage, pin: number): string {
  if (type !== 'UNO') {
    const { v } = socketAt(type, pin);
    const row = Array.from({ length: PINS[type] }, (_, i) => i + 1)
      .filter((n) => socketAt(type, n).v === v)
      .sort((a, b) => socketAt(type, a).u - socketAt(type, b).u);
    return `in the row from ${PRINTED[type][row[0] - 1]} to ${PRINTED[type][row[row.length - 1] - 1]}`;
  }
  const side = socketAt(type, pin).v < OUTLINE[type].width / 2 ? 'along the far side' : 'along the near side';
  return `in its ${pin > 14 ? 'digital' : pin > 8 ? 'analog' : 'power'} header ${side}`;
}

// What the boards print beside their pins, in pin order: the DevKitC as the pin layout in its
// user guide shows, the DevKit V1 as on CIRCUITSTATE's photo of it.
const PRINTED: Record<Exclude<BoardPackage, 'UNO'>, string[]> = {
  DEVKITC: '3V3 EN VP VN 34 35 32 33 25 26 27 14 12 GND 13 D2 D3 CMD 5V GND 23 22 TX RX 21 GND 19 18 5 17 16 4 0 2 15 D1 D0 CLK'.split(' '),
  'DEVKIT-V1': 'VIN GND D13 D12 D14 D27 D26 D25 D33 D32 D35 D34 VN VP EN 3V3 GND D15 D2 D4 RX2 TX2 D5 D18 D19 D21 RX0 TX0 D22 D23'.split(' '),
};

// What a board prints beside a pin. The Uno: its digital pins by their number alone, the 3.3 V
// pin as 3.3V, and every GND as GND.
export function markOf(type: BoardPackage, pin: { number: number; name: string }): string {
  if (type !== 'UNO') return PRINTED[type][pin.number - 1];
  const digital = /^D(\d+)$/.exec(pin.name);
  if (digital) return digital[1];
  if (pin.name === '3V3') return '3.3V';
  return /^GND\d$/.test(pin.name) ? 'GND' : pin.name;
}
