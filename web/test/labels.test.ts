// A drawing never writes text over anything else, and a schematic file is drawn as it is laid out on
// its sheet.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { importSchematic } from '../../core/src/import.ts';
import { readKicad } from '../../core/src/kicad.ts';
import { checkReading } from '../../core/src/reading.ts';
import { drawSchematic, labelBoxes, legBox, markBoxes, terminalBoxes } from '../src/check/schematic.ts';
import type { Box, Drawing, PartGeo, Pt } from '../src/check/schematic.ts';
import { seenAt } from '../src/check/seen.ts';
import { tighter } from '../../core/src/places.ts';

const root = new URL('../../', import.meta.url);
const catalog = createCatalog(
  readdirSync(new URL('catalog/parts/', root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(`catalog/parts/${f}`, root), 'utf8'))),
  { minReviews: 2 },
);
const fileText = (f: string) => readFileSync(new URL(`fixtures/files/${f}`, root), 'utf8');
const opened = (f: string) => importSchematic([{ name: f, text: fileText(f) }], catalog).circuit;

// Every circuit the project has: the examples, the schematic files and the readings.
const circuits = (): [string, Circuit][] => [
  ...readdirSync(new URL('fixtures/circuits/', root)).map((f): [string, Circuit] => [f, JSON.parse(readFileSync(new URL(`fixtures/circuits/${f}`, root), 'utf8'))]),
  ...readdirSync(new URL('fixtures/files/', root))
    .filter((f) => /\.(asc|kicad_sch|cir|net)$/.test(f))
    .map((f): [string, Circuit] => [f, opened(f)]),
  ...readdirSync(new URL('fixtures/readings/', root)).map((f): [string, Circuit] => [f, checkReading(JSON.parse(readFileSync(new URL(`fixtures/readings/${f}`, root), 'utf8')), catalog, { width: 1000, height: 1000 }).circuit]),
];

const overlap = (a: Box, b: Box) => Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > 0.5 && Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > 0.5;
const lineBox = (a: Pt, b: Pt): Box => ({ minX: Math.min(a.x, b.x) - 0.8, maxX: Math.max(a.x, b.x) + 0.8, minY: Math.min(a.y, b.y) - 0.8, maxY: Math.max(a.y, b.y) + 0.8 });
const apart = (a: Box, b: Box) => Math.hypot(Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minY - b.maxY, b.minY - a.maxY));

// What a part's name or value is written over: another name or value, a name at a wire, a part, a
// leg, a wire, a mark.
function under(d: Drawing): string[] {
  const found: string[] = [];
  const texts = d.parts.flatMap((g) => labelBoxes(g).map((box, i) => ({ g, box, what: `${i ? 'value' : 'name'} of ${g.key}` })));
  // An op-amp's name and value are in the empty corners of its box, a chip's may be inside its box.
  const own = (g: PartGeo, box: Box) => g.gate === 'opamp' || (g.chip && box.minX >= g.box.minX && box.maxX <= g.box.maxX && box.minY >= g.box.minY && box.maxY <= g.box.maxY);
  texts.forEach((t, i) => {
    for (const o of texts.slice(0, i)) if (overlap(t.box, o.box)) found.push(`${t.what} over ${o.what}`);
    for (const m of d.terminals) for (const b of [...terminalBoxes(m), lineBox(...m.points)]) if (overlap(t.box, b)) found.push(`${t.what} over the name at ${m.pin}`);
    for (const g of d.parts) if (overlap(t.box, g.box) && !(g === t.g && own(g, t.box))) found.push(`${t.what} over ${g.key}`);
    for (const p of d.pins) if (overlap(t.box, legBox(p))) found.push(`${t.what} over leg ${p.id}`);
    for (const w of d.wires) for (let k = 1; k < w.points.length; k++) if (overlap(t.box, lineBox(w.points[k - 1], w.points[k]))) found.push(`${t.what} over a wire of ${w.net}`);
    for (const s of d.supplies) for (const b of markBoxes(s)) if (overlap(t.box, b)) found.push(`${t.what} over the mark at ${s.pin}`);
  });
  return [...new Set(found)];
}

