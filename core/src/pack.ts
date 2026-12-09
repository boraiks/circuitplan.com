// A circuit in as few letters as a link can hold: the "2" links of share.ts. Each field is written
// in as few bits as it needs, text that comes again points back to where it came first, and the
// bits are spelled with letters and digits only, which no chat, markdown or social site takes for
// anything but part of the link. Two bytes at the end catch a link that a letter changed in.
//
// A link once sent must open for good. The lists below give things their number in links: never
// reorder or remove an entry, only add one at the end, within the room its width leaves.
//
// What comes out of unpack() is only the shape of a circuit: share.ts reads it field by field and
// checks it, as it does a link written as text.

import { CIRCUIT_FORMAT } from './circuit.ts';
import type { Circuit } from './circuit.ts';

// In 5, 5 and 4 bits. The last number of each says that the name follows as text.
const KINDS = ['resistor', 'capacitor', 'capacitor-polarized', 'inductor', 'led', 'diode', 'zener', 'photoresistor', 'thermistor', 'diac', 'photodiode', 'phototransistor', 'microphone', 'battery', 'lamp', 'ic'];
const SYMBOLS = ['npn', 'pnp', 'nmos', 'pmos', 'njf', 'pjf', 'potentiometer', 'button', 'switch', 'display', 'buzzer', 'scr', 'relay', 'speaker', 'triac', 'put', 'ujt'];
const GATES = ['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'buffer', 'opamp'];
// Parts whose two legs have set names, as leg 0 and leg 1: one bit for each pin. Add a kind only in
// the change that gives it its number in KINDS: a link made before would read its pins wrong.
const LEGS: Readonly<Record<string, readonly [string, string]>> = {
  resistor: ['1', '2'],
  capacitor: ['1', '2'],
  'capacitor-polarized': ['+', '-'],
  inductor: ['1', '2'],
  led: ['A', 'K'],
  diode: ['A', 'K'],
  zener: ['A', 'K'],
  photoresistor: ['1', '2'],
  thermistor: ['1', '2'],
  diac: ['1', '2'],
  photodiode: ['A', 'K'],
  phototransistor: ['C', 'E'],
  microphone: ['+', '-'],
  battery: ['+', '-'],
  lamp: ['1', '2'],
};
// For the tests: what links give a number to.
export const NUMBERED_NAMES = { kinds: KINDS, symbols: SYMBOLS, gates: GATES, legs: LEGS };
const SIDES = ['left', 'right', 'top', 'bottom'] as const;
// No turn written, then the four turns.
const TURNS = [undefined, 0, 90, 180, 270] as const;
// Places on no grid, then the grids they can sit on.
const GRIDS = [0, 1, 5, 10] as const;
// Text: these in 6 bits; then 63 and 5 bits for one of the marks, or 31 and its number for any other
// character.
const LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ';
const MARKS = ['.', '-', '_', '+', '(', ')', '/', ',', ':', '#', '&', "'", '!', '?', '%', '=', '*', 'µ', 'Ω', '°', '±', 'ç', 'ş', 'ğ', 'ı', 'ö', 'ü', 'é', 'á', 'ñ', 'ä'];
const OTHER = 31;
// The link's letters, and how many it takes for 0 to 32 bytes: the fewest that hold every value.
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const LETTERS_FOR = Array.from({ length: 33 }, (_, k) => {
  let n = 0;
  while (62n ** BigInt(n) < 256n ** BigInt(k)) n++;
  return n;
});

// How many bits it takes to write any of n values.
const widthFor = (n: number): number => {
  let w = 0;
  while (2 ** w < n) w++;
  return w;
};

const NUMBERED = /^(.*?)(0|[1-9]\d{0,8})$/;

// Only what the record holds itself: a ref can be called "constructor".
const own = <T>(of: Readonly<Record<string, T>>, key: string): T | undefined => (Object.hasOwn(of, key) ? of[key] : undefined);

// --- bits ---

class Writer {
  readonly bytes: number[] = [];
  private used = 8;

  bits(value: number, width: number): void {
    for (let i = width - 1; i >= 0; i--) {
      if (this.used === 8) {
        this.bytes.push(0);
        this.used = 0;
      }
      if (Math.floor(value / 2 ** i) % 2) this.bytes[this.bytes.length - 1] |= 0x80 >> this.used;
      this.used++;
    }
  }

  flag(on: boolean): void {
    this.bits(on ? 1 : 0, 1);
  }

  // 0, 1, 2, 3 ... in 1, 3, 3, 5 ... bits: small counts cost little.
  count(n: number): void {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`not a count: ${n}`);
    const m = n + 1;
    const w = widthFor(m + 1) - 1;
    this.bits(0, w);
    this.bits(m, w + 1);
  }

  signed(n: number): void {
    this.count(n < 0 ? -2 * n - 1 : 2 * n);
  }

  // Whole, or with one or two decimals, as nearly every number in a circuit is; any other as it is
  // held.
  number(v: number): void {
    for (const k of [0, 1, 2]) {
      const n = Math.round(v * 10 ** k);
      if (Math.abs(n) < 2 ** 31 && n / 10 ** k === v) {
        this.bits(k, 2);
        this.signed(n);
        return;
      }
    }
    this.bits(3, 2);
    const held = new DataView(new ArrayBuffer(8));
    held.setFloat64(0, v);
    for (let i = 0; i < 8; i++) this.bits(held.getUint8(i), 8);
  }
}

