import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capacitanceText } from '../src/scene/part.ts';

test('a capacitor value without its unit is printed on the part as written', () => {
  assert.deepEqual(['0.1', '.01', '100'].map((v) => capacitanceText(v)), ['0.1', '.01', '100']);
  assert.deepEqual(['100n', '10u', '22pF'].map((v) => capacitanceText(v)), ['100nF', '10µF', '22pF']);
});
