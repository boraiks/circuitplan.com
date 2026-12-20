import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Circuit } from '../src/circuit.ts';
import { createCatalog } from '../src/catalog.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { FULL_830, HALF_400, RAILS, RAIL_BREAK, holeName, isRailHoleColumn, nearBreak, pointKey, railColumns, railHole, railSide } from '../src/board.ts';
import type { Hole, RailName, RowLetter } from '../src/board.ts';
import { PlacementError, arches, placeCircuit, scorePlacement, tangled } from '../src/place.ts';
import type { Placement } from '../src/place.ts';
import { buildSteps } from '../src/steps.ts';
import { verifyPlacement } from '../src/verify.ts';
import { chipFootprint, footprintGap, partFootprint } from '../src/bodies.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const codes = (circuit: Circuit, placement: Placement) => verifyPlacement(circuit, catalog, placement).map((i) => i.code);

const dualSupplyDivider: Circuit = {
  format: 'circuitplan/circuit@0',
  title: 'Divider between +12 V and -12 V',
  supplies: [
    { net: 'VPOS', volts: 12 },
    { net: 'GND', volts: 0 },
    { net: 'VNEG', volts: -12 },
  ],
  parts: [
    { ref: 'R1', kind: 'resistor', value: '10k' },
    { ref: 'R2', kind: 'resistor', value: '10k' },
    { ref: 'R3', kind: 'resistor', value: '1k' },
  ],
  nets: [
    { name: 'VPOS', pins: ['R1.1'] },
    { name: 'MID', pins: ['R1.2', 'R2.1', 'R3.1'] },
    { name: 'VNEG', pins: ['R2.2'] },
    { name: 'GND', pins: ['R3.2'] },
  ],
};

// One node with more legs than a single five-hole strip can take.
const crowdedNode: Circuit = {
  format: 'circuitplan/circuit@0',
  title: 'Seven resistors on one node',
  supplies: [
    { net: 'VCC', volts: 5 },
    { net: 'GND', volts: 0 },
  ],
  parts: Array.from({ length: 7 }, (_, i) => ({ ref: `R${i + 1}`, kind: 'resistor' as const, value: '10k' })),
  nets: [
    { name: 'HUB', pins: Array.from({ length: 7 }, (_, i) => `R${i + 1}.1`) },
    { name: 'VCC', pins: Array.from({ length: 6 }, (_, i) => `R${i + 1}.2`) },
    { name: 'GND', pins: ['R7.2'] },
  ],
};

test('places the NE555 blinker and the independent check finds nothing wrong', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog);
  assert.deepEqual(codes(circuit, placement), []);
});

test('the same circuit always gives the same board', () => {
  const circuit = loadFixture('ne555-blinker');
  assert.equal(JSON.stringify(placeCircuit(circuit, catalog)), JSON.stringify(placeCircuit(circuit, catalog)));
});

test('the 555 straddles the channel, notch left, pin 1 bottom-left and pin 8 above it', () => {
  const placement = placeCircuit(loadFixture('ne555-blinker'), catalog);
  const ic = placement.ics[0];
  const at = (n: number) => holeName(ic.pins.find((p) => p.number === n)!.hole);
  const cols = [0, 1, 2, 3].map((d) => ic.startCol + d);
  assert.deepEqual([1, 2, 3, 4].map(at), cols.map((c) => `f${c}`));
  assert.deepEqual([8, 7, 6, 5].map(at), cols.map((c) => `e${c}`));
});

test('single supply: + on both red rails, ground on both blue rails, leads on the top rails', () => {
  const placement = placeCircuit(loadFixture('ne555-blinker'), catalog);
  assert.deepEqual(placement.rails, { 'top+': 'VCC', 'top-': 'GND', 'bottom+': 'VCC', 'bottom-': 'GND' });
  assert.deepEqual(placement.supplies.map((s) => `${s.net}@${s.rail}`), ['VCC@top+', 'GND@top-']);
});

test('dual supply: +V on top red, -V on bottom red, ground on both blue rails', () => {
  const placement = placeCircuit(dualSupplyDivider, catalog);
  assert.deepEqual(placement.rails, { 'top+': 'VPOS', 'top-': 'GND', 'bottom+': 'VNEG', 'bottom-': 'GND' });
  assert.deepEqual(codes(dualSupplyDivider, placement), []);
});

