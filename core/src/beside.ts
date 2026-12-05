// Boards too big for the breadboard, on the table beside it. An Arduino Uno lies to the left of
// the breadboard, the right way up as its pinout draws it: USB socket at the far left, the
// digital header along its far edge, the power and analog headers along its near edge. The wires
// from both headers then run to the right, into the breadboard, and the power header's 5V and GND
// are next to the bottom rails. The Arduino starter kit lays the two out the same way.
//
// Sizes from the Uno's user manual A000066: the board outline on page 11 (68.6 x 53.3 mm, the
// mounting holes dimensioned), and the header pins on the pinout image on page 9, measured
// against those holes. In hole pitches (2.54 mm): u along the board from its USB end, v across it
// from the edge with the digital header.

import type { Socket } from './board.ts';
import type { BesidePackage } from './packages.ts';

export const OUTLINE: Record<BesidePackage, { length: number; width: number }> = {
  UNO: { length: 27, width: 21 },
};

// Where the board's corner at its USB end and digital edge lies, on the breadboard's scale (x
// along the columns, y down the rows): its far edge is level with the breadboard's, a little past
// the top rails, and between its near end and the breadboard's left edge there are 2.5 pitches.
export const BESIDE = { left: -30, top: -5 };

// Where a pin's socket is on the board. JANALOG 1-8 is the power header (NC to VIN), 9-14 the
// analog one (A0 to A5), 0.2 inch further on. JDIGITAL runs back from D0 at the board's far end:
// D0 to D7, then 0.16 inch further D8 to D13, GND, AREF, SDA and SCL.
export function socketAt(type: BesidePackage, pin: number): { u: number; v: number } {
  if (type !== 'UNO' || !Number.isInteger(pin) || pin < 1 || pin > 32) throw new RangeError(`Pin ${pin} does not exist on a ${type}`);
  if (pin <= 8) return { u: 10 + pin, v: 20 };
  if (pin <= 14) return { u: 11 + pin, v: 20 };
  const n = pin - 14;
  return { u: n <= 8 ? 26 - n : 25.4 - n, v: 1 };
}

export function socketOf(type: BesidePackage, ref: string, pin: { number: number; name: string }): Socket {
  const { u, v } = socketAt(type, pin.number);
  return { kind: 'socket', ref, pin: pin.name, col: BESIDE.left + u, y: BESIDE.top + v };
}

// The header a socket is in, for the steps: the one along the board's far edge, or its near one.
export const headerOf = (type: BesidePackage, pin: number): 'digital' | 'power' | 'analog' => (pin > 14 ? 'digital' : pin > 8 ? 'analog' : 'power');

// What the board prints beside a socket: the digital pins by their number alone, the 3.3 V pin as
// 3.3V, and every GND as GND.
export const markOf = (name: string): string => {
  const digital = /^D(\d+)$/.exec(name);
  if (digital) return digital[1];
  if (name === '3V3') return '3.3V';
  return /^GND\d$/.test(name) ? 'GND' : name;
};
