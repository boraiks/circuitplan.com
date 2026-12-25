import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CatalogError, checkEntry, checkedBy, createCatalog } from '../src/catalog.ts';
import { loadCatalogEntries } from './helpers.ts';

const entries = loadCatalogEntries();
const ne555 = () => structuredClone(entries.find((e) => (e as { id: string }).id === 'NE555P')) as Record<string, any>;

test('every catalog file is well-formed', () => {
  assert.ok(entries.length > 0);
  for (const e of entries) checkEntry(e);
});

test('NE555P matches TI SLFS022K Table 4-1', () => {
  const catalog = createCatalog(entries, { minReviews: 1 });
  const pins = catalog.entry('NE555P')!.pins.map((p) => `${p.number}:${p.name}`);
  assert.deepEqual(pins, ['1:GND', '2:TRIG', '3:OUT', '4:RESET', '5:CONT', '6:THRES', '7:DISCH', '8:VCC']);
});

// Entered with one reading each, and not in the app until there is a second one.
const WAITING = ['MQ-2', 'SOIL-MOISTURE'];

test('every part in the catalog but those waiting has been read twice and is usable in production', () => {
  const production = createCatalog(entries, { minReviews: 2 });
  assert.ok(production.pins('NE555P'));
  assert.deepEqual(production.awaitingReview(), WAITING);
  for (const id of WAITING) assert.deepEqual([production.entry(id), production.pins(id), production.entries().some((e) => e.id === id)], [undefined, undefined, false], id);
});

test('a part with fewer reviews than required is not usable', () => {
  const e = ne555();
  e.reviews = e.reviews.slice(0, 1);
  const production = createCatalog([e], { minReviews: 2 });
  assert.equal(production.pins('NE555P'), undefined);
  assert.equal(production.entry('NE555P'), undefined);
  assert.deepEqual(production.awaitingReview(), ['NE555P']);
});

test('one person counts once, however often they look; every reading by AI counts', () => {
  const usable = (...by: string[]) => {
    const e = ne555();
    e.reviews = by.map((name, i) => ({ by: name, date: '2026-12-03', method: `Reading ${i + 1}, page 3.` }));
    return createCatalog([e], { minReviews: 2 }).pins('NE555P') !== undefined;
  };
  assert.equal(usable('ada', 'ada'), false);
  assert.equal(usable('ada', 'grace'), true);
  assert.equal(usable('claude'), false);
  assert.equal(usable('claude', 'claude'), true);
  assert.equal(usable('claude', 'ada'), true);
});

test('a part read only by AI is never said to be checked by a person', () => {
  const e = ne555();
  assert.equal(checkedBy(e), 'person');
  e.reviews = e.reviews.filter((r) => r.by === 'claude');
  assert.equal(checkedBy(e), 'ai');
  for (const x of createCatalog(entries, { minReviews: 2 }).entries()) {
    assert.equal(checkedBy(x) === 'person', x.reviews.some((r) => r.by !== 'claude'), x.id);
  }
});

test('rejects a pinout stored as a bottom view', () => {
  const e = ne555();
  e.source.pinoutView = 'BOTTOM_VIEW';
  assert.throws(() => checkEntry(e), CatalogError);
});

test('rejects a pin count that does not match the package', () => {
  const e = ne555();
  e.pins.pop();
  assert.throws(() => checkEntry(e), /8 pins but 7/);
});

test('rejects duplicate pin numbers and names', () => {
  const dupNumber = ne555();
  dupNumber.pins[1].number = 1;
  assert.throws(() => checkEntry(dupNumber), /listed twice/);
  const dupName = ne555();
  dupName.pins[1].name = 'GND';
  assert.throws(() => checkEntry(dupName), /used twice/);
});

test('rejects an entry without a datasheet page', () => {
  const e = ne555();
  delete e.source.pinoutPage;
  assert.throws(() => checkEntry(e), /pinout page/);
});

test("another maker's names for a pin need their datasheet, and mean that pin alone", () => {
  const unsourced = ne555();
  unsourced.pins[3].also = ['RST'];
  assert.throws(() => checkEntry(unsourced), /alsoReference/);
  const clash = ne555();
  clash.source.alsoReference = 'A datasheet, page 1';
  clash.pins[3].also = ['out'];
  assert.throws(() => checkEntry(clash), /already pin 3's name/);
  const sourced = ne555();
  sourced.source.alsoReference = 'A datasheet, page 1';
  sourced.pins[3].also = ['RST'];
  assert.doesNotThrow(() => checkEntry(sourced));
});