test('a node with more legs than one strip holds is spread over linked strips', () => {
  const placement = placeCircuit(crowdedNode, catalog);
  assert.deepEqual(codes(crowdedNode, placement), []);
  assert.ok(placement.jumpers.some((j) => j.net === 'HUB' && j.purpose === 'link'));
});

// A resistor from the supply to one wire, and n more from that wire to ground: a bus with many
// pull-downs. Its legs fill strip after strip.
const pullDowns = (n: number): Circuit => {
  const downs = Array.from({ length: n }, (_, i) => `R${i + 1}`);
  return {
    format: 'circuitplan/circuit@0',
    title: `${n} resistors from one wire to ground`,
    supplies: [
      { net: 'VCC', volts: 5 },
      { net: 'GND', volts: 0 },
    ],
    parts: [...downs, 'R0'].map((ref) => ({ ref, kind: 'resistor' as const, value: '1k' })),
    nets: [
      { name: 'VCC', pins: ['R0.1'] },
      { name: 'X', pins: ['R0.2', ...downs.map((r) => `${r}.1`)] },
      { name: 'GND', pins: downs.map((r) => `${r}.2`) },
    ],
  };
};

for (const n of [13, 18]) {
  for (const wires of ['jumper', 'flat'] as const) {
    test(`${n} resistors on one wire are placed with ${wires} wires, each strip of the wire joined to the next`, () => {
      const circuit = pullDowns(n);
      const placement = placeCircuit(circuit, catalog, FULL_830, { wires });
      assert.deepEqual(codes(circuit, placement), []);
      assert.equal(placement.wires, wires === 'flat' ? 'flat' : undefined);
      assert.equal(placement.noFlat, undefined);
      // More strips than one, so links between them; every part is in the steps.
      assert.ok(placement.jumpers.filter((j) => j.net === 'X' && j.purpose === 'link').length >= 2);
      const steps = buildSteps(circuit, catalog, placement);
      assert.equal(steps.filter((s) => s.item).length, circuit.parts.length + placement.jumpers.length);
    });
  }
}

test('ten resistors on one wire, which always fitted, keep their board', () => {
  // Room kept in each strip for its wires is only tried when nothing fits without it.
  const placement = placeCircuit(pullDowns(10), catalog);
  assert.equal(placement.jumpers.length, 6);
  assert.deepEqual(codes(pullDowns(10), placement), []);
});

test('the 555 needs at most one wire more than its wiring forces', () => {
  // Forced: rail wires for pins 1, 4 and 8, the pin 2 to pin 6 link, and one wire each for
  // R1, R2 and C2, whose two pins sit on neighbouring chip strips or on the other side: 7.
  // Real body sizes cost one more: a 5 mm LED and a 5 mm electrolytic can't both sit on
  // the ground pin's strip, so one of them gets its own ground wire.
  const placement = placeCircuit(loadFixture('ne555-blinker'), catalog);
  assert.ok(placement.jumpers.filter((j) => j.purpose !== 'rail-bridge').length <= 8);
});

test('rail bridges use separate columns', () => {
  const placement = placeCircuit(loadFixture('ne555-blinker'), catalog);
  const cols = placement.jumpers.filter((j) => j.purpose === 'rail-bridge').map((j) => j.from.col);
  assert.equal(new Set(cols).size, cols.length);
});

test('fits on a half-size board too', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog, HALF_400);
  assert.deepEqual(codes(circuit, placement), []);
});

test('refuses a circuit that did not pass the checks', () => {
  const circuit = loadFixture('ne555-blinker');
  circuit.nets[0].pins.push('R1.3');
  assert.throws(() => placeCircuit(circuit, catalog), (e: unknown) => e instanceof PlacementError && e.code === 'INVALID_CIRCUIT');
});

// The checker must catch a board that was tampered with after placement.
const tampered = (edit: (p: Placement) => void) => {
  const circuit = loadFixture('ne555-blinker');
  const placement = structuredClone(placeCircuit(circuit, catalog));
  edit(placement);
  return codes(circuit, placement);
};

