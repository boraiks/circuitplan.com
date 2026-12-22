import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { FULL_830, HALF_400, flatLine, hole, pointKey, railHole } from '../src/board.ts';
import type { Point } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { FlatRouter } from '../src/flat.ts';
import { placeCircuit } from '../src/place.ts';
import type { Placement } from '../src/place.ts';
import { buildSteps, groupOrder } from '../src/steps.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const stress = new URL('../../fixtures/stress/', import.meta.url);
const circuits = new URL('../../fixtures/circuits/', import.meta.url);
const all: [string, Circuit][] = [
  ...readdirSync(circuits)
    .filter((f) => f.endsWith('.json'))
    .map((f): [string, Circuit] => [f, JSON.parse(readFileSync(new URL(f, circuits), 'utf8'))]),
  ...readdirSync(stress)
    .filter((f) => f.endsWith('.json') && f !== 'shorted-part.json')
    .map((f): [string, Circuit] => [`stress/${f}`, JSON.parse(readFileSync(new URL(f, stress), 'utf8'))]),
];

// Each test circuit laid out for flat wires, once.
const flat = new Map(all.map(([name, circuit]) => [name, placeCircuit(circuit, catalog, FULL_830, { wires: 'flat' })]));

// An empty board, for the router on its own: nothing taken, no bodies.
const emptyRouter = (taken: Set<string> = new Set()) => new FlatRouter(FULL_830, (p: Point) => (taken.has(pointKey(p)) ? undefined : 0.15), []);

test('a board asked for with flat wires has flat wires on the breadboard, or only jumper wires and says why', () => {
  for (const [name, circuit] of all) {
    const placement = flat.get(name)!;
    const paths = placement.jumpers.filter((j) => j.path).length;
    if (placement.noFlat) {
      assert.equal(paths, 0, `${name}: no flat wire among the jumper wires`);
      assert.equal(placement.wires, undefined, name);
    } else {
      assert.equal(placement.wires, 'flat', name);
      // Only the wires from a board beside the breadboard are jumper wires: they need a pin at each end.
      for (const j of placement.jumpers) assert.equal(!j.path, j.purpose === 'board', `${name} ${j.id}`);
    }
    assert.deepEqual(verifyPlacement(circuit, catalog, placement), [], name);
  }
});

test('every test circuit gets flat wires', () => {
  assert.deepEqual(
    all.filter(([name]) => flat.get(name)!.noFlat).map(([name]) => name),
    [],
  );
});

test("where a row of chips fills the board, a flat wire goes round its end over the bridges between the rails", () => {
  // The clock module's first chip starts right after the two columns of the bridges, and a part
  // stands right after it: its own pins are joined round its left end, across both bridges.
  const placement = flat.get('stress/clock-module.json')!;
  assert.equal(placement.wires, 'flat');
  const bridges = placement.jumpers.filter((j) => j.purpose === 'rail-bridge');
  assert.deepEqual(bridges.map((j) => j.from.col), [3, 4]);
  const round = placement.jumpers.filter((j) => j.purpose === 'link' && flatLine(j.from, j.path!, j.to).some((c) => c.col < 3));
  assert.ok(round.length > 0);
  // The bridges still go straight from rail to rail, and come after the other wires.
  for (const j of bridges) assert.deepEqual(j.path, []);
  assert.deepEqual(placement.jumpers.map((j) => j.id), placement.jumpers.map((_, i) => `W${i + 1}`));
  assert.ok(placement.jumpers.findIndex((j) => j.purpose === 'rail-bridge') > placement.jumpers.findLastIndex((j) => j.purpose === 'link' || j.purpose === 'rail-tap'));
});

