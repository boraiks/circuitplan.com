// Which wire is ground is asked where the schematic marks none, with the likely wires first and none
// taken by itself.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askGround, markGround } from '../src/ask-ground.ts';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit } from '../src/place.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const circuit = (supplies: Record<string, number>, parts: string[], nets: Record<string, string>, names: [string, string][] = [], y: Record<string, number> = {}): Circuit => ({
  format: 'circuitplan/circuit@0',
  title: 'Test',
  supplies: Object.entries(supplies).map(([net, volts]) => ({ net, volts })),
  parts: parts.map((line) => {
    const [ref, kind, value] = line.split(' ');
    return kind === 'ic' ? { ref, kind, part: value } : { ref, kind: kind as Circuit['parts'][number]['kind'], ...(value ? { value } : {}) };
  }),
  nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(' ') })),
  terminals: names.map(([name, pin]) => ({ name, pin })),
  layout: { parts: Object.fromEntries(Object.entries(y).map(([ref, at]) => [ref, { x: 0, y: at }])) },
});
const words = (c: Circuit) => askGround(c, catalog)?.wires.map((w) => w.words);

// A bridge rectifier (cghd-d27-c316).
const bridge = (names: [string, string][]) => circuit({}, ['D1 diode', 'D2 diode', 'D3 diode', 'D4 diode', 'C1 capacitor 10u'], { A: 'D1.A D2.K', B: 'D3.A D4.K', P: 'D1.K D3.K C1.1', M: 'D2.A D4.A C1.2' }, names);

test('the wires are offered from the likeliest, and not one with a voltage or a plus of its own', () => {
  // By a name with a minus; the plus is not offered.
  assert.deepEqual(words(bridge([['DC (+)', 'D1.K'], ['DC (-)', 'D2.A']])), ['DC (-), C1 and 2 more', 'D1 anode and D2 cathode', 'D3 anode and D4 cathode']);
  // By a chip's ground pin, before a wire with more legs.
  const chip = circuit({}, ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 1k', 'C1 capacitor 1u'], { G: 'U1.GND C1.1', T: 'U1.TRIG U1.THRES R1.2 R2.1 C1.2' });
  assert.equal(words(chip)![0], 'C1 and U1 GND');
  // By a name for 0 V that no supply was made of.
  assert.match(words(bridge([['0V', 'D3.A']]))![0], /^0V/);
  // Of those alike, the one with the most legs, and then the one drawn lowest (cghd-d13-c147).
  const filter = circuit({}, ['R1 resistor 50', 'L1 inductor 1m', 'C1 capacitor 1n', 'C2 capacitor 1n', 'R2 resistor 50'], { A: 'R1.2 C1.1 L1.1', B: 'L1.2 C2.1 R2.1', G: 'C1.2 C2.2 R2.2' }, [], { R1: 0, L1: 0, C1: 100, C2: 100, R2: 100 });
  assert.equal(words(filter)![0], 'C1, C2 and R2');
  // Not the +9 V wire, nor one named VCC.
  const powered = circuit({ V9: 9 }, ['R1 resistor 1k', 'R2 resistor 1k', 'D1 led red'], { V9: 'R1.1 R2.1', A: 'R1.2 D1.A', B: 'R2.2 D1.K' });
  assert.deepEqual(words(powered), ['D1 anode and R1', 'D1 cathode and R2']);
});

test('two wires with the same words are not on a button, as they can not be told apart', () => {
  const both = circuit({}, ['R1 resistor 1k', 'C1 capacitor 1u', 'L1 inductor 1m'], { A: 'R1.1 C1.1 L1.1', B: 'R1.2 C1.2 L1.2' });
  assert.deepEqual(words(both), []);
});

test('not asked where there is a ground, or a battery gives one', () => {
  assert.equal(askGround(circuit({ V: 5, GND: 0 }, ['R1 resistor 1k'], { V: 'R1.1', GND: 'R1.2' }), catalog), undefined);
  assert.equal(askGround(circuit({}, ['BT1 battery 9V', 'R1 resistor 1k', 'D1 led red'], { A: 'BT1.+ R1.1', B: 'R1.2 D1.A', C: 'D1.K BT1.-' }), catalog), undefined);
  assert.equal(askGround(circuit({}, [], {}), catalog), undefined);
});

test('the wire picked is ground, and the build goes on', () => {
  const c = bridge([['DC (-)', 'D2.A'], ['AC', 'D1.A']]);
  assert.deepEqual(supplyIssues(c, catalog).map((i) => i.code), ['NO_GROUND']);
  const next = markGround(c, askGround(c, catalog)!.wires[0].pin);
  assert.deepEqual(next.supplies, [{ net: 'GND', volts: 0 }]);
  assert.deepEqual([...validateCircuit(next, catalog), ...supplyIssues(next, catalog)], []);
  // Its own names stay, one for 0 V goes.
  assert.deepEqual(next.terminals, c.terminals);
  assert.deepEqual(markGround(bridge([['0V', 'D3.A']]), 'D4.K').terminals, []);
  assert.ok(placeCircuit(next, catalog).parts.length);
});
