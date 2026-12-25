import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { importSchematic } from '../../core/src/import.ts';
import { keepSwaps, moveParts, swapsIn } from '../src/check/arrange.ts';
import { askedInk, ASK_REACH, drawSchematic, legBox, markBoxes, meets, ringReach } from '../src/check/schematic.ts';
import type { Box, Drawing, PartGeo, Pt } from '../src/check/schematic.ts';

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
  // Enough marks to go by, though a file that draws a supply as a line has it drawn as one, with one mark.
  assert.ok(circuits.reduce((n, [, c]) => n + drawSchematic(c, catalog).supplies.length, 0) >= 35);
  for (const [name, circuit] of circuits) assert.deepEqual(clashes(drawSchematic(circuit, catalog)), [], name);
});

test("a chip's name sits above its box and its value below, clear of its legs", () => {
  const circuits = [
    ...readdirSync(new URL('fixtures/circuits/', root)).map((f): [string, Circuit] => [f, JSON.parse(readFileSync(new URL(`fixtures/circuits/${f}`, root), 'utf8'))]),
    ...readdirSync(new URL('fixtures/files/', root))
      .filter((f) => /\.(asc|kicad_sch|cir|net)$/.test(f))
      .map((f): [string, Circuit] => [f, importSchematic([{ name: f, text: readFileSync(new URL(`fixtures/files/${f}`, root), 'utf8') }], catalog).circuit]),
  ];
  let chips = 0;
  for (const [file, circuit] of circuits) {
    for (const g of drawSchematic(circuit, catalog).parts.filter((g) => g.chip)) {
      chips++;
      const { name, value } = g.labels!;
      const texts = [[name, g.name], ...(value ? [[value, g.value!]] : [])] as const;
      for (const [label, text] of texts) {
        if (label.anchor === 'middle') continue;
        // Outside the box, above or below it, from one of its corners.
        assert.ok(label.y < g.box.minY || label.y > g.box.maxY + 3, `${file} ${text} is outside`);
        // A module's name can be wider than the room on its small box: then it goes from beside its leg past
        // the corner.
        const beside = g.pins.every((p) => p.number === undefined) && g.pins.some((p) => p.out.x === 0 && p.at.x === label.x + (label.anchor === 'start' ? -12 : 12));
        if (!beside) assert.equal(label.x, label.anchor === 'start' ? g.box.minX : g.box.maxX, `${file} ${text} starts at a corner`);
        // No leg on that side runs through it.
        const [from, to] = label.anchor === 'start' ? [label.x, label.x + text.length * 7] : [label.x - text.length * 7, label.x];
        const legs = g.pins.filter((p) => p.out.y === (label.y < g.box.minY ? -1 : 1));
        assert.deepEqual(legs.filter((p) => p.at.x > from - 4 && p.at.x < to + 4).map((p) => p.name), [], `${file} ${text}`);
      }
    }
  }
  assert.ok(chips >= 5);
  // The 555 from KiCad: its name over the top left corner, its part number under the bottom left one.
  const timer = circuits.find(([f]) => f === 'ne555-blinker.kicad_sch')![1];
  const u1 = drawSchematic(timer, catalog).parts.find((g) => g.name === 'U1')!;
  assert.deepEqual([u1.labels!.name.anchor, u1.labels!.name.y < u1.box.minY, u1.labels!.value!.y > u1.box.maxY], ['start', true, true]);
});

test('a transistor the student placed keeps its legs where they were put, wherever its wires go', () => {
  // The collector goes to a resistor far below, which would be reached sooner with the legs mirrored.
  const npn: Circuit = {
    format: 'circuitplan/circuit@0',
    title: 'Mine',
    supplies: [],
    parts: [
      { ref: 'Q1', kind: 'ic', part: '2N3904' },
      { ref: 'R1', kind: 'resistor', value: '1k' },
    ],
    nets: [{ name: 'N1', pins: ['Q1.C', 'R1.1'] }],
    layout: { parts: { Q1: { x: 200, y: 200, rot: 0 }, R1: { x: 210, y: 400, rot: 90 } } },
  };
  const at = (d: Drawing, id: string) => d.pins.find((p) => p.id === id)!.at;
  const read = drawSchematic(npn, catalog);
  assert.ok(at(read, 'Q1.C').y > at(read, 'Q1.E').y, 'a read schematic is drawn the way its wires go');
  const drawn = drawSchematic(npn, catalog, true);
  assert.equal(drawn.parts.find((g) => g.key === 'Q1')!.mirror, false);
  assert.ok(at(drawn, 'Q1.C').y < at(drawn, 'Q1.E').y);
});

