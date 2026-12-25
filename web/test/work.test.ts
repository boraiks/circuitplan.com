import assert from 'node:assert/strict';
import { test } from 'node:test';
import { giveLabels } from '../../core/src/ask-labels.ts';
import { RAIL_ORDERS } from '../../core/src/board.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { keptWork } from '../src/reopen.ts';
import { keepLettering, keepRails, keepWork, keptLettering, keptRails } from '../src/work.ts';

// The tab's storage, as a browser has it.
const stored = new Map<string, string>();
Object.assign(globalThis, {
  sessionStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  },
});

test('what the student said about their board comes back as they said it, the colours and the letters', () => {
  stored.clear();
  assert.equal(keptRails(), undefined);
  assert.equal(keptLettering(), undefined);
  for (const order of RAIL_ORDERS) {
    for (const lettering of ['a-top', 'j-top'] as const) {
      keepRails(order);
      keepLettering(lettering);
      assert.deepEqual(keptRails(), order);
      assert.equal(keptLettering(), lettering);
    }
  }
});

test('colours kept from before the letters were asked come back without them, so they are asked', () => {
  stored.clear();
  stored.set('circuitplan:rails', JSON.stringify('blue-red/red-blue'));
  assert.deepEqual(keptRails(), { top: 'blue-red', bottom: 'red-blue' });
  assert.equal(keptLettering(), undefined);
  // Anything else kept there is no answer either.
  for (const odd of ['"middle"', '"A-top"', '"left"', '1', 'not json']) {
    stored.set('circuitplan:lettering', odd);
    assert.equal(keptLettering(), undefined, odd);
  }
});

test('an answer kept when the question was which end column 1 is at comes back as the letters, the colours turned round with the board', () => {
  // Column 1 at the left end, held with row a at the top: a board with a at the top, held the same way.
  stored.clear();
  stored.set('circuitplan:rails', JSON.stringify('red-blue/blue-red'));
  stored.set('circuitplan:numbering', JSON.stringify('left'));
  assert.equal(keptLettering(), 'a-top');
  assert.deepEqual(keptRails(), { top: 'red-blue', bottom: 'blue-red' });
  assert.equal(stored.has('circuitplan:numbering'), false);
  // At the right end: a board with j at the top, now held the other way round. Red was at the top
  // edge and blue at the bottom one; now blue is at the top and red at the bottom, each pair of
  // lines read downwards the other way.
  for (const ask of [keptRails, keptLettering]) {
    stored.clear();
    stored.set('circuitplan:rails', JSON.stringify('red-blue/red-blue'));
    stored.set('circuitplan:numbering', JSON.stringify('right'));
    ask();
    assert.equal(keptLettering(), 'j-top');
    assert.deepEqual(keptRails(), { top: 'blue-red', bottom: 'blue-red' });
    // Once: it stays as it is now kept.
    assert.equal(stored.has('circuitplan:numbering'), false);
    assert.deepEqual(keptRails(), { top: 'blue-red', bottom: 'blue-red' });
  }
  stored.clear();
  stored.set('circuitplan:rails', JSON.stringify('blue-red/red-blue'));
  stored.set('circuitplan:numbering', JSON.stringify('right'));
  assert.deepEqual(keptRails(), { top: 'blue-red', bottom: 'red-blue' });
  // Without colours, only the letters.
  stored.clear();
  stored.set('circuitplan:numbering', JSON.stringify('right'));
  assert.equal(keptLettering(), 'j-top');
  assert.equal(keptRails(), undefined);
  // An answer of the new kind stays, and anything else kept before is dropped.
  stored.clear();
  stored.set('circuitplan:lettering', JSON.stringify('a-top'));
  stored.set('circuitplan:numbering', JSON.stringify('right'));
  assert.equal(keptLettering(), 'a-top');
  stored.set('circuitplan:numbering', JSON.stringify('middle'));
  assert.equal(keptLettering(), 'a-top');
  assert.equal(stored.has('circuitplan:numbering'), false);
});

test('the labels picked for a module come back with the work, and without them it is not built', () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const circuit = loadFixture('flame-arduino');
  const kept = (labels?: string) => {
    stored.clear();
    keepWork({ circuit: giveLabels(circuit, 'U2', labels), passed: true, reading: null, same: {} });
    return keptWork(catalog)!;
  };
  for (const id of ['ao-g-plus-do', 'vcc-gnd-do-ao']) assert.deepEqual([kept(id).circuit.parts[1].labels, kept(id).passed], [id, true]);
  assert.deepEqual([kept('other').circuit.parts[1].labels, kept('other').passed], ['other', false]);
  assert.equal(kept().passed, false);
  // One set, and boards with other labels are known.
  for (const [labels, passed] of [['plus-out-minus', true], ['other', false], [undefined, false]] as const) {
    stored.clear();
    keepWork({ circuit: giveLabels(loadFixture('dht11-arduino'), 'U2', labels), passed: true, reading: null, same: {} });
    const work = keptWork(catalog)!;
    assert.deepEqual([work.circuit.parts[1].labels, work.passed], [labels, passed]);
  }
});

test('work comes back as it was kept; the goal older work was kept with is not looked at', () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const { doubts: _, ...circuit } = loadFixture('first-light');
  stored.clear();
  const work = { circuit, passed: true, reading: { notes: ['a note'], demo: false, file: 'KiCad' as const }, same: { R1: 'x' } };
  keepWork(work);
  assert.deepEqual(keptWork(catalog), work);
  // As older versions of the site kept it: only to be checked, to be built, or before there was a goal.
  for (const older of [{ ...work, goal: 'check' }, { ...work, goal: 'build', seen: true }, work]) {
    stored.set('circuitplan:work', JSON.stringify(older));
    assert.deepEqual(keptWork(catalog), work);
  }
  const link = { circuit, passed: false, reading: { notes: [], demo: false, shared: true }, same: {} };
  stored.set('circuitplan:work', JSON.stringify({ ...link, goal: 'check' }));
  assert.deepEqual(keptWork(catalog), link);
});
