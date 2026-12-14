// Pictures with several circuits, and with the supplies, generators and probes of a simulator.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading } from '../src/reading.ts';
import { circuitsIn, only } from '../src/split.ts';
import { buildSteps } from '../src/steps.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// Two inverting amplifiers under each other, each op-amp with supplies of its own.
function twoAmplifiers(): Reading {
  const one = (n: number, y: number) => ({
    parts: [
      { ref: `U${n}`, kind: 'gate' as const, gate: 'opamp' as const, partNumber: 'LM741', x: 500, y },
      { ref: `R${n}1`, kind: 'resistor' as const, value: '1k', x: 300, y },
      { ref: `R${n}2`, kind: 'resistor' as const, value: '10k', x: 500, y: y - 120 },
      { ref: `R${n}3`, kind: 'resistor' as const, value: '1k', x: 700, y },
    ],
    nets: [
      { label: 'VIN', marks: ['Signal generator'], pins: [{ ref: `R${n}1` }] },
      { pins: [{ ref: `R${n}1` }, { ref: `R${n}2` }, { ref: `U${n}`, number: 2, label: '-' }] },
      { marks: [`Probe ${n}`], pins: [{ ref: `U${n}`, number: 6, label: 'out' }, { ref: `R${n}2` }, { ref: `R${n}3` }] },
      { label: 'GND', pins: [{ ref: `U${n}`, number: 3, label: '+' }, { ref: `R${n}3` }] },
      { label: `U${n}(V+)`, pins: [{ ref: `U${n}`, number: 7 }] },
      { label: `U${n}(V-)`, pins: [{ ref: `U${n}`, number: 4 }] },
    ],
    supplies: [
      { label: `U${n}(V+)`, volts: 12 },
      { label: `U${n}(V-)`, volts: -12 },
    ],
  });
  const [a, b] = [one(1, 250), one(2, 750)];
  return { parts: [...a.parts, ...b.parts], nets: [...a.nets, ...b.nets], supplies: [...a.supplies, ...b.supplies] };
}

test('supplies of the same voltage become one', () => {
  const { circuit, notes, unclear } = checkReading(twoAmplifiers(), catalog);
  assert.equal(unclear, 0);
  assert.deepEqual(circuit.supplies.map((s) => s.volts), [12, -12, 0]);
  const plus = circuit.nets.find((n) => n.name === circuit.supplies[0].net)!;
  assert.deepEqual(plus.pins, ['U1.V+', 'U2.V+']);
  assert.ok(notes.some((n) => n.includes('U1V+, U2V+ (+12 V)')));
  assert.ok(notes.some((n) => n.startsWith('U1 and U2 were read as LM741')));
  assert.deepEqual(validateCircuit(circuit, catalog), []);
});

test('two circuits that share only supplies are told apart', () => {
  const { circuit } = checkReading(twoAmplifiers(), catalog);
  const groups = circuitsIn(circuit);
  assert.deepEqual(groups, [['R11', 'R12', 'R13', 'U1'], ['R21', 'R22', 'R23', 'U2']]);
  const second = only(circuit, groups[1]);
  assert.deepEqual(second.parts.map((p) => p.ref).sort(), ['R21', 'R22', 'R23', 'U2']);
  assert.deepEqual(circuitsIn(second), []);
  assert.deepEqual(validateCircuit(second, catalog), []);
  const placement = placeCircuit(second, catalog);
  assert.deepEqual(verifyPlacement(second, catalog, placement), []);
});

test('one circuit with a capacitor across its supply is one circuit', () => {
  const reading = twoAmplifiers();
  reading.parts = [...reading.parts.slice(0, 4), { ref: 'C1', kind: 'capacitor', value: '100n', x: 900, y: 250 }];
  reading.nets = [...reading.nets.slice(0, 4), { label: 'U1(V+)', pins: [{ ref: 'U1', number: 7 }, { ref: 'C1' }] }, reading.nets[5], { label: 'GND', pins: [{ ref: 'C1' }] }];
  reading.supplies = reading.supplies.slice(0, 2);
  assert.deepEqual(circuitsIn(checkReading(reading, catalog).circuit), []);
});

test('generators and probes are named in the last steps', () => {
  const { circuit } = checkReading(twoAmplifiers(), catalog);
  const one = only(circuit, circuitsIn(circuit)[0]);
  assert.deepEqual(one.terminals?.map((t) => t.name), ['VIN', 'Signal generator', 'Probe 1']);
  const step = buildSteps(one, catalog, placeCircuit(one, catalog)).find((s) => s.title === 'Connect your signals');
  assert.ok(step?.at.some((x) => x.startsWith('Signal generator: ')));
  // Two things on one wire get a hole each.
  assert.equal(new Set(step!.targets.map((t) => `${t.kind === 'hole' ? t.row : ''}${t.col}`)).size, step!.targets.length);
});

test('a resistor straight across the supply that would burn is a danger', () => {
  const reading = twoAmplifiers();
  reading.parts.push({ ref: 'RL', kind: 'resistor', value: '100', x: 900, y: 900 });
  reading.nets.push({ label: 'U1(V+)', pins: [{ ref: 'RL' }] }, { label: 'GND', pins: [{ ref: 'RL' }] });
  const hot = electricalChecks(checkReading(reading, catalog).circuit, catalog).filter((c) => c.code === 'RESISTOR_HOT');
  assert.equal(hot.length, 1);
  assert.match(hot[0].message, /12 V .* 1\.44 W/);
});

test('a wide picture stays wide, and symbols drawn close together get room', () => {
  const near = twoAmplifiers();
  const at = (photo?: { width: number; height: number }) => checkReading(near, catalog, photo).circuit.layout!.parts;
  const square = at();
  const wide = at({ width: 1600, height: 800 });
  const tall = (p: typeof square) => (p.R21.y - p.R11.y) / (p.R13.x - p.R11.x);
  assert.ok(Math.abs(tall(wide) - tall(square) / 2) < 0.06);
  // Two drawn close together are moved apart, as far as their symbols need; one such pair doesn't
  // spread out the whole drawing.
  near.parts[1].x = 440;
  const close = checkReading(near, catalog).circuit.layout!;
  const [r, u] = [close.parts.R11, close.units!.U1[0]];
  assert.ok(Math.abs(r.x - u.x) >= 80 || Math.abs(r.y - u.y) >= 60, JSON.stringify([r, u]));
  assert.deepEqual(close.parts.R13, square.R13);
});