test("a part's name and value are written where nothing else is", () => {
  let texts = 0;
  for (const [name, c] of circuits()) {
    for (const drawn of [false, true]) {
      const d = drawSchematic(c, catalog, drawn);
      texts += d.parts.reduce((n, g) => n + labelBoxes(g).length, 0);
      assert.deepEqual(under(d), [], `${name}${drawn ? ' on paper' : ''}`);
    }
  }
  assert.ok(texts > 150, `${texts} names and values`);
});

test("a part's name and value are nearer that part than any other", () => {
  for (const [name, c] of circuits()) {
    const d = drawSchematic(c, catalog);
    for (const g of d.parts) {
      for (const box of labelBoxes(g)) {
        const mine = apart(box, g.box);
        const other = d.parts.find((o) => o.part !== g.part && apart(box, o.box) < mine - 2);
        assert.equal(other?.key, undefined, `${name}: a label of ${g.key} is nearer ${other?.key}`);
      }
    }
  }
});

test('a name at a wire is written clear of parts, legs, marks and other such names', () => {
  // Two names at each of three neighbouring legs of a chip, and one at a resistor: no room for
  // them one above the other, so they go on one line.
  const c: Circuit = {
    format: 'circuitplan/circuit@0',
    title: 'Names',
    supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
    parts: [
      { ref: 'U1', kind: 'ic', part: 'SN74HC595N' },
      { ref: 'R1', kind: 'resistor', value: '1k' },
    ],
    nets: [
      { name: 'VCC', pins: ['U1.VCC', 'U1.SRCLR\''] },
      { name: 'GND', pins: ['U1.GND', 'U1.OE\''] },
      { name: 'A', pins: ['U1.QB', 'R1.1'] },
    ],
    terminals: [
      { name: 'O2', pin: 'U1.QB' },
      { name: 'J4 pin 2', pin: 'U1.QB' },
      { name: 'O3', pin: 'U1.QC' },
      { name: 'J4 pin 3', pin: 'U1.QC' },
      { name: 'O4', pin: 'U1.QD' },
      { name: 'J4 pin 4', pin: 'U1.QD' },
      { name: 'IN', pin: 'R1.2' },
    ],
    layout: { parts: { U1: { x: 300, y: 300 }, R1: { x: 660, y: 260 } } },
  };
  const d = drawSchematic(c, catalog);
  const names = d.terminals.map((t) => ({ t, boxes: terminalBoxes(t) }));
  names.forEach(({ t, boxes }, i) => {
    for (const o of names.slice(0, i)) assert.ok(!boxes.some((b) => o.boxes.some((x) => overlap(b, x))), `${t.pin} and ${o.t.pin}`);
    for (const o of d.terminals) if (o !== t) assert.ok(!boxes.some((b) => overlap(b, lineBox(...o.points))), `${t.pin} over the stub of ${o.pin}`);
    for (const g of d.parts) assert.ok(!boxes.some((b) => overlap(b, g.box)), `${t.pin} over ${g.key}`);
    for (const p of d.pins) if (p.id !== t.pin) assert.ok(!boxes.some((b) => overlap(b, legBox(p))), `${t.pin} over ${p.id}`);
    for (const s of d.supplies) assert.ok(!boxes.some((b) => markBoxes(s).some((m) => overlap(b, m))), `${t.pin} over the mark at ${s.pin}`);
  });
  assert.ok(d.terminals.some((t) => t.names.length === 1 && t.names[0].includes(', ')), JSON.stringify(d.terminals.map((t) => t.names)));
});

