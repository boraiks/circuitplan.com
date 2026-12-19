// A schematic read from a photo is redrawn to look like the photo: supply and ground as lines where
// the photo had them, a chip's pins on the sides facing the parts they go to, its wires straight.
// Circuits with no photo are drawn as before.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { importSchematic } from '../../core/src/import.ts';
import { checkReading } from '../../core/src/reading.ts';
import type { Reading } from '../../core/src/reading.ts';
import { firstPlaces, sideCounts } from '../../core/src/places.ts';
import { moveParts, swapsIn } from '../src/check/arrange.ts';
import { drawSchematic, spaced } from '../src/check/schematic.ts';
import type { Box, Drawing, Pt } from '../src/check/schematic.ts';
import { stackedBetter } from '../src/check/seen.ts';

const root = new URL('../../', import.meta.url);
const catalog = createCatalog(
  readdirSync(new URL('catalog/parts/', root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(`catalog/parts/${f}`, root), 'utf8'))),
  { minReviews: 2 },
);

// A 555 blinker as a textbook draws it, in a picture twice as wide as it is tall: +9 V along the top
// with R1, the chip's 8 and 4 and R3 hanging from it, ground along the bottom, R1 and R2 above the
// timing capacitor on the left of the chip, the LED on its right.
const blinker = (): Reading => ({
  parts: [
    { ref: 'R1', kind: 'resistor', value: '1k', x: 270, y: 200, rotation: 90 },
    { ref: 'R2', kind: 'resistor', value: '68k', x: 270, y: 450, rotation: 90 },
    { ref: 'C1', kind: 'capacitor-polarized', value: '10u', x: 270, y: 850, rotation: 90 },
    { ref: 'C2', kind: 'capacitor', value: '100n', x: 470, y: 900, rotation: 90 },
    { ref: 'U1', kind: 'ic', partNumber: 'NE555', x: 420, y: 480 },
    { ref: 'R3', kind: 'resistor', value: '470', x: 650, y: 300, rotation: 90 },
    { ref: 'D1', kind: 'led', value: 'red', x: 650, y: 560, rotation: 90 },
  ],
  nets: [
    { label: '+9V', pins: [{ ref: 'R1' }, { ref: 'U1', number: 8 }, { ref: 'U1', number: 4 }, { ref: 'R3' }] },
    { label: 'GND', pins: [{ ref: 'C1', label: '-' }, { ref: 'U1', number: 1 }, { ref: 'C2' }] },
    { pins: [{ ref: 'R1' }, { ref: 'R2' }, { ref: 'U1', number: 7 }] },
    { pins: [{ ref: 'R2' }, { ref: 'C1', label: '+' }, { ref: 'U1', number: 6 }, { ref: 'U1', number: 2 }] },
    { pins: [{ ref: 'U1', number: 5 }, { ref: 'C2' }] },
    { pins: [{ ref: 'R3' }, { ref: 'D1', label: 'A' }] },
    { pins: [{ ref: 'D1', label: 'K' }, { ref: 'U1', number: 3 }] },
  ],
  supplies: [
    { label: '+9V', volts: 9 },
    { label: 'GND', volts: 0 },
  ],
});
const read = (): Circuit => checkReading(blinker(), catalog, { width: 1600, height: 800 }).circuit;
// The same circuit with nothing known of the photo, as a shared link has it.
const noPhoto = (c: Circuit): Circuit => ({ ...c, layout: { ...c.layout!, seen: undefined, scale: undefined } });

const segments = (points: Pt[]) => points.slice(1).map((p, i) => [points[i], p] as const);
const inside = (a: Pt, b: Pt, box: Box) =>
  a.y === b.y ? a.y > box.minY && a.y < box.maxY && Math.max(a.x, b.x) > box.minX && Math.min(a.x, b.x) < box.maxX : a.x > box.minX && a.x < box.maxX && Math.max(a.y, b.y) > box.minY && Math.min(a.y, b.y) < box.maxY;
const on = (p: Pt, [a, b]: readonly [Pt, Pt]) => (a.x === b.x ? p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y) : p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x));

