// Boards lettered the other way: held so that its numbers grow from left to right, row j is at the
// top and row a at the bottom. The layout stays the same; only the letters in the names change.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FULL_830, HALF_400, printedHole, RAIL_BREAK } from '../src/board.ts';
import type { Hole, Lettering, RowLetter } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading, ReadPart } from '../src/reading.ts';
import { buildSteps } from '../src/steps.ts';
import type { BuildStep } from '../src/steps.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const part = (ref: string, kind: ReadPart['kind'], more: Partial<ReadPart> = {}): ReadPart => ({ ref, kind, x: 500, y: 500, ...more });

// A row's letter worked out by hand: a and j, b and i, and so on, change places.
const OTHER: Record<RowLetter, RowLetter> = { a: 'j', b: 'i', c: 'h', d: 'g', e: 'f', f: 'e', g: 'd', h: 'c', i: 'b', j: 'a' };
const by = (h: Hole, lettering: Lettering) => `${lettering === 'a-top' ? h.row : OTHER[h.row]}${h.col}`;

// Every hole name in a text with the letter of its row changed.
const mirrored = (text: string) => text.replace(/\b([a-j])(\d+)\b/g, (_, row: RowLetter, col) => `${OTHER[row]}${col}`);

for (const board of [FULL_830, HALF_400]) {
  test(`on a board of ${board.columns} columns with j at the top, a chip with its notch to the left has pins 1 to N/2 along row e, the numbers going up`, () => {
    const circuit = loadFixture('ne555-blinker');
    const placement = placeCircuit(circuit, catalog, board);
    const u1 = placement.ics.find((ic) => ic.ref === 'U1')!;
    const n = u1.pins.length;
    const at = (pin: number) => printedHole(u1.pins.find((p) => p.number === pin)!.hole, 'j-top');
    const number = (name: string) => Number(name.slice(1));
    // A real chip seen from above with its notch to the left: pin 1 at the bottom left, pins 1 to
    // N/2 along the bottom from left to right, and pin N straight above pin 1. The bottom of the
    // chip is the row just below the channel, e on this board.
    const bottom = Array.from({ length: n / 2 }, (_, i) => at(i + 1));
    assert.ok(bottom.every((h) => h.startsWith('e')), bottom.join(' '));
    for (let i = 1; i < bottom.length; i++) assert.equal(number(bottom[i]), number(bottom[i - 1]) + 1, bottom.join(' '));
    for (let k = 1; k <= n / 2; k++) assert.equal(at(n + 1 - k), `f${number(bottom[k - 1])}`);
    // The same holes as on the other kind of board, where that row is f.
    for (let pin = 1; pin <= n; pin++) assert.equal(mirrored(at(pin)), printedHole(u1.pins.find((p) => p.number === pin)!.hole, 'a-top'));

    // And the step says so: pin 1 in the hole printed there, the chip's rows from the left end.
    const step = buildSteps(circuit, catalog, placement, undefined, 'j-top').find((s) => s.item?.id === 'U1')!;
    assert.deepEqual(step.notes, ['It straddles the center channel.', `Notch faces left. The dot marks pin 1, at ${bottom[0]}.`]);
    const [low, high] = [number(bottom[0]), number(bottom.at(-1)!)];
    assert.deepEqual(step.at, [`e${low}-e${high}`, `f${low}-f${high}`]);
    assert.deepEqual(step.targets, [u1.pins.find((p) => p.number === 1)!.hole]);
  });
}

