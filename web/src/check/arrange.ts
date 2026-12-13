// Where parts go on a drawing of one's own: a new one beside the one added before it, several
// moved together, and legs that land on each other's ends.

import type { Catalog } from '../../../core/src/catalog.ts';
import { wouldShortSupplies } from '../../../core/src/checks.ts';
import type { Circuit } from '../../../core/src/circuit.ts';
import { connectPins, duplicatePart, movePart } from '../../../core/src/edit.ts';
import { drawSchematic } from './schematic.ts';
import type { Box, Drawing, PartGeo, Pt } from './schematic.ts';

const GRID = 10;
const around = (a: Box, b: Box): Box => ({ minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY) });
const overlap = (a: Box, b: Box) => a.maxX > b.minX && a.minX < b.maxX && a.maxY > b.minY && a.minY < b.maxY;
const shift = (b: Box, p: Pt): Box => ({ minX: b.minX + p.x, maxX: b.maxX + p.x, minY: b.minY + p.y, maxY: b.maxY + p.y });

// A part with its legs, the room its wires start in and its name.
export function roomOf(g: PartGeo): Box {
  const b = g.pins.reduce<Box>((all, p) => around(all, { minX: p.at.x, maxX: p.at.x, minY: p.at.y, maxY: p.at.y }), g.box);
  const upright = !g.chip && g.rot % 180 === 90;
  const beside = upright || g.symbol === 'npn' || g.symbol === 'pnp';
  return { minX: b.minX - 24, maxX: b.maxX + (beside ? 56 : 24), minY: b.minY - (g.chip || upright ? 32 : 44), maxY: b.maxY + 32 };
}

// The same, around the middle of the part: what it takes wherever it goes.
export const roomAround = (g: PartGeo): Box => shift(roomOf(g), { x: -g.x, y: -g.y });

// Where a new part goes, with `room` around its middle. Beside the one added before it, to the
// right in the same row; at the right edge of what is shown, the next row starts at the left,
// under everything in this one. Without a part before it, the first free place from the top left.
// Never over another part, nor above what is shown, where the tools are.
export function placeNext(drawing: Drawing, room: Box, shown: Box, last?: Pt): Pt {
  const taken = drawing.parts.map(roomOf);
  const free = (p: Pt) => !taken.some((t) => overlap(t, shift(room, p)));
  const left = Math.ceil((shown.minX - room.minX) / GRID) * GRID;
  const right = Math.floor((shown.maxX - room.maxX) / GRID) * GRID;
  const top = Math.ceil((shown.minY - room.minY) / GRID) * GRID;
  let y = last ? Math.max(top, Math.round(last.y / GRID) * GRID) : top;
  let x = last ? Math.round(last.x / GRID) * GRID : left;
  for (let rows = 0; rows < 500; rows++) {
    for (let at = x; at <= Math.max(right, x); at += GRID) if (free({ x: at, y })) return { x: at, y };
    const row = taken.filter((t) => t.maxY > y + room.minY && t.minY < y + room.maxY);
    y = Math.max(y + GRID, Math.ceil((Math.max(...row.map((t) => t.maxY)) - room.minY) / GRID) * GRID);
    x = left;
  }
  return { x: left, y };
}

// One more of each of these parts, as they lie to each other, beside them where there is room.
// Gives the circuit with them and their references.
export function duplicateParts(c: Circuit, drawing: Drawing, keys: string[], shown: Box): { circuit: Circuit; refs: string[] } {
  const refs = [...new Set(keys.map((k) => k.split('/')[0]))].filter((r) => c.parts.some((p) => p.ref === r));
  const geos = drawing.parts.filter((g) => refs.includes(g.part.ref));
  if (!geos.length) return { circuit: c, refs: [] };
  const anchor = { x: geos[0].x, y: geos[0].y };
  const room = geos.map((g) => shift(roomOf(g), { x: -anchor.x, y: -anchor.y })).reduce(around);
  const spot = placeNext(drawing, room, shown, anchor);
  let out = c;
  const made: string[] = [];
  for (const ref of refs) {
    const g = geos.find((x) => x.part.ref === ref)!;
    const { circuit, ref: copy } = duplicatePart(out, ref, { x: spot.x + g.x - anchor.x, y: spot.y + g.y - anchor.y });
    out = circuit;
    made.push(copy);
  }
  return { circuit: out, refs: made };
}

// Parts moved together, each from where it was by the same step: one change, so one undo.
export const moveParts = (c: Circuit, from: [string, Pt][], by: Pt): Circuit => from.reduce((n, [key, p]) => movePart(n, key, { x: p.x + by.x, y: p.y + by.y }), c);

// Which of the parts that work either way round a drawing shows the other way round, by ref.
export const swapsIn = (d: Drawing): Record<string, boolean> => Object.fromEntries(d.parts.flatMap((g) => (g.swapped === undefined ? [] : [[g.part.ref, g.swapped]])));

// The circuit with each part with two legs that `d` shows the other way round put down that way
// round, so that its drawing starts from there. Only where it is: nothing else changes.
export function keepSwaps(c: Circuit, d: Drawing): Circuit {
  const turned = d.parts.filter((g) => g.swapped && !g.symbol && c.layout?.parts[g.part.ref]);
  if (!turned.length || !c.layout) return c;
  const parts = { ...c.layout.parts };
  for (const g of turned) parts[g.part.ref] = { ...parts[g.part.ref], rot: g.rot as 0 | 90 | 180 | 270 };
  return { ...c, layout: { ...c.layout, parts } };
}

// The parts whose middle is inside a box drawn on the paper.
export const partsIn = (drawing: Drawing, box: Box): string[] =>
  drawing.parts.filter((g) => g.x >= box.minX && g.x <= box.maxX && g.y >= box.minY && g.y <= box.maxY).map((g) => g.key);

// Legs of these parts whose ends are on the end of a leg of another part.
export function touching(drawing: Drawing, keys: string[]): [string, string][] {
  const mine = drawing.parts.filter((g) => keys.includes(g.key)).flatMap((g) => g.pins);
  const others = drawing.parts.filter((g) => !keys.includes(g.key) && !mine.some((p) => p.id.startsWith(`${g.part.ref}.`))).flatMap((g) => g.pins);
  return mine.flatMap((p) => others.filter((o) => o.at.x === p.at.x && o.at.y === p.at.y).map((o): [string, string] => [p.id, o.id]));
}

// A leg put down on the end of another leg is joined to it, as it looks. Not when that would join
// two supplies: then nothing changes, and `short` says which two legs.
export function joinTouching(c: Circuit, keys: string[], catalog: Catalog): { circuit: Circuit; joined: [string, string][]; short?: [string, string] } {
  let out = c;
  const joined: [string, string][] = [];
  for (const [a, b] of touching(drawSchematic(c, catalog, true), keys)) {
    if (wouldShortSupplies(out, a, b)) return { circuit: c, joined: [], short: [a, b] };
    const next = connectPins(out, a, b);
    if (next !== out) joined.push([a, b]);
    out = next;
  }
  return { circuit: out, joined };
}
