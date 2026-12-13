import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FULL_830, HALF_400, halfOf, stripKey } from '../src/board.ts';
import type { Hole } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit, supplyCapacitors } from '../src/place.ts';
import type { Placement } from '../src/place.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';
import { pathLength } from './wiring.ts';

// A capacitor straight across a chip's supply goes right at that chip's supply and ground pins.
const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const stress = (name: string): Circuit => JSON.parse(readFileSync(new URL(`../../fixtures/stress/${name}.json`, import.meta.url), 'utf8'));
const POWER = new Set(['supply', 'negative-supply', 'ground']);

// The chip's supply and ground pins on a leg's net.
function pinsFor(circuit: Circuit, p: Placement, cap: string, chip: string): Hole[][] {
  const netOf = new Map(circuit.nets.flatMap((n) => n.pins.map((pin) => [pin, n.name] as const)));
  const ic = p.ics.find((x) => x.ref === chip)!;
  const types = new Map(catalog.entry(ic.part)!.pins.map((x) => [x.name, x.type]));
  const part = p.parts.find((x) => x.ref === cap)!;
  return part.legs.map((leg) => ic.pins.filter((x) => POWER.has(types.get(x.name)!) && netOf.get(`${chip}.${x.name}`) === netOf.get(`${cap}.${leg.pin}`)).map((x) => x.hole));
}

const boards = (circuit: Circuit) =>
  [FULL_830, HALF_400].flatMap((board) => (['jumper', 'flat'] as const).map((wires) => ({ name: `${board.id} ${wires}`, placement: placeCircuit(circuit, catalog, board, { wires }) })));

test('each chip gets one of the capacitors across its supply, nearest in the drawing, then the rest go round again', () => {
  // C4 is drawn by the 555 and C3 by the inverter; the big one nearer the 555.
  const chips = stress('decoupled-chips');
  assert.deepEqual(Object.fromEntries(supplyCapacitors(chips, catalog)), { C4: 'U1', C3: 'U2', C5: 'U1' });
  // Not drawn: in the order of their refs.
  const { layout, ...bare } = chips;
  assert.ok(layout);
  assert.deepEqual(Object.fromEntries(supplyCapacitors(bare, catalog)), { C3: 'U1', C4: 'U2', C5: 'U1' });
  // One chip: both are its. The timing capacitor and the one on the control pin are not across the supply.
  assert.deepEqual(Object.fromEntries(supplyCapacitors(stress('decoupling'), catalog)), { C3: 'U1', C4: 'U1' });
  assert.equal(supplyCapacitors(loadFixture('ne555-blinker'), catalog).size, 0);
});

test('a capacitor across the supply with no chip is for none, and an op-amp with no ground pin gets those to ground', () => {
  const light = loadFixture('first-light');
  const bulk: Circuit = { ...light, parts: [...light.parts, { ref: 'C1', kind: 'capacitor-polarized', value: '100u' }], nets: light.nets.map((n) => ({ ...n, pins: [...n.pins, ...(n.name === 'VCC' ? ['C1.+'] : n.name === 'GND' ? ['C1.-'] : [])] })) };
  assert.deepEqual([...supplyCapacitors(bulk, catalog)], [['C1', undefined]]);
  assert.deepEqual(Object.fromEntries(supplyCapacitors(opAmp, catalog)), { C1: 'U1', C2: 'U1' });
});

// A follower on +-12 V: the LM358's V+ is pin 8 and its V- pin 4, with no ground pin.
const opAmp: Circuit = {
  format: 'circuitplan/circuit@0',
  title: 'Follower on a split supply',
  supplies: [
    { net: 'VPOS', volts: 12 },
    { net: 'GND', volts: 0 },
    { net: 'VNEG', volts: -12 },
  ],
  parts: [
    { ref: 'U1', kind: 'ic', part: 'LM358P' },
    { ref: 'R1', kind: 'resistor', value: '10k' },
    { ref: 'R2', kind: 'resistor', value: '10k' },
    { ref: 'C1', kind: 'capacitor', value: '100n' },
    { ref: 'C2', kind: 'capacitor', value: '100n' },
  ],
  nets: [
    { name: 'VPOS', pins: ['U1.V+', 'R1.1', 'C1.1'] },
    { name: 'MID', pins: ['R1.2', 'R2.1', 'U1.IN1+'] },
    { name: 'OUT', pins: ['U1.OUT1', 'U1.IN1-'] },
    { name: 'GND', pins: ['R2.2', 'C1.2', 'C2.1'] },
    { name: 'VNEG', pins: ['U1.V-', 'C2.2'] },
  ],
};