test('the lettering changes only the names: the placement and what each step points at stay the same', () => {
  for (const wires of ['jumper', 'flat'] as const) {
    const circuit = loadFixture('ne555-blinker');
    const placement = placeCircuit(circuit, catalog, undefined, { wires });
    const laid = structuredClone(placement);
    const aTop = buildSteps(circuit, catalog, placement, undefined, 'a-top');
    const jTop = buildSteps(circuit, catalog, placement, undefined, 'j-top');
    assert.deepEqual(placement, laid);
    assert.deepEqual(placeCircuit(circuit, catalog, undefined, { wires }), laid);
    const pointsAt = (s: BuildStep) => ({ group: s.group, title: s.title, detail: s.detail, item: s.item, targets: s.targets, kit: s.kit, need: s.need, leds: s.finish?.leds, see: s.finish?.see, shows: s.finish?.checks.map((c) => c.step) });
    assert.deepEqual(jTop.map(pointsAt), aTop.map(pointsAt));
    // The default is the board the app draws, with row a at the top.
    assert.deepEqual(buildSteps(circuit, catalog, placement), aTop);
    // Every hole a note, the checklist or the last checks name is the same hole, by the other letter.
    const words = (s: BuildStep) => [...s.notes, ...(s.checklist ?? []), ...(s.finish?.look ?? [])];
    assert.deepEqual(jTop.map(words), aTop.map((s) => words(s).map(mirrored)));
    assert.ok(jTop.some((s, i) => words(s).join() !== words(aTop[i]).join()));
    // And the same holes where each step goes.
    const holes = (s: BuildStep) => s.at.flatMap((a) => a.match(/\b[a-j]\d+\b/g) ?? []).sort();
    assert.deepEqual(jTop.map(holes), aTop.map((s) => holes(s).map(mirrored).sort()));
  }
});

test('a long circuit with j at the top: its rails joined in the middle by their columns, and every hole by its other letter', () => {
  const circuit: Circuit = JSON.parse(readFileSync(new URL('../../fixtures/stress/clock-module.json', import.meta.url), 'utf8'));
  for (const wires of ['jumper', 'flat'] as const) {
    const placement = placeCircuit(circuit, catalog, undefined, { wires });
    assert.deepEqual(verifyPlacement(circuit, catalog, placement), []);
    const [aTop, jTop] = (['a-top', 'j-top'] as const).map((l) => buildSteps(circuit, catalog, placement, { top: 'blue-red', bottom: 'red-blue' }, l));
    // The wires across the middle name a rail and two columns, which both kinds of board print the
    // same, so their steps are the same.
    const joins = (steps: BuildStep[]) => steps.filter((s) => s.title.endsWith('in the middle'));
    assert.deepEqual(
      joins(jTop).map((s) => s.title),
      ['Join the top red rail in the middle', 'Join the top blue rail in the middle', 'Join the bottom red rail in the middle', 'Join the bottom blue rail in the middle'],
    );
    assert.deepEqual(joins(jTop), joins(aTop));
    for (const s of joins(jTop)) {
      assert.deepEqual(s.at, [`column ${RAIL_BREAK.left}`, `column ${RAIL_BREAK.right}`]);
      assert.ok(s.notes.includes('No gap in the line on your board? Then you can leave this wire out.'));
    }
    assert.ok(jTop.find((s) => s.title === 'Power on')!.notes.includes('Any hole along the same rail works.'));
    assert.ok(jTop.at(-1)!.finish!.look.includes('Each rail with a gap in the middle has a wire across it.'));
    // Everything else as on a short circuit: the same steps, each hole by its other letter.
    const pointsAt = (s: BuildStep) => ({ group: s.group, title: s.title, detail: s.detail, item: s.item, targets: s.targets, kit: s.kit, need: s.need, leds: s.finish?.leds, see: s.finish?.see, shows: s.finish?.checks.map((c) => c.step) });
    assert.deepEqual(jTop.map(pointsAt), aTop.map(pointsAt));
    const words = (s: BuildStep) => [...s.notes, ...(s.checklist ?? []), ...(s.finish?.look ?? [])];
    assert.deepEqual(jTop.map(words), aTop.map((s) => words(s).map(mirrored)));
    const holes = (s: BuildStep) => s.at.flatMap((a) => a.match(/\b[a-j]\d+\b/g) ?? []).sort();
    assert.deepEqual(jTop.map(holes), aTop.map((s) => holes(s).map(mirrored).sort()));
    assert.ok(jTop.some((s) => holes(s).length));
  }
});

