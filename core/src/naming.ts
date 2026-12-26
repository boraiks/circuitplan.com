// How references, part numbers and pin labels printed on schematics are compared with names
// in the catalog.

import { alikeInPrint } from './catalog.ts';
import type { Catalog, CatalogEntry, CatalogPin } from './catalog.ts';
import { compareRefs } from './mounting.ts';

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
// A piece of text from a file, a reading or a field, as one line: a tab, a new line or any other
// character that prints nothing is a space.
export const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\p{Cc}+/gu, ' ').trim() : '');
// Without a dot, as a pin is written REF.PIN: one at an end is left off, and A0.1 is A0-1.
export const normRef = (v: unknown) =>
  text(v)
    .toUpperCase()
    .replace(/\s+|^\.+|\.+$/g, '')
    .replace(/\.+/g, '-');
// "-" at the end is part of the name ("IN-", "V-"); anywhere else it only separates.
export const normCode = (v: string) =>
  v
    .replace(/[µμ]/g, 'u')
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/[\u03a3\u2211]/g, 'S')
    .toUpperCase()
    .replace(/[\s_]|-(?!$)/g, '');
// The point of "2.5 V" must not turn it into 25 V.
export const normNet = (v: string) =>
  v
    .replace(/[\u2212\u2013]/g, '-')
    .toUpperCase()
    .replace(/(\d)\.(\d)/g, '$1_$2')
    .replace(/[^A-Z0-9_+-]/g, '');

// A voltage printed as a range ("+6V...+12V", "5-12V", "+9 to 12V"): none of the two is the voltage.
export const isVoltRange = (label: string): boolean => /(?<![A-Z\d.,_])\d+(?:[.,_]\d+)?\s*V?\s*(?:\.{2,}|[\u2026~\u2012-\u2015-]|to)\s*\+?\s*\d+(?:[.,_]\d+)?\s*V/i.test(label);
// A label that has this voltage printed in it: "+9V", "9 V", "POWER +9V", "3V3"; "VCC" has none.
export const saysVolts = (label: string, volts: number): boolean =>
  !isVoltRange(label) && [...label.matchAll(/(\d+)(?:[.,_](\d+))?\s*V(\d+)?/gi)].some((m) => Number(`${m[1]}.${m[2] ?? m[3] ?? '0'}`) === Math.abs(volts));