class Reader {
  private at = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  bits(width: number): number {
    if (this.at + width > this.bytes.length * 8) throw new Error('past the end');
    let v = 0;
    for (let i = 0; i < width; i++, this.at++) v = v * 2 + ((this.bytes[this.at >> 3] >> (7 - (this.at & 7))) & 1);
    return v;
  }

  flag(): boolean {
    return this.bits(1) === 1;
  }

  count(most = 0xffff): number {
    let w = 0;
    while (this.bits(1) === 0) if (++w > 32) throw new Error('count too long');
    const n = 2 ** w + this.bits(w) - 1;
    if (n > most) throw new Error('too many');
    return n;
  }

  signed(): number {
    const z = this.count(2 ** 32);
    return z % 2 ? -(z + 1) / 2 : z / 2;
  }

  number(): number {
    const k = this.bits(2);
    if (k < 3) return this.signed() / 10 ** k;
    const held = new DataView(new ArrayBuffer(8));
    for (let i = 0; i < 8; i++) held.setUint8(i, this.bits(8));
    return held.getFloat64(0);
  }

  // All read: nothing after but the zeros that fill the last byte.
  end(): void {
    if (Math.ceil(this.at / 8) !== this.bytes.length) throw new Error('more after the end');
    while (this.at % 8) if (this.bits(1)) throw new Error('more after the end');
  }
}

// --- text ---

const countBits = (n: number): number => 2 * widthFor(n + 2) - 1;
const letterBits = (ch: string): number => (LETTERS.includes(ch) ? 6 : MARKS.includes(ch) ? 11 : 11 + countBits(ch.codePointAt(0)!));
const MOST_LETTERS = 200;

// As letters and marks, or as UTF-8 where that is shorter.
function writeText(w: Writer, s: string): void {
  const chars = [...s];
  const utf8 = new TextEncoder().encode(s);
  const asLetters = countBits(chars.length) + chars.reduce((sum, ch) => sum + letterBits(ch), 0);
  if (countBits(utf8.length) + 8 * utf8.length < asLetters && new TextDecoder().decode(utf8) === s) {
    w.flag(true);
    w.count(utf8.length);
    for (const b of utf8) w.bits(b, 8);
    return;
  }
  w.flag(false);
  w.count(chars.length);
  for (const ch of chars) {
    const letter = LETTERS.indexOf(ch);
    if (letter >= 0) {
      w.bits(letter, 6);
      continue;
    }
    w.bits(63, 6);
    const mark = MARKS.indexOf(ch);
    w.bits(mark >= 0 ? mark : OTHER, 5);
    if (mark < 0) w.count(ch.codePointAt(0)!);
  }
}