test("with flat wires, an Arduino's wires are jumper wires and go in last, after the parts", () => {
  // With a second LED, so that the ground is on a rail and flat wires go to it.
  const blink = all.find(([n]) => n === 'arduino-blink.json')![1];
  const ground = blink.nets.find((n) => n.pins.includes('U1.GND'))!;
  const circuit: Circuit = {
    ...blink,
    layout: undefined,
    parts: [...blink.parts, { ref: 'R2', kind: 'resistor', value: '330' }, { ref: 'D2', kind: 'led', value: 'green' }],
    nets: [...blink.nets.map((n) => (n === ground ? { ...n, pins: [...n.pins, 'D2.K'] } : n)), { name: 'D12', pins: ['U1.D12', 'R2.1'] }, { name: 'M2', pins: ['R2.2', 'D2.A'] }],
  };
  const placement = placeCircuit(circuit, catalog, FULL_830, { wires: 'flat' });
  assert.equal(placement.wires, 'flat');
  const fromBoard = placement.jumpers.filter((j) => j.purpose === 'board');
  assert.equal(fromBoard.length, 3);
  assert.ok(fromBoard.every((j) => !j.path));
  assert.ok(placement.jumpers.some((j) => j.path));
  const steps = buildSteps(circuit, catalog, placement);
  const groups = steps.map((s) => s.group);
  assert.ok(groups.lastIndexOf('Wires') < groups.indexOf('Parts'));
  assert.ok(groups.lastIndexOf('Parts') < groups.indexOf('Jumpers'));
  assert.deepEqual(groupOrder(steps), ['Kit', 'Power', 'Chips', 'Wires', 'Parts', 'Jumpers', 'Check']);
  const d13 = steps.find((s) => s.title === 'Wire U1 pin D13')!;
  assert.equal(d13.group, 'Jumpers');
  assert.match(d13.detail, /^Jumper wire/);
  // The parts are in by then, so the strip is named by what is in it.
  assert.match(d13.notes[1], /the strip of R1/);
  const kit = steps[0].kit!.map((k) => k.label);
  assert.ok(kit.includes('Flat wire') && kit.includes('Jumper wire'), kit.join(', '));
});

test('where flat wires do not fit, the board is the one laid out for jumper wires', () => {
  // The counter on a half-size board: no room to move its chips apart for the wires.
  const counter = all.find(([n]) => n === 'stress/seven-segment-counter.json')![1];
  const half = placeCircuit(counter, catalog, HALF_400, { wires: 'flat' });
  assert.match(half.noFlat!, /too crowded/);
  const { noFlat, ...rest } = half;
  assert.ok(noFlat);
  assert.deepEqual(rest, placeCircuit(counter, catalog, HALF_400));
  assert.ok(half.jumpers.every((j) => !j.path));
  assert.deepEqual(verifyPlacement(counter, catalog, half), []);
});

test('on a crowded board the chips move apart to make room for flat wires', () => {
  // On a full-size board the counter's chips sit three columns apart for jumper wires.
  const counter = all.find(([n]) => n === 'stress/seven-segment-counter.json')![1];
  const gaps = (p: Placement) => p.ics.slice(1).map((ic, i) => ic.startCol - p.ics[i].startCol - p.ics[i].pins.length / 2);
  assert.deepEqual(gaps(placeCircuit(counter, catalog)), [3, 3]);
  const placement = flat.get('stress/seven-segment-counter.json')!;
  assert.equal(placement.wires, 'flat');
  assert.ok(gaps(placement).every((g) => g > 3), JSON.stringify(gaps(placement)));
});

test('a flat wire runs along rows and columns from end to end, and straight out of a rail', () => {
  for (const [name] of all) {
    for (const j of flat.get(name)!.jumpers.filter((x) => x.path)) {
      const line = flatLine(j.from, j.path!, j.to);
      for (let i = 1; i < line.length; i++) {
        assert.ok(line[i].col === line[i - 1].col || line[i].y === line[i - 1].y, `${name} ${j.id} runs on a slant`);
      }
      // One across the middle of a rail lies along it.
      if (j.purpose === 'rail-join') {
        assert.deepEqual(j.path, []);
        continue;
      }
      if (j.from.kind === 'rail') assert.equal(line[1].col, j.from.col, `${name} ${j.id} leaves its rail straight`);
      if (j.to.kind === 'rail') assert.equal(line[line.length - 2].col, j.to.col, `${name} ${j.id} goes into its rail straight`);
    }
  }
});

test('jumper wires are laid out as before when flat ones are not asked for', () => {
  for (const [name, circuit] of all) {
    const placement = placeCircuit(circuit, catalog);
    assert.equal(placement.wires, undefined, name);
    assert.equal(placement.noFlat, undefined, name);
    assert.ok(
      placement.jumpers.every((j) => !j.path),
      name,
    );
  }
});

