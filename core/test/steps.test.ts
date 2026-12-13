import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resistorBands } from '../src/bands.ts';
import { flatLine } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit } from '../src/circuit.ts';
import type { PlacedJumper } from '../src/place.ts';
import { placeCircuit } from '../src/place.ts';
import { buildSteps, groupOrder, STEP_GROUPS, wireOrder } from '../src/steps.ts';
import type { BuildStep, StepGroup } from '../src/steps.ts';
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

test('groups come in build order: parts before jumper wires, flat wires before parts', () => {
  const circuit = loadFixture('ne555-blinker');
  const flatPlacement = placeCircuit(circuit, catalog, undefined, { wires: 'flat' });
  assert.equal(flatPlacement.wires, 'flat');
  const jumper = steps();
  const flat = buildSteps(circuit, catalog, flatPlacement);
  const inOrder = (all: BuildStep[], order: readonly StepGroup[]) => {
    const seen = all.map((s) => order.indexOf(s.group));
    assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
  };
  inOrder(jumper, ['Kit', 'Power', 'Chips', 'Parts', 'Wires', 'Check']);
  inOrder(flat, ['Kit', 'Power', 'Chips', 'Wires', 'Parts', 'Check']);
  // The tabs over the steps follow them.
  assert.deepEqual(groupOrder(jumper), ['Kit', 'Power', 'Chips', 'Parts', 'Wires', 'Check']);
  assert.deepEqual(groupOrder(flat), STEP_GROUPS);
  // A wire to a part's strip names it: the part is in already before a jumper wire, not yet
  // before a flat one.
  const notes = (all: BuildStep[]) => all.filter((s) => s.group === 'Wires').flatMap((s) => s.notes).join(' ');
  assert.match(notes(jumper), /the strip of [A-Z]+\d/);
  assert.doesNotMatch(notes(jumper), /the strip for /);
  assert.match(notes(flat), /the strip for [A-Z]+\d/);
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

test('a capacitor value without its unit is listed as written, not as farads', () => {
  const blinker = loadFixture('ne555-blinker');
  const circuit = { ...blinker, parts: blinker.parts.map((p) => (p.ref === 'C2' ? { ...p, value: '0.1' } : p)) };
  const all = buildSteps(circuit, catalog, placeCircuit(circuit, catalog));
  const kit = all[0].kit!.filter((k) => k.kind === 'capacitor' || k.kind === 'capacitor-polarized').map((k) => k.label);
  assert.deepEqual(kit.sort(), ['0.1', '10 µF']);
  assert.ok(all.some((s) => s.title === 'Place C2 (0.1)'));
});

test('every step that puts something in says what it needs', () => {
  const all = steps();
  for (const s of all.filter((x) => x.item)) assert.ok(s.need, s.title);
});

// From issue 1: two flat wires cross, and the 3D view laid them the other way round from the steps.
const multivibrator: Circuit = {
  format: CIRCUIT_FORMAT,
  title: 'Monostable/bistable multivibrator with two 2N3904 transistors',
  supplies: [
    { net: '+9V', volts: 9 },
    { net: 'GND', volts: 0 },
  ],
  parts: [
    ...(['1k8', '1k8', '47k', '47k', '100k', '100k', '10k'] as const).map((value, i) => ({ ref: `R${i + 1}`, kind: 'resistor' as const, value })),
    { ref: 'Q1', kind: 'ic', part: '2N3904' },
    { ref: 'Q2', kind: 'ic', part: '2N3904' },
    { ref: 'D1', kind: 'diode' },
    { ref: 'D2', kind: 'diode' },
    { ref: 'C1', kind: 'capacitor', value: '10n' },
    { ref: 'C2', kind: 'capacitor', value: '10n' },
  ],
  nets: [
    { name: '+9V', pins: ['R1.1', 'R2.1'] },
    { name: 'QBAR_OUT', pins: ['R1.2', 'R3.1', 'R5.1', 'Q1.C'] },
    { name: 'Q_OUT', pins: ['R2.2', 'R4.1', 'R6.1', 'Q2.C'] },
    { name: 'N1', pins: ['R3.2', 'Q2.B', 'D2.A'] },
    { name: 'N2', pins: ['R4.2', 'Q1.B', 'D1.A'] },
    { name: 'N3', pins: ['R5.2', 'D1.K', 'C1.1'] },
    { name: 'N4', pins: ['R6.2', 'D2.K', 'C2.1'] },
    { name: 'N5', pins: ['C1.2', 'C2.2', 'R7.1'] },
    { name: 'GND', pins: ['Q1.E', 'Q2.E', 'R7.2'] },
  ],
};

test('flat wires are listed in the order the 3D view lays them, so a wire that crosses another goes in after it', () => {
  const placement = placeCircuit(multivibrator, catalog, undefined, { wires: 'flat' });
  const listed = buildSteps(multivibrator, catalog, placement).flatMap((s) => (s.item?.type === 'jumper' ? [s.item.id] : []));
  assert.deepEqual(listed, wireOrder(placement.jumpers).map((j) => j.id));
  // The case from the issue is here: two wires that cross, which are not in the order the placer
  // made them.
  const lines = (j: PlacedJumper) => {
    const l = flatLine(j.from, j.path ?? [], j.to);
    return l.slice(1).map((q, i) => [l[i], q] as const);
  };
  const inside = (v: number, a: number, b: number) => v > Math.min(a, b) && v < Math.max(a, b);
  const cross = (a: PlacedJumper, b: PlacedJumper) =>
    lines(a).some(([p, q]) =>
      lines(b).some(([c, d]) => (p.y === q.y && c.col === d.col ? inside(c.col, p.col, q.col) && inside(p.y, c.y, d.y) : p.col === q.col && c.y === d.y && inside(p.col, c.col, d.col) && inside(c.y, p.y, q.y))),
    );
  const order = wireOrder(placement.jumpers);
  const swapped = order.some((a, i) => order.slice(i + 1).some((b) => cross(a, b) && placement.jumpers.indexOf(a) > placement.jumpers.indexOf(b)));
  assert.ok(swapped);
});