function readText(r: Reader): string {
  if (r.flag()) {
    const bytes = Uint8Array.from({ length: r.count(MOST_LETTERS * 4) }, () => r.bits(8));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }
  let s = '';
  for (let n = r.count(MOST_LETTERS); n > 0; n--) {
    const letter = r.bits(6);
    if (letter < 63) s += LETTERS[letter];
    else {
      const mark = r.bits(5);
      s += mark < OTHER ? MARKS[mark] : String.fromCodePoint(r.count(0x10ffff));
    }
  }
  return s;
}

// Text that can come again: a number for text already written, or the next number and the text.
function writeWord(w: Writer, seen: string[], s: string): void {
  const at = seen.indexOf(s);
  w.bits(at >= 0 ? at : seen.length, widthFor(seen.length + 1));
  if (at >= 0) return;
  writeText(w, s);
  seen.push(s);
}

function readWord(r: Reader, seen: string[]): string {
  const at = r.bits(widthFor(seen.length + 1));
  if (at < seen.length) return seen[at];
  if (at > seen.length) throw new Error('no such word');
  const s = readText(r);
  seen.push(s);
  return s;
}

// A name from one of the lists, or the list's last number and the name as text.
function writeName(w: Writer, list: readonly string[], width: number, s: string): void {
  const other = 2 ** width - 1;
  const at = list.indexOf(s);
  w.bits(at >= 0 && at < other ? at : other, width);
  if (at < 0 || at >= other) writeText(w, s);
}

function readName(r: Reader, list: readonly string[], width: number): string {
  const at = r.bits(width);
  if (at === 2 ** width - 1) return readText(r);
  if (at >= list.length) throw new Error('no such name');
  return list[at];
}

function writeTurn(w: Writer, rot: number | undefined): void {
  const at = TURNS.indexOf(rot as (typeof TURNS)[number]);
  if (at < 0) throw new Error(`not a turn: ${rot}`);
  w.bits(at, 3);
}

function readTurn(r: Reader): { rot?: number } {
  const at = r.bits(3);
  if (at >= TURNS.length) throw new Error('no such turn');
  return at ? { rot: TURNS[at] } : {};
}

// --- letters and digits ---

// 32 bytes at a time, each as a number written in 43 letters and digits.
function spell(bytes: Uint8Array): string {
  let out = '';
  for (let at = 0; at < bytes.length; at += 32) {
    const chunk = bytes.subarray(at, at + 32);
    let n = 0n;
    for (const b of chunk) n = n * 256n + BigInt(b);
    let s = '';
    for (let i = 0; i < LETTERS_FOR[chunk.length]; i++) {
      s = DIGITS[Number(n % 62n)] + s;
      n /= 62n;
    }
    out += s;
  }
  return out;
}

function unspell(text: string): Uint8Array {
  const last = LETTERS_FOR.indexOf(text.length % 43);
  if (last < 0) throw new Error('not a length a link can have');
  const whole = Math.floor(text.length / 43);
  const bytes = new Uint8Array(whole * 32 + last);
  for (let chunk = 0; chunk * 43 < text.length; chunk++) {
    const size = chunk < whole ? 32 : last;
    let n = 0n;
    for (const ch of text.slice(chunk * 43, chunk * 43 + 43)) {
      const d = DIGITS.indexOf(ch);
      if (d < 0) throw new Error('not a letter or digit');
      n = n * 62n + BigInt(d);
    }
    if (n >= 256n ** BigInt(size)) throw new Error('too big for its bytes');
    for (let i = size - 1; i >= 0; i--) {
      bytes[chunk * 32 + i] = Number(n % 256n);
      n /= 256n;
    }
  }
  return bytes;
}

// FNV-1a, its last 16 bits.
const check = (bytes: Uint8Array): number => {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h & 0xffff;
};

// --- the circuit ---

type Seen = Record<'refs' | 'values' | 'parts' | 'names' | 'pins', string[]>;
const fresh = (): Seen => ({ refs: [], values: [], parts: [], names: [], pins: [] });