test('the same circuit always gets the same flat wires', () => {
  const circuit = loadFixture('ne555-blinker');
  assert.deepEqual(placeCircuit(circuit, catalog, FULL_830, { wires: 'flat' }), flat.get('ne555-blinker.json'));
});

test('the router goes straight along a row when it can, and around a taken hole when not', () => {
  const straight = emptyRouter().route(hole(5, 'c'), hole(10, 'c'))!;
  assert.deepEqual(straight.corners, []);
  assert.equal(straight.length, 5);
  assert.deepEqual(
    straight.under.map(pointKey),
    ['c6', 'c7', 'c8', 'c9'],
  );

  const around = emptyRouter(new Set(['c7'])).route(hole(5, 'c'), hole(10, 'c'))!;
  assert.ok(around.corners.length >= 2, 'it bends to get round');
  assert.ok(!around.under.some((p) => pointKey(p) === 'c7'), 'never over the taken hole');
});

test('the router uses the lanes between the rails and the rows, and comes straight out of a rail', () => {
  const tap = emptyRouter().route(hole(5, 'a'), railHole('top+', 5))!;
  assert.deepEqual(tap.corners, []);
  // It passes over the other rail's hole in that column.
  assert.deepEqual(tap.under.map(pointKey), ['top-:5']);
  // Columns 8 and 1 have no rail hole next to them.
  assert.equal(emptyRouter().route(hole(8, 'a'), railHole('top+', 8)), undefined);
  assert.equal(emptyRouter().route(hole(1, 'a'), railHole('top+', 1)), undefined);
  // Along row a would cover its holes; the lane above it is free.
  const link = emptyRouter().route(hole(3, 'a'), hole(9, 'a'))!;
  assert.deepEqual(link.corners, []);
  const busy = emptyRouter(new Set(['a5'])).route(hole(3, 'a'), hole(9, 'a'))!;
  assert.deepEqual(busy.corners, [
    { col: 3, y: -1 },
    { col: 9, y: -1 },
  ]);
});

test('a flat wire can cross another one, but never lie along it or bend on it', () => {
  const router = emptyRouter();
  const down = router.route(hole(8, 'a'), hole(8, 'e'))!;
  router.lay(down);
  const across = router.route(hole(5, 'c'), hole(11, 'c'))!;
  assert.equal(across.crossings, 1);
  assert.deepEqual(across.corners, []);
  router.lay(across);
  // A third one can't go through where two already cross.
  const third = router.route(hole(7, 'b'), hole(9, 'd'));
  assert.ok(third, 'it finds another way');
  assert.ok(!third!.under.some((p) => pointKey(p) === 'c8'), 'not through the crossing');
});

test('the router passes straight under a lying part, but never along it or bending there', () => {
  // A resistor lying along row d from d4 to d8: its legs are in d4 and d8.
  const legs = new Set(['d4', 'd8']);
  const router = new FlatRouter(FULL_830, (p: Point) => (legs.has(pointKey(p)) ? undefined : 0.15), [], [[hole(4, 'd'), hole(8, 'd')]]);
  const across = router.route(hole(6, 'c'), hole(6, 'e'))!;
  assert.deepEqual(across.corners, [], 'straight down under it');
  // From c5 to e7 it can't bend under the part, so it bends above or below it.
  const corner = router.route(hole(5, 'c'), hole(7, 'e'))!;
  assert.ok(corner.corners.every((c) => c.y !== 3), JSON.stringify(corner.corners));
  // Along row d, between the legs, it goes round instead.
  const along = router.route(hole(5, 'd'), hole(7, 'd'));
  assert.ok(!along || along.corners.length > 0);
  assert.ok(!along || !along.under.some((p) => pointKey(p) === 'd6'));
});

