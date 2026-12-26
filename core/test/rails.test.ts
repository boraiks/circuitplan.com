// The supply's leads side by side, as students are taught, and no wire to or between the power rails
// that the circuit does not need.
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { FULL_830, HALF_400, railHalf, stripKey } from '../src/board.ts';
import type { RailName } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { PlacementError, placeCircuit } from '../src/place.ts';
import type { Placement } from '../src/place.ts';
import { buildSteps, groupOrder } from '../src/steps.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

const build = (circuit: Circuit, wires: 'jumper' | 'flat' = 'jumper') => {
  const placement = placeCircuit(circuit, catalog, FULL_830, { wires });
  assert.deepEqual(verifyPlacement(circuit, catalog, placement), []);
  return { placement, steps: buildSteps(circuit, catalog, placement) };
};
const circuitOf = (title: string, parts: Circuit['parts'], nets: Circuit['nets'], supplies: Circuit['supplies'] = [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }]): Circuit => ({
  format: 'circuitplan/circuit@0',
  title,
  supplies,
  parts,
  nets,
});

// The rails of a net with a wire in them that is not there only to join two rails.
const usedBy = (p: Placement, net: string): Set<RailName> =>
  new Set(p.jumpers.filter((j) => j.net === net && j.purpose !== 'rail-bridge' && j.purpose !== 'rail-join').flatMap((j) => [j.from, j.to]).flatMap((e) => (e.kind === 'rail' ? [e.rail] : [])));

// Three logic chips in a row: their ground pins are all in the bottom half, the last by the middle
// of the board, and their supply pins all in the top half.
const threeChips = circuitOf(
  'Three logic chips',
  [
    { ref: 'U1', kind: 'ic', part: 'SN74LS08N' },
    { ref: 'U2', kind: 'ic', part: 'SN74LS32N' },
    { ref: 'U3', kind: 'ic', part: 'SN74LS04N' },
  ],
  [
    { name: 'N1', pins: ['U1.1Y', 'U2.1A'] },
    { name: 'N2', pins: ['U1.2Y', 'U2.1B'] },
    { name: 'N3', pins: ['U2.1Y', 'U3.1A'] },
    { name: 'VCC', pins: ['U1.VCC', 'U2.VCC', 'U3.VCC'] },
    { name: 'GND', pins: ['U1.GND', 'U2.GND', 'U3.GND'] },
  ],
);

const transistor = circuitOf(
  'A transistor switches an LED',
  [
    { ref: 'Q1', kind: 'ic', part: '2N3904' },
    { ref: 'R1', kind: 'resistor', value: '10k' },
    { ref: 'R2', kind: 'resistor', value: '330' },
    { ref: 'D1', kind: 'led', value: 'red' },
  ],
  [
    { name: 'VCC', pins: ['R1.1', 'R2.1'] },
    { name: 'B', pins: ['R1.2', 'Q1.B'] },
    { name: 'A', pins: ['R2.2', 'D1.A'] },
    { name: 'C', pins: ['D1.K', 'Q1.C'] },
    { name: 'GND', pins: ['Q1.E'] },
  ],
);

const fading = circuitOf(
  'An LED that fades out',
  [
    { ref: 'R1', kind: 'resistor', value: '1k' },
    { ref: 'C1', kind: 'capacitor-polarized', value: '22u' },
    { ref: 'R2', kind: 'resistor', value: '2.2k' },
    { ref: 'D1', kind: 'led', value: 'red' },
  ],
  [
    { name: 'VCC', pins: ['R1.1'] },
    { name: 'N2', pins: ['R1.2', 'C1.+', 'R2.1'] },
    { name: 'N3', pins: ['R2.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K', 'C1.-'] },
  ],
  [{ net: 'VCC', volts: 9 }, { net: 'GND', volts: 0 }],
);