test('a flat wire across the middle of a rail is cut to the room between its two columns', () => {
  // Long enough to use both halves of a rail, and short enough for flat wires.
  const circuit: Circuit = JSON.parse(readFileSync(new URL('../../fixtures/stress/seven-segment-counter.json', import.meta.url), 'utf8'));
  const placement = placeCircuit(circuit, catalog, undefined, { wires: 'flat' });
  assert.equal(placement.wires, 'flat');
  const joins = buildSteps(circuit, catalog, placement).filter((s) => s.title.endsWith('in the middle'));
  assert.ok(joins.length > 0);
  for (const s of joins) {
    assert.deepEqual(s.at, [`column ${RAIL_BREAK.left}`, `column ${RAIL_BREAK.right}`]);
    assert.equal(s.detail?.endsWith(`${Math.round((RAIL_BREAK.right - RAIL_BREAK.left) * 2.54)} mm`), true, s.detail);
  }
});

// The blink sketch's LED on a Nano, with a resistor to its own ground.
const blink: Circuit = {
  format: CIRCUIT_FORMAT,
  title: 'Arduino',
  supplies: [],
  parts: [
    { ref: 'U1', kind: 'ic', part: 'ARDUINO-NANO' },
    { ref: 'R1', kind: 'resistor', value: '330' },
    { ref: 'D1', kind: 'led', value: 'red' },
  ],
  nets: [
    { name: 'N1', pins: ['U1.D13', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'N3', pins: ['D1.K', 'U1.GND'] },
  ],
};

test('a Nano at the left end on both kinds of board, its pins named by the letters each prints', () => {
  const placement = placeCircuit(blink, catalog);
  assert.equal(placement.ics[0].startCol, 1);
  const place = (lettering: Lettering) => buildSteps(blink, catalog, placement, undefined, lettering).find((s) => s.title === 'Place U1 (Arduino Nano)')!;
  const [aTop, jTop] = [place('a-top'), place('j-top')];
  for (const step of [aTop, jTop]) assert.ok(step.notes[0].includes('at the left end of the breadboard') && step.notes[0].includes('USB socket facing out'), step.notes[0]);
  assert.ok(aTop.notes.includes('Pin D12 goes in d1, at the top left, by the USB socket, and D13 in h1, below it.'), aTop.notes.join(' | '));
  assert.ok(jTop.notes.includes('Pin D12 goes in g1, at the top left, by the USB socket, and D13 in c1, below it.'), jTop.notes.join(' | '));
  assert.deepEqual(aTop.at, ['d1-d15', 'h1-h15']);
  assert.deepEqual(jTop.at, ['c1-c15', 'g1-g15']);
  assert.deepEqual(jTop.targets, aTop.targets);
});

test('parts, wires and rails in both letterings', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog);
  for (const lettering of ['a-top', 'j-top'] as const) {
    const steps = buildSteps(circuit, catalog, placement, undefined, lettering);
    const name = (h: Hole) => by(h, lettering);
    const leg = (ref: string, pin: string) => placement.parts.find((p) => p.ref === ref)!.legs.find((l) => l.pin === pin)!.hole;
    const step = (ref: string) => steps.find((s) => s.item?.id === ref)!;
    // A part: its holes from left to right, and which leg goes where.
    const d1 = step('D1');
    assert.ok(d1.notes.includes(`Long leg (anode) in ${name(leg('D1', 'A'))}, short leg (cathode) in ${name(leg('D1', 'K'))}.`), d1.notes.join(' | '));
    assert.deepEqual(d1.at, [leg('D1', 'A'), leg('D1', 'K')].sort((a, b) => a.col - b.col).map(name));
    const c1 = step('C1');
    assert.ok(c1.notes.includes(`The stripe marks the minus leg: minus in ${name(leg('C1', '-'))}, plus in ${name(leg('C1', '+'))}.`), c1.notes.join(' | '));
    const check = steps.find((s) => s.title === 'Before you power on')!;
    assert.ok(check.checklist!.includes(`D1 short leg is in ${name(leg('D1', 'K'))}.`));
    assert.ok(check.checklist!.includes(`C1 stripe faces ${name(leg('C1', '-'))}.`));
    // A wire: both its ends as the board prints them, a rail by its colour alone.
    for (const j of placement.jumpers) {
      const s = step(j.id);
      [j.from, j.to].forEach((p, i) => (p.kind === 'hole' ? assert.equal(s.at[i], name(p)) : assert.match(s.at[i], /^(top|bottom) (red|blue) rail( \(.+\))?$/)));
    }
    const tap = placement.jumpers.find((j) => [j.from, j.to].some((p) => p.kind === 'rail' && p.rail === 'top+') && [j.from, j.to].some((p) => p.kind === 'hole'))!;
    assert.equal(step(tap.id).title, 'Wire to the top red rail');
    assert.deepEqual(
      step(tap.id).at,
      [tap.from, tap.to].map((p) => (p.kind === 'hole' ? name(p) : 'top red rail (+9 V)')),
    );
    // The rails: joined, and the supply clipped on, by their colours only, the same on both boards.
    for (const bridge of steps.filter((s) => s.group === 'Power')) for (const a of bridge.at) assert.match(a, /^(top|bottom) (red|blue) rail/);
    assert.deepEqual(steps.find((s) => s.title === 'Power on')!.at, ['+9 V to top red rail', 'Ground to top blue rail']);
  }
});

