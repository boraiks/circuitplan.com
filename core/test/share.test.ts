import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { GATES } from '../src/catalog.ts';
import { CIRCUIT_FORMAT, GENERIC_PINS, PART_KINDS } from '../src/circuit.ts';
import type { Circuit } from '../src/circuit.ts';
import { DEVICE_SYMBOLS } from '../src/devices.ts';
import { NUMBERED_NAMES, pack, unpack } from '../src/pack.ts';
import { ShareError, fromShareCode, toShareCode } from '../src/share.ts';
import { placeCircuit } from '../src/place.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const FIXTURES = ['first-light', 'ne555-blinker', 'two-led-flasher', 'arduino-blink'];
// Links as the site made them before packing: pressed JSON, and JSON written out.
const pressed = (x: unknown): string => `1${deflateRawSync(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')}`;
const written = (x: unknown): string => `0${Buffer.from(JSON.stringify(x)).toString('base64url')}`;
const refused = (code: string) => assert.rejects(fromShareCode(code, catalog), ShareError);

for (const name of FIXTURES) {
  test(`${name}: comes out of a link as it went in, and is laid out the same`, async () => {
    const { doubts: _, ...circuit } = loadFixture(name);
    const back = await fromShareCode(await toShareCode(circuit), catalog);
    assert.deepEqual(back, circuit);
    assert.deepEqual(placeCircuit(back, catalog), placeCircuit(circuit, catalog));
  });
}

test('a link is short, and has only letters and digits, which no chat takes for anything else', async () => {
  for (const name of FIXTURES) {
    const code = await toShareCode(loadFixture(name));
    assert.match(code, /^2[A-Za-z0-9]+$/);
    // Under half as long as the JSON link the site made before.
    const before = pressed(await fromShareCode(code, catalog));
    assert.ok(code.length * 2 < before.length, `${name}: ${code.length} against ${before.length}`);
  }
});

test('links the site made before still open', async () => {
  for (const name of FIXTURES) {
    const { doubts: _, ...circuit } = loadFixture(name);
    assert.deepEqual(await fromShareCode(pressed(circuit), catalog), circuit);
    assert.deepEqual(await fromShareCode(written(circuit), catalog), circuit);
  }
});

// Chats, markdown and social sites leave a - or _ at the end of a link out of it. A circuit whose
// code, made as the site made it before (pressed()), ends in _: titles are tried until one does.
const endingInUnderscore = (): Circuit => {
  const base = loadFixture('first-light');
  const titled = (i: number): Circuit => ({ ...base, title: `Circuit ${i}`.padEnd(8 + (i % 120), '.') });
  let i = 0;
  while (!pressed(titled(i)).endsWith('_') && i < 20_000) i++;
  return titled(i);
};

test('a link ends in a letter or a digit, also where it used to end in _', async () => {
  const circuit = endingInUnderscore();
  assert.ok(pressed(circuit).endsWith('_'));
  const code = await toShareCode(circuit);
  assert.match(code, /[A-Za-z0-9]$/);
  assert.deepEqual(await fromShareCode(code, catalog), circuit);
});

test('a link made before that, which lost its last _ on the way, still opens', async () => {
  const circuit = endingInUnderscore();
  assert.deepEqual(await fromShareCode(pressed(circuit).slice(0, -1), catalog), circuit);
});

test('letters outside English survive', async () => {
  const circuit: Circuit = { ...loadFixture('first-light'), title: 'Işık ve gölge ±Ω' };
  assert.equal((await fromShareCode(await toShareCode(circuit), catalog)).title, 'Işık ve gölge ±Ω');
});

test('everything a drawing can have survives', async () => {
  const base = loadFixture('first-light');
  const circuit: Circuit = {
    ...base,
    terminals: [{ name: 'OUT', pin: 'D1.A' }],
    layout: {
      parts: base.layout!.parts,
      sides: { R1: { left: ['1'], right: ['2'] } },
      symbols: { D1: 'npn' },
      units: { R1: [{ unit: 1, gate: 'opamp', x: 1, y: 2, rot: 90 }] },
    },
  };
  assert.deepEqual(await fromShareCode(await toShareCode(circuit), catalog), circuit);
});

test('doubts and anything unknown stay behind', async () => {
  const circuit = { ...loadFixture('first-light'), doubts: [{ pins: ['R1.1', 'D1.A'], note: 'x' }], extra: 'x' } as unknown as Circuit;
  assert.deepEqual(await fromShareCode(await toShareCode(circuit), catalog), loadFixture('first-light'));
});

