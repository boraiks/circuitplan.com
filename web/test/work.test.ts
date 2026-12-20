import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RAIL_ORDERS } from '../../core/src/board.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { keepLettering, keepRails, keepWork, keptLettering, keptRails, keptWork } from '../src/work.ts';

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

test('the goal travels with the work, and work kept from before there was a goal is to build', () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const { doubts: _, ...circuit } = loadFixture('first-light');
  stored.clear();
  // As an older version of the site kept it.
  stored.set('circuitplan:work', JSON.stringify({ circuit, passed: true, reading: null, same: {} }));
  assert.equal(keptWork(catalog)?.goal, 'build');
  assert.equal(keptWork(catalog)?.passed, true);
  keepWork({ circuit, passed: false, reading: { notes: [], demo: false, shared: true }, same: {}, goal: 'check' });
  assert.equal(keptWork(catalog)?.goal, 'check');
  assert.deepEqual(keptWork(catalog)?.reading, { notes: [], demo: false, shared: true });
  stored.set('circuitplan:work', JSON.stringify({ circuit, passed: false, reading: null, goal: 'other' }));
  assert.equal(keptWork(catalog)?.goal, 'build');
});

test('Find mistakes on the Check screen changes only the goal of the work, and a refresh keeps it', () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const { doubts: _, ...circuit } = loadFixture('first-light');
  stored.clear();
  const building = { circuit, passed: true, reading: { notes: ['a note'], demo: false, file: 'KiCad' as const }, same: { R1: 'x' }, goal: 'build' as const };
  keepWork(building);
  keepWork({ ...building, goal: 'check' });
  assert.deepEqual(keptWork(catalog), { ...building, goal: 'check' });
  // Breadboard it goes back to building the same work.
  keepWork({ ...building, goal: 'build' });
  assert.deepEqual(keptWork(catalog), building);
});