// A pin label as printed, with the point of a name written short left off: "TH." is TH.
const pinCode = (label: string) => normCode(label).replace(/(?<=[A-Z0-9'])\.+$/, '');

// A chip label matches a catalog pin name when they are the same ignoring case, or when one
// is the other cut short ("THR" for "THRES", "DIS" for "DISCH").
function labelMatches(label: string, name: string): boolean {
  const a = pinCode(label);
  const b = normCode(name);
  if (a === b) return true;
  return Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a));
}

// A line over a name means it is active low. It is printed, or typed, in many ways: CLR', /CLR,
// ~CLR, !CLR, nCLR, CLR_BAR. Here it is always a mark at the end.
export const barred = (code: string): string => {
  const m = /^[/~!*](.+)$/.exec(code) ?? /^(.+?)(?:['*#\u0305\u0304]|BAR|\(BAR\))$/.exec(code);
  return m ? `${m[1]}'` : code;
};
export const bare = (code: string): string => barred(code).replace(/'$/, '');

// The GPIOs an ESP32 board brings out, and what else they are printed as.
const ESP32_GPIOS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39];
const ESP32_ALSO: Record<number, string[]> = {
  0: ['BOOT'],
  1: ['TX', 'TX0', 'TXD', 'TXD0', 'U0TXD'],
  3: ['RX', 'RX0', 'RXD', 'RXD0', 'U0RXD'],
  6: ['CLK', 'SDCLK'],
  7: ['SD0', 'SDDATA0'],
  8: ['SD1', 'SDDATA1'],
  9: ['SD2', 'SDDATA2'],
  10: ['SD3', 'SDDATA3'],
  11: ['CMD', 'SDCMD'],
  16: ['RX2', 'U2RXD'],
  17: ['TX2', 'U2TXD'],
  36: ['VP', 'SVP', 'SENSORVP'],
  39: ['VN', 'SVN', 'SENSORVN'],
};

// The GPIOs a Raspberry Pi Pico brings out to its pins.
const PICO_GPS = [...Array.from({ length: 23 }, (_, n) => n), 26, 27, 28];

// Other names that schematics and simulators print for a pin. On a chip they tell that the label
// agrees with the pin number printed beside it; without a number they only propose a pin, which
// the Check screen asks about.
const SHORT_NAMES: Record<string, readonly string[]> = {
  VCC: ['VDD', 'V+', 'VS', '+VS', '+VCC', '5V', '+5V'],
  VDD: ['VCC', 'V+', 'VS'],
  VS: ['VCC', 'V+', 'VDD', '+VS'],
  '+VS': ['VCC', 'V+', 'VS', 'VDD', 'IN', 'VIN'],
  GND: ['VSS', '0V', 'GROUND', 'COM', 'COMMON', 'VEE', 'V-'],
  VSS: ['GND', '0V', 'VEE'],
  VEE: ['V-', 'VCC-', 'VSS'],
  'V+': ['VCC', 'VCC+', 'VDD', 'VS', 'VS+', '+VS', '+VCC', 'U+'],
  'V-': ['VEE', 'VCC-', 'VSS', 'GND', 'VS-', '-VS', '-VCC', 'U-'],
  'VCC+': ['V+', 'VCC', 'VDD', 'VS', 'VS+', '+VS', '+VCC', 'U+'],
  '+VCC': ['V+', 'VCC', 'VCC+', 'VDD', 'VS', 'VS+', '+VS', 'U+'],
  'VCC-': ['V-', 'VEE', 'VSS', 'GND', 'VS-', '-VS', '-VCC', 'U-'],
  IN: ['VIN', 'VI', 'I', 'INPUT', 'VREG', 'LINEVREG'],
  INPUT: ['VIN', 'VI', 'IN', 'I'],
  OUT: ['Q', 'VOUT', 'VO', 'O', 'OUTPUT', 'VREGOUT'],
  OUTPUT: ['VOUT', 'VO', 'OUT', 'O'],
  VOUT: ['OUT', 'VO', 'OUTPUT', 'O'],
  ADJUST: ['ADJ', 'A', 'VADJ'],
  RESET: ['R', 'RST', 'MR', 'CLR', 'CD'],
  SET: ['S', 'SD', 'PRE', 'PR'],
  CLOCK: ['CLK', 'CK', 'CP', 'C'],
  CLOCKINHIBIT: ['CLKINH', 'CKEN', 'CE', 'INH', 'E', 'ENA', 'EN'],
  CARRYOUT: ['CO', 'COUT', 'TC', 'Q5-9'],
  CLK: ['CP', 'CK', 'CLOCK', 'C', 'CKA'],
  CP: ['CLK', 'CK', 'CLOCK', 'C'],
  CLR: ['R', 'RST', 'RESET', 'MR', 'CD', 'RD', 'CL', 'CLEAR'],
  CD: ['CLR', 'R', 'RESET', 'CLEAR', 'RD', 'CL'],
  PRE: ['S', 'SD', 'SET', 'PR', 'PRESET'],
  SD: ['PRE', 'S', 'SET', 'PR', 'PRESET'],
  G: ['E', 'EN', 'OE', 'CE', 'STROBE', 'ST', 'ENABLE'],
  OE: ['G', 'E', 'EN', 'OC', 'CE'],
  OC: ['OE', 'G', 'E'],
  LOAD: ['LD', 'PE', 'PL', 'L'],
  UP: ['CPU', 'CU'],
  DOWN: ['CPD', 'CD', 'DN'],
  CO: ['TCU', 'C', 'CARRY'],
  BO: ['TCD', 'B', 'BORROW'],
  RCO: ['TC', 'CO', 'CARRY'],
  SER: ['DS', 'SI', 'DIN', 'DSA', 'SDI'],
  SRCLK: ['SHCP', 'SCK', 'SHCLK'],
  RCLK: ['STCP', 'RCK', 'LATCH'],
  SRCLR: ['MR', 'SCLR', 'RST'],
  C0: ['CI', 'CIN'],
  C4: ['CO', 'COUT'],
  CONT: ['CV', 'CO', 'CTRL', 'CTL', 'CTRLV'],
  TRIG: ['TR', 'TRG'],
  THRES: ['TH', 'THR', 'THRS'],
  DISCH: ['DC', 'DIS'],
  COLOUT: ['OUT', 'O', 'COLLECTOR'],
  EMITOUT: ['EMIT', 'EMITTER', 'E', 'GND'],
  // An Arduino's pins, as boards and schematics print them: 13 or ~D3, +5V or 3.3V, TX or RX0.
  '5V': ['+5V', '5V0'],
  '3V3': ['+3V3', '3.3V', '+3.3V'],
  AREF: ['REF'],
  D0: ['0', 'RX', 'RX0', 'RXD', 'D0/RX', 'D0/RX0'],
  D1: ['1', 'TX', 'TX1', 'TXD', 'D1/TX', 'D1/TX1'],
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`D${i + 2}`, [String(i + 2)]])),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`A${i}`, [`D${i + 14}`, `A${i}/D${i + 14}`]])),
  A4: ['D18', 'SDA', 'A4/SDA', 'A4/D18'],
  A5: ['D19', 'SCL', 'A5/SCL', 'A5/D19'],
  // An ESP32 board's pins, named here by their GPIO: schematics and boards print 23, IO23, G23 or
  // D23, TX and RX for GPIO1 and GPIO3, VP and VN for GPIO36 and GPIO39, and the flash memory's
  // pins by what they do there. D0 and D1 are left out: a DevKitC prints them on GPIO7 and GPIO8.
  ...Object.fromEntries(ESP32_GPIOS.map((n) => [`GPIO${n}`, [String(n), `IO${n}`, `G${n}`, ...(n > 1 ? [`D${n}`] : []), ...(ESP32_ALSO[n] ?? [])]])),
  EN: ['CHIPPU', 'RST'],
  // A Raspberry Pi Pico's pins: GP15 is GPIO15, and GP26 to GP28 are ADC0 to ADC2. A bare 15 is
  // not taken for GP15: Pico pinouts print the pins' own numbers, 1 to 40, beside them.
  ...Object.fromEntries(PICO_GPS.map((n) => [`GP${n}`, [`GPIO${n}`, ...(n >= 26 ? [`ADC${n - 26}`] : [])]])),
};

