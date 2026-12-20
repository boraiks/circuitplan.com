// A schematic read from a photo is drawn tidy: each part lying the way it lay in the photo (or, where
// the reading didn't say, the way its wires go), parts that nearly line up lined up so the wires
// between them are straight, and a part hanging from a wire to ground drawn as a straight stub with
// the ground mark straight under it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { legsOf, straighten } from '../../core/src/places.ts';
import { checkReading } from '../../core/src/reading.ts';
import type { Reading } from '../../core/src/reading.ts';
import { drawSchematic } from '../src/check/schematic.ts';
import type { Drawing } from '../src/check/schematic.ts';

const root = new URL('../../', import.meta.url);
const catalog = createCatalog(
  readdirSync(new URL('catalog/parts/', root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(`catalog/parts/${f}`, root), 'utf8'))),
  { minReviews: 2 },
);

const read = (r: Reading): Circuit => checkReading(r, catalog, { width: 1600, height: 1200 }).circuit;
const wireOf = (d: Drawing, a: string, b: string) => d.wires.find((w) => w.pins.includes(a) && w.pins.includes(b));

// The filter of the owner's photo: L2 and L3 in a row along the top, C7 coming in from the left, and
// three capacitors hanging from that row down to ground. The reading gave no turn for any of them,
// and their places are a little off, as places read off a photo are.
const filter = (): Reading => ({
  parts: [
    { ref: 'C7', kind: 'capacitor', value: '10n', x: 638, y: 232 },
    { ref: 'L2', kind: 'inductor', value: '1.2u', x: 706, y: 225 },
    { ref: 'L3', kind: 'inductor', value: '1.2u', x: 769, y: 221 },
    { ref: 'R5', kind: 'resistor', value: '50', x: 869, y: 217 },
    { ref: 'C8', kind: 'capacitor', value: '470p', x: 694, y: 400 },
    { ref: 'C9', kind: 'capacitor', value: '1000p', x: 747, y: 400 },
    { ref: 'C10', kind: 'capacitor', value: '470p', x: 803, y: 400 },
  ],
  nets: [
    { label: 'IN', pins: [{ ref: 'C7' }] },
    { pins: [{ ref: 'C7' }, { ref: 'L2' }, { ref: 'C8' }] },
    { pins: [{ ref: 'L2' }, { ref: 'L3' }, { ref: 'C9' }] },
    { pins: [{ ref: 'L3' }, { ref: 'R5' }, { ref: 'C10' }] },
    { label: 'GND', pins: [{ ref: 'C8' }, { ref: 'C9' }, { ref: 'C10' }, { ref: 'R5' }] },
  ],
  supplies: [{ label: 'GND', volts: 0 }],
});

test('a part hanging from a wire to ground is drawn upright, its wire straight down to it, the ground mark straight under it', () => {
  const c = read(filter());
  const d = drawSchematic(c, catalog);
  for (const ref of ['C8', 'C9', 'C10']) {
    const g = d.parts.find((x) => x.key === ref)!;
    // Upright, as in the photo, though the reading didn't say.
    assert.equal(g.pins[0].at.x, g.pins[1].at.x, `${ref} upright`);
    const [top, bottom] = [...g.pins].sort((p, q) => p.at.y - q.at.y);
    // Its wire up to the row is one straight line.
    const w = d.wires.find((x) => x.pins.includes(top.id))!;
    assert.equal(w.points.length, 2, `${ref}: ${JSON.stringify(w.points)}`);
    assert.equal(w.points[0].x, w.points[1].x, ref);
    // Ground straight under its lower leg, which points down.
    assert.equal(bottom.out.y, 1, ref);
    const mark = d.supplies.find((s) => s.pin === bottom.id);
    if (mark) assert.ok(mark.dir === 1 && !mark.side, `${ref} mark ${JSON.stringify(mark)}`);
    else assert.ok(d.wires.some((x) => x.pins.includes(bottom.id)), `${ref} on the ground line`);
  }
  // The row along the top is one row: the wires between its parts are straight.
  for (const [a, b] of [['C7.2', 'L2.1'], ['L2.2', 'L3.1'], ['L3.2', 'R5.1']]) {
    const w = wireOf(d, a, b) ?? wireOf(d, b, a);
    if (w) assert.equal(new Set(w.points.map((p) => p.y)).size, 1, `${a} to ${b}: ${JSON.stringify(w.points)}`);
  }
});