const supplied = (title: string, supplies: Circuit['supplies']): Circuit =>
  circuitOf(
    title,
    [...supplies.map((_, i) => ({ ref: `R${i + 1}`, kind: 'resistor' as const, value: '10k' })), { ref: 'C1', kind: 'capacitor' as const, value: '100n' }],
    [...supplies.map((s, i) => ({ name: s.net, pins: [`R${i + 1}.1`, ...(s.volts === 0 ? ['C1.2'] : [])] })), { name: 'MID', pins: [...supplies.map((_, i) => `R${i + 1}.2`), 'C1.1'] }],
    supplies,
  );
const others = [
  threeChips,
  transistor,
  fading,
  supplied('Plus and minus', [{ net: 'VP', volts: 12 }, { net: 'GND', volts: 0 }, { net: 'VN', volts: -12 }]),
  supplied('Two plus supplies', [{ net: 'V9', volts: 9 }, { net: 'V5', volts: 5 }, { net: 'GND', volts: 0 }]),
  supplied('Only a minus', [{ net: 'VN', volts: -9 }, { net: 'GND', volts: 0 }]),
];
const dirs = ['circuits', 'stress'].map((d) => new URL(`../../fixtures/${d}/`, import.meta.url));
const fixtures = dirs.flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'shorted-part.json').map((f): Circuit => JSON.parse(readFileSync(new URL(f, dir), 'utf8'))));
// Each of them on both boards with both kinds of wire, where it fits.
const boards = [...fixtures, ...others].flatMap((circuit) =>
  [FULL_830, HALF_400].flatMap((board) =>
    (['jumper', 'flat'] as const).flatMap((wires) => {
      try {
        return [{ name: `${circuit.title}, ${board.id}, ${wires}`, circuit, placement: placeCircuit(circuit, catalog, board, { wires }) }];
      } catch (e) {
        if (e instanceof PlacementError) return [];
        throw e;
      }
    }),
  ),
);

test("a supply's plus and ground leads clip on side by side, never on opposite sides of the board", () => {
  let seen = 0;
  for (const { name, circuit, placement } of boards) {
    const bench = placement.supplies.filter((s) => !s.by);
    const ground = bench.find((s) => s.volts === 0);
    // The highest plus, or a minus where there is no plus.
    const main = bench.find((s) => s.volts !== 0);
    if (!ground || !main) continue;
    assert.equal(railHalf(ground.rail), railHalf(main.rail), name);
    // In the power step too, a few holes apart.
    const { leads } = buildSteps(circuit, catalog, placement).find((s) => s.title === 'Power on')!.power!;
    const at = (volts: number) => leads.find((l) => l.volts === volts)!.at;
    assert.equal(railHalf(at(0).rail), railHalf(at(main.volts).rail), name);
    assert.ok(Math.abs(at(0).col - at(main.volts).col) <= 8, `${name}: ${at(main.volts).col} and ${at(0).col}`);
    seen++;
  }
  assert.ok(seen >= 40, `${seen} boards`);
});

test('two rails are only joined when the circuit uses the one without the lead, and the leads go where that takes the fewest wires', () => {
  let bridges = 0;
  for (const { name, circuit, placement } of boards) {
    assert.deepEqual(verifyPlacement(circuit, catalog, placement), [], name);
    for (const lead of placement.supplies) {
      const joined = placement.jumpers.filter((j) => j.net === lead.net && j.purpose === 'rail-bridge');
      assert.equal(joined.length, [...usedBy(placement, lead.net)].filter((r) => r !== lead.rail).length, `${name}: ${lead.net}`);
      // From the rail the lead is on, as its step says.
      for (const j of joined) assert.ok(j.from.kind === 'rail' && j.from.rail === lead.rail, `${name}: ${j.id}`);
      bridges += joined.length;
    }
    // Never both joined across to a side that has everything.
    const pair = placement.supplies.filter((s) => !s.by).slice(0, 2);
    const across = (s: { net: string; rail: RailName }) => [...usedBy(placement, s.net)].every((r) => railHalf(r) !== railHalf(s.rail)) && usedBy(placement, s.net).size > 0;
    assert.ok(pair.length < 2 || placement.rails['top+'] !== placement.rails['bottom+'] || !pair.every(across), name);
  }
  assert.ok(bridges > 0);
});

