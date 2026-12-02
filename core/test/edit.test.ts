import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/catalog.ts';
import { addPart, connectPins, disconnectPin, removePart, splitNet } from '../src/edit.ts';
import { validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const net = (c: ReturnType<typeof loadFixture>, pin: string) => c.nets.find((n) => n.pins.includes(pin))?.name;

test('splitting a net moves the far side of a removed wire to its own net', () => {
  const c = loadFixture('ne555-blinker');
  const out = splitNet(c, 'TIMING', ['R2.2', 'C1.+']);
  assert.equal(net(out, 'U1.THRES'), 'TIMING');
  assert.equal(net(out, 'U1.TRIG'), 'TIMING');
  assert.equal(net(out, 'R2.2'), net(out, 'C1.+'));
  assert.notEqual(net(out, 'R2.2'), 'TIMING');
  assert.deepEqual(validateCircuit(out, catalog), []);
});

test('a single pin split off a net is left unconnected', () => {
  const c = loadFixture('ne555-blinker');
  const out = splitNet(c, 'TIMING', ['U1.TRIG']);
  assert.equal(net(out, 'U1.TRIG'), undefined);
  assert.ok(out.nets.find((n) => n.name === 'TIMING')!.pins.length === 3);
});

test('connecting two pins merges their nets, and a supply keeps its name', () => {
  const c = loadFixture('ne555-blinker');
  const out = connectPins(c, 'R3.2', 'U1.GND');
  assert.equal(net(out, 'R3.2'), 'GND');
  assert.equal(net(out, 'D1.A'), 'GND');
  assert.equal(out.nets.length, c.nets.length - 1);
});

test('connecting a loose pin adds it to the other net; two loose pins get a new net', () => {
  const c = disconnectPin(disconnectPin(loadFixture('ne555-blinker'), 'U1.TRIG'), 'U1.CONT');
  assert.equal(net(c, 'U1.TRIG'), undefined);
  const joined = connectPins(c, 'U1.TRIG', 'U1.THRES');
  assert.equal(net(joined, 'U1.TRIG'), 'TIMING');
  const fresh = connectPins(c, 'U1.TRIG', 'U1.CONT');
  assert.equal(net(fresh, 'U1.TRIG'), net(fresh, 'U1.CONT'));
  assert.match(net(fresh, 'U1.TRIG')!, /^N\d+$/);
});

test('disconnecting a pin from the supply leaves the supply net in place', () => {
  const c = loadFixture('ne555-blinker');
  const out = disconnectPin(c, 'U1.RESET');
  assert.equal(net(out, 'U1.RESET'), undefined);
  assert.ok(out.nets.some((n) => n.name === 'VCC'));
});

test('a doubted wire whose two ends leave together keeps its doubt', () => {
  const c = {
    ...loadFixture('ne555-blinker'),
    doubts: [
      { pins: ['U1.GND', 'C1.-'] as [string, string], note: 'one', away: ['C1.-', 'C2.2'] },
      { pins: ['C1.-', 'C2.2'] as [string, string], note: 'two', away: ['C2.2'] },
    ],
  };
  const out = splitNet(c, 'GND', ['C1.-', 'C2.2']);
  assert.deepEqual(out.doubts?.map((d) => d.note), ['two']);
  assert.equal(net(out, 'C1.-'), net(out, 'C2.2'));
});

test('removing a part takes its connections and its doubts with it', () => {
  const c = loadFixture('ne555-blinker');
  const out = removePart(c, 'C2');
  assert.ok(!out.parts.some((p) => p.ref === 'C2'));
  assert.ok(!out.nets.some((n) => n.pins.some((p) => p.startsWith('C2.'))));
  assert.ok(!out.nets.some((n) => n.name === 'CONT'), 'a net left with one pin is dropped');
  assert.equal(out.layout?.parts.C2, undefined);
  const noChip = removePart(c, 'U1');
  assert.equal(noChip.doubts, undefined);
});

test('adding a part gives it the next free reference and a spot beside the rest', () => {
  const c = loadFixture('ne555-blinker');
  const { circuit, ref } = addPart(c, 'resistor', '10k');
  assert.equal(ref, 'R4');
  assert.deepEqual(circuit.parts.at(-1), { ref: 'R4', kind: 'resistor', value: '10k' });
  assert.ok(circuit.layout!.parts.R4.x > Math.max(...Object.values(c.layout!.parts).map((p) => p.x)));
  assert.equal(addPart(c, 'led', 'green').ref, 'D2');
  assert.equal(addPart(c, 'capacitor', '100n').ref, 'C3');
  // A new part is loose until it is wired, which the checks report.
  assert.ok(validateCircuit(circuit, catalog).some((i) => i.code === 'UNCONNECTED_PIN' && i.ref === 'R4'));
});

test('edits never change the circuit they were given', () => {
  const c = loadFixture('ne555-blinker');
  const before = JSON.stringify(c);
  connectPins(c, 'R3.2', 'U1.GND');
  splitNet(c, 'TIMING', ['U1.TRIG']);
  removePart(c, 'R1');
  assert.equal(JSON.stringify(c), before);
});