test('a TO-92 transistor, flat side to you: towards row j on one kind, row a on the other, its legs in the same order', () => {
  const circuit: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'A transistor switches an LED',
    supplies: [
      { net: 'VCC', volts: 5 },
      { net: 'GND', volts: 0 },
    ],
    parts: [
      { ref: 'Q1', kind: 'ic', part: '2N3904' },
      { ref: 'R1', kind: 'resistor', value: '10k' },
      { ref: 'R2', kind: 'resistor', value: '330' },
      { ref: 'D1', kind: 'led', value: 'red' },
    ],
    nets: [
      { name: 'VCC', pins: ['R1.1', 'R2.1'] },
      { name: 'BASE', pins: ['R1.2', 'Q1.B'] },
      { name: 'LED', pins: ['R2.2', 'D1.A'] },
      { name: 'DRIVE', pins: ['D1.K', 'Q1.C'] },
      { name: 'GND', pins: ['Q1.E'] },
    ],
  };
  const placement = placeCircuit(circuit, catalog);
  const q1 = placement.ics.find((ic) => ic.ref === 'Q1')!;
  assert.equal(q1.package.type, 'TO-92');
  const said = (lettering: Lettering) => buildSteps(circuit, catalog, placement, undefined, lettering).find((s) => s.item?.id === 'Q1')!;
  const [aTop, jTop] = [said('a-top'), said('j-top')];
  assert.equal(aTop.notes[0], 'The flat side faces you (towards row j). Spread the legs to three holes.');
  assert.equal(jTop.notes[0], 'The flat side faces you (towards row a). Spread the legs to three holes.');
  // The same legs in the same order, left to right, the numbers going up on both.
  const order = (step: BuildStep) => step.notes.find((n) => n.startsWith('From left to right: '))!;
  const legs: Record<string, string> = { E: 'emitter', B: 'base', C: 'collector' };
  assert.equal(order(aTop), `From left to right: ${q1.pins.map((p) => `${legs[p.name]} in ${by(p.hole, 'a-top')}`).join(', ')}.`);
  assert.equal(order(jTop), mirrored(order(aTop)));
  const numbers = (note: string) => [...note.matchAll(/ in [a-j](\d+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(numbers(order(jTop)), [...numbers(order(aTop))].sort((a, b) => a - b));
  assert.deepEqual(jTop.at, [q1.pins.map((p) => by(p.hole, 'j-top')).join(', ')]);
});

test('a wide chip: the rows its legs are in and the rows it covers, by the letters of each kind of board', () => {
  // An ADC0808 reading a divider, its top bit lighting an LED.
  const reading: Reading = {
    parts: [
      part('U1', 'ic', { partNumber: 'ADC0808CCN', x: 500, y: 500 }),
      part('R1', 'resistor', { value: '10k', x: 200, y: 300, rotation: 90 }),
      part('R2', 'resistor', { value: '10k', x: 200, y: 700, rotation: 90 }),
      part('R3', 'resistor', { value: '330', x: 800, y: 400 }),
      part('D1', 'led', { value: 'red', x: 900, y: 600, rotation: 90 }),
    ],
    nets: [
      { label: 'VCC', pins: [{ ref: 'U1', label: 'VCC' }, { ref: 'U1', label: 'VREF(+)' }, { ref: 'R1' }] },
      { pins: [{ ref: 'R1' }, { ref: 'R2' }, { ref: 'U1', label: 'IN0' }] },
      { pins: [{ ref: 'U1', number: 21 }, { ref: 'R3' }] },
      { pins: [{ ref: 'R3' }, { ref: 'D1', label: 'A' }] },
      { label: 'GND', pins: [{ ref: 'U1', label: 'GND' }, { ref: 'U1', label: 'VREF(-)' }, { ref: 'R2' }, { ref: 'D1', label: 'K' }] },
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  };
  const { circuit } = checkReading(reading, catalog);
  const placement = placeCircuit(circuit, catalog);
  const u1 = placement.ics.find((i) => i.ref === 'U1')!;
  const pin1 = u1.pins.find((p) => p.number === 1)!.hole;
  const [first, last] = [u1.startCol, u1.startCol + u1.pins.length / 2 - 1];
  const said = (lettering: Lettering) => buildSteps(circuit, catalog, placement, undefined, lettering).find((s) => s.item?.id === 'U1')!;
  const [aTop, jTop] = [said('a-top'), said('j-top')];
  assert.deepEqual(aTop.notes, [
    'It is a wide chip: it straddles the center channel with its legs in rows c and g, over rows d, e and f.',
    `Notch faces left. The dot marks pin 1, at g${pin1.col}.`,
  ]);
  assert.deepEqual(jTop.notes, [
    'It is a wide chip: it straddles the center channel with its legs in rows d and h, over rows e, f and g.',
    `Notch faces left. The dot marks pin 1, at d${pin1.col}.`,
  ]);
  assert.deepEqual(aTop.at, [`c${first}-c${last}`, `g${first}-g${last}`]);
  assert.deepEqual(jTop.at, [`d${first}-d${last}`, `h${first}-h${last}`]);
  assert.deepEqual(jTop.targets, aTop.targets);
});

test('a DIP switch: its ON side away from you, towards row a on one kind and row j on the other', () => {
  // Two switches of four pull logic inputs up to VCC; resistors hold them low while off.
  const reading: Reading = {
    parts: [
      part('SW1', 'ic', { partNumber: 'SW_DIP_x04', x: 400, y: 500 }),
      part('R1', 'resistor', { value: '10k', x: 600, y: 400, rotation: 90 }),
      part('R2', 'resistor', { value: '10k', x: 700, y: 400, rotation: 90 }),
    ],
    nets: [
      { label: 'VCC', pins: [{ ref: 'SW1', number: 8 }, { ref: 'SW1', number: 7 }] },
      { label: 'A', pins: [{ ref: 'SW1', number: 1 }, { ref: 'R1' }] },
      { label: 'B', pins: [{ ref: 'SW1', number: 2 }, { ref: 'R2' }] },
      { label: 'GND', pins: [{ ref: 'R1' }, { ref: 'R2' }] },
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  };
  const { circuit } = checkReading(reading, catalog);
  const placement = placeCircuit(circuit, catalog);
  const sw = placement.ics.find((i) => i.ref === 'SW1')!;
  const col = sw.pins.find((p) => p.name === '1')!.hole.col;
  const said = (lettering: Lettering) => buildSteps(circuit, catalog, placement, undefined, lettering).find((s) => s.title === 'Place SW1 (206-4)')!;
  const ways = (step: BuildStep) => step.notes[0];
  assert.equal(ways(said('a-top')), `It sits across the channel like a chip, with the side marked ON away from you (towards row a). Switch 1 is then on the left: slid to ON it joins f${col} and e${col}.`);
  assert.equal(ways(said('j-top')), `It sits across the channel like a chip, with the side marked ON away from you (towards row j). Switch 1 is then on the left: slid to ON it joins e${col} and f${col}.`);
});