test('catches a missing jumper', () => {
  assert.ok(tampered((p) => (p.jumpers = p.jumpers.filter((j) => j.purpose !== 'link'))).includes('NET_SPLIT'));
});

test('catches a mirrored chip', () => {
  const found = tampered((p) => {
    for (const pin of p.ics[0].pins) pin.hole = { ...pin.hole, row: pin.hole.row === 'e' ? 'f' : 'e' };
  });
  assert.ok(found.includes('IC_PIN_MISPLACED'));
});

test('catches a leg moved into another net', () => {
  const found = tampered((p) => {
    const r3 = p.parts.find((x) => x.ref === 'R3')!;
    const vccPin = p.ics[0].pins.find((x) => x.name === 'VCC')!;
    r3.legs[0].hole = { kind: 'hole', col: vccPin.hole.col, row: 'b' };
  });
  assert.ok(found.includes('SHORT') || found.includes('BAD_SPAN') || found.includes('BAD_ORIENTATION'));
  assert.ok(found.includes('SHORT') || found.includes('NET_SPLIT'));
});

test('catches two things in one hole', () => {
  const found = tampered((p) => {
    const [a, b] = p.parts;
    b.legs[0].hole = { ...a.legs[0].hole };
  });
  assert.ok(found.includes('HOLE_TAKEN'));
});

test('catches a leg pushed in under a resistor lying flat', () => {
  const found = tampered((p) => {
    const resistor = p.parts.find((x) => x.kind === 'resistor' && x.legs[0].hole.row === x.legs[1].hole.row)!;
    const [a, b] = resistor.legs.map((l) => l.hole);
    const under = { kind: 'hole' as const, row: a.row, col: Math.min(a.col, b.col) + 1 };
    p.parts.find((x) => x.kind !== 'resistor')!.legs[0].hole = under;
  });
  assert.ok(found.includes('COVERED_HOLE'));
});

test('catches two parts whose bodies would sit inside each other', () => {
  // The LED and the electrolytic side by side in neighbouring holes: 5 mm bodies 2.54 mm apart.
  const found = tampered((p) => {
    const led = p.parts.find((x) => x.kind === 'led')!;
    const cap = p.parts.find((x) => x.kind === 'capacitor-polarized')!;
    led.legs[0].hole = { kind: 'hole', col: 30, row: 'h' };
    led.legs[1].hole = { kind: 'hole', col: 31, row: 'h' };
    cap.legs[0].hole = { kind: 'hole', col: 30, row: 'i' };
    cap.legs[1].hole = { kind: 'hole', col: 31, row: 'i' };
  });
  assert.ok(found.includes('BODIES_COLLIDE'));
});

test('no two bodies on the placed 555 touch, and each has some room', () => {
  const placement = placeCircuit(loadFixture('ne555-blinker'), catalog);
  const bodies = [
    ...placement.ics.map((ic) => chipFootprint(ic.startCol, ic.pins.length)),
    ...placement.parts.map((x) => partFootprint(x.kind, x.legs[0].hole, x.legs[1].hole)!),
  ];
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) assert.ok(footprintGap(bodies[i], bodies[j]) >= 0.05);
  }
});

test('catches a resistor bent tighter than it can go', () => {
  const found = tampered((p) => {
    const r = p.parts.find((x) => x.kind === 'resistor')!;
    const [a] = r.legs;
    r.legs[1].hole = { ...a.hole, col: a.hole.col + 1 };
  });
  assert.ok(found.includes('BAD_SPAN'));
});

// What two wires on an empty board cost beyond each one alone.
const together = (one: string, other: string): number => {
  const at = (name: string): Hole => ({ kind: 'hole', row: name[0] as RowLetter, col: Number(name.slice(1)) });
  const board = (...wires: string[]): Placement => ({
    board: HALF_400,
    rails: { 'top+': null, 'top-': null, 'bottom+': null, 'bottom-': null },
    supplies: [],
    ics: [],
    parts: [],
    beside: [],
    jumpers: wires.map((w, i) => ({ id: `W${i + 1}`, net: `N${i + 1}`, purpose: 'link', from: at(w.split('-')[0]), to: at(w.split('-')[1]) })),
  });
  return scorePlacement(board(one, other)) - scorePlacement(board(one)) - scorePlacement(board(other));
};