test('a part keeps the turn the reading gave it, whatever its wires say', () => {
  const r = filter();
  r.parts.find((p) => p.ref === 'C8')!.rotation = 0;
  const g = drawSchematic(read(r), catalog).parts.find((x) => x.key === 'C8')!;
  assert.equal(g.pins[0].at.y, g.pins[1].at.y);
  // And one the reading turned upright stays upright.
  const s = filter();
  s.parts.find((p) => p.ref === 'L2')!.rotation = 90;
  const l2 = drawSchematic(read(s), catalog).parts.find((x) => x.key === 'L2')!;
  assert.equal(l2.pins[0].at.x, l2.pins[1].at.x);
});

test('parts nearly in a row are put in one, and nearly under a leg, under it', () => {
  // Three resistors in a row, read a little off it, flat; a capacitor a little off the end of R1's leg.
  const pieces = [0, 1, 2].map((i) => ({ x: 0, y: 0, room: 'flat' as const })).concat([{ x: 0, y: 0, room: 'upright' as const }]);
  const places = [
    { x: 100, y: 100 },
    { x: 200, y: 110 },
    { x: 300, y: 90 },
    { x: 150, y: 200 },
  ];
  const legs = [legsOf('R1', 'resistor', 0), legsOf('R2', 'resistor', 0), legsOf('R3', 'resistor', 0), legsOf('C1', 'capacitor', 90)];
  const out = straighten(pieces, places, legs, [['R1.2', 'R2.1', 'C1.1'], ['R2.2', 'R3.1']]);
  // One row; the capacitor's middle under the end of R1's right leg (130), or of R2's left (170).
  assert.equal(new Set(out.slice(0, 3).map((p) => p.y)).size, 1);
  assert.ok([130, 170].includes(out[3].x), JSON.stringify(out));
  // Across, nothing moved; no part moves further than a few grid steps.
  out.slice(0, 3).forEach((p, i) => assert.equal(p.x, places[i].x));
  out.forEach((p, i) => assert.ok(Math.abs(p.x - places[i].x) + Math.abs(p.y - places[i].y) <= 40));
  // Too far off to be meant as one row: left where it is.
  const far = straighten(pieces.slice(0, 2), [{ x: 100, y: 100 }, { x: 200, y: 160 }], legs.slice(0, 2), [['R1.2', 'R2.1']]);
  assert.deepEqual(far, [{ x: 100, y: 100 }, { x: 200, y: 160 }]);
  // Nothing moves onto another part's room.
  const crowded = straighten(
    [{ x: 0, y: 0, room: 'flat' }, { x: 0, y: 0, room: 'flat' }, { x: 0, y: 0, room: 'flat' }],
    [{ x: 100, y: 100 }, { x: 200, y: 130 }, { x: 200, y: 100 }],
    [legsOf('R1', 'resistor', 0), legsOf('R2', 'resistor', 0), legsOf('R3', 'resistor', 0)],
    [['R1.2', 'R2.1']],
  );
  assert.deepEqual(crowded[1], { x: 200, y: 130 });
});

test('a circuit not read from a photo is drawn where its layout says', () => {
  const c = read(filter());
  const plain: Circuit = { ...c, layout: { ...c.layout!, seen: undefined, scale: undefined } };
  const d = drawSchematic(plain, catalog);
  for (const g of d.parts) assert.deepEqual({ x: g.x, y: g.y }, { x: plain.layout!.parts[g.part.ref].x, y: plain.layout!.parts[g.part.ref].y }, g.key);
});
