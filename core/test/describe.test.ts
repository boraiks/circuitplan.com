import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { pinInFull, pinsInWords } from '../src/describe.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const words = (c: Circuit, ...pins: string[]) => pinsInWords(c, catalog, pins).map((p) => `${p.name}: ${p.to.join(', ')}`);

test('a pin is described by what it is joined to', () => {
  const c = loadFixture('ne555-blinker');
  assert.deepEqual(words(c, 'U1.TRIG'), ['TRIG: C1 plus leg, R2, U1 THRES']);
  assert.deepEqual(words(c, 'D1.A', 'D1.K'), ['anode: R3', 'cathode: ground']);
  // Both legs of a resistor are the same, so they have no name.
  assert.equal(pinsInWords(c, catalog, ['R3.1'])[0].name, '');
  assert.equal(pinsInWords(c, catalog, ['U1.TRIG'])[0].number, 2);
});

test('a supply is named by its voltage, and a name on the wire comes first', () => {
  const c: Circuit = { ...loadFixture('ne555-blinker'), terminals: [{ name: 'VOUT', pin: 'U1.OUT' }] };
  assert.deepEqual(words(c, 'U1.GND'), ['GND: ground']);
  assert.match(words(c, 'U1.VCC')[0], /^VCC: \+\d+ V$/);
  assert.deepEqual(words(c, 'U1.OUT'), ['OUT: VOUT, R3']);
});

test('a free leg is joined to nothing', () => {
  const c = loadFixture('ne555-blinker');
  assert.deepEqual(pinsInWords({ ...c, nets: [] }, catalog, ['R1.1'])[0].to, []);
});

test('legs have the names people use', () => {
  const part = (id: string) => ({ ref: 'X1', kind: 'ic' as const, part: id });
  const of = (id: string, pin: string) => pinInFull({ ...loadFixture('ne555-blinker'), parts: [part(id)] }, catalog, `X1.${pin}`);
  const family = (f: string) => catalog.entries().find((e) => e.family === f)!.id;
  assert.equal(of(family('transistor'), 'B'), 'X1 base');
  assert.equal(of(family('potentiometer'), 'W'), 'X1 wiper');
  assert.equal(of(family('buzzer'), '+'), 'X1 plus leg');
  assert.equal(pinInFull(loadFixture('ne555-blinker'), catalog, 'R2.1'), 'R2 leg 1');
});

test('a wire named as the pin it leaves is not said twice', () => {
  const c = loadFixture('arduino-blink');
  const d13 = c.nets.find((n) => n.pins.includes('U1.D13'))!;
  const named: Circuit = { ...c, terminals: [...(c.terminals ?? []), { name: 'D13', pin: 'U1.D13' }] };
  const [w] = pinsInWords(named, catalog, ['U1.D13']);
  assert.equal(w.name, 'D13');
  assert.ok(!w.to.includes('D13'), w.to.join());
  assert.ok(w.to.length > 0 && d13.pins.length > 1);
});