test('two wires that would go through each other cost more than apart', () => {
  // From holes next to each other along each other, or each over the end of the other: a wire is
  // low near its ends, so neither can stay over the other all along.
  assert.ok(together('g7-h17', 'g8-h18') > 0);
  assert.ok(together('d5-d25', 'c4-d6') > 0);
  // A short low wire under the middle of a long one, wires a hole apart, and two that cross near
  // their ends where one can still be lifted over the other, are clear.
  assert.equal(together('g18-h28', 'h23-j23'), 0);
  assert.equal(together('g7-g17', 'h7-h17'), 0);
  assert.equal(together('b15-f22', 'f21-b24'), 0);
});

test('a jumper wire never goes where the rail has a gap', () => {
  // The rail has no hole by columns 8, 14, 20 and on, nor by the two columns at each end of the
  // board; a wire end put there was drawn in the next hole, which another wire could have.
  for (const name of ['ne555-blinker']) {
    const circuit = loadFixture(name);
    const placement = placeCircuit(circuit, catalog);
    for (const j of placement.jumpers) for (const end of [j.from, j.to]) if (end.kind === 'rail') assert.ok(isRailHoleColumn(placement.board, end.col), `${name} ${j.id} by column ${end.col}`);
  }
  const placement = placeCircuit(loadFixture('ne555-blinker'), catalog);
  for (const col of [14, 1]) {
    const gap = { kind: 'rail', rail: 'top-', col } as const;
    const moved = { ...placement, jumpers: [...placement.jumpers.slice(1), { ...placement.jumpers[0], to: gap }] };
    assert.ok(verifyPlacement(loadFixture('ne555-blinker'), catalog, moved).some((i) => i.message.includes('where the rail has no hole')), `column ${col}`);
  }
});

// Every test circuit, on each board, with each kind of wire.
const everyBoard = (): { name: string; circuit: Circuit; placement: Placement }[] =>
  ['circuits', 'stress'].flatMap((d) => {
    const dir = new URL(`../../fixtures/${d}/`, import.meta.url);
    return readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'shorted-part.json')
      .flatMap((file) => {
        const circuit: Circuit = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
        return [FULL_830, HALF_400].flatMap((board) =>
          (['jumper', 'flat'] as const).flatMap((wires) => {
            try {
              return [{ name: `${file} on ${board.id}, ${wires}`, circuit, placement: placeCircuit(circuit, catalog, board, { wires }) }];
            } catch (e) {
              if (e instanceof PlacementError && e.code === 'NO_ROOM') return [];
              throw e;
            }
          }),
        );
      });
  });

test('no wire or lead of the supply ever ends where the rail has no hole, on either board', () => {
  let seen = 0;
  for (const { name, circuit, placement } of everyBoard()) {
    const steps = buildSteps(circuit, catalog, placement);
    const leads = steps.find((s) => s.title === 'Power on')!.power!.leads.map((l) => l.at);
    const ends = [...placement.jumpers.flatMap((j) => [j.from, j.to]), ...leads];
    for (const end of ends) if (end.kind === 'rail') assert.ok(isRailHoleColumn(placement.board, end.col), `${name}: ${end.rail} by column ${end.col}`);
    assert.deepEqual(verifyPlacement(circuit, catalog, placement), [], name);
    // The wires that bridge the top rails to the bottom ones go into the first two holes, past
    // the end of the circuit.
    const bridges = placement.jumpers.filter((j) => j.purpose === 'rail-bridge');
    const first = railColumns(placement.board).slice(0, 2);
    if (!placement.ics.some((ic) => ic.package.type === 'NANO' || ic.package.type === 'PICO')) {
      for (const j of bridges) assert.ok(first.includes(j.from.col) && j.to.col === j.from.col, `${name}: ${j.id} by column ${j.from.col}`);
      const used = [...placement.parts.flatMap((p) => p.legs.map((l) => l.hole.col)), ...placement.ics.flatMap((ic) => ic.pins.map((p) => p.hole.col))];
      if (bridges.length) assert.ok(Math.min(...used) > Math.max(...first), name);
    }
    seen++;
  }
  assert.ok(seen >= 40, `${seen} boards`);
});