// A drawing of one's own, as the Draw screen makes it.
const mine = (title: string, parts: Circuit['parts'], nets: Circuit['nets'], at: Circuit['layout'], supplies: Circuit['supplies'] = []): Circuit => ({ format: 'circuitplan/circuit@0', title, supplies, parts, nets, layout: at });

// A 555 with a resistor from its supply pin, on top, to its trigger, on the left.
const timerAndResistor = (r1: { x: number; y: number; rot?: 0 | 90 | 180 | 270 }) =>
  mine(
    'Timer',
    [
      { ref: 'U1', kind: 'ic', part: 'NE555P' },
      { ref: 'R1', kind: 'resistor', value: '10k' },
    ],
    [
      { name: 'N1', pins: ['R1.1', 'U1.VCC'] },
      { name: 'N2', pins: ['R1.2', 'U1.TRIG'] },
    ],
    { parts: { U1: { x: 0, y: 0 }, R1: r1 } },
  );

// An LED with its resistor, between plus and ground.
const ledAndResistor = mine(
  'LED',
  [
    { ref: 'R1', kind: 'resistor', value: '470' },
    { ref: 'D1', kind: 'led', value: 'red' },
  ],
  [
    { name: 'VCC', pins: ['R1.1'] },
    { name: 'N1', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K'] },
  ],
  { parts: { R1: { x: 0, y: 0, rot: 90 }, D1: { x: 0, y: 120, rot: 90 } } },
  [{ net: 'VCC', volts: 9 }, { net: 'GND', volts: 0 }],
);

// A transistor switching an LED, with all three of its legs wired.
const transistorSwitch = mine(
  'Switch',
  [
    { ref: 'Q1', kind: 'ic', part: '2N3904' },
    { ref: 'R1', kind: 'resistor', value: '1k' },
    { ref: 'R2', kind: 'resistor', value: '470' },
    { ref: 'D1', kind: 'led', value: 'red' },
  ],
  [
    { name: 'IN', pins: ['R1.2', 'Q1.B'] },
    { name: 'VCC', pins: ['R1.1', 'R2.1'] },
    { name: 'N1', pins: ['R2.2', 'D1.A'] },
    { name: 'N2', pins: ['D1.K', 'Q1.C'] },
    { name: 'GND', pins: ['Q1.E'] },
  ],
  { parts: { Q1: { x: 200, y: 200 }, R1: { x: 60, y: 120, rot: 90 }, R2: { x: 210, y: -40, rot: 90 }, D1: { x: 210, y: 70, rot: 90 } } },
  [{ net: 'VCC', volts: 9 }, { net: 'GND', volts: 0 }],
);

// A part dragged as the Draw screen drags it (useEditor): every step drawn from the way the step
// before was drawn, and what dropping it there would show.
function drag(circuit: Circuit, keys: string[], steps: Pt[]) {
  const start = drawSchematic(circuit, catalog, true);
  const from = keys.map((k): [string, Pt] => {
    const g = start.parts.find((x) => x.key === k)!;
    return [k, { x: g.x, y: g.y }];
  });
  let was = swapsIn(start);
  return steps.map((by) => {
    const moved = moveParts(circuit, from, by);
    const shown = drawSchematic(moved, catalog, true, { was });
    was = swapsIn(shown);
    return { by, moved, shown, dropped: drawSchematic(keepSwaps(moved, shown), catalog, true) };
  });
}

// Each step of a path around a point, `far` out, one grid step at a time.
function around(far: number): Pt[] {
  const steps: Pt[] = [];
  for (let t = -far; t < far; t += 10) steps.push({ x: t, y: -far });
  for (let t = -far; t < far; t += 10) steps.push({ x: far, y: t });
  for (let t = far; t > -far; t -= 10) steps.push({ x: t, y: far });
  for (let t = far; t > -far; t -= 10) steps.push({ x: -far, y: t });
  return steps;
}

const inside = (a: Pt, b: Pt, box: Box) =>
  a.y === b.y ? a.y > box.minY && a.y < box.maxY && Math.max(a.x, b.x) > box.minX && Math.min(a.x, b.x) < box.maxX : a.x > box.minX && a.x < box.maxX && Math.max(a.y, b.y) > box.minY && Math.min(a.y, b.y) < box.maxY;
const apart = (d: Drawing) => d.parts.every((g, i) => d.parts.slice(i + 1).every((h) => g.box.maxX + 20 <= h.box.minX || h.box.maxX + 20 <= g.box.minX || g.box.maxY + 20 <= h.box.minY || h.box.maxY + 20 <= g.box.minY));

// What is wrong with a drawing: a wire that does not start and end on the ends of the two legs it
// joins, a leg on a wire that no wire or supply mark reaches, and, with `bodies`, a wire through a
// part's body while the parts are apart.
function wrong(circuit: Circuit, d: Drawing, bodies = true): string[] {
  const found: string[] = [];
  const at = new Map(d.pins.map((p) => [p.id, p.at]));
  const netOf = new Map(circuit.nets.flatMap((n) => n.pins.map((p) => [p, n.name] as const)));
  for (const w of d.wires) {
    const ends = w.pins.map((p) => at.get(p));
    if (w.pins.some((p) => netOf.get(p) !== w.net)) found.push(`${w.pins} not on ${w.net}`);
    if (JSON.stringify([w.points[0], w.points.at(-1)]) !== JSON.stringify(ends)) found.push(`${w.pins} ends at ${JSON.stringify([w.points[0], w.points.at(-1)])}, legs at ${JSON.stringify(ends)}`);
    w.points.slice(1).forEach((p, i) => p.x !== w.points[i].x && p.y !== w.points[i].y && found.push(`${w.pins} slants`));
  }
  const reached = new Set([...d.wires.flatMap((w) => w.pins), ...d.supplies.map((s) => s.pin)]);
  for (const n of circuit.nets) if (n.pins.length > 1 || circuit.supplies.some((s) => s.net === n.name)) for (const p of n.pins) if (!reached.has(p)) found.push(`${p} left open`);
  for (const s of d.supplies) if (JSON.stringify(s.at) !== JSON.stringify(at.get(s.pin))) found.push(`mark of ${s.pin} away from its leg`);
  if (bodies && apart(d)) for (const w of d.wires) for (const g of d.parts) w.points.slice(1).forEach((p, i) => inside(w.points[i], p, g.box) && found.push(`${w.pins} through ${g.key}`));
  return found;
}

// What is seen, without how each part was put down.
const seen = (d: Drawing) => JSON.stringify({ wires: d.wires, dots: d.dots, supplies: d.supplies, terminals: d.terminals, pins: d.pins, parts: d.parts.map((g) => [g.key, g.x, g.y, g.rot, !!g.mirror, g.box]) });

// The router does not find a way round every part: in a few spots of the drawings in fixtures/ a
// wire crosses a body, dropped there or not. Those are checked for the rest.
test('while a part is dragged, its wires stay on the ends of the legs they join, and dropping it changes nothing', () => {
  const fixtures = readdirSync(new URL('fixtures/circuits/', root)).map((f): [string, Circuit] => [f, JSON.parse(readFileSync(new URL(`fixtures/circuits/${f}`, root), 'utf8'))]);
  const drags: [string, Circuit, string[], Pt[]][] = [
    // The resistor all the way round the 555, upright and lying down.
    ['555 and resistor', timerAndResistor({ x: 0, y: 0, rot: 90 }), ['R1'], around(170)],
    ['555 and resistor lying', timerAndResistor({ x: 0, y: 0, rot: 0 }), ['R1'], around(190)],
    ['LED and resistor', ledAndResistor, ['D1'], around(120).map((p) => ({ x: p.x, y: p.y + 60 }))],
    ['transistor', transistorSwitch, ['Q1'], around(150)],
    ['transistor and its base resistor', transistorSwitch, ['Q1', 'R1'], around(150)],
    ...fixtures.flatMap(([file, c]): [string, Circuit, string[], Pt[]][] => Object.keys(c.layout!.parts).map((k) => [`${file} ${k}`, c, [k], around(100).filter((_, i) => i % 3 === 0)])),
    // Several at once.
    ...fixtures.map(([file, c]): [string, Circuit, string[], Pt[]] => [`${file} all`, c, Object.keys(c.layout!.parts).slice(0, 3), around(80).filter((_, i) => i % 4 === 0)]),
  ];
  let steps = 0;
  let free = 0;
  for (const [name, circuit, keys, path] of drags) {
    // The 555 sits in the middle of the path.
    const c = name.startsWith('555') ? { ...circuit, layout: { parts: { ...circuit.layout!.parts, R1: { ...circuit.layout!.parts.R1, x: 0, y: 0 } } } } : circuit;
    for (const { by, moved, shown, dropped } of drag(c, keys, path)) {
      steps++;
      if (apart(shown)) free++;
      assert.deepEqual(wrong(moved, shown, !name.includes('.json')), [], `${name} moved by ${JSON.stringify(by)}`);
      assert.equal(seen(shown), seen(dropped), `${name}: dropping it at ${JSON.stringify(by)} changes the drawing`);
      assert.deepEqual(moved.nets, c.nets);
    }
  }
  assert.ok(steps > 1000 && free > 400, `${steps} steps, ${free} with the parts apart`);
});

// Where two wires cross or touch.
const meeting = (v: Pt[], w: Pt[]) =>
  v.slice(1).flatMap((a, i) =>
    w.slice(1).flatMap((c, j) => {
      const [p, q] = [v[i], a];
      const [r, s] = [w[j], c];
      const within = (x: number, m: number, n: number) => x >= Math.min(m, n) && x <= Math.max(m, n);
      const cross = p.x === q.x ? r.y === s.y && within(p.x, r.x, s.x) && within(r.y, p.y, q.y) : r.x === s.x && within(r.x, p.x, q.x) && within(p.y, r.y, s.y);
      const along = p.x === q.x ? r.x === s.x && r.x === p.x && Math.min(Math.max(p.y, q.y), Math.max(r.y, s.y)) > Math.max(Math.min(p.y, q.y), Math.min(r.y, s.y)) : r.y === s.y && r.y === p.y && Math.min(Math.max(p.x, q.x), Math.max(r.x, s.x)) > Math.max(Math.min(p.x, q.x), Math.min(r.x, s.x));
      return cross || along ? [`${i}/${j}`] : [];
    }),
  );

test("a resistor's two wires do not cross: it is drawn the other way round, which looks the same", () => {
  // Upright to the upper left of the 555: the leg to the trigger, below, is drawn at the lower end.
  for (const [x, y] of [[-140, -120], [-180, -160], [-220, -200], [-260, -120], [-260, 0], [-100, -160], [20, -160], [60, -200]]) {
    for (const rot of [90, 270] as const) {
      const c = timerAndResistor({ x, y, rot });
      const d = drawSchematic(c, catalog, true);
      const [a, b] = d.wires;
      assert.deepEqual(meeting(a.points, b.points), [], `R1 at ${x}, ${y} turned ${rot}`);
      assert.deepEqual(wrong(c, d), []);
      // Only drawn so: the circuit and where its parts are stay as they were.
      assert.deepEqual(c, timerAndResistor({ x, y, rot }));
      const r1 = d.parts.find((g) => g.key === 'R1')!;
      assert.equal(r1.rot, (rot + (r1.swapped ? 180 : 0)) % 360);
    }
  }
  // The other way round is kept when the resistor is dropped, so that nothing moves then.
  const c = timerAndResistor({ x: -140, y: -120, rot: 270 });
  const d = drawSchematic(c, catalog, true);
  assert.equal(d.parts.find((g) => g.key === 'R1')!.swapped, true);
  const kept = keepSwaps(c, d);
  assert.deepEqual(kept.nets, c.nets);
  assert.deepEqual(kept.layout!.parts.R1, { x: -140, y: -120, rot: 90 });
  assert.equal(seen(drawSchematic(kept, catalog, true)), seen(d));
});

test('a part whose legs differ is never drawn the other way round, however its wires go', () => {
  for (const [kind, a, b] of [['led', 'A', 'K'], ['diode', 'A', 'K'], ['capacitor-polarized', '+', '-']] as const) {
    for (const [x, y] of [[-140, -120], [-260, 0], [20, -160]]) {
      for (const rot of [90, 270] as const) {
        const c = mine(
          'Mine',
          [{ ref: 'U1', kind: 'ic', part: 'NE555P' }, { ref: 'D1', kind, value: kind === 'led' ? 'red' : '1u' }],
          [{ name: 'N1', pins: [`D1.${a}`, 'U1.VCC'] }, { name: 'N2', pins: [`D1.${b}`, 'U1.TRIG'] }],
          { parts: { U1: { x: 0, y: 0 }, D1: { x, y, rot } } },
        );
        const d1 = drawSchematic(c, catalog, true).parts.find((g) => g.key === 'D1')!;
        assert.deepEqual([d1.rot, d1.swapped], [rot, undefined], `${kind} at ${x}, ${y}`);
      }
    }
  }
  const q1 = drawSchematic(transistorSwitch, catalog, true).parts.find((g) => g.key === 'Q1')!;
  assert.deepEqual([q1.rot, q1.mirror, q1.swapped], [0, false, undefined]);
});

test('a speaker, whose legs are alike, is mirrored to keep its wires apart; a buzzer is not', () => {
  const sounder = (part: string, legs: [string, string]) =>
    mine(
      'Mine',
      [{ ref: 'U1', kind: 'ic', part: 'NE555P' }, { ref: 'LS1', kind: 'ic', part }],
      [{ name: 'N1', pins: [`LS1.${legs[0]}`, 'U1.TRIG'] }, { name: 'N2', pins: [`LS1.${legs[1]}`, 'U1.CONT'] }],
      { parts: { U1: { x: 0, y: 0 }, LS1: { x: -200, y: 0, rot: 180 } } },
    );
  const speaker = drawSchematic(sounder('AST-01508MR-R', ['1', '2']), catalog, true);
  const ls1 = speaker.parts.find((g) => g.key === 'LS1')!;
  assert.deepEqual([ls1.swapped, ls1.mirror], [true, true]);
  assert.deepEqual(meeting(speaker.wires[0].points, speaker.wires[1].points), []);
  const buzzer = drawSchematic(sounder('AI-1223-TWT-5V-2-R', ['+', '-']), catalog, true).parts.find((g) => g.key === 'LS1')!;
  assert.deepEqual([buzzer.swapped, buzzer.mirror], [undefined, false]);
});

test('the part a wire is being drawn from stays the way round it is drawn', () => {
  const c = timerAndResistor({ x: -140, y: -120, rot: 270 });
  assert.equal(drawSchematic(c, catalog, true).parts.find((g) => g.key === 'R1')!.swapped, true);
  for (const held of [true, false]) assert.equal(drawSchematic(c, catalog, true, { held: { R1: held } }).parts.find((g) => g.key === 'R1')!.swapped, held);
});

test('a resistor dragged past a chip turns over once where that untangles its wires, not back and forth', () => {
  for (const rot of [90, 270] as const) {
    // From the upper left of the 555 across the top to the upper right, and back.
    const path = [...Array.from({ length: 41 }, (_, i) => ({ x: i * 10, y: 0 })), ...Array.from({ length: 41 }, (_, i) => ({ x: 400 - i * 10, y: 0 }))];
    const turns = drag(timerAndResistor({ x: -200, y: -160, rot }), ['R1'], path)
      .map(({ shown }) => shown.parts.find((g) => g.key === 'R1')!.swapped)
      .filter((s, i, all) => i > 0 && s !== all[i - 1]).length;
    assert.ok(turns <= 2, `${turns} turns`);
  }
});

test('a chip that is not in the catalog is drawn with the legs it has, and its wires go to them', () => {
  const regulator = (part?: string): Circuit => ({
    format: 'circuitplan/circuit@0',
    title: 'Unknown regulator',
    supplies: [{ net: '9V', volts: 9 }, { net: 'GND', volts: 0 }],
    parts: [{ ref: 'U1', kind: 'ic', ...(part ? { part } : {}) }, { ref: 'R1', kind: 'resistor', value: '330' }, { ref: 'C1', kind: 'capacitor', value: '100n' }],
    nets: [
      { name: '9V', pins: ['U1.VI', 'C1.1'] },
      { name: 'N1', pins: ['U1.VO', 'R1.1'] },
      { name: 'GND', pins: ['U1.GND', 'R1.2', 'C1.2'] },
    ],
    layout: { parts: { U1: { x: 300, y: 200 }, R1: { x: 460, y: 200 }, C1: { x: 160, y: 280, rot: 90 } } },
  });
  for (const part of [undefined, 'LM9999']) {
    const d = drawSchematic(regulator(part), catalog);
    const u1 = d.parts.find((g) => g.key === 'U1')!;
    const sides = Object.fromEntries(Object.entries(u1.chip!.sides).map(([s, list]) => [s, list!.map((p) => p.name)]));
    // In on the left, out on the right, ground at the bottom, named as read and with no numbers.
    assert.deepEqual(sides, { left: ['VI'], right: ['VO'], top: [], bottom: ['GND'] }, String(part));
    assert.ok(u1.pins.every((p) => p.number === undefined));
    // Every leg has a wire or a supply mark on it.
    for (const p of u1.pins) assert.ok(d.wires.some((w) => w.pins.includes(p.id)) || d.supplies.some((s) => s.pin === p.id), `${part} ${p.id}`);
  }
});

test('an unknown chip with numbered legs has them split as on the package, and a side the reading kept wins', () => {
  const circuit: Circuit = {
    format: 'circuitplan/circuit@0',
    title: 'Numbered',
    supplies: [],
    parts: [{ ref: 'U1', kind: 'ic' }, ...Array.from({ length: 8 }, (_, i) => ({ ref: `R${i + 1}`, kind: 'resistor' as const, value: '1k' }))],
    nets: Array.from({ length: 8 }, (_, i) => ({ name: `N${i + 1}`, pins: [`U1.${i + 1}`, `R${i + 1}.1`] })),
    layout: { parts: { U1: { x: 300, y: 200 } } },
  };
  const sides = (c: Circuit) => {
    const u1 = drawSchematic(c, catalog).parts.find((g) => g.key === 'U1')!;
    return Object.fromEntries(Object.entries(u1.chip!.sides).map(([s, list]) => [s, list!.map((p) => p.name)]));
  };
  assert.deepEqual(sides(circuit), { left: ['1', '2', '3', '4'], right: ['8', '7', '6', '5'], top: [], bottom: [] });
  const told = { ...circuit, layout: { ...circuit.layout!, sides: { U1: { top: ['8'] } } } };
  assert.deepEqual(sides(told).top, ['8']);
  assert.ok(!sides(told).right.includes('8'));
});

// Two NAND gates of one chip in a row, a pull-up at the input and a resistor to ground at the output.
const gates: Circuit = {
  format: 'circuitplan/circuit@0',
  title: 'Two gates',
  supplies: [{ net: '+5V', volts: 5 }, { net: 'GND', volts: 0 }],
  parts: [
    { ref: 'U1', kind: 'ic', part: 'SN74HC00N' },
    { ref: 'R1', kind: 'resistor', value: '10k' },
    { ref: 'R2', kind: 'resistor', value: '330' },
  ],
  nets: [
    { name: '+5V', pins: ['U1.VCC', 'R1.1'] },
    { name: 'GND', pins: ['U1.GND', 'R2.2'] },
    { name: 'IN', pins: ['R1.2', 'U1.1A', 'U1.1B'] },
    { name: 'MID', pins: ['U1.1Y', 'U1.2A', 'U1.2B'] },
    { name: 'OUT', pins: ['U1.2Y', 'R2.1'] },
  ],
  layout: {
    parts: { U1: { x: 300, y: 200 }, R1: { x: 150, y: 200, rot: 90 }, R2: { x: 550, y: 260, rot: 90 } },
    units: { U1: [{ unit: 1, gate: 'nand', x: 250, y: 200 }, { unit: 2, gate: 'nand', x: 400, y: 200 }] },
  },
};

test('the part asked about shows its own wires only as far as the next branch, the next leg or its area, and the marks at its own legs', () => {
  const d = drawSchematic(gates, catalog);
  const on = (p: Pt, w: Pt[]) => w.some((q, j) => j > 0 && (q.x === w[j - 1].x ? p.x === q.x && within(p.y, q.y, w[j - 1].y) : p.y === q.y && within(p.x, q.x, w[j - 1].x)));
  for (const key of ['U1/1', 'U1/2', 'R1', 'R2']) {
    const g = d.parts.find((x) => x.key === key)!;
    const legs = g.pins.map((p) => p.id);
    const ink = askedInk(d, key);
    assert.ok(ink.stretches.length > 0, key);
    for (const { wire, points } of ink.stretches) {
      const w = d.wires[wire];
      // From one of its own legs, along that wire.
      assert.ok(legs.some((id) => w.pins.includes(id) && JSON.stringify(d.pins.find((p) => p.id === id)!.at) === JSON.stringify(points[0])), `${key} starts at its leg`);
      for (const p of points) assert.ok(on(p, w.points), `${key} ${p.x},${p.y} on its wire`);
      // No branch joins it before its end.
      for (const dot of d.dots) assert.ok(!points.slice(1, -1).some((p) => p.x === dot.x && p.y === dot.y), `${key} passes a dot`);
      const end = points.at(-1)!;
      const box = {
        minX: Math.min(g.box.minX, ...g.pins.map((p) => p.at.x)) - ASK_REACH,
        maxX: Math.max(g.box.maxX, ...g.pins.map((p) => p.at.x)) + ASK_REACH,
        minY: Math.min(g.box.minY, ...g.pins.map((p) => p.at.y)) - ASK_REACH,
        maxY: Math.max(g.box.maxY, ...g.pins.map((p) => p.at.y)) + ASK_REACH,
      };
      assert.ok(end.x >= box.minX && end.x <= box.maxX && end.y >= box.minY && end.y <= box.maxY, `${key} ends in its area`);
    }
  }
  const marks = (key: string) => [...askedInk(d, key).supplies].map((i) => d.supplies[i].pin).sort();
  assert.deepEqual(marks('U1/1'), []);
  assert.deepEqual(marks('R1'), ['R1.1']);
  assert.deepEqual(marks('R2'), ['R2.2']);
  assert.deepEqual(marks('U1/power'), ['GND', 'VCC'].map((n) => `U1.${n}`));
  assert.deepEqual(askedInk(d, 'U1/power').stretches, []);
  for (const key of [undefined, 'nothing']) assert.deepEqual(askedInk(d, key), { stretches: [], supplies: new Set(), terminals: new Set() });
});

test('the tint stops at the ring around the part on the photo, at a branch, or a grid step or two past the symbol', () => {
  // A resistor with its legs at -30 and 30, a long wire from its right leg to another part's leg at
  // 300, and a branch joining that wire at 200; R3 is beside it.
  const part = (key: string, x: number, y = 0): PartGeo => ({
    key,
    part: { ref: key, kind: 'resistor' },
    name: key,
    x,
    y,
    rot: 0,
    pins: [
      { id: `${key}.1`, at: { x: x - 30, y }, out: { x: -1, y: 0 }, name: '1' },
      { id: `${key}.2`, at: { x: x + 30, y }, out: { x: 1, y: 0 }, name: '2' },
    ],
    box: { minX: x - 20, maxX: x + 20, minY: y - 8, maxY: y + 8 },
  });
  const parts = [part('R1', 0), part('R2', 330), part('R3', 200, 100)];
  const d: Drawing = {
    parts,
    pins: parts.flatMap((g) => g.pins),
    wires: [{ net: 'A', pins: ['R1.2', 'R2.1'], points: [{ x: 30, y: 0 }, { x: 300, y: 0 }] }],
    dots: [{ x: 200, y: 0 }],
    supplies: [],
    terminals: [],
    view: { minX: -100, maxX: 400, minY: -100, maxY: 100 },
    ink: { minX: -100, maxX: 400, minY: -100, maxY: 100 },
  };
  const ends = (key: string, reach?: Pt) => askedInk(d, key, reach).stretches.map((s) => s.points.at(-1)!.x);
  // No photo: ASK_REACH past its leg.
  assert.deepEqual(ends('R1'), [30 + ASK_REACH]);
  // The ring on the photo reaches further: up to its edge.
  assert.deepEqual(ends('R1', { x: 120, y: 120 }), [120]);
  // A ring that takes in the branch: up to the branch.
  assert.deepEqual(ends('R1', { x: 400, y: 400 }), [200]);
  // From the other end, the part there stops in its own area too.
  assert.deepEqual(ends('R2'), [300 - ASK_REACH]);
  // R3 has no wire of its own.
  assert.deepEqual(ends('R3', { x: 400, y: 400 }), []);
  // The ring in the photo, 0.1 of a 1000 by 500 photo across, on a layout 1.5 units to a thousandth
  // across and 0.75 down: the same both ways.
  assert.deepEqual(ringReach(0.1, { width: 1000, height: 500 }, { x: 1.5, y: 0.75 }), { x: 105, y: 105 });
});

const within = (v: number, a: number, b: number) => v >= Math.min(a, b) && v <= Math.max(a, b);