// A chip's pieces number their names: 1CLK, 2CLK, or CLOCK1, CLOCK2. The number stays apart.
function split(code: string, pin: CatalogPin): { unit: string; name: string } {
  const front = /^([1-8])(?=[A-Z])(.+)$/.exec(code);
  if (front) return { unit: front[1], name: front[2] };
  const back = pin.unit !== undefined && pin.name.endsWith(String(pin.unit)) ? /^([A-Z]+)([1-8])$/.exec(code) : null;
  return back ? { unit: back[2], name: back[1] } : { unit: '', name: code };
}

// The label is another name for this pin.
export function otherName(label: string, pin: CatalogPin): boolean {
  // Whole names first: "5V" is a name, not piece 5 of a chip.
  if (SHORT_NAMES[normCode(pin.name)]?.includes(bare(pinCode(label)))) return true;
  const said = split(bare(pinCode(label)), pin);
  const mine = split(bare(normCode(pin.name)), pin);
  if (said.unit !== mine.unit) return false;
  return said.name === mine.name || !!SHORT_NAMES[mine.name]?.includes(said.name);
}

export const labelAgrees = (label: string, pin: CatalogPin) => labelNames(label, pin) || otherName(label, pin);

// A name written short by leaving letters out: THRS for THRES, DSCH for DISCH. The first letter
// stays, and the rest come in order.
export function shortFor(label: string, name: string): boolean {
  const a = bare(pinCode(label));
  const b = bare(normCode(name));
  if (a.length < 2 || a.length >= b.length || a[0] !== b[0]) return false;
  let i = 0;
  for (const c of b) if (c === a[i]) i++;
  return i === a.length;
}

// Same name, whichever way the line over it is printed.
export const sameName = (label: string, pin: CatalogPin): boolean => barred(pinCode(label)) === barred(normCode(pin.name));

// A bare "+" or "-" inside an op-amp symbol marks its inputs, never its supply pins. A module can
// have them printed at those.
export function labelNames(label: string, pin: CatalogPin): boolean {
  const sign = normCode(label);
  if (pin.labels?.some((l) => normCode(l) === sign)) return true;
  if (sign === '+' || sign === '-') return pin.type === 'input' && pin.name.endsWith(sign);
  // On a module's board the letter O and the digit 0 look the same, and so do I and 1.
  const plain = (code: string) => (pin.labels ? alikeInPrint(bare(code)) : bare(code));
  return labelMatches(label, pin.name) || [...(pin.also ?? []), ...(pin.labels ?? [])].some((n) => plain(normCode(n)) === plain(pinCode(label)));
}

