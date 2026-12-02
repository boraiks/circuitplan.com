// Turns a circuit (with the layout read from the image) into a clean schematic drawing:
// part symbols where they sat in the image, supply pins as +V / ground marks, and every
// other net drawn as straight wires along a minimum spanning tree of its pins.
// Units are schematic units: one grid step = 10.

import type { Circuit, Part } from '../../../core/src/circuit.ts';
import type { Catalog } from '../../../core/src/catalog.ts';

export interface Pt {
  x: number;
  y: number;
}

type Side = 'left' | 'right' | 'top' | 'bottom';
const SIDE_OUT: Record<Side, Pt> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface PinGeo {
  id: string; // "R1.1", "U1.VCC"
  at: Pt; // end of the pin, where wires attach
  out: Pt; // unit direction pointing away from the body
  name: string;
  number?: number;
}

export interface PartGeo {
  part: Part;
  x: number;
  y: number;
  rot: number;
  pins: PinGeo[];
  box: Box;
  // Chips only: the symbol's box (unrotated, centred on x, y) and pins per side.
  chip?: { w: number; h: number; sides: Partial<Record<Side, PinGeo[]>> };
}

export interface Wire {
  net: string;
  pins: [string, string]; // the two pins this wire joins
  points: Pt[];
  doubt?: number; // index into circuit.doubts
}

export interface SupplyMark {
  pin: string;
  at: Pt;
  kind: 'pos' | 'gnd' | 'neg';
  label: string;
}

export interface Drawing {
  parts: PartGeo[];
  pins: PinGeo[];
  wires: Wire[];
  dots: Pt[];
  supplies: SupplyMark[];
  view: Box;
}

// Pin layout of two-legged symbols, drawn along +x before rotation.
const TWO_PIN: Record<string, { names: [string, string]; half: number; body: Box }> = {
  resistor: { names: ['1', '2'], half: 30, body: { minX: -20, maxX: 20, minY: -8, maxY: 8 } },
  capacitor: { names: ['1', '2'], half: 20, body: { minX: -5, maxX: 5, minY: -12, maxY: 12 } },
  'capacitor-polarized': { names: ['+', '-'], half: 20, body: { minX: -6, maxX: 6, minY: -12, maxY: 12 } },
  led: { names: ['A', 'K'], half: 20, body: { minX: -9, maxX: 9, minY: -10, maxY: 10 } },
  diode: { names: ['A', 'K'], half: 20, body: { minX: -9, maxX: 9, minY: -10, maxY: 10 } },
};

const rotate = (p: Pt, rot: number): Pt => {
  switch (((rot % 360) + 360) % 360) {
    case 90:
      return { x: -p.y, y: p.x };
    case 180:
      return { x: -p.x, y: -p.y };
    case 270:
      return { x: p.y, y: -p.x };
    default:
      return { x: p.x, y: p.y };
  }
};

const boxOf = (pts: Pt[]): Box => ({
  minX: Math.min(...pts.map((p) => p.x)),
  maxX: Math.max(...pts.map((p) => p.x)),
  minY: Math.min(...pts.map((p) => p.y)),
  maxY: Math.max(...pts.map((p) => p.y)),
});

