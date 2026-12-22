import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import { emptyCircuit } from '../../core/src/circuit.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { addPart, connectSupply, movePart } from '../../core/src/edit.ts';
import { duplicateParts, joinTouching, moveParts, partsIn, placeNext, roomAround, roomOf, touching } from '../src/check/arrange.ts';
import { drawSchematic } from '../src/check/schematic.ts';

const root = new URL('../../', import.meta.url);
const catalog = createCatalog(
  readdirSync(new URL('catalog/parts/', root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(`catalog/parts/${f}`, root), 'utf8'))),
  { minReviews: 2 },
);
const draw = (c: Circuit) => drawSchematic(c, catalog, true);
// What can be seen of the paper, under the tools.
const shown = { minX: -300, maxX: 300, minY: -150, maxY: 200 };

// Adds parts the way the Draw screen does: each beside the one before it.
function addAll(kinds: [Parameters<typeof addPart>[1], string?][]): Circuit {
  let c = emptyCircuit('Mine');
  let last: string | undefined;
  for (const [kind, id] of kinds) {
    const { circuit, ref } = addPart(c, kind, undefined, id, id ? catalog.entry(id)?.family : undefined, { x: 0, y: 0 });
    const alone = drawSchematic({ ...circuit, parts: circuit.parts.slice(-1), nets: [], supplies: [] }, catalog, true).parts[0];
    const before = draw(c).parts.find((g) => g.key === last);
    c = movePart(circuit, ref, placeNext(draw(c), roomAround(alone), shown, before));
    last = ref;
  }
  return c;
}

test('new parts go left to right beside the one before, then on a new row, never over another or under the tools', () => {
  const c = addAll([['resistor'], ['resistor'], ['resistor'], ['ic', 'NE555P'], ['capacitor'], ['resistor'], ['resistor'], ['resistor'], ['resistor']]);
  const d = draw(c);
  const at = (ref: string) => d.parts.find((g) => g.key === ref)!;
  assert.ok(at('R1').x < at('R2').x && at('R2').x < at('R3').x);
  assert.equal(at('R1').y, at('R2').y);
  const rooms = d.parts.map(roomOf);
  rooms.forEach((a, i) => rooms.slice(i + 1).forEach((b, j) => assert.ok(a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY, `${d.parts[i].key} and ${d.parts[i + j + 1].key}`)));
  for (const r of rooms) assert.ok(r.minY >= shown.minY, 'nothing above what is shown');
  // The part after the 555 did not fit in the row: it starts a second row at the left.
  assert.ok(at('C1').y > at('R1').y && at('C1').x === at('R1').x);
  assert.ok(at('R4').x > at('C1').x && at('R4').y === at('C1').y);
});

test('the first part goes at the top left of what is shown', () => {
  const c = addAll([['ic', 'NE555P']]);
  const room = roomOf(draw(c).parts[0]);
  assert.ok(room.minY >= shown.minY && room.minY < shown.minY + 10);
  assert.ok(room.minX >= shown.minX && room.minX < shown.minX + 10);
});

test('parts moved together all move by the same step, and their wires stay', () => {
  const c = connectSupply(addAll([['resistor'], ['resistor'], ['led']]), 'R1.1', 9);
  const d = draw(c);
  const from = ['R1', 'D1'].map((k): [string, { x: number; y: number }] => [k, { x: d.parts.find((g) => g.key === k)!.x, y: d.parts.find((g) => g.key === k)!.y }]);
  const moved = moveParts(c, from, { x: 40, y: -20 });
  assert.deepEqual(moved.nets, c.nets);
  for (const [k, p] of from) assert.deepEqual([moved.layout!.parts[k].x, moved.layout!.parts[k].y], [p.x + 40, p.y - 20]);
  assert.deepEqual(moved.layout!.parts.R2, c.layout!.parts.R2);
  assert.deepEqual(partsIn(draw(moved), { minX: from[0][1].x + 30, maxX: from[0][1].x + 50, minY: -1000, maxY: 1000 }), ['R1']);
});

test('one more of each selected part goes beside them, as they lie to each other, with no wires', () => {
  const c = connectSupply(addAll([['resistor'], ['led']]), 'R1.1', 9);
  const { circuit, refs } = duplicateParts(c, draw(c), ['R1', 'D1'], shown);
  assert.deepEqual(refs, ['R2', 'D2']);
  const d = draw(circuit);
  const at = (ref: string) => d.parts.find((g) => g.key === ref)!;
  assert.deepEqual([at('D2').x - at('R2').x, at('D2').y - at('R2').y], [at('D1').x - at('R1').x, at('D1').y - at('R1').y]);
  assert.ok(at('R2').x > at('D1').x);
  assert.equal(circuit.nets.length, c.nets.length);
  assert.deepEqual(touching(d, ['R2', 'D2']), []);
});

test('a leg put down on the end of another is joined to it, unless that joins two supplies', () => {
  // Two resistors on their side, R2 moved so that its first leg is on the second leg of R1.
  let c = emptyCircuit('Mine');
  c = addPart(c, 'resistor', '1k', undefined, undefined, { x: 0, y: 0 }).circuit;
  c = addPart(c, 'resistor', '1k', undefined, undefined, { x: 200, y: 0 }).circuit;
  c = { ...c, layout: { parts: { R1: { x: 0, y: 0, rot: 0 }, R2: { x: 200, y: 0, rot: 0 } } } };
  const there = movePart(c, 'R2', { x: 60, y: 0 });
  assert.deepEqual(touching(draw(there), ['R2']), [['R2.1', 'R1.2']]);
  const { circuit, joined } = joinTouching(there, ['R2'], catalog);
  assert.deepEqual(joined, [['R2.1', 'R1.2']]);
  assert.ok(circuit.nets.some((n) => n.pins.includes('R1.2') && n.pins.includes('R2.1')));
  // On plus and on ground: a short circuit, so nothing is joined.
  const supplied = connectSupply(connectSupply(there, 'R1.2', 9), 'R2.1', 0);
  const refused = joinTouching(supplied, ['R2'], catalog);
  assert.deepEqual(refused.short, ['R2.1', 'R1.2']);
  assert.equal(refused.circuit, supplied);
});