export function pack(c: Circuit): string {
  const w = new Writer();
  const seen = fresh();
  writeText(w, c.title);

  w.count(c.supplies.length);
  for (const s of c.supplies) {
    writeWord(w, seen.names, s.net);
    w.number(s.volts);
  }

  // A ref that follows the one before (R2 after R1) takes a bit; so does a kind like the one before.
  w.count(c.parts.length - 1);
  let last: { prefix: string; n: number } | undefined;
  let lastKind: string | undefined;
  for (const p of c.parts) {
    const m = NUMBERED.exec(p.ref);
    const follows = m !== null && last !== undefined && m[1] === last.prefix && Number(m[2]) === last.n + 1;
    w.flag(follows);
    if (!follows) {
      w.flag(m !== null);
      if (m) {
        writeWord(w, seen.refs, m[1]);
        w.count(Number(m[2]));
      } else writeWord(w, seen.refs, p.ref);
    }
    last = m ? { prefix: m[1], n: Number(m[2]) } : undefined;
    w.flag(p.kind === lastKind);
    if (p.kind !== lastKind) writeName(w, KINDS, 5, p.kind);
    lastKind = p.kind;
    w.flag(p.value !== undefined);
    if (p.value !== undefined) writeWord(w, seen.values, p.value);
    w.flag(p.part !== undefined);
    if (p.part !== undefined) writeWord(w, seen.parts, p.part);
  }

  // A pin is its part's number, then its name; a pin on no part, the number after the last part and
  // the whole pin.
  const index = new Map(c.parts.map((p, i) => [p.ref, i]));
  const partOf = (pin: string): number => {
    let found = -1;
    for (let dot = pin.indexOf('.'); dot >= 0; dot = pin.indexOf('.', dot + 1)) found = index.get(pin.slice(0, dot)) ?? found;
    return found;
  };
  const nameOf = (pin: string, i: number) => pin.slice(c.parts[i].ref.length + 1);
  const pins = [...c.nets.flatMap((n) => n.pins), ...(c.terminals ?? []).map((t) => t.pin)];
  const setLegs = pins.every((pin) => {
    const i = partOf(pin);
    const legs = i >= 0 ? own(LEGS, c.parts[i].kind) : undefined;
    return !legs || legs.includes(nameOf(pin, i));
  });
  w.flag(setLegs);
  const writePin = (pin: string) => {
    const i = partOf(pin);
    w.bits(i >= 0 ? i : c.parts.length, widthFor(c.parts.length + 1));
    if (i < 0) return writeWord(w, seen.pins, pin);
    const legs = setLegs ? own(LEGS, c.parts[i].kind) : undefined;
    if (legs) w.bits(legs.indexOf(nameOf(pin, i)), 1);
    else writeWord(w, seen.pins, nameOf(pin, i));
  };

  w.count(c.nets.length);
  c.nets.forEach((net, i) => {
    // Nets without a name of their own are called N1, N2 ... in their order.
    w.flag(net.name === `N${i + 1}`);
    if (net.name !== `N${i + 1}`) writeWord(w, seen.names, net.name);
    w.count(net.pins.length);
    for (const pin of net.pins) writePin(pin);
  });

  w.flag(c.terminals !== undefined);
  if (c.terminals) {
    w.count(c.terminals.length);
    for (const t of c.terminals) {
      writeWord(w, seen.names, t.name);
      writePin(t.pin);
    }
  }

  w.flag(c.layout !== undefined);
  if (c.layout) writeLayout(w, c, c.layout, seen);

  const bytes = Uint8Array.from(w.bytes);
  const sum = check(bytes);
  return spell(Uint8Array.from([...bytes, sum >> 8, sum & 0xff]));
}