test('a flat wire that ends at the rim of a standing part leaves from under it at once', () => {
  // A lamp over d18 and d20 stands over c19 as well. A wire from c19 can't run on along row c
  // under its rim: it leaves up the column.
  const lamp = { shape: 'circle', x: 19, z: 3, r: 1.1 } as const;
  const legs = new Set(['d18', 'd20']);
  const router = new FlatRouter(FULL_830, (p: Point) => (legs.has(pointKey(p)) ? undefined : 0.15), [lamp]);
  const route = router.route(hole(19, 'c'), hole(22, 'c'))!;
  assert.deepEqual(route.corners.slice(0, 1), [{ col: 19, y: 1 }], JSON.stringify(route.corners));

  // On a board: a lamp, and a microphone, whose body covers the holes round its legs.
  const boards: [Circuit, typeof FULL_830][] = [
    [
      {
        format: 'circuitplan/circuit@0',
        title: 'A lamp beside a chip',
        supplies: [
          { net: 'VCC', volts: 9 },
          { net: 'GND', volts: 0 },
        ],
        parts: [
          { ref: 'U1', kind: 'ic', part: 'LF353N' },
          { ref: 'LA1', kind: 'lamp' },
          { ref: 'TH1', kind: 'thermistor' },
        ],
        nets: [
          { name: 'VCC', pins: [] },
          { name: 'GND', pins: ['U1.OUT B', 'LA1.2'] },
          { name: 'N1', pins: ['LA1.1', 'TH1.2'] },
          { name: 'N2', pins: ['U1.IN B+', 'U1.V+', 'TH1.1'] },
        ],
      },
      FULL_830,
    ],
    [
      {
        format: 'circuitplan/circuit@0',
        title: 'Two microphones',
        supplies: [
          { net: 'VCC', volts: 3.3 },
          { net: 'GND', volts: 0 },
        ],
        parts: [
          { ref: 'TH1', kind: 'thermistor' },
          { ref: 'R1', kind: 'resistor', value: '220' },
          { ref: 'MK1', kind: 'microphone' },
          { ref: 'C1', kind: 'capacitor', value: '10n' },
          { ref: 'MK2', kind: 'microphone' },
          { ref: 'TH2', kind: 'thermistor' },
        ],
        nets: [
          { name: 'VCC', pins: ['R1.2', 'C1.1', 'TH2.1'] },
          { name: 'GND', pins: ['TH1.1', 'MK2.-'] },
          { name: 'N1', pins: ['C1.2', 'MK2.+'] },
          { name: 'N2', pins: ['TH1.2', 'MK1.-', 'TH2.2'] },
          { name: 'N3', pins: ['R1.1', 'MK1.+'] },
        ],
      },
      HALF_400,
    ],
  ];
  for (const [circuit, board] of boards) {
    const placement = placeCircuit(circuit, catalog, board, { wires: 'flat' });
    assert.equal(placement.noFlat, undefined, circuit.title);
    assert.deepEqual(verifyPlacement(circuit, catalog, placement), [], circuit.title);
  }
});

test('a part lying over a flat wire says so, and the second check lets a wire pass straight under it only', () => {
  // A resistor lying along a row with a flat wire passing straight under it, up or down a column
  // and on for more than a row past it, on any of the test boards.
  const found = all.flatMap(([name, circuit]) => {
    const placement = flat.get(name)!;
    return buildSteps(circuit, catalog, placement).flatMap((step) => {
      const r = step.item?.type === 'part' ? placement.parts.find((p) => p.ref === step.item!.id) : undefined;
      if (!r || r.legs[0].hole.kind !== 'hole' || r.legs[1].hole.kind !== 'hole' || r.legs[0].hole.row !== r.legs[1].hole.row) return [];
      const y = flatLine(r.legs[0].hole, [], r.legs[0].hole)[0].y;
      const [left, right] = r.legs.map((l) => l.hole.col).sort((a, b) => a - b);
      return placement.jumpers.flatMap((under) => {
        if (!under.path) return [];
        const line = flatLine(under.from, under.path, under.to);
        const k = line.findIndex((a, i) => i + 1 < line.length && a.col === line[i + 1].col && a.col > left + 1 && a.col < right && Math.min(a.y, line[i + 1].y) < y - 1 && Math.max(a.y, line[i + 1].y) > y + 1);
        return k < 0 ? [] : [{ circuit, placement, step, r, y, under, k, col: line[k].col, up: Math.sign(line[k + 1].y - line[k].y) }];
      });
    });
  });
  assert.ok(found.length > 0, 'a test board has a resistor lying over a flat wire');
  const { circuit, placement, step, r, y, under, k, col, up } = found[0];
  assert.ok(step.notes.includes('It lies on top of the flat wire under it.'), step.notes.join(' '));
  // That wire made to jog along under it: along its column to the resistor's row, one hole along,
  // a row on and back, and on along its column.
  const jog = [
    { col, y },
    { col: col - 1, y },
    { col: col - 1, y: y + up },
    { col, y: y + up },
  ];
  const path = [...under.path!.slice(0, k), ...jog, ...under.path!.slice(k)];
  const wrong = verifyPlacement(circuit, catalog, { ...placement, jumpers: placement.jumpers.map((j) => (j === under ? { ...j, path } : j)) });
  assert.ok(wrong.some((i) => i.code === 'FLAT_WIRE' && i.message.includes(`under ${r.ref}`)), JSON.stringify(wrong));
});