test('on every board and with both kinds of wire, each such capacitor sits right by its chip, and never reaches it round by the bridges between the rails', () => {
  const circuits: [string, Circuit][] = [
    ['decoupling', stress('decoupling')],
    ['decoupled-chips', stress('decoupled-chips')],
    ['op-amp', opAmp],
  ];
  for (const [label, circuit] of circuits) {
    assert.deepEqual(validateCircuit(circuit, catalog), [], label);
    for (const { name, placement } of boards(circuit)) {
      assert.deepEqual(verifyPlacement(circuit, catalog, placement), [], `${label} ${name}`);
      for (const [cap, chip] of supplyCapacitors(circuit, catalog)) {
        const pins = pinsFor(circuit, placement, cap, chip!);
        const legs = placement.parts.find((x) => x.ref === cap)!.legs.map((l) => l.hole);
        // Each leg in a strip of a supply pin of the chip, the next one or the one after.
        for (const leg of legs) {
          const near = Math.min(...pins.flat().map((h) => Math.abs(h.col - leg.col)));
          assert.ok(near <= 2, `${label} ${name}: ${cap} has a leg ${near} columns from ${chip}'s supply pins`);
        }
        // Along what conducts, no further than from one of those pins to the other and a wire or
        // two: one round by the bridges at the end of the board is half the board more.
        const reach = legs.map((leg, i) => (pins[i].length ? Math.min(...pins[i].map((h) => pathLength(placement, leg, h) ?? Infinity)) : 0));
        const apart = pins.flat().length > 1 ? Math.max(...pins.flat().map((h) => h.col)) - Math.min(...pins.flat().map((h) => h.col)) : 0;
        assert.ok(reach[0] + reach[1] <= 2 * apart + 20, `${label} ${name}: ${cap} is ${reach.map((d) => d.toFixed(1)).join(' and ')} pitches from ${chip}'s pins`);
      }
    }
  }
});

test("a 555's capacitors across its supply reach both its supply pins in a few pitches, not round by the rails", () => {
  // Its pins 1 and 8 face each other across the channel: the capacitor sits by one, and its other
  // strip is joined straight across to the other, not to the rail and round by the bridges.
  for (const [label, circuit] of [
    ['decoupling', stress('decoupling')],
    ['decoupled-chips', stress('decoupled-chips')],
  ] as const) {
    for (const { name, placement } of boards(circuit)) {
      for (const [cap, chip] of supplyCapacitors(circuit, catalog)) {
        if (chip !== 'U1') continue;
        const pins = pinsFor(circuit, placement, cap, chip);
        const legs = placement.parts.find((x) => x.ref === cap)!.legs.map((l) => l.hole);
        const reach = legs.map((leg, i) => Math.min(...pins[i].map((h) => pathLength(placement, leg, h) ?? Infinity)));
        assert.ok(reach.every((d) => d <= 10), `${label} ${name}: ${cap} is ${reach.map((d) => d.toFixed(1)).join(' and ')} pitches from ${chip}'s pins`);
      }
    }
  }
});

test("a 555's control-pin capacitor still sits in the strip of that pin", () => {
  for (const circuit of [loadFixture('ne555-blinker'), loadFixture('two-led-flasher'), stress('busy-chip-pin'), stress('decoupling'), stress('decoupled-chips'), stress('seven-segment-counter')]) {
    for (const { name, placement } of boards(circuit).filter((b) => !b.placement.noFlat)) {
      const cont = placement.ics.find((ic) => ic.part === 'NE555P')!.pins.find((p) => p.name === 'CONT')!.hole;
      const net = circuit.nets.find((n) => n.pins.includes('U1.CONT'))!;
      const leg = placement.parts.flatMap((p) => p.legs.filter((l) => net.pins.includes(`${p.ref}.${l.pin}`)).map((l) => l.hole));
      assert.ok(leg.some((h) => stripKey(h) === stripKey(cont)), `${circuit.title} ${name}`);
    }
  }
});

test('a capacitor across the supply with no chip goes where the supply comes in: by the leads, past the circuit', () => {
  const light = loadFixture('first-light');
  const bulk: Circuit = { ...light, parts: [...light.parts, { ref: 'C1', kind: 'capacitor-polarized', value: '100u' }], nets: light.nets.map((n) => ({ ...n, pins: [...n.pins, ...(n.name === 'VCC' ? ['C1.+'] : n.name === 'GND' ? ['C1.-'] : [])] })) };
  for (const { name, placement } of boards(bulk)) {
    assert.deepEqual(verifyPlacement(bulk, catalog, placement), [], name);
    const cap = placement.parts.find((p) => p.ref === 'C1')!.legs.map((l) => l.hole);
    const others = placement.parts.filter((p) => p.ref !== 'C1').flatMap((p) => p.legs.map((l) => l.hole.col));
    assert.ok(Math.max(...cap.map((h) => h.col)) >= Math.max(...others), `${name}: ${cap.map((h) => h.col).join(', ')} and ${others.join(', ')}`);
    // On the half whose rails the leads clip onto.
    const lead = placement.supplies.find((s) => s.volts !== 0)!.rail;
    assert.ok(cap.every((h) => halfOf(h.row) === (lead.startsWith('top') ? 'top' : 'bottom')), name);
  }
});