// The sides of the middle where a rail has a wire in it, the one across the middle left out.
const sidesOf = (p: Placement, rail: RailName) =>
  new Set(p.jumpers.filter((j) => j.purpose !== 'rail-join').flatMap((j) => [j.from, j.to]).flatMap((e) => (e.kind === 'rail' && e.rail === rail ? [railSide(p.board, e.col)] : [])));

test('a rail used on both sides of the middle gets a wire across it, any other does not', () => {
  const dirs = ['circuits', 'stress'].map((d) => new URL(`../../fixtures/${d}/`, import.meta.url));
  const joined = new Set<string>();
  for (const dir of dirs) {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'shorted-part.json')) {
      for (const wires of ['jumper', 'flat'] as const) {
        const placement = placeCircuit(JSON.parse(readFileSync(new URL(file, dir), 'utf8')), catalog, undefined, { wires });
        for (const rail of RAILS) {
          const joins = placement.jumpers.filter((j) => j.purpose === 'rail-join' && j.from.kind === 'rail' && j.from.rail === rail);
          assert.equal(joins.length, sidesOf(placement, rail).size === 2 ? 1 : 0, `${file}, ${wires}: ${rail}`);
          for (const j of joins) {
            assert.deepEqual([j.from, j.to], [railHole(rail, RAIL_BREAK.left), railHole(rail, RAIL_BREAK.right)]);
            // From the fifth group of holes to the sixth, across the middle.
            const holes = railColumns(placement.board);
            assert.deepEqual([holes.indexOf(j.from.col), holes.indexOf(j.to.col)].map((i) => Math.floor(i / 5)), [4, 5]);
          }
          if (joins.length) joined.add(`${file} ${wires}`);
        }
        const others = placement.jumpers.filter((j) => j.purpose !== 'rail-join').flatMap((j) => [j.from, j.to]);
        assert.ok(!others.some((e) => e.kind === 'rail' && nearBreak(placement.board, e.col)), `${file}, ${wires}`);
      }
    }
  }
  assert.ok(joined.has('clock-module.json jumper') && joined.has('clock-module.json flat'));
  assert.ok(!joined.has('ne555-blinker.json jumper'));
});

test('the second check finds a rail whose two halves are not joined', () => {
  const circuit: Circuit = JSON.parse(readFileSync(new URL('../../fixtures/stress/clock-module.json', import.meta.url), 'utf8'));
  const placement = placeCircuit(circuit, catalog);
  const joins = placement.jumpers.filter((j) => j.purpose === 'rail-join');
  assert.equal(joins.length, 4);
  const without = (gone: typeof joins) => ({ ...placement, jumpers: placement.jumpers.filter((j) => !gone.includes(j)) });
  assert.ok(codes(circuit, without(joins)).includes('NET_SPLIT'));
  // On a board whose rails run on, the same wires can be left out, as the steps say.
  assert.deepEqual(codes(circuit, { ...without(joins), board: { ...placement.board, splitRails: false } }), []);
});

test('a half-size board has no break in its rails', () => {
  const placement = placeCircuit(loadFixture('two-led-flasher'), catalog, HALF_400);
  assert.ok(!placement.jumpers.some((j) => j.purpose === 'rail-join'));
});

test('no test circuit gets two jumper wires where one would go through the other', () => {
  const dirs = ['circuits', 'stress'].map((d) => new URL(`../../fixtures/${d}/`, import.meta.url));
  for (const dir of dirs) {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'shorted-part.json')) {
      const wires = placeCircuit(JSON.parse(readFileSync(new URL(file, dir), 'utf8')), catalog).jumpers.filter(arches);
      for (let i = 0; i < wires.length; i++) {
        for (let k = i + 1; k < wires.length; k++) {
          const [one, other] = [wires[i], wires[k]];
          assert.ok(!tangled(one.from, one.to, other.from, other.to), `${file}: ${pointKey(one.from)}-${pointKey(one.to)} and ${pointKey(other.from)}-${pointKey(other.to)}`);
        }
      }
    }
  }
});