// What would make the drawing say something the circuit doesn't: a leg on a wire that nothing
// reaches, a wire that doesn't end on its legs or slants, a wire through a part, a wire over the end
// of another wire's leg, two legs of different wires at one spot, a mark away from both its leg and
// a line of its own supply.
function wrong(c: Circuit, d: Drawing): string[] {
  const found: string[] = [];
  const netOf = new Map(c.nets.flatMap((n) => n.pins.map((p) => [p, n.name] as const)));
  const at = new Map(d.pins.map((p) => [p.id, p.at]));
  for (const w of d.wires) {
    if (JSON.stringify([w.points[0], w.points.at(-1)]) !== JSON.stringify(w.pins.map((p) => at.get(p)))) found.push(`${w.pins} ends away from its legs`);
    for (const [a, b] of segments(w.points)) {
      if (a.x !== b.x && a.y !== b.y) found.push(`${w.pins} slants`);
      for (const g of d.parts) if (inside(a, b, g.box)) found.push(`${w.pins} through ${g.key}`);
      for (const p of d.pins) if (netOf.get(p.id) !== w.net && on(p.at, [a, b])) found.push(`${w.pins} over ${p.id}`);
    }
  }
  d.pins.forEach((p, i) => d.pins.slice(0, i).forEach((q) => p.at.x === q.at.x && p.at.y === q.at.y && netOf.get(p.id) !== netOf.get(q.id) && found.push(`${p.id} on ${q.id}`)));
  const reached = new Set([...d.wires.flatMap((w) => w.pins), ...d.supplies.map((s) => s.pin)]);
  for (const n of c.nets) for (const p of n.pins) if ((n.pins.length > 1 || c.supplies.some((s) => s.net === n.name)) && !reached.has(p)) found.push(`${p} left open`);
  for (const s of d.supplies) {
    const leg = at.get(s.pin)!;
    const line = d.wires.some((w) => w.net === netOf.get(s.pin) && segments(w.points).some((l) => on(s.at, l)));
    if ((s.at.x !== leg.x || s.at.y !== leg.y) && !line) found.push(`mark of ${s.pin} away from its leg and its line`);
  }
  return found;
}

test('pins go evenly or as near their stretch as they can, in order and apart', () => {
  assert.deepEqual(spaced([undefined, undefined, undefined], 20, [-100, 100]), [-20, 0, 20]);
  assert.deepEqual(spaced([[-80, -60], undefined, [50, 90]], 20, [-100, 100]), [-60, 0, 50]);
  // Two that aim at one spot keep their order and their distance.
  assert.deepEqual(spaced([[30, 30], [30, 30]], 20, [-100, 100]), [10, 30]);
  // Never past the edge given, unless they don't fit.
  assert.deepEqual(spaced([[200, 200]], 20, [-40, 40]), [40]);
  assert.deepEqual(spaced([undefined, undefined, undefined, undefined], 40, [-20, 20]), [-60, -20, 20, 60]);
});

test("supply and ground of a circuit read from a photo are lines along the top and bottom, each with one mark", () => {
  const c = read();
  assert.ok(c.layout?.scale && c.layout.seen);
  const d = drawSchematic(c, catalog);
  assert.deepEqual(wrong(c, d), []);
  const plus = c.supplies.find((s) => s.volts > 0)!.net;
  const ground = c.supplies.find((s) => s.volts === 0)!.net;
  for (const [net, legs] of [[plus, 4], [ground, 3]] as const) {
    const wires = d.wires.filter((w) => w.net === net);
    assert.equal(wires.length, legs - 1, `${net} joins its legs with a line`);
    assert.equal(d.supplies.filter((s) => c.nets.find((n) => n.name === net)!.pins.includes(s.pin)).length, 1, `${net} has one mark`);
    // The line runs past every part, above them (below for ground).
    const y = wires[0].points[1].y;
    for (const w of wires) assert.ok(w.points.slice(1, -1).every((p) => p.y === y));
    for (const g of d.parts) assert.ok(net === plus ? y < g.box.minY : y > g.box.maxY, `${net} line clear of ${g.key}`);
  }
  // With nothing known of the photo, every leg has a mark of its own, as before.
  const plain = drawSchematic(noPhoto(c), catalog);
  assert.equal(plain.wires.filter((w) => w.net === plus || w.net === ground).length, 0);
  assert.equal(plain.supplies.length, 7);
});

