// The checklist line that asks to compare pins with a datasheet, and the links that go with it.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit } from '../src/place.ts';
import { refRanges } from '../src/naming.ts';
import { buildSteps, sheetName } from '../src/steps.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const check = (c: Circuit, from = catalog) => buildSteps(c, from, placeCircuit(c, from)).find((s) => s.checklist)!;
// Parts side by side, each with its first and last pin on the supply.
const board = (parts: [string, string][]): Circuit => {
  const ends = parts.map(([ref, part]) => {
    const pins = catalog.entry(part)!.pins;
    return [`${ref}.${pins[0].name}`, `${ref}.${pins.at(-1)!.name}`];
  });
  return {
    format: 'circuitplan/circuit@0',
    title: 'Parts',
    parts: parts.map(([ref, part]) => ({ ref, kind: 'ic', part })),
    nets: [
      { name: 'VCC', pins: ends.map((e) => e[0]) },
      { name: 'GND', pins: ends.map((e) => e[1]) },
    ],
    supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  };
};
const datasheetLines = (c: Circuit) => check(c).checklist!.filter((l) => /datasheet/.test(l));

test('a part only AI has read is an action to do, with its datasheet open at its pins', () => {
  const step = check(loadFixture('arduino-blink'));
  assert.equal(step.compare!.line, "Check U1's pins against its datasheet: only AI has checked them.");
  assert.ok(step.checklist!.includes(step.compare!.line));
  const { source } = catalog.entries().find((e) => e.package.type === 'UNO')!;
  assert.deepEqual(step.compare!.sheets, [{ refs: ['U1'], kind: 'board', url: `${source.url}#page=${source.pinoutPage}` }]);
  assert.equal(sheetName(step.compare!.sheets[0]), 'U1 board datasheet');
});

test('a part a person has read, and a button, a switch or a buzzer, ask for nothing', () => {
  assert.equal(check(loadFixture('ne555-blinker')).compare, undefined);
  assert.deepEqual(datasheetLines(loadFixture('ne555-blinker')), []);
  const simple = board([['SW1', 'B3F-1000'], ['SW2', 'EG1218'], ['BZ1', 'AI-1223-TWT-5V-2-R']]);
  assert.equal(check(simple).compare, undefined);
  assert.deepEqual(datasheetLines(simple), []);
});

test('many parts are one line, a link for each datasheet, and no part number', () => {
  const step = check(board([['Q2', '2N3904'], ['K1', 'G5V-2'], ['Q1', '2N3904'], ['SW1', 'B3F-1000']]));
  assert.equal(step.compare!.line, 'Check the pins of K1, Q1 and Q2 against their datasheets: only AI has checked them.');
  assert.deepEqual(step.checklist!.filter((l) => /datasheet/.test(l)), [step.compare!.line]);
  assert.deepEqual(step.compare!.sheets.map(sheetName), ['K1 relay datasheet', 'Q1 and Q2 transistor datasheet']);
  for (const words of [...step.checklist!, ...step.compare!.sheets.map(sheetName)]) assert.doesNotMatch(words, /G5V|2N3904|B3F/);
  assert.equal(check(board([['Q1', '2N3904'], ['Q2', '2N3904']])).compare!.line, 'Check the pins of Q1 and Q2 against their datasheet: only AI has checked them.');
});

test('three or more in a row are said as a range, so the line stays short', () => {
  assert.equal(refRanges(['U1']), 'U1');
  assert.equal(refRanges(['U2', 'U1']), 'U1 and U2');
  assert.equal(refRanges(['U10', 'U9', 'U8', 'Q1', 'U1']), 'Q1, U1 and U8 to U10');
  assert.equal(refRanges(['U1A', 'U1B', 'U1C']), 'U1A, U1B and U1C');
});