test('a circuit on one side of the board has its leads there, and no step that joins rails', () => {
  for (const wires of ['jumper', 'flat'] as const) {
    const { placement, steps } = build(transistor, wires);
    assert.deepEqual(placement.supplies.map((s) => s.rail), ['bottom+', 'bottom-']);
    assert.ok(!steps.some((s) => s.group === 'Power' || s.title.startsWith('Join')));
    assert.ok(!groupOrder(steps).includes('Power'));
    const power = steps.find((s) => s.title === 'Power on')!;
    assert.deepEqual(power.at, ['+5 V to bottom red rail, left half', 'Ground to bottom blue rail, left half']);
    assert.deepEqual(power.power!.leads.map((l) => railHalf(l.at.rail)), ['bottom', 'bottom']);
  }
});

test('a supply with one strip across the channel from the others gets a single wire to it, not two by the rails', () => {
  const { placement, steps } = build(fading);
  const ground = placement.jumpers.filter((j) => j.net === 'GND');
  assert.deepEqual(ground.map((j) => j.purpose).sort(), ['link', 'rail-tap']);
  // Straight across the channel, a column off at most, and black like any ground wire.
  const link = ground.find((j) => j.purpose === 'link')!;
  assert.ok(link.from.kind === 'hole' && link.to.kind === 'hole' && link.from.row < 'f' !== link.to.row < 'f' && Math.abs(link.from.col - link.to.col) <= 1);
  assert.equal(steps.find((s) => s.item?.id === link.id)!.detail, 'Jumper wire, black');
});

test('a wire near the middle of a rail leans back rather than needing another across the break', () => {
  const { placement } = build(threeChips);
  assert.ok(!placement.jumpers.some((j) => j.purpose === 'rail-join'));
  // Its plus is all on the top rail and its ground all on the bottom one: the leads stay together, so
  // one of the two is joined across.
  assert.equal(placement.jumpers.filter((j) => j.purpose === 'rail-bridge').length, 1);
  // The third chip's ground pin is past where the rail stops.
  const last = placement.ics.at(-1)!.pins.find((p) => p.name === 'GND')!.hole;
  const wire = placement.jumpers.find((j) => j.net === 'GND' && [j.from, j.to].some((e) => e.kind === 'hole' && stripKey(e) === stripKey(last)))!;
  assert.ok(wire.to.kind === 'rail' && wire.to.col < last.col, `${last.col} to ${wire.to.col}`);
});

test('an Arduino wires its ground straight to its only user, and to a rail when signals need one', () => {
  const blink = loadFixture('arduino-blink');
  const one = build(blink);
  assert.deepEqual(one.placement.jumpers.map((j) => j.purpose), ['board', 'board']);
  assert.ok(!one.steps.some((s) => s.at.some((a) => a.includes('rail'))));
  assert.match(one.steps.find((s) => s.title === 'Wire U1 pin GND')!.notes[0], /the strip of D1/);

  const ground = blink.nets.find((n) => n.pins.includes('U1.GND'))!;
  // With a signal to connect, its ground stays on a rail, and the step says which.
  const probed = build({ ...blink, terminals: [{ name: 'OUT', pin: 'R1.1' }] });
  const rail = probed.placement.supplies.find((s) => s.volts === 0)!.rail;
  assert.deepEqual([...usedBy(probed.placement, ground.name)], [rail]);
  assert.ok(probed.steps.find((s) => s.title === 'Connect your signals')!.notes.includes(`Use the ${railHalf(rail)} blue rail as the ground of your signal and meter.`));
});
