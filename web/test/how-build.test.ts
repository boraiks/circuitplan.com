// The last card of How it works, for modules: it builds what the two cards before it show, an HC-SR04 on
// an Arduino Uno, wired as Connect wires them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HALF_400 } from '../../core/src/board.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import { loadCatalogEntries } from '../../core/test/helpers.ts';
import { prepareWith } from '../src/build/prepare.ts';
import { fromLink, nothing } from '../src/connect/state.ts';
import { moduleCircuit } from '../src/start/module-circuit.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

test('the circuit it builds is the one Connect gives for an Uno and an HC-SR04', () => {
  const { result } = fromLink(nothing(catalog), ['ARDUINO-UNO', 'HC-SR04'], catalog);
  assert.deepEqual(JSON.parse(JSON.stringify(moduleCircuit)), JSON.parse(JSON.stringify(result.circuit)));
});

test('its steps lay the sensor down, wire both and light no LED', () => {
  const { steps } = prepareWith(catalog, moduleCircuit, { board: HALF_400, centred: true });
  const titles = steps.map((s) => s.title);
  // The demo starts at the sensor and, with less motion, stays on its Trig wire (BuildDemo.tsx).
  assert.equal(steps.find((s) => s.item?.id === 'U2')?.title, 'Place HC-SR04');
  assert.equal(titles.find((t) => t.endsWith('Trig')), 'Wire HC-SR04 pin Trig');
  for (const pin of ['Uno pin 5V', 'Uno pin GND', 'Uno pin D7', 'Uno pin D8', 'HC-SR04 pin VCC', 'HC-SR04 pin GND', 'HC-SR04 pin Trig', 'HC-SR04 pin Echo']) assert.ok(titles.includes(`Wire ${pin}`), pin);
  assert.ok(!titles.some((t) => /LED|\bU\d/.test(t)), titles.join(' | '));
  assert.deepEqual(steps.at(-1)?.finish?.leds, {});
});