test('a browser that cannot press still packs the link', async () => {
  const keep = globalThis.CompressionStream;
  try {
    (globalThis as { CompressionStream?: unknown }).CompressionStream = undefined;
    const code = await toShareCode(loadFixture('two-led-flasher'));
    assert.equal(code[0], '2');
    assert.deepEqual(await fromShareCode(code, catalog), loadFixture('two-led-flasher'));
  } finally {
    globalThis.CompressionStream = keep;
  }
});

test('links have a number for every part kind, symbol and gate, and a bit for set legs', () => {
  for (const kind of PART_KINDS) assert.ok(NUMBERED_NAMES.kinds.includes(kind), kind);
  for (const symbol of DEVICE_SYMBOLS) assert.ok(NUMBERED_NAMES.symbols.includes(symbol), symbol);
  for (const gate of GATES) assert.ok(NUMBERED_NAMES.gates.includes(gate), gate);
  for (const [kind, legs] of Object.entries(GENERIC_PINS)) assert.deepEqual(NUMBERED_NAMES.legs[kind], legs, kind);
  // Links already sent hold these numbers: never reordered.
  assert.deepEqual(NUMBERED_NAMES.kinds.slice(0, 16), ['resistor', 'capacitor', 'capacitor-polarized', 'inductor', 'led', 'diode', 'zener', 'photoresistor', 'thermistor', 'diac', 'photodiode', 'phototransistor', 'microphone', 'battery', 'lamp', 'ic']);
  assert.deepEqual(NUMBERED_NAMES.symbols.slice(0, 17), ['npn', 'pnp', 'nmos', 'pmos', 'njf', 'pjf', 'potentiometer', 'button', 'switch', 'display', 'buzzer', 'scr', 'relay', 'speaker', 'triac', 'put', 'ujt']);
  assert.deepEqual(NUMBERED_NAMES.gates.slice(0, 9), ['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'buffer', 'opamp']);
  // Room left in 5, 5 and 4 bits, the last number of each kept for a name written out.
  assert.ok(NUMBERED_NAMES.kinds.length < 31 && NUMBERED_NAMES.symbols.length < 31 && NUMBERED_NAMES.gates.length < 15);
});

test('odd refs, text, numbers and places come back from a packed link as they went in', () => {
  const odd = {
    format: CIRCUIT_FORMAT,
    title: 'Ünlü “devre” 🎛 ç ş Ω\uFEFF 100%',
    supplies: [
      { net: '+3V3', volts: 3.3 },
      { net: '-12V', volts: -12 },
      { net: 'TINY', volts: 1e-7 },
      { net: 'GND', volts: 0 },
    ],
    parts: [
      { ref: 'R01', kind: 'resistor', value: '4.7k' },
      { ref: 'R2', kind: 'resistor', value: '4.7k' },
      { ref: 'U1A', kind: 'ic', part: 'LM358' },
      { ref: 'constructor', kind: 'led' },
      { ref: '__proto__', kind: 'capacitor-polarized', value: '10µ' },
      { ref: 'X.1', kind: 'ic', part: 'SN74HC00N' },
      { ref: '7', kind: 'not a kind' },
      { ref: 'L1', kind: 'inductor', value: '回路図' },
      { ref: 'L2', kind: 'inductor', value: 'half \uD800' },
    ],
    nets: [
      { name: 'N1', pins: ['R01.1', 'U1A.OUT', 'X.1.14'] },
      { name: 'A_DIS', pins: ['R01.2', 'constructor.A', '__proto__.+'] },
      { name: 'N7', pins: ['R2.3', 'NOBODY.1', '7.x'] },
      { name: 'empty', pins: [] },
    ],
    terminals: [{ name: 'OUT', pin: 'U1A.OUT' }],
    layout: {
      parts: { R01: { x: 12.5, y: -40 }, R2: { x: 0, y: 0, rot: 0 }, U1A: { x: 1e5, y: 3.14159, rot: 270 }, ['__proto__']: { x: 1, y: 2 } },
      symbols: { constructor: 'not a symbol', R2: 'switch' },
      units: { U1A: [{ unit: 1, gate: 'opamp', x: 1e5, y: 3.14159 }, { unit: 2, x: -7.25, y: 8, rot: 180 }], 'X.1': [{ unit: 0.5, gate: 'not a gate', x: 0, y: 0 }] },
      sides: { U1A: { left: ['IN+', 'IN-'], bottom: [] } },
      power: { U1A: { x: 1, y: -1.5 } },
    },
  };
  assert.deepEqual(unpack(pack(odd as unknown as Circuit)), odd);
  // On a grid, with legs that have set names.
  const gridded = loadFixture('ne555-blinker');
  const layout = {
    ...gridded.layout!,
    units: { U1: [{ unit: 1, x: gridded.layout!.parts.U1.x, y: gridded.layout!.parts.U1.y }, { unit: 2, gate: 'nand' as const, x: 30, y: -50, rot: 90 as const }, { unit: 3, x: 33, y: 7 }] },
    power: { U1: { x: 10, y: 20 } },
  };
  const { doubts: _, ...c } = { ...gridded, layout };
  assert.deepEqual(unpack(pack(c)), c);
});

test('a chip that is not in the catalog still opens, for Check to say so', async () => {
  const circuit: Circuit = { ...loadFixture('ne555-blinker') };
  circuit.parts = circuit.parts.map((p) => (p.kind === 'ic' ? { ...p, part: 'XYZ123' } : p));
  assert.ok(await fromShareCode(await toShareCode(circuit), catalog));
});

test('a cut, changed or empty link is refused', async () => {
  const old = pressed(loadFixture('ne555-blinker'));
  for (const bad of ['', '1', '0', '9abc', old.slice(0, -20), old.slice(0, 40), `${old.slice(0, 60)}AAAA${old.slice(64)}`, '1%%%', `0${old.slice(1)}`]) await refused(bad);
  const code = await toShareCode(loadFixture('ne555-blinker'));
  for (const bad of ['2', '2A', '2AAA', code.slice(0, -1), code.slice(0, -20), code.slice(0, 40), `${code}A`, `${code.slice(0, 60)}AAAA${code.slice(64)}`, `2${old.slice(1)}`, `1${code.slice(1)}`, `0${code.slice(1)}`, `3${code.slice(1)}`]) await refused(bad);
});

test('a packed link with any one letter changed is refused', async () => {
  const code = await toShareCode(loadFixture('ne555-blinker'));
  for (let i = 1; i < code.length; i++) await refused(code.slice(0, i) + DIGITS[(DIGITS.indexOf(code[i]) + 1) % 62] + code.slice(i + 1));
});

// A packed link's letters, read and written as pack.ts says, to make links it never would.
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const lettersFor = (k: number) => {
  let n = 0;
  while (62n ** BigInt(n) < 256n ** BigInt(k)) n++;
  return n;
};
const spell = (bytes: number[]): string => {
  let out = '';
  for (let at = 0; at < bytes.length; at += 32) {
    let n = bytes.slice(at, at + 32).reduce((v, b) => v * 256n + BigInt(b), 0n);
    let s = '';
    for (let i = lettersFor(Math.min(32, bytes.length - at)); i > 0; i--, n /= 62n) s = DIGITS[Number(n % 62n)] + s;
    out += s;
  }
  return out;
};
const unspell = (text: string): number[] =>
  (text.match(/.{1,43}/g) ?? []).flatMap((chunk) => {
    let n = [...chunk].reduce((v, ch) => v * 62n + BigInt(DIGITS.indexOf(ch)), 0n);
    const size = [...Array(33).keys()].find((k) => lettersFor(k) === chunk.length)!;
    return Array.from({ length: size }, () => {
      const b = Number(n % 256n);
      n /= 256n;
      return b;
    }).reverse();
  });
const sealed = (bytes: number[]): string => {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return `2${spell([...bytes, (h >> 8) & 0xff, h & 0xff])}`;
};

test('packed links with anything inside are refused or open, and never take long', async () => {
  const code = await toShareCode(loadFixture('ne555-blinker'));
  const good = unspell(code.slice(1)).slice(0, -2);
  assert.equal(sealed(good), code);
  let seed = 7;
  const random = (n: number) => Math.floor((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31 * n);
  const started = Date.now();
  for (let i = 0; i < 3000; i++) {
    const bytes =
      i % 3 === 0
        ? Array.from({ length: random(300) }, () => random(256))
        : i % 3 === 1
          ? good.map((b) => (random(50) ? b : random(256)))
          : good.slice(0, random(good.length));
    await fromShareCode(sealed(bytes), catalog).catch((e: unknown) => assert.ok(e instanceof ShareError, String(e)));
  }
  assert.ok(Date.now() - started < 15_000, `${Date.now() - started} ms`);
});

test('nonsense inside a well formed link is refused', async () => {
  const good = loadFixture('first-light');
  const bad: unknown[] = [
    null,
    [],
    'text',
    {},
    { ...good, format: 'other' },
    { ...good, title: '' },
    { ...good, title: 'x'.repeat(500) },
    { ...good, parts: [] },
    { ...good, parts: Array(500).fill(good.parts[0]) },
    { ...good, parts: [{ ref: 'R1', kind: 'bomb' }] },
    { ...good, parts: [{ ref: {}, kind: 'led' }] },
    { ...good, parts: [...good.parts, good.parts[0]] },
    { ...good, nets: [{ name: 'A', pins: ['Q9.1', 'R1.1'] }] },
    { ...good, nets: 'R1.1' },
    { ...good, supplies: [{ net: 'VCC', volts: '5' }] },
    { ...good, supplies: [{ net: 'VCC', volts: 1e9 }] },
    { ...good, layout: { parts: { R1: { x: 'a', y: 0 } } } },
    { ...good, layout: { parts: { R1: { x: 0, y: 0, rot: 45 } } } },
    { ...good, layout: { parts: {}, symbols: { R1: 'script' } } },
  ];
  for (const x of bad) await refused(pressed(x));
});

// Resistors and LEDs from one supply to ground, two parts at a time.
const rowOf = (pairs: number): Circuit => ({
  format: CIRCUIT_FORMAT,
  title: 'A row of LEDs',
  supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  parts: Array.from({ length: pairs }, (_, i) => [{ ref: `R${i + 1}`, kind: 'resistor' as const, value: '330' }, { ref: `D${i + 1}`, kind: 'led' as const, value: 'red' }]).flat(),
  nets: [
    { name: 'VCC', pins: Array.from({ length: pairs }, (_, i) => `R${i + 1}.1`) },
    ...Array.from({ length: pairs }, (_, i) => ({ name: `N${i + 2}`, pins: [`R${i + 1}.2`, `D${i + 1}.A`] })),
    { name: 'GND', pins: Array.from({ length: pairs }, (_, i) => `D${i + 1}.K`) },
  ],
});

test('a link opens with whatever a schematic can say: long names and values, high voltages, many parts', async () => {
  const base = rowOf(1);
  const [r, d] = base.parts;
  const long: Circuit[] = [
    { ...base, parts: [{ ...r, value: '330 ohm quarter watt carbon film, orange orange brown' }, d] },
    { ...base, parts: [{ ...r, value: '' }, d] },
    { ...base, parts: [r, d, { ref: 'U1', kind: 'ic', part: 'XR2206 MONOLITHIC FUNCTION GENERATOR WAVEFORM CHIP' }] },
    { ...base, supplies: [{ net: 'VCC', volts: 1500 }, base.supplies[1]] },
    { ...base, terminals: [{ name: 'OUTPUT TO THE OSCILLOSCOPE, CHANNEL ONE, PROBE TIP', pin: 'R1.2' }] },
    { ...base, terminals: Array.from({ length: 120 }, (_, i) => ({ name: `T${i}`, pin: 'R1.2' })) },
    rowOf(120),
    rowOf(500),
  ];
  for (const c of long) {
    assert.deepEqual(await fromShareCode(pressed(c), catalog), c);
    assert.deepEqual(await fromShareCode(await toShareCode(c), catalog), c);
  }
  // Nonsense stays out.
  await refused(pressed({ ...base, parts: [{ ...r, value: 'x'.repeat(1001) }, d] }));
  await refused(pressed({ ...base, supplies: [{ net: 'VCC', volts: 2e6 }, base.supplies[1]] }));
  await refused(pressed(rowOf(501)));
});

test('a drawing cannot reach into other objects', async () => {
  const text = JSON.stringify(loadFixture('first-light')).replace('"layout":{"parts":{', '"layout":{"parts":{"__proto__":{"x":1,"y":1},"constructor":{"x":1,"y":1},');
  const back = await fromShareCode(pressed(text), catalog);
  assert.deepEqual(Object.keys(back.layout!.parts), ['R1', 'D1']);
  assert.equal(({} as { x?: unknown }).x, undefined);
});

test('a small link that unpacks to something huge is refused', async () => {
  const code = pressed(' '.repeat(10_000_000));
  assert.ok(code.length < 20_000);
  await refused(code);
});

test('where things were in the photo stays behind, where the student moved a box goes along', async () => {
  const c = loadFixture('ne555-blinker');
  const layout = { ...c.layout!, seen: { R1: [{ x: 1, y: 2 }] }, power: { U1: { x: 10, y: 20 } } };
  const back = await fromShareCode(await toShareCode({ ...c, layout }), catalog);
  assert.equal(back.layout!.seen, undefined);
  assert.deepEqual(back.layout!.power, { U1: { x: 10, y: 20 } });
});
