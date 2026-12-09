import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { ShareError, fromShareCode, toShareCode } from '../src/share.ts';
import { placeCircuit } from '../src/place.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const FIXTURES = ['first-light', 'ne555-blinker', 'two-led-flasher', 'arduino-blink'];
const pressed = (x: unknown): string => `1${deflateRawSync(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')}`;
const refused = (code: string) => assert.rejects(fromShareCode(code, catalog), ShareError);

for (const name of FIXTURES) {
  test(`${name}: comes out of a link as it went in, and is laid out the same`, async () => {
    const { doubts: _, ...circuit } = loadFixture(name);
    const back = await fromShareCode(await toShareCode(circuit), catalog);
    assert.deepEqual(back, circuit);
    assert.deepEqual(placeCircuit(back, catalog), placeCircuit(circuit, catalog));
  });
}

test('a link is short, and only has characters that any chat leaves alone', async () => {
  for (const name of FIXTURES) {
    const code = await toShareCode(loadFixture(name));
    assert.ok(code.length < 1000, `${name}: ${code.length}`);
    assert.match(code, /^1[A-Za-z0-9_-]+$/);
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

test('a browser that cannot press writes the link out in full', async () => {
  const keep = globalThis.CompressionStream;
  try {
    (globalThis as { CompressionStream?: unknown }).CompressionStream = undefined;
    const code = await toShareCode(loadFixture('two-led-flasher'));
    assert.equal(code[0], '0');
    assert.deepEqual(await fromShareCode(code, catalog), loadFixture('two-led-flasher'));
  } finally {
    globalThis.CompressionStream = keep;
  }
});

test('a chip that is not in the catalog still opens, for Check to say so', async () => {
  const circuit: Circuit = { ...loadFixture('ne555-blinker') };
  circuit.parts = circuit.parts.map((p) => (p.kind === 'ic' ? { ...p, part: 'XYZ123' } : p));
  assert.ok(await fromShareCode(await toShareCode(circuit), catalog));
});

test('a cut, changed or empty link is refused', async () => {
  const code = await toShareCode(loadFixture('ne555-blinker'));
  for (const bad of ['', '1', '0', '9abc', code.slice(0, -20), code.slice(0, 40), `${code.slice(0, 60)}AAAA${code.slice(64)}`, '1%%%', `0${code.slice(1)}`]) await refused(bad);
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