function partGeometry(circuit: Circuit, catalog: Catalog, part: Part, index: number): PartGeo {
  // Parts the reader gave no position get a spot in a row underneath.
  const place = circuit.layout?.parts[part.ref] ?? { x: 100 + index * 90, y: 420 };
  const rot = place.rot ?? 0;
  const at = (p: Pt) => ({ x: place.x + p.x, y: place.y + p.y });

  if (part.kind === 'ic') {
    const entry = part.part ? catalog.entry(part.part) : undefined;
    const names = entry?.pins.filter((p) => p.type !== 'nc').map((p) => p.name) ?? [];
    const numberOf = (n: string) => entry?.pins.find((p) => p.name === n)?.number;
    const given = circuit.layout?.sides?.[part.ref] ?? {};
    // Pins the layout doesn't place go by type: supplies up, ground down, inputs left, outputs right.
    const sides: Record<Side, string[]> = { left: [...(given.left ?? [])], right: [...(given.right ?? [])], top: [...(given.top ?? [])], bottom: [...(given.bottom ?? [])] };
    const placed = new Set(Object.values(sides).flat());
    for (const p of entry?.pins ?? []) {
      if (p.type === 'nc' || placed.has(p.name)) continue;
      const side: Side = p.type === 'supply' ? 'top' : p.type === 'ground' || p.type === 'negative-supply' ? 'bottom' : p.type === 'output' ? 'right' : 'left';
      sides[side].push(p.name);
    }
    // Pins on the top and bottom sit 40 apart so their names fit side by side; the box is
    // wide enough for the names on both sides plus the chip's name in the middle.
    const w = Math.max(140, Math.max(sides.top.length, sides.bottom.length) * 40 + 40);
    const h = Math.max(80, Math.max(sides.left.length, sides.right.length) * 20 + 20);
    const chipSides: Partial<Record<Side, PinGeo[]>> = {};
    const pins: PinGeo[] = [];
    for (const side of ['left', 'right', 'top', 'bottom'] as Side[]) {
      const list = sides[side].filter((n) => names.includes(n));
      chipSides[side] = list.map((name, i) => {
        const offset = (i - (list.length - 1) / 2) * (side === 'top' || side === 'bottom' ? 40 : 20);
        const local =
          side === 'left' ? { x: -w / 2 - 20, y: offset } : side === 'right' ? { x: w / 2 + 20, y: offset } : side === 'top' ? { x: offset, y: -h / 2 - 20 } : { x: offset, y: h / 2 + 20 };
        const pin: PinGeo = { id: `${part.ref}.${name}`, at: at(local), out: SIDE_OUT[side], name, number: numberOf(name) };
        pins.push(pin);
        return pin;
      });
    }
    return {
      part,
      x: place.x,
      y: place.y,
      rot: 0,
      pins,
      box: { minX: place.x - w / 2, maxX: place.x + w / 2, minY: place.y - h / 2, maxY: place.y + h / 2 },
      chip: { w, h, sides: chipSides },
    };
  }

  const def = TWO_PIN[part.kind];
  const pins: PinGeo[] = def.names.map((name, i) => {
    const local = rotate({ x: i === 0 ? -def.half : def.half, y: 0 }, rot);
    const out = rotate({ x: i === 0 ? -1 : 1, y: 0 }, rot);
    return { id: `${part.ref}.${name}`, at: at(local), out, name };
  });
  const b = def.body;
  const corners = [
    { x: b.minX, y: b.minY },
    { x: b.maxX, y: b.minY },
    { x: b.minX, y: b.maxY },
    { x: b.maxX, y: b.maxY },
  ].map((p) => at(rotate(p, rot)));
  return { part, x: place.x, y: place.y, rot, pins, box: boxOf(corners) };
}

// Does an axis-aligned segment pass through the inside of a box?
function crosses(a: Pt, b: Pt, box: Box): boolean {
  if (a.y === b.y) {
    return a.y > box.minY && a.y < box.maxY && Math.max(a.x, b.x) > box.minX && Math.min(a.x, b.x) < box.maxX;
  }
  return a.x > box.minX && a.x < box.maxX && Math.max(a.y, b.y) > box.minY && Math.min(a.y, b.y) < box.maxY;
}

