// A circuit as a piece of text that fits in a link, so it can be sent without a server: the
// circuit itself is in the address. Packed into letters and digits ("2" in front, pack.ts). Links
// made before that hold the circuit as JSON, pressed ("1") or written out ("0"), and still open.
//
// A link can come from anyone. What is read from one is built up again field by field, within
// limits, and goes through the Check screen like any other circuit. The limits only keep nonsense
// out: they are far past what a schematic has, and may be raised but never lowered, as a link once
// sent must open for good.

import { GATES } from './catalog.ts';
import type { Gate } from './catalog.ts';
import { CIRCUIT_FORMAT, PART_KINDS } from './circuit.ts';
import type { Circuit, Power, SchematicLayout } from './circuit.ts';
import { DEVICE_SYMBOLS } from './devices.ts';
import { pack, unpack } from './pack.ts';
import { validateCircuit } from './validate.ts';
import type { IssueCode, PinCatalog } from './validate.ts';

const SIDES = ['left', 'right', 'top', 'bottom'] as const;
const TURNS = [0, 90, 180, 270] as const;

// Far more than a breadboard holds: a large schematic file can be shared from the Check screen.
const MOST_PARTS = 1000;
const MOST_SUPPLIES = 100;
const MOST_NETS = 5000;
const MOST_PINS = 5000;
const MOST_NAMES = 1000;
const MOST_VOLTS = 1e6;
// In letters: a title, and any other text of a circuit (a ref, a value, a part number, a name).
const MOST_TITLE = 200;
const MOST_LETTERS = 1000;
// And a whole link, and what it unpacks to.
const MOST_CODE = 20_000;
const MOST_TEXT = 200_000;

// What makes a circuit nonsense, as opposed to one the student can still put right on Check.
const BROKEN = new Set<IssueCode>(['BAD_FORMAT', 'DUPLICATE_REF', 'DUPLICATE_NET', 'BAD_PIN_REF', 'UNKNOWN_REF', 'PIN_IN_TWO_NETS', 'UNKNOWN_SUPPLY_NET']);

export class ShareError extends Error {}
// A link that holds no circuit, as opposed to one that this browser or this version can't open.
class Broken extends ShareError {}
const broken = (): never => {
  throw new Broken('This link is broken. Ask for it again.');
};

// --- text to link and back ---

const toBase64Url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};

const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

async function through(bytes: Uint8Array<ArrayBuffer>, pass: CompressionStream | DecompressionStream, most: number): Promise<Uint8Array> {
  const reader = new Blob([bytes]).stream().pipeThrough(pass).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // A few hundred bytes can unpack to gigabytes.
    if (size > most) {
      await reader.cancel();
      return broken();
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return all;
}

// --- reading it carefully ---

type Obj = Record<string, unknown>;
const object = (x: unknown): Obj => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Obj) : broken());
const list = (x: unknown, most: number): unknown[] => (Array.isArray(x) && x.length <= most ? x : broken());
const titleOf = (x: unknown): string => (typeof x === 'string' && x.length > 0 && x.length <= MOST_TITLE && !/\p{Cc}/u.test(x) ? x : broken());
// Whatever it says, as it is: it is only ever shown as text.
const word = (x: unknown, most = MOST_LETTERS): string => (typeof x === 'string' && x.length <= most ? x : broken());
// A ref, a point and the pin's name.
const pinOf = (x: unknown): string => word(x, 2 * MOST_LETTERS + 1);
const number = (x: unknown, most: number): number => (typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= most ? x : broken());
const oneOf = <T>(x: unknown, from: readonly T[]): T => (from.includes(x as T) ? (x as T) : broken());

const place = (x: unknown) => {
  const p = object(x);
  return { x: number(p.x, 100_000), y: number(p.y, 100_000), ...(p.rot === undefined ? {} : { rot: oneOf(p.rot, TURNS) }) };
};

function layoutOf(x: unknown, refs: Set<string>): SchematicLayout {
  const l = object(x);
  // Only for parts that are there. fromEntries makes plain fields of any name, "__proto__" too.
  const byRef = <T>(y: unknown, read: (v: unknown) => T): Record<string, T> =>
    Object.fromEntries(Object.entries(object(y)).flatMap(([ref, v]) => (refs.has(ref) ? [[ref, read(v)] as const] : [])));
  return {
    parts: byRef(l.parts, place),
    ...(l.sides === undefined
      ? {}
      : { sides: byRef(l.sides, (v) => Object.fromEntries(SIDES.flatMap((s) => (object(v)[s] === undefined ? [] : [[s, list(object(v)[s], 60).map((p) => word(p))] as const])))) }),
    ...(l.symbols === undefined ? {} : { symbols: byRef(l.symbols, (v) => oneOf(v, DEVICE_SYMBOLS)) }),
    ...(l.power === undefined ? {} : { power: byRef(l.power, (v) => ({ x: number(object(v).x, 100_000), y: number(object(v).y, 100_000) })) }),
    ...(l.units === undefined
      ? {}
      : { units: byRef(l.units, (v) => list(v, 20).map((u) => ({ unit: number(object(u).unit, 20), ...(object(u).gate === undefined ? {} : { gate: oneOf<Gate>(object(u).gate, GATES) }), ...place(u) }))) }),
  };
}

