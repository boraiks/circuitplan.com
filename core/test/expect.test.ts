import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Circuit } from '../src/circuit.ts';
import { expected } from '../src/expect.ts';
import { loadFixture } from './helpers.ts';

const change = (c: Circuit, ref: string, value: string): Circuit => ({ ...c, parts: c.parts.map((p) => (p.ref === ref ? { ...p, value } : p)) });

test('the 555 blinker: times from the datasheet formulas', () => {
  const { leds, sentences } = expected(loadFixture('ne555-blinker'));
  const d1 = leds.D1;
  assert.ok(d1.kind === 'blink');
  // 0.693 x (1k + 47k) x 10u and 0.693 x 47k x 10u
  if (d1.kind === 'blink') {
    assert.ok(Math.abs(d1.lit - 0.33264) < 1e-9);
    assert.ok(Math.abs(d1.dark - 0.32571) < 1e-9);
    assert.equal(d1.first, true);
  }
  assert.deepEqual(sentences, ['D1 blinks about 1.5 times a second.']);
});

test('two LEDs on one output take turns', () => {
  const { leds, sentences } = expected(loadFixture('two-led-flasher'));
  assert.ok(leds.D1.kind === 'blink' && leds.D1.first && leds.D2.kind === 'blink' && !leds.D2.first);
  assert.deepEqual(sentences, ['D1 and D2 take turns, about 1.5 times a second.']);
});

test('an LED and its resistor across the supply stays on', () => {
  assert.deepEqual(expected(loadFixture('first-light')), { leds: { D1: { kind: 'on' } }, sentences: ['D1 lights up and stays on.'] });
});

test('slow and fast timers', () => {
  const slow = change(loadFixture('ne555-blinker'), 'C1', '100u');
  assert.deepEqual(expected(slow).sentences, ['D1 blinks about once every 6.6 seconds.']);
  const fast = change(loadFixture('ne555-blinker'), 'C1', '10n');
  assert.deepEqual(expected(fast).leds.D1, { kind: 'on' });
  assert.deepEqual(expected(fast).sentences, ['D1 blinks too fast to see, so it looks dim and steady.']);
});

test('nothing is said when it is not certain', () => {
  const base = loadFixture('ne555-blinker');
  const nets = (f: (name: string, pins: string[]) => string[]): Circuit => ({ ...base, nets: base.nets.map((n) => ({ ...n, pins: f(n.name, n.pins) })) });
  const silent = (c: Circuit) => assert.deepEqual(expected(c), { leds: {}, sentences: [] });
  silent(nets((n, p) => (n === 'VCC' ? p.filter((x) => x !== 'U1.RESET') : p)));
  silent(nets((n, p) => (n === 'TIMING' ? p.filter((x) => x !== 'U1.TRIG') : p)));
  silent(nets((n, p) => (n === 'LED' ? [...p, 'C2.1'] : n === 'CONT' ? ['U1.CONT'] : p)));
  // Too much resistance to see any light, and a supply outside the datasheet's circuit.
  silent(change(base, 'R3', '1M'));
  silent({ ...base, supplies: [{ net: 'VCC', volts: 4.6 }, { net: 'GND', volts: 0 }] });
  // The LED the wrong way round.
  silent(nets((n, p) => p.map((x) => (x === 'D1.A' ? 'D1.K' : x === 'D1.K' ? 'D1.A' : x))));
  // A timing capacitor whose value has no unit, which may be µF or pF.
  silent(change(base, 'C1', '10'));
  // A reversed timing capacitor.
  silent(nets((n, p) => p.map((x) => (x === 'C1.+' ? 'C1.-' : x === 'C1.-' ? 'C1.+' : x))));
});