export function drawSchematic(circuit: Circuit, catalog: Catalog): Drawing {
  const parts = circuit.parts.map((p, i) => partGeometry(circuit, catalog, p, i));
  const pinAt = new Map(parts.flatMap((g) => g.pins.map((p) => [p.id, p] as const)));
  const boxes = parts.map((g) => g.box);
  const supplyOf = new Map(circuit.supplies.map((s) => [s.net, s]));

  const wires: Wire[] = [];
  const supplies: SupplyMark[] = [];
  const degree = new Map<string, number>();

  for (const net of circuit.nets) {
    const pins = net.pins.flatMap((id) => pinAt.get(id) ?? []);
    const supply = supplyOf.get(net.name);
    if (supply) {
      const kind = supply.volts > 0 ? 'pos' : supply.volts < 0 ? 'neg' : 'gnd';
      const label = kind === 'gnd' ? '' : `${supply.volts > 0 ? '+' : ''}${supply.volts}V`;
      for (const p of pins) supplies.push({ pin: p.id, at: p.at, kind, label });
      continue;
    }

    // Kruskal over Manhattan distance; a doubted connection goes in first so it is drawn
    // as its own wire the student can see and decide on. When a doubt says which pins leave
    // if it is removed, no other wire may cross into them, so the doubted wire is the only
    // bridge and removing it does what the drawing shows. Should those fences ever leave a
    // pin unreachable, a second pass connects it anyway.
    const edges: { a: number; b: number; w: number; doubt?: number }[] = [];
    for (let i = 0; i < pins.length; i++) {
      for (let j = i + 1; j < pins.length; j++) {
        const d = circuit.doubts?.findIndex(
          (x) => (x.pins[0] === pins[i].id && x.pins[1] === pins[j].id) || (x.pins[1] === pins[i].id && x.pins[0] === pins[j].id),
        );
        const w = Math.abs(pins[i].at.x - pins[j].at.x) + Math.abs(pins[i].at.y - pins[j].at.y);
        edges.push({ a: i, b: j, w: d !== undefined && d >= 0 ? -1 : w, doubt: d !== undefined && d >= 0 ? d : undefined });
      }
    }
    edges.sort((p, q) => p.w - q.w);
    const fences = (circuit.doubts ?? [])
      .filter((d) => d.away && net.pins.includes(d.pins[0]) && net.pins.includes(d.pins[1]))
      .map((d) => new Set(d.away));
    const fenced = (e: { a: number; b: number }) => fences.some((f) => f.has(pins[e.a].id) !== f.has(pins[e.b].id));
    const parent = pins.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (const e of [...edges.filter((x) => x.doubt !== undefined || !fenced(x)), ...edges]) {
      const ra = find(e.a);
      const rb = find(e.b);
      if (ra === rb) continue;
      parent[ra] = rb;
      const a = pins[e.a];
      const b = pins[e.b];
      degree.set(a.id, (degree.get(a.id) ?? 0) + 1);
      degree.set(b.id, (degree.get(b.id) ?? 0) + 1);
      let points: Pt[];
      if (a.at.x === b.at.x || a.at.y === b.at.y) {
        points = [a.at, b.at];
      } else {
        // Two ways to make the corner; take the one that doesn't cut through a part,
        // and otherwise the one that leaves the first pin in its own direction.
        const hFirst = [a.at, { x: b.at.x, y: a.at.y }, b.at];
        const vFirst = [a.at, { x: a.at.x, y: b.at.y }, b.at];
        const hits = (pts: Pt[]) => boxes.filter((box) => crosses(pts[0], pts[1], box) || crosses(pts[1], pts[2], box)).length;
        const hh = hits(hFirst);
        const vv = hits(vFirst);
        points = hh !== vv ? (hh < vv ? hFirst : vFirst) : a.out.x !== 0 ? hFirst : vFirst;
      }
      wires.push({ net: net.name, pins: [a.id, b.id], points, doubt: e.doubt });
    }
  }

  // A dot wherever three lines meet at a pin: its own lead plus two wires.
  const dots = [...degree.entries()].filter(([, d]) => d >= 2).map(([id]) => pinAt.get(id)!.at);

  const all = [...parts.flatMap((g) => [g.box, ...g.pins.map((p) => ({ minX: p.at.x, maxX: p.at.x, minY: p.at.y, maxY: p.at.y }))])];
  const margin = 50;
  const view = {
    minX: Math.min(...all.map((b) => b.minX)) - margin,
    maxX: Math.max(...all.map((b) => b.maxX)) + margin,
    minY: Math.min(...all.map((b) => b.minY)) - margin,
    maxY: Math.max(...all.map((b) => b.maxY)) + margin,
  };
  return { parts, pins: parts.flatMap((g) => g.pins), wires, dots, supplies, view };
}