test("a chip read from a photo has its pins on the sides facing the parts they go to, its wires straight", () => {
  const c = read();
  const d = drawSchematic(c, catalog);
  const pin = (id: string) => d.pins.find((p) => p.id === id)!;
  const side = (id: string) => {
    const { out } = pin(id);
    return out.x < 0 ? 'left' : out.x > 0 ? 'right' : out.y < 0 ? 'top' : 'bottom';
  };
  assert.deepEqual(
    ['DISCH', 'THRES', 'TRIG', 'OUT', 'VCC', 'RESET', 'GND', 'CONT'].map((n) => side(`U1.${n}`)),
    ['left', 'left', 'left', 'right', 'top', 'top', 'bottom', 'bottom'],
  );
  // DISCH meets the wire from R1 to R2 straight on, and THRES and TRIG the one from R2 to C1.
  const r1 = d.parts.find((g) => g.key === 'R1')!;
  const r2 = d.parts.find((g) => g.key === 'R2')!;
  const c1 = d.parts.find((g) => g.key === 'C1')!;
  assert.ok(pin('U1.DISCH').at.y >= r1.box.maxY && pin('U1.DISCH').at.y <= r2.box.minY);
  for (const n of ['THRES', 'TRIG']) assert.ok(pin(`U1.${n}`).at.y >= r2.box.maxY && pin(`U1.${n}`).at.y <= c1.box.minY, n);
  // Straight across to the wire between them, which it joins with a T.
  for (const n of ['DISCH', 'TRIG']) {
    const w = d.wires.find((x) => x.pins.includes(`U1.${n}`) && x.pins.some((p) => /^(R1|R2|C1)\./.test(p)))!;
    const from = w.pins[0] === `U1.${n}` ? w.points : [...w.points].reverse();
    assert.ok(from.length <= 3 && from[1].y === from[0].y && from[1].x === r1.x, `${n}: ${JSON.stringify(w.points)}`);
  }
  // A chip with nothing known of the photo has them by type, as before.
  const plain = drawSchematic(noPhoto(c), catalog).pins.find((p) => p.id === 'U1.DISCH')!;
  assert.equal(plain.out.x, 1);
});

test('pins the reading placed stay where it placed them', () => {
  const reading = blinker();
  reading.parts.find((p) => p.ref === 'U1')!.sides = { left: ['2', '6'], right: ['7', '3'], top: ['4', '8'], bottom: ['1', '5'] };
  const c = checkReading(reading, catalog, { width: 1600, height: 800 }).circuit;
  const d = drawSchematic(c, catalog);
  const u1 = d.parts.find((g) => g.key === 'U1')!;
  assert.deepEqual(
    Object.fromEntries(Object.entries(u1.chip!.sides).map(([s, pins]) => [s, pins!.map((p) => p.name)])),
    { left: ['TRIG', 'THRES'], right: ['DISCH', 'OUT'], top: ['RESET', 'VCC'], bottom: ['GND', 'CONT'] },
  );
  // Evenly, as drawn on the box.
  const left = u1.chip!.sides.left!.map((p) => p.at.y);
  assert.equal(left[1] - left[0], 20);
  assert.deepEqual(wrong(c, d), []);
});