const ANY_MOTOR = 'DCMOTOR';
// The printed part number to a catalog entry: exact, one of the names it is also printed
// as ("7400" -> "SN74LS00N"), or the catalog part with only a package suffix more
// ("NE555" -> "NE555P"). Two or more candidates means no match.
export function matchPart(printed: string, catalog: Catalog): { entry?: CatalogEntry; widened: boolean } {
  const p = normCode(printed);
  if (!p) return { widened: false };
  const entries = catalog.entries();
  // On a drawing this is any motor, of any voltage, and not the small yellow one that kits have.
  if (p === ANY_MOTOR) return { widened: false };
  const exact = entries.find((e) => normCode(e.id) === p || normCode(e.partNumber) === p);
  if (exact) return { entry: exact, widened: false };
  const named = entries.find((e) => e.printedAs?.some((n) => normCode(n) === p));
  if (named) return { entry: named, widened: true };
  const near = entries.filter((e) => {
    const n = normCode(e.partNumber);
    return n.startsWith(p) && /^[A-Z]{1,3}$/.test(n.slice(p.length));
  });
  if (near.length === 1) return { entry: near[0], widened: true };
  if (near.length > 1) return { widened: false };
  // A transistor named the European way (BC550) with its gain group A, B or C after it: the same
  // part, legs and all, under any of its names. JEDEC numbers are left out: there an A is a newer part.
  const grade = /^([A-Z]{2}\d{3})[ABC]$/.exec(p)?.[1];
  const graded = grade ? entries.filter((e) => e.family === 'transistor' && [e.id, e.partNumber, ...(e.printedAs ?? [])].some((n) => normCode(n) === grade)) : [];
  if (graded.length === 1) return { entry: graded[0], widened: true };
  // Another maker's letters in front, another package's at the end. Not for transistors: there
  // the letters can mean another order of the legs.
  const stem = stemOf(p);
  const same = stem ? entries.filter((e) => !LEGS_DIFFER.has(e.family ?? '') && [e.partNumber, ...(e.printedAs ?? [])].some((n) => stemOf(normCode(n)) === stem)) : [];
  return same.length === 1 ? { entry: same[0], widened: true } : { widened: false };
}

// A part number printed with more after it, past a "/", a comma or a space: "LM833/MC SUB5" (the
// model a simulator uses for it), "NE555 DIP8". Where the whole names no part, the first piece that
// does is the part, as matchPart() finds it from a wider name. A piece needs a digit and three
// characters: "5 volt LDO" names nothing.
export function markedPart(printed: string, catalog: Catalog): { entry?: CatalogEntry; widened: boolean } {
  const whole = matchPart(printed, catalog);
  if (whole.entry || !/[/,\s]/.test(printed.trim())) return whole;
  for (const piece of printed.split(/[/,\s]+/)) {
    if (piece.length < 3 || !/\d/.test(piece)) continue;
    const { entry } = matchPart(piece, catalog);
    if (entry) return { entry, widened: true };
  }
  return whole;
}

// One letter or digit more, less or other: "BC5467" and "BC547".
function oneOff(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  const [s, t] = a.length <= b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < s.length && s[i] === t[i]) i++;
  return s.length === t.length ? s.slice(i + 1) === t.slice(i + 1) : s.slice(i) === t.slice(i + 1);
}

// A printed part number that is no part, but one letter or digit off exactly one part of the
// catalog that fits what is drawn ("BC 5467" for the BC547, which is also printed BC546): a slip
// of the drawing or of the reading. It is only proposed, and asked about.
export function nearPart(printed: string, catalog: Catalog, fits: (e: CatalogEntry) => boolean): CatalogEntry | undefined {
  const p = normCode(printed);
  if (p.length < 4 || !/\d/.test(p) || matchPart(printed, catalog).entry) return undefined;
  const close = catalog.entries().filter((e) => fits(e) && [e.id, e.partNumber, ...(e.printedAs ?? [])].some((n) => oneOff(normCode(n), p)));
  return close.length === 1 ? close[0] : undefined;
}