// Places on a grid are written as steps from the drawing's top left corner, in as many bits as the
// drawing is wide and high.
function writeLayout(w: Writer, c: Circuit, layout: NonNullable<Circuit['layout']>, seen: Seen): void {
  const at = c.parts.map((p) => own(layout.parts, p.ref));
  const places = at.flatMap((q) => (q ? [q.x, q.y] : []));
  const grid = places.length ? ([10, 5, 1] as const).find((g) => places.every((v) => Number.isSafeInteger(v / g) && Math.abs(v) < 2 ** 30)) ?? 0 : 0;
  w.bits(GRIDS.indexOf(grid), 2);
  let minX = 0;
  let minY = 0;
  let wideX = 0;
  let wideY = 0;
  if (grid) {
    const xs = at.flatMap((q) => (q ? [q.x / grid] : []));
    const ys = at.flatMap((q) => (q ? [q.y / grid] : []));
    [minX, minY] = [Math.min(...xs), Math.min(...ys)];
    w.signed(minX);
    w.signed(minY);
    w.count(Math.max(...xs) - minX);
    w.count(Math.max(...ys) - minY);
    wideX = widthFor(Math.max(...xs) - minX + 1);
    wideY = widthFor(Math.max(...ys) - minY + 1);
  }
  let lastRot: number | undefined;
  for (const q of at) {
    w.flag(q !== undefined);
    if (!q) continue;
    if (grid) {
      w.bits(q.x / grid - minX, wideX);
      w.bits(q.y / grid - minY, wideY);
    } else {
      w.number(q.x);
      w.number(q.y);
    }
    w.flag(q.rot === lastRot);
    if (q.rot !== lastRot) writeTurn(w, q.rot);
    lastRot = q.rot;
  }

  const each = <T>(of: Record<string, T> | undefined, write: (v: T, ref: string) => void) => {
    w.flag(of !== undefined);
    if (!of) return;
    for (const p of c.parts) {
      const v = own(of, p.ref);
      w.flag(v !== undefined);
      if (v !== undefined) write(v, p.ref);
    }
  };
  each(layout.symbols, (s) => writeName(w, SYMBOLS, 5, s));
  each(layout.units, (units, ref) => {
    const base = own(layout.parts, ref);
    w.count(units.length);
    for (const u of units) {
      w.number(u.unit);
      w.flag(u.gate !== undefined);
      if (u.gate !== undefined) writeName(w, GATES, 4, u.gate);
      // Most chips drawn as one piece have it where the chip is.
      const there = base !== undefined && u.x === base.x && u.y === base.y;
      w.flag(there);
      if (!there) {
        const onGrid = grid > 0 && Number.isSafeInteger(u.x / grid) && Number.isSafeInteger(u.y / grid) && Math.abs(u.x) < 2 ** 30 && Math.abs(u.y) < 2 ** 30;
        if (grid) w.flag(onGrid);
        if (onGrid) {
          w.signed(u.x / grid - (base ? base.x / grid : 0));
          w.signed(u.y / grid - (base ? base.y / grid : 0));
        } else {
          w.number(u.x);
          w.number(u.y);
        }
      }
      writeTurn(w, u.rot);
    }
  });
  each(layout.sides, (sides) => {
    for (const side of SIDES) {
      const names = sides[side];
      w.flag(names !== undefined);
      if (!names) continue;
      w.count(names.length);
      for (const n of names) writeWord(w, seen.pins, n);
    }
  });
  each(layout.power, (p) => {
    w.number(p.x);
    w.number(p.y);
  });
}

// The shape of a circuit, unchecked, or an error.
export function unpack(code: string): unknown {
  const all = unspell(code);
  if (all.length < 3) throw new Error('too short');
  const bytes = all.subarray(0, -2);
  if (check(bytes) !== (all[all.length - 2] << 8) + all[all.length - 1]) throw new Error('a letter changed');
  const r = new Reader(bytes);
  const seen = fresh();
  const title = readText(r);

  const supplies = Array.from({ length: r.count() }, () => ({ net: readWord(r, seen.names), volts: r.number() }));

  const parts: { ref: string; kind: string; value?: string; part?: string }[] = [];
  let last: { prefix: string; n: number } | undefined;
  let lastKind: string | undefined;
  for (let n = r.count() + 1; n > 0; n--) {
    let ref: string;
    if (r.flag()) {
      if (!last) throw new Error('nothing to follow');
      last = { prefix: last.prefix, n: last.n + 1 };
      ref = last.prefix + String(last.n);
    } else if (r.flag()) {
      last = { prefix: readWord(r, seen.refs), n: r.count(2 ** 30) };
      ref = last.prefix + String(last.n);
    } else {
      last = undefined;
      ref = readWord(r, seen.refs);
    }
    if (!r.flag()) lastKind = readName(r, KINDS, 5);
    if (lastKind === undefined) throw new Error('no kind');
    parts.push({
      ref,
      kind: lastKind,
      ...(r.flag() ? { value: readWord(r, seen.values) } : {}),
      ...(r.flag() ? { part: readWord(r, seen.parts) } : {}),
    });
  }

  const setLegs = r.flag();
  const readPin = (): string => {
    const i = r.bits(widthFor(parts.length + 1));
    if (i === parts.length) return readWord(r, seen.pins);
    if (i > parts.length) throw new Error('no such part');
    const legs = setLegs ? own(LEGS, parts[i].kind) : undefined;
    return `${parts[i].ref}.${legs ? legs[r.bits(1)] : readWord(r, seen.pins)}`;
  };

  const nets = Array.from({ length: r.count() }, (_, i) => ({
    name: r.flag() ? `N${i + 1}` : readWord(r, seen.names),
    pins: Array.from({ length: r.count() }, readPin),
  }));

  const terminals = r.flag() ? Array.from({ length: r.count() }, () => ({ name: readWord(r, seen.names), pin: readPin() })) : undefined;
  const layout = r.flag() ? readLayout(r, parts, seen) : undefined;
  r.end();
  return {
    format: CIRCUIT_FORMAT,
    title,
    supplies,
    parts,
    nets,
    ...(terminals ? { terminals } : {}),
    ...(layout ? { layout } : {}),
  };
}

