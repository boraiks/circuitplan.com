import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resistorBands } from '../src/bands.ts';
import { createCatalog } from '../src/catalog.ts';
import { placeCircuit } from '../src/place.ts';
import { buildSteps } from '../src/steps.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

test('resistor colour bands', () => {
  assert.deepEqual(resistorBands(1000), ['brown', 'black', 'red', 'gold']);
  assert.deepEqual(resistorBands(47000), ['yellow', 'violet', 'orange', 'gold']);
  assert.deepEqual(resistorBands(470), ['yellow', 'violet', 'brown', 'gold']);
  assert.deepEqual(resistorBands(10), ['brown', 'black', 'black', 'gold']);
  assert.deepEqual(resistorBands(2.2), ['red', 'red', 'gold', 'gold']);
  assert.deepEqual(resistorBands(1e6), ['brown', 'black', 'green', 'gold']);
  assert.equal(resistorBands(0), undefined);
});

const steps = () => {
  const circuit = loadFixture('ne555-blinker');
  return buildSteps(circuit, catalog, placeCircuit(circuit, catalog));
};

test('every placed thing gets exactly one step', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog);
  const items = buildSteps(circuit, catalog, placement).flatMap((s) => (s.item ? [`${s.item.type}:${s.item.id}`] : []));
  const expected = [
    ...placement.ics.map((i) => `ic:${i.ref}`),
    ...placement.parts.map((p) => `part:${p.ref}`),
    ...placement.jumpers.map((j) => `jumper:${j.id}`),
  ];
  assert.deepEqual([...items].sort(), [...expected].sort());
});

test('groups come in build order: kit, power, chips, wires, parts, check', () => {
  const order = ['Kit', 'Power', 'Chips', 'Wires', 'Parts', 'Check'];
  const seen = steps().map((s) => order.indexOf(s.group));
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
});

test('flat parts go in before standing ones', () => {
  const parts = steps().filter((s) => s.group === 'Parts').map((s) => s.title.split(' ')[1]);
  const firstStanding = parts.findIndex((r) => !r.startsWith('R'));
  assert.ok(parts.slice(firstStanding).every((r) => !r.startsWith('R')));
});

test('polarized parts and the chip say which way round they go', () => {
  const all = steps();
  const note = (ref: string) => all.find((s) => s.item?.id === ref)!.notes.join(' ');
  assert.match(note('U1'), /Notch faces left/);
  assert.match(note('D1'), /Long leg \(anode\)/);
  assert.match(note('C1'), /stripe marks the minus leg/);
});

test('the guide ends with a checklist, power on, and what to see', () => {
  const all = steps();
  const [check, power, done] = all.slice(-3);
  assert.deepEqual(done.finish?.see, ['D1 blinks about 1.5 times a second.']);
  assert.equal(check.title, 'Before you power on');
  assert.ok(check.checklist!.includes('The supply is switched off.'));
  assert.ok(check.checklist!.includes('The supply is set to +9 V.'));
  assert.equal(power.title, 'Power on');
});

test('the guide opens with a counted parts list, like a flat-pack manual', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog);
  const [first] = buildSteps(circuit, catalog, placement);
  assert.equal(first.group, 'Kit');
  const kit = first.kit!;
  const count = (kind: string) => kit.filter((k) => k.kind === kind).reduce((t, k) => t + k.count, 0);
  assert.equal(count('board'), 1);
  assert.equal(count('ic'), 1);
  assert.equal(count('resistor'), 3);
  assert.equal(count('wire'), placement.jumpers.length);
  assert.deepEqual(kit.find((k) => k.label === '1 kΩ')?.bands, ['brown', 'black', 'red', 'gold']);
  assert.ok(kit.some((k) => k.kind === 'supply' && k.label.includes('+9 V')));
});

test('every step that puts something in says what it needs', () => {
  const all = steps();
  for (const s of all.filter((x) => x.item)) assert.ok(s.need, s.title);
});
