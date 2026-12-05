// Boards too big for the breadboard, on the table beside it. Each lies to the left of the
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
// In hole pitches (2.54 mm): u along the board from its USB end, v across it from its far edge,
// both as the board is seen from the top.

import type { Socket } from './board.ts';
import type { BesidePackage } from './packages.ts';

// The board itself, and how far past its ends its USB socket and an antenna stick out.
export const OUTLINE: Record<BesidePackage, { length: number; width: number; usb: number; antenna: number }> = {
  UNO: { length: 27, width: 21, usb: 2.6, antenna: 0 },
  DEVKITC: { length: 19, width: 11, usb: 0.55, antenna: 6.04 / 2.54 },
  'DEVKIT-V1': { length: 20.2, width: 10.9, usb: 0.35, antenna: 0 },
};

const PINS: Record<BesidePackage, number> = { UNO: 32, DEVKITC: 38, 'DEVKIT-V1': 30 };

// Where the board's corner at its USB end and far edge lies, on the breadboard's scale (x along
// the columns, y down the rows). The Uno's far edge is level with the breadboard's, a little past
// the top rails. An ESP32 board is narrower: its rows of pins are level with rows a and j. Between
// each board's other end, or its antenna, and the breadboard's left edge there are about 2.5
// pitches.
export const BESIDE: Record<BesidePackage, { left: number; top: number }> = {
  UNO: { left: -30, top: -5 },
  DEVKITC: { left: -24.5, top: 0 },
  'DEVKIT-V1': { left: -23.4, top: 0.05 },
};

// Its pins stick out of it, rather than being the sockets of female headers: a wire's female end
// goes onto a pin.
export const malePins = (type: BesidePackage): boolean => type !== 'UNO';

// Whether its pins' names are printed on its underside too. Espressif's photo of the DevKitC's
// back (ESP-IDF v4.4 user guide, esp32-devkitc-dimensions-back.jpg) shows them beside both rows;
// CIRCUITSTATE's photo of the DevKit V1's back shows only white print with DOIT's name.
export const namedOnBack = (type: BesidePackage): boolean => type !== 'DEVKIT-V1';

const DEVKITC_END = 1.29 / 2.54;
const DEVKIT_V1_END = 3.8;

// Where a pin is on the board.
// Uno: JANALOG 1-8 is the power header (NC to VIN), 9-14 the analog one (A0 to A5), 0.2 inch
// further on. JDIGITAL runs back from D0 at the board's far end: D0 to D7, then 0.16 inch further
// D8 to D13, GND, AREF, SDA and SCL.
// DevKitC: J2 runs from 3V3 at the antenna end to 5V at the USB end, J3 from GND to CLK.
// DevKit V1: J1 runs from VIN at the USB end to EN, J2 from 3V3 to D23.
export function socketAt(type: BesidePackage, pin: number): { u: number; v: number } {
  if (!Number.isInteger(pin) || pin < 1 || pin > PINS[type]) throw new RangeError(`Pin ${pin} does not exist on a ${type}`);
  if (type === 'DEVKITC') return pin <= 19 ? { u: DEVKITC_END + 19 - pin, v: 0.5 } : { u: DEVKITC_END + 38 - pin, v: 10.5 };
  if (type === 'DEVKIT-V1') return pin <= 15 ? { u: DEVKIT_V1_END + pin - 1, v: 0.45 } : { u: DEVKIT_V1_END + pin - 16, v: 10.45 };
  if (pin <= 8) return { u: 10 + pin, v: 20 };
  if (pin <= 14) return { u: 11 + pin, v: 20 };
  const n = pin - 14;
  return { u: n <= 8 ? 26 - n : 25.4 - n, v: 1 };
}

export function socketOf(type: BesidePackage, ref: string, pin: { number: number; name: string }): Socket {
  const { u, v } = socketAt(type, pin.number);
  return { kind: 'socket', ref, pin: pin.name, mark: markOf(type, pin), col: BESIDE[type].left + u, y: BESIDE[type].top + v };
}

// Which pin it is in its row, counted from the USB end: 1 for the first.
export function fromUsb(type: BesidePackage, pin: number): number {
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
export function whereOn(type: BesidePackage, pin: number): string {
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
const PRINTED: Record<Exclude<BesidePackage, 'UNO'>, string[]> = {
  DEVKITC: '3V3 EN VP VN 34 35 32 33 25 26 27 14 12 GND 13 D2 D3 CMD 5V GND 23 22 TX RX 21 GND 19 18 5 17 16 4 0 2 15 D1 D0 CLK'.split(' '),
  'DEVKIT-V1': 'VIN GND D13 D12 D14 D27 D26 D25 D33 D32 D35 D34 VN VP EN 3V3 GND D15 D2 D4 RX2 TX2 D5 D18 D19 D21 RX0 TX0 D22 D23'.split(' '),
};

// What a board prints beside a pin. The Uno: its digital pins by their number alone, the 3.3 V
// pin as 3.3V, and every GND as GND.
export function markOf(type: BesidePackage, pin: { number: number; name: string }): string {
  if (type !== 'UNO') return PRINTED[type][pin.number - 1];
  const digital = /^D(\d+)$/.exec(pin.name);
  if (digital) return digital[1];
  if (pin.name === '3V3') return '3.3V';
  return /^GND\d$/.test(pin.name) ? 'GND' : pin.name;
}