type Place = { x: number; y: number; rot?: number };

function readLayout(r: Reader, parts: { ref: string }[], seen: Seen) {
  const grid = GRIDS[r.bits(2)];
  let minX = 0;
  let minY = 0;
  let wideX = 0;
  let wideY = 0;
  let spanX = 0;
  let spanY = 0;
  if (grid) {
    minX = r.signed();
    minY = r.signed();
    spanX = r.count(2 ** 31);
    spanY = r.count(2 ** 31);
    wideX = widthFor(spanX + 1);
    wideY = widthFor(spanY + 1);
  }
  const step = (min: number, wide: number, span: number) => {
    const off = r.bits(wide);
    if (off > span) throw new Error('off the drawing');
    return (min + off) * grid;
  };
  const at: (Place | undefined)[] = [];
  let lastRot: { rot?: number } = {};
  for (let i = 0; i < parts.length; i++) {
    if (!r.flag()) {
      at.push(undefined);
      continue;
    }
    const x = grid ? step(minX, wideX, spanX) : r.number();
    const y = grid ? step(minY, wideY, spanY) : r.number();
    if (!r.flag()) lastRot = readTurn(r);
    at.push({ x, y, ...lastRot });
  }

  const each = <T>(read: (i: number) => T): Record<string, T> | undefined => {
    if (!r.flag()) return undefined;
    return Object.fromEntries(parts.flatMap((p, i) => (r.flag() ? [[p.ref, read(i)] as const] : [])));
  };
  const symbols = each(() => readName(r, SYMBOLS, 5));
  const units = each((i) => {
    const base = at[i];
    return Array.from({ length: r.count(64) }, () => {
      const unit = r.number();
      const gate = r.flag() ? { gate: readName(r, GATES, 4) } : {};
      let x: number;
      let y: number;
      if (r.flag()) {
        if (!base) throw new Error('no place to be at');
        [x, y] = [base.x, base.y];
      } else if (grid && r.flag()) {
        x = (r.signed() + (base ? base.x / grid : 0)) * grid;
        y = (r.signed() + (base ? base.y / grid : 0)) * grid;
      } else {
        [x, y] = [r.number(), r.number()];
      }
      return { unit, ...gate, x, y, ...readTurn(r) };
    });
  });
  const sides = each(() =>
    Object.fromEntries(SIDES.flatMap((side) => (r.flag() ? [[side, Array.from({ length: r.count(64) }, () => readWord(r, seen.pins))] as const] : []))),
  );
  const power = each(() => ({ x: r.number(), y: r.number() }));
  return {
    parts: Object.fromEntries(parts.flatMap((p, i) => (at[i] ? [[p.ref, at[i]] as const] : []))),
    ...(sides ? { sides } : {}),
    ...(symbols ? { symbols } : {}),
    ...(power ? { power } : {}),
    ...(units ? { units } : {}),
  };
}