test('no flat wire on the test boards winds', () => {
  // A bend costs the router as much as three pitches of wire, and the nets that reach furthest are
  // laid first: with a bend at a pitch and a half and the nets in their order, the counter had a
  // wire with six bends.
  const most = Math.max(...[...flat.values()].flatMap((p) => p.jumpers.map((j) => j.path?.length ?? 0)));
  assert.ok(most <= 4, `a flat wire bends ${most} times`);
});

// A flat placement with one thing made wrong.
const firstLight = (): { circuit: Circuit; placement: Placement } => {
  const circuit = loadFixture('first-light');
  return { circuit, placement: placeCircuit(circuit, catalog, FULL_830, { wires: 'flat' }) };
};

test('the second check finds a flat wire lying over a lead', () => {
  const { circuit, placement } = firstLight();
  const tap = placement.jumpers.find((j) => j.path && j.from.kind === 'hole' && j.to.kind === 'rail')!;
  const leg = placement.parts.flatMap((p) => p.legs.map((l) => l.hole))[0];
  const { col } = tap.from as { col: number };
  // Down to the leg's row, along it over the leg, then back up and along the lane to the rail.
  const far = leg.col + (leg.col >= col ? 1 : -1);
  const rowYOfLeg = { a: 0, b: 1, c: 2, d: 3, e: 4, f: 7, g: 8, h: 9, i: 10, j: 11 }[leg.row];
  const bad = { ...tap, path: [{ col, y: rowYOfLeg }, { col: far, y: rowYOfLeg }, { col: far, y: -1 }, { col: (tap.to as { col: number }).col, y: -1 }] };
  const wrong = verifyPlacement(circuit, catalog, { ...placement, jumpers: placement.jumpers.map((j) => (j === tap ? bad : j)) });
  assert.ok(
    wrong.some((i) => i.code === 'FLAT_WIRE' && i.message.includes(`lies over ${leg.row}${leg.col}`)),
    JSON.stringify(wrong),
  );
});

test('the second check finds a flat wire on a slant, and two lying along each other', () => {
  const { circuit, placement } = firstLight();
  const tap = placement.jumpers.find((j) => j.path && j.from.kind === 'hole')!;
  const slant = { ...tap, path: [{ col: tap.from.col + 2, y: 1.5 }] };
  const wrong = verifyPlacement(circuit, catalog, { ...placement, jumpers: placement.jumpers.map((j) => (j === tap ? slant : j)) });
  assert.ok(wrong.some((i) => i.code === 'FLAT_WIRE'));

  const twice = verifyPlacement(circuit, catalog, { ...placement, jumpers: [...placement.jumpers, { ...tap, id: 'W99' }] });
  assert.ok(twice.some((i) => i.code === 'FLAT_WIRE' && i.message.includes('lie along each other')));
});

test('the steps name flat wires, their length and their bends', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog, FULL_830, { wires: 'flat' });
  const steps = buildSteps(circuit, catalog, placement);
  const wires = steps.filter((s) => s.item?.type === 'jumper');
  assert.ok(wires.length > 0);
  for (const s of wires) {
    assert.match(s.detail, /^Flat wire, .+, \d+ mm$/);
    assert.ok(s.notes.some((n) => /^It lies flat, (straight|with one bend|with \d+ bends), \d+ mm from hole to hole\.$/.test(n)), s.notes.join(' '));
  }
  // How to bend one is said once, on the first.
  assert.equal(wires.filter((s) => s.notes.some((n) => n.startsWith('Bend its ends'))).length, 1);
  assert.ok(wires[0].notes.some((n) => n.startsWith('Bend its ends')));
  assert.ok(steps[0].kit!.some((k) => k.kind === 'wire' && k.label === 'Flat wire'));
});