test('a KiCad schematic is drawn as it is laid out on its sheet, the same size both ways', () => {
  const file = 'ne555-blinker.kicad_sch';
  const c = opened(file);
  const { size } = readKicad(fileText(file), 'ne555-blinker', catalog);
  const scale = c.layout!.scale!;
  // Our grid on KiCad's 1.27 mm: this sheet has no room to spare, and nothing is on top of anything.
  assert.ok(Math.abs((scale.x * 1000) / size.width - (scale.y * 1000) / size.height) < 1e-9);
  assert.ok(Math.abs((scale.x * 1000) / size.width - 10 / 1.27) < 1e-9);
  const d = drawSchematic(c, catalog);
  const sheet = (key: string) => {
    const s = seenAt(c.layout, key)!;
    return { x: (s.x * size.width) / 1000, y: (s.y * size.height) / 1000 };
  };
  // Left of and above each other as on the sheet; in one row or column where they are there.
  for (const a of d.parts) {
    for (const b of d.parts) {
      if (a === b) continue;
      const [p, q] = [sheet(a.key), sheet(b.key)];
      for (const u of ['x', 'y'] as const) {
        if (Math.abs(p[u] - q[u]) > 2.54) assert.equal(Math.sign(a[u] - b[u]), Math.sign(p[u] - q[u]), `${a.key} and ${b.key} across ${u}`);
        if (Math.abs(p[u] - q[u]) < 0.1) assert.equal(a[u], b[u], `${a.key} and ${b.key} in line along ${u}`);
      }
    }
  }
  // Ground runs along the bottom as one line, as on the sheet, with one mark.
  const ground = c.supplies.find((s) => s.volts === 0)!.net;
  assert.ok(d.wires.filter((w) => w.net === ground).length >= 2);
  assert.equal(d.supplies.filter((s) => c.nets.find((n) => n.name === ground)!.pins.includes(s.pin)).length, 1);
});

test('an LTspice schematic keeps its layout too, its parts in the column they are in there', () => {
  const c = opened('transistor-switch.asc');
  assert.ok(c.layout?.scale);
  const d = drawSchematic(c, catalog);
  const at = (ref: string) => d.parts.find((g) => g.key === ref)!;
  // R2 above the LED above the transistor's collector, R1 to the left of its base.
  assert.equal(at('R2').x, at('D1').x);
  assert.ok(at('R2').y < at('D1').y && at('D1').y < at('Q1').y);
  assert.ok(at('R1').x < at('Q1').x);
  const collector = d.pins.find((p) => p.id === 'Q1.C')!;
  assert.ok(Math.abs(collector.at.x - at('D1').x) <= 20);
});

test('a part moved on a schematic from a file stays where it is put, and the others stay where they were', () => {
  const c = opened('ne555-blinker.kicad_sch');
  const before = drawSchematic(c, catalog);
  const moved: Circuit = { ...c, layout: { ...c.layout!, parts: { ...c.layout!.parts, R3: { ...c.layout!.parts.R3, x: c.layout!.parts.R3.x + 200 } } } };
  const after = drawSchematic(moved, catalog);
  for (const g of after.parts) {
    const was = before.parts.find((o) => o.key === g.key)!;
    if (g.key === 'R3') assert.equal(g.x, was.x + 200);
    else assert.deepEqual([g.x, g.y], [was.x, was.y], g.key);
  }
});

test('a sheet that leaves more room between its parts than ours need is drawn smaller, the same both ways', () => {
  // Three resistors in a row, far apart on the sheet, and the same three close together.
  const row = (gap: number) => [0, 1, 2].map((i) => ({ x: 100 + i * gap, y: 100, room: 'flat' as const }));
  assert.equal(tighter(row(100), { x: 1, y: 1 }, { x: 30, y: 20 }, 0.1, 0.5), 1);
  assert.equal(tighter(row(160), { x: 1, y: 1 }, { x: 30, y: 20 }, 0.1, 0.5), 100 / 160);
  // Never less than half as big.
  assert.equal(tighter(row(1000), { x: 1, y: 1 }, { x: 30, y: 20 }, 0.1, 0.5), 0.5);
  // An LED under its resistor, far below it on the sheet: drawn closer, still one under the other.
  const c = opened('led-resistor.asc');
  const d = drawSchematic(c, catalog);
  const [r1, d1] = ['R1', 'D1'].map((ref) => d.parts.find((g) => g.key === ref)!);
  assert.equal(r1.x, d1.x);
  assert.ok(r1.y < d1.y && d1.y - r1.y < 200);
});
