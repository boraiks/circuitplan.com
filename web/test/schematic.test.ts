import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { importSchematic } from '../../core/src/import.ts';
import { drawSchematic, legBox, markBoxes, meets } from '../src/check/schematic.ts';
import type { Drawing } from '../src/check/schematic.ts';

const root = new URL('../../', import.meta.url);
const catalog = createCatalog(
  readdirSync(new URL('catalog/parts/', root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(`catalog/parts/${f}`, root), 'utf8'))),
  { minReviews: 2 },
);

// What a supply mark is drawn over: another mark, a part or another pin's leg.
function clashes(d: Drawing): string[] {
  const found: string[] = [];
  d.supplies.forEach((s, i) => {
    const hit = (b: { minX: number; maxX: number; minY: number; maxY: number }) => markBoxes(s).some((m) => meets(m, b));
    d.supplies.slice(i + 1).forEach((o) => markBoxes(o).some(hit) && found.push(`${s.pin} and ${o.pin}`));
    for (const g of d.parts) {
      if (hit(g.box)) found.push(`${s.pin} on ${g.key}`);
      for (const p of g.pins) if (p.id !== s.pin && hit(legBox(p))) found.push(`${s.pin} on ${p.id}`);
    }
  });
  return found;
}

// Two slide switches that give a gate a 1 or a 0, as drawn in a lab sheet.
const switches: Circuit = {
  format: 'circuitplan/circuit@0',
  title: 'Two switches',
  supplies: [{ net: '+5V', volts: 5 }, { net: 'GND', volts: 0 }],
  parts: [
    { ref: 'S1', kind: 'ic', part: 'EG1218' },
    { ref: 'S2', kind: 'ic', part: 'EG1218' },
    { ref: 'R1', kind: 'resistor', value: '390' },
    { ref: 'R2', kind: 'resistor', value: '390' },
  ],
  nets: [
    { name: '+5V', pins: ['S1.1', 'S2.1'] },
    { name: 'GND', pins: ['S1.3', 'S2.3', 'R1.2', 'R2.2'] },
    { name: 'A', pins: ['S1.COM', 'R1.1'] },
    { name: 'B', pins: ['S2.COM', 'R2.1'] },
  ],
  layout: {
    parts: { S1: { x: 200, y: 210 }, S2: { x: 200, y: 290 }, R1: { x: 280, y: 360, rot: 90 }, R2: { x: 360, y: 360, rot: 90 } },
    symbols: { S1: 'switch', S2: 'switch' },
  },
};

test('a switch between plus and ground has plus on top, and its marks apart', () => {
  const d = drawSchematic(switches, catalog);
  const at = (id: string) => d.pins.find((p) => p.id === id)!.at;
  assert.ok(at('S1.1').y < at('S1.3').y);
  assert.ok(at('S2.1').y < at('S2.3').y);
  assert.deepEqual(clashes(d), []);
});

test('a supply mark is never drawn over a part, a leg or another mark', () => {
  const circuits = [
    ...readdirSync(new URL('fixtures/circuits/', root)).map((f): [string, Circuit] => [f, JSON.parse(readFileSync(new URL(`fixtures/circuits/${f}`, root), 'utf8'))]),
    // A 555 from a SPICE file has its reset beside the trigger, both on one side.
    ...readdirSync(new URL('fixtures/files/', root))
      .filter((f) => /\.(asc|kicad_sch|cir|net)$/.test(f))
      .map((f): [string, Circuit] => [f, importSchematic([{ name: f, text: readFileSync(new URL(`fixtures/files/${f}`, root), 'utf8') }], catalog).circuit]),
  ];
  assert.ok(circuits.reduce((n, [, c]) => n + drawSchematic(c, catalog).supplies.length, 0) > 40);
  for (const [name, circuit] of circuits) assert.deepEqual(clashes(drawSchematic(circuit, catalog)), [], name);
});
