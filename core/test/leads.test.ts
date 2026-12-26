import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { HALF_400, isRailHoleColumn, nearBreak, railColumn, railHalf, railSide } from '../src/board.ts';
import type { BoardProfile, Point } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { PlacementError, placeCircuit } from '../src/place.ts';
import type { Placement } from '../src/place.ts';
import { buildSteps } from '../src/steps.ts';
import { batteryPower } from '../src/battery.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

function powerOf(circuit: Circuit, board?: BoardProfile) {
  const placement = placeCircuit(batteryPower(circuit).circuit, catalog, board);
  const steps = buildSteps(circuit, catalog, placement);
  return { placement, step: steps.find((s) => s.title === 'Power on')!, steps };
}

// The columns with a wire in either rail of one half.
const wiredIn = (p: Placement, half: 'top' | 'bottom') =>
  p.jumpers.flatMap((j) => [j.from, j.to]).flatMap((e: Point) => (e.kind === 'rail' && railHalf(e.rail) === half ? [railColumn(p.board, e.col)] : []));

test('the power step shows a hole for each lead, in the rail its words name', () => {
  const { step, steps, placement } = powerOf(loadFixture('ne555-blinker'));
  const { leads, usb } = step.power!;
  assert.deepEqual(leads.map((l) => [l.label, l.at.rail]), [['+9 V', 'top+'], ['GND', 'top-']]);
  assert.deepEqual(step.at, ['+9 V to top red rail, left half', 'Ground to top blue rail, left half']);
  assert.deepEqual(step.targets, leads.map((l) => l.at));
  assert.deepEqual(usb, []);
  // Just past the circuit, side by side.
  const last = Math.max(...placement.parts.flatMap((p) => p.legs.map((l) => l.hole.col)), ...placement.ics.flatMap((i) => i.pins.map((p) => p.hole.col)));
  assert.ok(leads[0].at.col > last && leads[0].at.col <= last + 3);
  assert.ok(leads[1].at.col - leads[0].at.col >= 3 && leads[1].at.col - leads[0].at.col <= 4);
  assert.equal(steps.filter((s) => s.power).length, 1);
});

test('the leads of a bench supply are clips on a short wire, those of a battery go into the holes', () => {
  const { step: bench, steps } = powerOf(loadFixture('ne555-blinker'));
  assert.ok(bench.power!.leads.every((l) => l.clip));
  assert.ok(bench.notes.some((n) => n.startsWith('Clip each lead')));
  // The parts list asks for the supply only, not for its clips or the short wires they hold.
  const kit = steps[0].kit!;
  assert.deepEqual(kit.filter((k) => k.kind === 'supply').map((k) => k.label), ['Bench supply, +9 V']);
  assert.ok(!kit.some((k) => /clip|lead/i.test(k.label)));
  assert.equal(kit.filter((k) => k.kind === 'wire').reduce((n, k) => n + k.count, 0), steps.filter((s) => s.item?.type === 'jumper').length);

  const cell: Circuit = {
    format: 'circuitplan/circuit@0',
    title: 'LED on a battery',
    supplies: [],
    parts: [
      { ref: 'BT1', kind: 'battery', value: '9V' },
      { ref: 'R1', kind: 'resistor', value: '470' },
      { ref: 'D1', kind: 'led', value: 'red' },
    ],
    nets: [
      { name: 'VCC', pins: ['BT1.+', 'R1.1'] },
      { name: 'N1', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K', 'BT1.-'] },
    ],
  };
  const battery = powerOf(cell).step;
  assert.equal(battery.power!.leads.length, 2);
  assert.ok(battery.power!.leads.every((l) => !l.clip));
  assert.ok(!battery.notes.some((n) => n.startsWith('Clip each lead')));
});

test('a lead never goes into a hole that is taken or not there, on a full board either', () => {
  const dir = new URL('../../fixtures/stress/', import.meta.url);
  let seen = 0;
  for (const file of readdirSync(dir)) {
    const circuit: Circuit = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    for (const board of [undefined, HALF_400]) {
      let power: ReturnType<typeof powerOf>;
      try {
        power = powerOf(circuit, board);
      } catch (e) {
        if (e instanceof PlacementError) continue;
        throw e;
      }
      const { placement, step } = power;
      const { leads } = step.power!;
      for (const { at } of leads) {
        assert.ok(isRailHoleColumn(placement.board, at.col) && at.col >= 1 && at.col <= placement.board.columns, `${file}: ${at.rail} ${at.col}`);
        assert.ok(!wiredIn(placement, railHalf(at.rail)).includes(at.col), `${file}: ${at.rail} ${at.col} is taken`);
        // On a board whose rails stop in the middle, on the side that the circuit uses, or on
        // either if a wire joins the two.
        const sideOf = (col: number) => railSide(placement.board, col);
        const sides = new Set(placement.jumpers.flatMap((j) => [j.from, j.to]).flatMap((e) => (e.kind === 'rail' && e.rail === at.rail ? [sideOf(e.col)] : [])));
        const split = !!placement.board.splitRails;
        assert.ok(!split || (!nearBreak(placement.board, at.col) && (!sides.size || sides.has(sideOf(at.col)))), `${file}: ${at.rail} ${at.col} is past the break`);
      }
      // Those that go in from the same side stand side by side, not one at each end of the board.
      for (const half of ['top', 'bottom'] as const) {
        const cols = leads.filter((l) => railHalf(l.at.rail) === half).map((l) => l.at.col);
        assert.equal(new Set(cols).size, cols.length);
        if (cols.length > 1) assert.ok(Math.max(...cols) - Math.min(...cols) <= 8, `${file}: ${cols}`);
      }
      seen++;
    }
  }
  assert.ok(seen > 10);
});

test('a battery, a minus supply and a USB cable are shown too', () => {
  const led = [
    { ref: 'R1', kind: 'resistor' as const, value: '470' },
    { ref: 'D1', kind: 'led' as const, value: 'red' },
  ];
  const battery = powerOf({
    format: 'circuitplan/circuit@0',
    title: 'LED on a battery',
    supplies: [],
    parts: [{ ref: 'BT1', kind: 'battery', value: '9V' }, ...led],
    nets: [
      { name: 'P', pins: ['BT1.+', 'R1.1'] },
      { name: 'L', pins: ['R1.2', 'D1.A'] },
      { name: 'N', pins: ['D1.K', 'BT1.-'] },
    ],
  });
  assert.deepEqual(battery.step.power!.leads.map((l) => l.label), ['+9 V', 'GND']);

  const split = powerOf({
    format: 'circuitplan/circuit@0',
    title: 'Divider',
    supplies: [
      { net: 'VN', volts: -12 },
      { net: 'GND', volts: 0 },
      { net: 'VP', volts: 12 },
    ],
    parts: ['R1', 'R2', 'R3'].map((ref) => ({ ref, kind: 'resistor' as const, value: '10k' })),
    nets: [
      { name: 'VP', pins: ['R1.1'] },
      { name: 'MID', pins: ['R1.2', 'R2.1', 'R3.1'] },
      { name: 'VN', pins: ['R2.2'] },
      { name: 'GND', pins: ['R3.2'] },
    ],
  });
  assert.deepEqual(split.step.power!.leads.map((l) => l.label), ['+12 V', 'GND', '-12 V']);

  // What a board gives comes out of its own pins: only its cable.
  const uno = powerOf(loadFixture('arduino-blink'));
  assert.deepEqual(uno.step.power, { leads: [], usb: ['U1'] });
  assert.deepEqual(uno.step.at, ['U1 to your computer over USB']);
});
