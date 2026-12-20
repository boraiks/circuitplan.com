// What a student is told when their circuit doesn't fit: the part that found no room, the board by
// the name the app gives it, and what they can do. Never a strip key or a wire's own name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/catalog.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit } from '../src/circuit.ts';
import { HALF_400 } from '../src/board.ts';
import { PlacementError, placeCircuit } from '../src/place.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const supplies = [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }];

const timers = (n: number): Circuit => {
  const parts = Array.from({ length: n }, (_, i) => ({ ref: `U${i + 1}`, kind: 'ic' as const, part: 'NE555P' }));
  return { format: CIRCUIT_FORMAT, title: 'timers', supplies, parts, nets: [{ name: 'VCC', pins: parts.map((p) => `${p.ref}.VCC`) }, { name: 'GND', pins: parts.map((p) => `${p.ref}.GND`) }] };
};

const noRoom = (c: Circuit, board?: typeof HALF_400): string => {
  let error: unknown;
  try {
    placeCircuit(c, catalog, board);
  } catch (e) {
    error = e;
  }
  assert.ok(error instanceof PlacementError && error.code === 'NO_ROOM', `expected NO_ROOM, got ${String(error)}`);
  return (error as PlacementError).message;
};

test('a part with no room left is named, with what to do about it', () => {
  // 40 LEDs, each with its resistor from +5 V: several seconds to fail, so one run for it all.
  const n = 40;
  const parts = Array.from({ length: n }, (_, i) => [
    { ref: `R${i + 1}`, kind: 'resistor' as const, value: '330' },
    { ref: `D${i + 1}`, kind: 'led' as const, value: 'red' },
  ]).flat();
  const message = noRoom({
    format: CIRCUIT_FORMAT,
    title: 'leds',
    supplies,
    parts,
    nets: [
      { name: 'VCC', pins: Array.from({ length: n }, (_, i) => `R${i + 1}.1`) },
      ...Array.from({ length: n }, (_, i) => ({ name: `N${i + 1}`, pins: [`R${i + 1}.2`, `D${i + 1}.A`] })),
      { name: 'GND', pins: Array.from({ length: n }, (_, i) => `D${i + 1}.K`) },
    ],
  });
  assert.match(message, /^There is no room left for [RD]\d+: the parts before it fill the full-size breadboard \(830 holes\)\. Take some parts off, or build the circuit as two smaller ones\.$/);
  assert.doesNotMatch(message, /\bN\d+\b|top:|bottom:|VCC/);
});

test('a chip past the end of the board is named, with what to do about it', () => {
  assert.equal(
    noRoom(timers(14)),
    'There is no room left for U12: the 11 parts before it take up the whole length of the full-size breadboard (830 holes). Take some parts off, or build the circuit as two smaller ones.',
  );
  // On the half-size board, the full-size one is the first thing to try.
  assert.equal(
    noRoom(timers(6), HALF_400),
    'There is no room left for U6: the 5 parts before it take up the whole length of the half-size breadboard (400 holes). Use a full-size breadboard (830 holes), take some parts off, or build the circuit as two smaller ones.',
  );
});