// The note that proposes such a part, which the Check screen asks about, and the proposals in notes.
export const nearNote = (refs: string[], printed: string, id: string): string =>
  `${listed(refs)} ${refs.length === 1 ? 'is' : 'are'} marked ${printed}, which isn't a part we know. It may be ${id}. Check it.`;
export const readNear = (notes: string[]): { note: string; refs: string[]; printed: string; near: string }[] =>
  notes.flatMap((note) => {
    const m = /^([A-Z]+\d+[A-Z]?(?:(?:, | and )[A-Z]+\d+[A-Z]?)*) (?:is|are) marked (.+), which isn't a part we know[;.] [iI]t may be (\S+)\. Check it\.$/.exec(note);
    return m ? [{ note, refs: m[1].split(/, | and /), printed: m[2], near: m[3] }] : [];
  });

// A chip drawn by what it does instead of its number ("8:1 MUX"): the one labs use for that. Only
// where one chip is what nearly everyone means.
const EIGHT_TO_ONE = '8(?:TO|[:X×/])?1';
const SELECTOR = '(?:MUX|MULTIPLEXER|DATASELECTOR)';
const BY_TASK: { said: RegExp; chip: string }[] = [{ said: new RegExp(`^(?:${EIGHT_TO_ONE}${SELECTOR}|${SELECTOR}${EIGHT_TO_ONE})$`), chip: '74151' }];

export function usualChip(printed: string, catalog: Catalog): CatalogEntry | undefined {
  const task = BY_TASK.find((t) => t.said.test(normCode(printed)));
  return task ? matchPart(task.chip, catalog).entry : undefined;
}

const LEGS_DIFFER = new Set(['transistor', 'mosfet', 'jfet', 'scr', 'triac', 'put', 'ujt']);

// What a chip is called whoever makes it: "DM74LS00N" and "SN74LS00D" are 74LS00, "TC74HC00AP"
// is 74HC00, "HEF4011BP" is 4011, "L7805CV" is 7805. Any other name only loses the letters at
// its end, unless they start with L: an LM317LZ is a smaller part than an LM317.
function stemOf(p: string): string | undefined {
  const ttl = /^(?:SN|DM|HD|MC|MM|CD|GD|IN|TC|M|N|T|F|U)?(74(?:LS|HC)?\d{2,3})A?[A-Z]{0,3}$/.exec(p);
  if (ttl) return ttl[1];
  const cmos = /^(?:CD|HEF|HCF|MC1|TC|MM|GD|M|K)?(4[05]\d{2})(?:UB|B|A)?[A-Z]{0,2}$/.exec(p);
  if (cmos) return cmos[1];
  const regulator = /^(?:LM|MC|UA|KA|L|NCP|NJM|TS)?(7[89](?:L|M)?\d{2})[A-Z]{0,3}$/.exec(p);
  if (regulator) return regulator[1];
  const other = /^([A-Z]{1,3}\d{2,4})(?!L)[A-Z]{1,3}$/.exec(p);
  return other?.[1] ?? p;
}

// A 74 or 4000 series logic chip, whoever makes it.
export const isLogicChip = (e: CatalogEntry): boolean => /^74|^4[05]\d{2}$/.test(stemOf(normCode(e.partNumber)) ?? '');

// "U1", "U1 and U2", "U1, U2 and U3".
export const listed = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
// The same for a short sentence: past `most` of them, the first and how many more. "D1, D2 and 6 more".
export const few = (items: string[], most = 3) => listed(items.length > most ? [...items.slice(0, Math.max(1, most - 1)), `${items.length - Math.max(1, most - 1)} more`] : items);
// "U1, U2 and Q1", and three or more in a row as "U1 to U5".
export function refRanges(refs: string[]): string {
  const runs: string[][] = [];
  for (const ref of [...refs].sort(compareRefs)) {
    const last = runs.at(-1)?.at(-1)?.match(/^(\D+)(\d+)$/);
    if (last && ref === `${last[1]}${Number(last[2]) + 1}`) runs.at(-1)!.push(ref);
    else runs.push([ref]);
  }
  return listed(runs.flatMap((run) => (run.length > 2 ? [`${run[0]} to ${run.at(-1)}`] : run)));
}