function circuitOf(x: unknown): Circuit {
  const c = object(x);
  if (c.format !== CIRCUIT_FORMAT) return broken();
  const parts = list(c.parts, MOST_PARTS).map((y) => {
    const p = object(y);
    return {
      ref: word(p.ref),
      kind: oneOf(p.kind, PART_KINDS),
      ...(p.value === undefined ? {} : { value: word(p.value) }),
      ...(p.part === undefined ? {} : { part: word(p.part) }),
    };
  });
  if (!parts.length) return broken();
  const refs = new Set(parts.map((p) => p.ref));
  return {
    format: CIRCUIT_FORMAT,
    title: titleOf(c.title),
    supplies: list(c.supplies, MOST_SUPPLIES).map((s) => ({ net: word(object(s).net), volts: number(object(s).volts, MOST_VOLTS) })),
    parts,
    nets: list(c.nets, MOST_NETS).map((n) => ({ name: word(object(n).name), pins: list(object(n).pins, MOST_PINS).map(pinOf) })),
    ...(c.terminals === undefined ? {} : { terminals: list(c.terminals, MOST_NAMES).map((t) => ({ name: word(object(t).name), pin: pinOf(object(t).pin) })) }),
    ...(c.layout === undefined ? {} : { layout: layoutOf(c.layout, refs) }),
    // Not in a packed link: a circuit with it is written as JSON.
    ...(c.runsOn === undefined ? {} : { runsOn: { is: oneOf<Power['is']>(object(c.runsOn).is, ['mains', 'high']), words: word(object(c.runsOn).words) } }),
  };
}

// --- the two ways ---

// Doubts stay behind: a circuit is shared once they are settled. So does where things were in the
// photo, which isn't sent.
//
// A packed link is read back before it is given out, and must hold the circuit as a link written
// as JSON would: if it doesn't, the link is written as JSON.
export async function toShareCode(circuit: Circuit): Promise<string> {
  const { doubts: _, ...settled } = circuit;
  if (settled.layout) settled.layout = { ...settled.layout, seen: undefined };
  const text = JSON.stringify(settled);
  try {
    const plain = circuitOf(JSON.parse(text));
    const code = `2${pack(plain)}`;
    if (same(circuitOf(unpack(code.slice(1))), plain)) return code;
  } catch {
    // Written as JSON below.
  }
  // Ending in a letter or a digit: chats, markdown and social sites leave a - or _ at the end of a
  // link they find in a text out of the link. Spaces after the circuit, which change nothing in it,
  // move the end.
  let code = '';
  for (let spaces = 0; spaces < 16; spaces++) {
    code = await press(text + ' '.repeat(spaces));
    if (/[A-Za-z0-9]$/.test(code)) break;
  }
  return code;
}

async function press(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') return `0${toBase64Url(bytes)}`;
  return `1${toBase64Url(await through(bytes, new CompressionStream('deflate-raw'), Infinity))}`;
}

// The same fields with the same values, in any order.
const same = (a: unknown, b: unknown): boolean => JSON.stringify(inOrder(a)) === JSON.stringify(inOrder(b));
const inOrder = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(inOrder)
    : typeof x === 'object' && x !== null
      ? Object.entries(x)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, v]) => [k, inOrder(v)])
      : x;

export async function fromShareCode(code: string, catalog: PinCatalog): Promise<Circuit> {
  try {
    return await open(code, catalog);
  } catch (e) {
    if (!(e instanceof Broken) || (code[0] !== '0' && code[0] !== '1')) throw e;
    // A JSON link may have lost its last - or _ on the way. Put it back.
    for (const end of ['_', '-', '__', '_-', '-_', '--']) {
      try {
        return await open(code + end, catalog);
      } catch {
        // Not this one.
      }
    }
    throw e;
  }
}

async function open(code: string, catalog: PinCatalog): Promise<Circuit> {
  if (code.length > MOST_CODE) return broken();
  const way = code[0];
  if (/[3-9]/.test(way ?? '')) throw new ShareError('This link was made with a newer version of the site. Reload the page, then open the link again.');
  if (way !== '0' && way !== '1' && way !== '2') return broken();
  if (way === '1' && typeof DecompressionStream === 'undefined') throw new ShareError('This browser is too old to open the link. Try another one.');
  try {
    const circuit = circuitOf(way === '2' ? unpack(code.slice(1)) : JSON.parse(await jsonOf(way, code.slice(1))));
    if (validateCircuit(circuit, catalog).some((i) => BROKEN.has(i.code))) return broken();
    return circuit;
  } catch (e) {
    if (e instanceof ShareError) throw e;
    return broken();
  }
}

async function jsonOf(way: string, code: string): Promise<string> {
  const bytes = fromBase64Url(code);
  const text = way === '0' ? bytes : await through(bytes, new DecompressionStream('deflate-raw'), MOST_TEXT);
  return new TextDecoder('utf-8', { fatal: true }).decode(text);
}