test('while a part of a circuit read from a photo is dragged, the drawing stays sound, and dropping it changes nothing', () => {
  const c = read();
  const seen = (d: Drawing) => JSON.stringify({ wires: d.wires, dots: d.dots, supplies: d.supplies, pins: d.pins });
  for (const key of ['R1', 'D1', 'U1', 'C2']) {
    const start = drawSchematic(c, catalog).parts.find((g) => g.key === key)!;
    let was = swapsIn(drawSchematic(c, catalog));
    for (let i = 0; i < 24; i++) {
      const by = { x: Math.round(Math.cos(i / 4) * 12) * 10, y: Math.round(Math.sin(i / 4) * 12) * 10 };
      const moved = moveParts(c, [[key, { x: start.x, y: start.y }]], by);
      const shown = drawSchematic(moved, catalog, false, { was });
      was = swapsIn(shown);
      const reached = new Set([...shown.wires.flatMap((w) => w.pins), ...shown.supplies.map((s) => s.pin)]);
      for (const n of moved.nets) for (const p of n.pins) assert.ok(reached.has(p), `${key} by ${JSON.stringify(by)}: ${p} left open`);
      assert.equal(seen(shown), seen(drawSchematic(moved, catalog, false, { was: swapsIn(shown) })), `${key} by ${JSON.stringify(by)}`);
    }
  }
});

test('a netlist has no layout of its own: its parts are drawn as any circuit is', () => {
  const file = 'ne555-astable.cir';
  const c = importSchematic([{ name: file, text: readFileSync(new URL(`fixtures/files/${file}`, root), 'utf8') }], catalog).circuit;
  assert.equal(c.layout?.scale, undefined);
  assert.equal(drawSchematic(c, catalog).wires.filter((w) => c.supplies.some((s) => s.net === w.net)).length, 0);
});

test("a chip gets the room its pins need, and moves off a small part rather than the part off it", () => {
  // A 555 by type: four pins down its left, two on its right, one on top, one at the bottom.
  const pins = catalog.entry('NE555P')!.pins;
  assert.deepEqual(sideCounts(pins, undefined), { left: 4, right: 2, top: 1, bottom: 1 });
  assert.deepEqual(sideCounts(pins, { top: ['VCC', 'RESET'] }), { left: 3, right: 2, top: 2, bottom: 1 });
  const { places, clear } = firstPlaces(
    [
      { x: 100, y: 100, room: 'upright' },
      { x: 200, y: 100, room: 'upright' },
      { x: 150, y: 120, room: 'chip', sides: sideCounts(pins, undefined) },
    ],
    { x: 1, y: 1 },
  );
  assert.ok(clear);
  // The two resistors stay in their row; the chip moves until it is clear of both.
  assert.deepEqual(places.slice(0, 2), [{ x: 200, y: 200 }, { x: 300, y: 200 }]);
  // Clear of both: a resistor needs 50 by 44 around it, this chip 200 by 180.
  for (const r of places.slice(0, 2)) assert.ok(Math.abs(places[2].x - r.x) >= 125 || Math.abs(places[2].y - r.y) >= 112, JSON.stringify(places));
});

test('the photo and the drawing go one above the other where that shows both bigger', () => {
  // Two wide pictures in a wide place: side by side each is a narrow strip.
  assert.equal(stackedBetter(2, 2.5, { w: 900, h: 700 }), true);
  // A tall photo and a tall drawing: side by side.
  assert.equal(stackedBetter(0.75, 0.9, { w: 900, h: 700 }), false);
  // A square photo and a wide drawing in a squarish place: the drawing decides.
  assert.equal(stackedBetter(1.33, 3, { w: 660, h: 600 }), true);
});

test('a long name at a wire is written on lines, and the drawing knows all it takes up', () => {
  const c = read();
  const long = { ...c, terminals: [{ name: 'Switching signal from microcontroller', pin: 'U1.OUT' }] };
  const d = drawSchematic(long, catalog);
  assert.deepEqual(d.terminals[0].names, ['Switching signal', 'from', 'microcontroller']);
  // Everything drawn is inside what it says it takes up.
  for (const g of d.parts) assert.ok(g.box.minX >= d.ink.minX && g.box.maxX <= d.ink.maxX && g.box.minY >= d.ink.minY && g.box.maxY <= d.ink.maxY, g.key);
  for (const w of d.wires) for (const p of w.points) assert.ok(p.x >= d.ink.minX && p.x <= d.ink.maxX && p.y >= d.ink.minY && p.y <= d.ink.maxY);
});
