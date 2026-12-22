import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HALF_400, holeName, railHalf } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit, Net, Supply } from '../src/circuit.ts';
import { stillToDo } from '../src/draw.ts';
import { matchPart } from '../src/naming.ts';
import { checkReading } from '../src/reading.ts';
import { coveredHoles, pinHole } from '../src/packages.ts';
import { PlacementError, placeCircuit } from '../src/place.ts';
import { socketOf } from '../src/beside.ts';
import { buildSteps } from '../src/steps.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const NANO = { type: 'NANO' as const, pins: 30 };

function circuit(nets: Net[], supplies: Supply[] = [], more: Circuit['parts'] = []): Circuit {
  return {
    format: CIRCUIT_FORMAT,
    title: 'Arduino',
    supplies,
    parts: [{ ref: 'U1', kind: 'ic', part: 'ARDUINO-NANO' }, { ref: 'R1', kind: 'resistor', value: '330' }, { ref: 'D1', kind: 'led', value: 'red' }, ...more],
    nets,
  };
}

// The blink sketch's LED: D13, a resistor and an LED to the board's ground.
const blink = () =>
  circuit([
    { name: 'N1', pins: ['U1.D13', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'N3', pins: ['D1.K', 'U1.GND'] },
  ]);

const build = (c: Circuit) => {
  const placement = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, placement), []);
  return { placement, steps: buildSteps(c, catalog, placement) };
};

test('the Nano sits across the channel in rows d and h, pin 1 at the top right, USB to the left', () => {
  const at = (pin: number) => holeName(pinHole(NANO, pin, 10));
  assert.deepEqual([1, 15, 16, 30].map(at), ['d24', 'd10', 'h10', 'h24']);
  const entry = catalog.entry('ARDUINO-NANO')!;
  const named = (name: string) => at(entry.pins.find((p) => p.name === name)!.number);
  assert.deepEqual(['D1', 'D12', 'D13', 'VIN', '5V', 'GND', 'GND2'].map(named), ['d24', 'd10', 'h10', 'h24', 'h21', 'h23', 'd21']);
  const covered = new Set(coveredHoles(NANO, 10).map(holeName));
  // Under the board: the middle rows, and the columns past either end of its pins.
  for (const h of ['g10', 'e17', 'f24', 'd9', 'h25', 'e25']) assert.ok(covered.has(h), h);
  // Rows a to c, i and j stay free, and so do the holes of the pins themselves.
  for (const h of ['b10', 'c17', 'i24', 'j9', 'd10', 'h24', 'd8', 'h26']) assert.ok(!covered.has(h), h);
});

test('schematics name it Arduino Nano or Nano', () => {
  for (const name of ['Arduino Nano', 'NANO', 'Arduino Nano V3', 'A000005']) assert.equal(matchPart(name, catalog).entry?.id, 'ARDUINO-NANO', name);
});

test('a reading of an Arduino drawn as a box, its pins named as boards print them', () => {
  const labels = ['+5V', '3.3V', 'TX', 'RX0', '~D3', '13', 'SDA', 'A5/SCL', 'REF', 'RST', 'GND', 'VIN'];
  const { circuit: c, notes } = checkReading(
    {
      parts: [
        { ref: 'U1', kind: 'ic', partNumber: 'Arduino Nano', x: 500, y: 500 },
        ...labels.map((_, i) => ({ ref: `R${i + 1}`, kind: 'resistor', value: '1k', x: 100, y: 80 * i })),
      ],
      // Each resistor between one board pin and a wire they all share.
      nets: [...labels.map((label, i) => ({ pins: [{ ref: 'U1', label }, { ref: `R${i + 1}` }] })), { label: 'X', pins: labels.map((_, i) => ({ ref: `R${i + 1}` })) }],
      supplies: [],
    },
    catalog,
  );
  assert.deepEqual(notes.filter((n) => /pin|wire/i.test(n)), []);
  const at = (i: number) => c.nets.find((n) => n.name !== 'X' && n.pins.some((p) => p.startsWith(`R${i + 1}.`)))?.pins.find((p) => p.startsWith('U1.'));
  assert.deepEqual(labels.map((_, i) => at(i)), ['5V', '3V3', 'D1', 'D0', 'D3', 'D13', 'A4', 'A5', 'AREF', 'RESET', 'GND', 'VIN'].map((n) => `U1.${n}`));
});

test('a Nano powers its own circuit over USB: no bench supply, its ground pin wired to the LED', () => {
  const c = blink();
  assert.deepEqual(stillToDo(c, catalog), []);
  assert.deepEqual(electricalChecks(c, catalog), []);
  const { placement, steps } = build(c);
  assert.deepEqual(placement.supplies, [{ net: 'N3', volts: 0, rail: 'bottom-', by: 'U1' }]);
  // The board goes in first, at the left end.
  assert.deepEqual([placement.ics[0].ref, placement.ics[0].startCol], ['U1', 1]);
  // Its GND pin's strip has one wire, straight to the LED's: no rail between the two.
  const gnd = placement.ics[0].pins.find((p) => p.name === 'GND')!.hole;
  assert.deepEqual(placement.jumpers.filter((j) => j.net === 'N3').map((j) => j.purpose), ['link']);
  assert.ok(placement.jumpers.some((j) => j.net === 'N3' && [j.from, j.to].some((p) => p.kind === 'hole' && p.col === gnd.col)));

  const kit = steps[0].kit!.map((k) => k.label);
  assert.ok(kit.includes('Arduino Nano') && kit.includes('USB cable, Mini-B'), kit.join(', '));
  assert.ok(!kit.some((k) => k.startsWith('Bench supply')), kit.join(', '));
  const place = steps.find((s) => s.title === 'Place U1 (Arduino Nano)')!;
  assert.equal(place.group, 'Chips');
  assert.ok(place.notes[0].includes('at the left end of the breadboard') && place.notes[0].includes('USB socket facing out'));
  assert.ok(place.notes.includes('Pin D12 goes in d1, at the top left, by the USB socket, and D13 in h1, below it.'), place.notes.join(' | '));
  const on = steps.find((s) => s.title === 'Power on')!;
  assert.equal(on.detail, 'USB');
  assert.ok(on.notes[0].startsWith('Upload your program to U1'));
  assert.ok(steps.find((s) => s.title === 'Before you power on')!.checklist!.includes('The USB cable is unplugged.'));
});

test("an LED on the board's 5 V is said to light, and the 5 V rail comes from the board", () => {
  const c = circuit([
    { name: 'P', pins: ['U1.5V', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'G', pins: ['D1.K', 'U1.GND'] },
  ]);
  assert.deepEqual(electricalChecks(c, catalog), []);
  const { placement, steps } = build(c);
  assert.deepEqual(placement.supplies, [
    { net: 'P', volts: 5, rail: 'bottom+', by: 'U1' },
    { net: 'G', volts: 0, rail: 'bottom-', by: 'U1' },
  ]);
  assert.deepEqual(steps.at(-1)!.finish!.leds, { D1: { kind: 'on' } });
});

test("the board's 3.3 V next to its 5 V gets no rail: its pin is wired straight to the part", () => {
  const c = circuit(
    [
      { name: 'P', pins: ['U1.5V', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'G', pins: ['D1.K', 'U1.GND', 'R2.2'] },
      { name: 'L', pins: ['U1.3V3', 'R2.1'] },
    ],
    [],
    [{ ref: 'R2', kind: 'resistor', value: '10k' }],
  );
  assert.deepEqual(stillToDo(c, catalog), []);
  const { placement } = build(c);
  assert.deepEqual(Object.values(placement.rails), ['P', 'G', 'P', 'G']);
  assert.ok(placement.jumpers.some((j) => j.net === 'L' && j.purpose === 'link'));
});

test('with a bench supply as well, the bench gives its own voltage and both grounds are one', () => {
  const c = circuit(
    [
      { name: '+9V', pins: ['R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K', 'U1.GND', 'R2.2'] },
      { name: 'N4', pins: ['U1.D2', 'R2.1'] },
    ],
    [
      { net: '+9V', volts: 9 },
      { net: 'GND', volts: 0 },
    ],
    [{ ref: 'R2', kind: 'resistor', value: '10k' }],
  );
  assert.deepEqual(electricalChecks(c, catalog), []);
  const { placement, steps } = build(c);
  assert.deepEqual(placement.supplies, [
    { net: '+9V', volts: 9, rail: 'bottom+' },
    { net: 'GND', volts: 0, rail: 'bottom-' },
  ]);
  // The board's ground pin is in the bottom half, so the leads go there too: with them on the top
  // rails there would be a bridge for each.
  assert.ok(placement.jumpers.filter((j) => j.purpose === 'rail-bridge').length <= 1);
  const kit = steps[0].kit!.map((k) => k.label);
  assert.ok(kit.includes('Bench supply, +9 V') && kit.includes('USB cable, Mini-B'), kit.join(', '));
  assert.equal(steps.find((s) => s.title === 'Power on')!.detail, 'Bench supply and USB');
});

test('a board keeps the left end, its USB socket clear: parts, other chips and bridges go past it', () => {
  // An LED on each side of the board, and a 595 fed from its 5 V.
  const c = circuit(
    [
      { name: 'O', pins: ['U1.D2', 'R1.1'] },
      { name: 'L', pins: ['R1.2', 'D1.A'] },
      { name: 'V', pins: ['U1.5V', 'U2.VCC', "U2.SRCLR'"] },
      { name: 'G', pins: ['D1.K', 'U1.GND', 'U2.GND', "U2.OE'", 'D2.K'] },
      { name: 'S', pins: ['U1.D11', 'U2.SER'] },
      { name: 'C', pins: ['U1.D13', 'U2.SRCLK'] },
      { name: 'Q', pins: ['U2.QB', 'R2.1'] },
      { name: 'M', pins: ['R2.2', 'D2.A'] },
      { name: 'K', pins: ['U1.D8', 'U2.RCLK'] },
    ],
    [],
    [{ ref: 'U2', kind: 'ic', part: 'SN74HC595N' }, { ref: 'R2', kind: 'resistor', value: '330' }, { ref: 'D2', kind: 'led', value: 'green' }],
  );
  for (const part of ['ARDUINO-NANO', 'RPI-PICO']) {
    const names: Record<string, string> = { 'U1.D2': 'U1.GP2', 'U1.5V': 'U1.3V3', 'U1.D11': 'U1.GP19', 'U1.D13': 'U1.GP18', 'U1.D8': 'U1.GP17' };
    const own: Circuit =
      part === 'ARDUINO-NANO' ? c : { ...c, parts: c.parts.map((p) => (p.ref === 'U1' ? { ...p, part } : p)), nets: c.nets.map((n) => ({ ...n, pins: n.pins.map((p) => names[p] ?? p) })) };
    const { placement, steps } = build(own);
    const [board, chip] = placement.ics;
    assert.deepEqual([board.ref, board.startCol], ['U1', 1], part);
    const last = Math.max(...board.pins.map((p) => p.hole.col));
    assert.ok(chip.startCol > last + 1, part);
    // The bridges are past everything else, not over the board.
    const bridges = placement.jumpers.filter((j) => j.purpose === 'rail-bridge');
    const used = Math.max(...placement.ics.flatMap((i) => i.pins.map((p) => p.hole.col)), ...placement.parts.flatMap((p) => p.legs.map((l) => l.hole.col)));
    assert.ok(bridges.length > 0 && bridges.every((j) => j.from.col === j.to.col && j.from.col > used), `${part}: ${bridges.map((j) => j.from.col)} past ${used}`);
    // The step says which way each one carries the supply.
    for (const j of bridges) {
      const step = steps.find((s) => s.item?.type === 'jumper' && s.item.id === j.id)!;
      const from = j.from.kind === 'rail' ? railHalf(j.from.rail) : '';
      assert.ok(step.notes[0].startsWith(`This carries the supply from the ${from} rail`), step.notes[0]);
    }
  }
});

test('on a half-size board too the Nano starts at column 1 and a small circuit fits beside it', () => {
  const c = blink();
  const placement = placeCircuit(c, catalog, HALF_400);
  assert.deepEqual(verifyPlacement(c, catalog, placement), []);
  assert.equal(placement.ics[0].startCol, 1);
});

test('the board power pins must not meet another supply, and its ground has to be the circuit ground', () => {
  const short = circuit(
    [
      { name: '+9V', pins: ['U1.5V', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K', 'U1.GND'] },
    ],
    [
      { net: '+9V', volts: 9 },
      { net: 'GND', volts: 0 },
    ],
  );
  const danger = electricalChecks(short, catalog).filter((x) => x.severity === 'danger');
  assert.deepEqual(danger.map((x) => x.code), ['BOARD_POWER_SHORT']);
  assert.match(danger[0].message, /U1 pin 5V gives 5 V and is on \+9 V/);

  // The LED goes to the bench ground, the board's GND to nothing.
  const apart = circuit(
    [
      { name: 'N1', pins: ['U1.D13', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K'] },
    ],
    [{ net: 'GND', volts: 0 }],
  );
  assert.deepEqual(electricalChecks(apart, catalog).map((x) => x.code), ['BOARD_NO_GROUND']);
});

test('VIN takes 7 to 12 V', () => {
  const c = circuit(
    [
      { name: '+5V', pins: ['U1.VIN', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K', 'U1.GND'] },
    ],
    [
      { net: '+5V', volts: 5 },
      { net: 'GND', volts: 0 },
    ],
  );
  const vin = electricalChecks(c, catalog).find((x) => x.code === 'BOARD_VIN')!;
  assert.equal(vin.message, 'U1 pin VIN takes 7 to 12 V and gets 5 V. Use the 5V pin.');
});

// The Uno is too big for the breadboard: it lies on the table to its left.
const uno = (nets: Net[], more: Circuit['parts'] = []): Circuit => ({
  format: CIRCUIT_FORMAT,
  title: 'Uno',
  supplies: [],
  parts: [{ ref: 'U1', kind: 'ic', part: 'ARDUINO-UNO' }, { ref: 'R1', kind: 'resistor', value: '330' }, { ref: 'D1', kind: 'led', value: 'red' }, ...more],
  nets,
});
const unoBlink = () =>
  uno([
    { name: 'N1', pins: ['U1.D13', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K', 'U1.GND'] },
  ]);

test("the Uno's sockets are where its user manual puts them, left of the breadboard", () => {
  const entry = catalog.entry('ARDUINO-UNO')!;
  const at = (name: string) => {
    const s = socketOf('UNO', 'U1', entry.pins.find((p) => p.name === name)!);
    return [Number(s.col.toFixed(2)), s.y];
  };
  // D0 and A5 at the far end of the board, level with each other, just left of the breadboard.
  assert.deepEqual(at('D0'), [-5, -4]);
  assert.deepEqual(at('A5'), [-5, 15]);
  // The odd gaps: 0.16 inch between D7 and D8, 0.2 inch between VIN and A0.
  assert.equal((at('D7')[0] - at('D8')[0]).toFixed(2), '1.60');
  assert.equal(at('A0')[0] - at('VIN')[0], 2);
  assert.deepEqual([at('SCL'), at('NC')], [[-22.6, -4], [-19, 15]]);
  // Every socket on the board's outline, none in the breadboard.
  for (const p of entry.pins) {
    const s = socketOf('UNO', 'U1', p);
    assert.ok(s.col > -30 && s.col < -3 && s.y >= -4 && s.y <= 15, p.name);
  }
});

test('schematics name it Arduino Uno or Uno', () => {
  for (const name of ['Arduino Uno', 'UNO', 'Uno R3', 'Arduino Uno Rev3', 'A000066', 'Genuino Uno']) assert.equal(matchPart(name, catalog).entry?.id, 'ARDUINO-UNO', name);
  assert.equal(matchPart('Arduino Nano', catalog).entry?.id, 'ARDUINO-NANO');
});

test('a Uno blink: the board beside the breadboard, a wire from each socket it uses', () => {
  const c = unoBlink();
  assert.deepEqual(stillToDo(c, catalog), []);
  assert.deepEqual(electricalChecks(c, catalog), []);
  const { placement, steps } = build(c);
  assert.deepEqual(placement.beside.map((b) => b.ref), ['U1']);
  assert.deepEqual(placement.ics, []);
  // Its GND gives the ground, straight to the LED, with nothing in a rail.
  assert.deepEqual(placement.supplies.map((s) => [s.net, s.volts, s.by]), [['GND', 0, 'U1']]);
  assert.ok(placement.jumpers.every((j) => j.from.kind !== 'rail' && j.to.kind !== 'rail'));
  const wires = placement.jumpers.filter((j) => j.purpose === 'board');
  assert.deepEqual(wires.map((j) => (j.from.kind === 'socket' ? j.from.pin : '')).sort(), ['D13', 'GND']);
  const d13 = wires.find((j) => j.net === 'N1')!;
  assert.equal(d13.to.kind, 'hole');
  // The strip it goes into is R1's.
  const r1 = placement.parts.find((p) => p.ref === 'R1')!.legs.find((l) => l.pin === '1')!.hole;
  assert.ok(d13.to.kind === 'hole' && d13.to.col === r1.col && (d13.to.row < 'f') === (r1.row < 'f'));

  const kit = steps[0].kit!.map((k) => k.label);
  assert.ok(kit.includes('Arduino Uno') && kit.includes('USB cable, Type-B'), kit.join(', '));
  const place = steps.find((s) => s.title === 'Place U1 (Arduino Uno)')!;
  assert.equal(place.group, 'Chips');
  assert.deepEqual(place.targets, []);
  assert.ok(place.notes.some((n) => n.includes('USB socket at the far left')));
  const wire = steps.find((s) => s.title === 'Wire U1 pin D13')!;
  assert.equal(wire.at[0], 'U1 13');
  assert.ok(wire.notes[0].includes('socket marked 13') && wire.notes[0].includes('digital header'));
  // The wires come after the board is laid down.
  assert.ok(steps.indexOf(wire) > steps.indexOf(place));
  const checklist = steps.find((s) => s.title === 'Before you power on')!.checklist!;
  assert.ok(checklist.includes('U1 lies to the left of the breadboard, with its USB socket at the far left.'), checklist.join(' / '));
});

test("the Uno's 5V and GND each go straight to the one strip they are for, and an analog pin's part sits in the bottom half", () => {
  const c = uno(
    [
      { name: 'P5', pins: ['U1.5V', 'R2.1'] },
      { name: 'A', pins: ['R2.2', 'U1.A0', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K', 'U1.GND'] },
    ],
    [{ ref: 'R2', kind: 'resistor', value: '10k' }],
  );
  assert.deepEqual(electricalChecks(c, catalog), []);
  const { placement } = build(c);
  assert.deepEqual(placement.supplies.map((s) => [s.net, s.volts, s.by]), [['P5', 5, 'U1'], ['GND', 0, 'U1']]);
  // Three wires, one from each of its pins, none to a rail.
  assert.deepEqual(placement.jumpers.map((j) => j.purpose), ['board', 'board', 'board']);
  assert.ok(placement.jumpers.every((j) => j.to.kind === 'hole'));
  const a0 = placement.jumpers.find((j) => j.from.kind === 'socket' && j.from.pin === 'A0')!;
  assert.ok(a0.to.kind === 'hole' && a0.to.row >= 'f', JSON.stringify(a0.to));
});

test("pins joined inside the Uno can't go to two different wires: Check stops it, it isn't a danger to build anyway", () => {
  const c = uno([
    { name: 'N1', pins: ['U1.SDA', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'N3', pins: ['D1.K', 'U1.A4'] },
    { name: 'GND', pins: ['U1.GND'] },
  ]);
  // The board joins the two wires, so every layout of it fails its second check: a dead end.
  assert.ok(verifyPlacement(c, catalog, placeCircuit(c, catalog)).some((e) => e.code === 'SHORT'));
  assert.deepEqual(
    supplyIssues(c, catalog).map((i) => `${i.code}: ${i.message}`),
    ['BOARD_PINS_JOINED: U1 pins A4 and SDA are joined inside the board. Put them on one wire.'],
  );
  assert.ok(!electricalChecks(c, catalog).some((x) => x.code.startsWith('BOARD_PINS')));
  // Two of its grounds on one wire are fine.
  const grounds = uno([
    { name: 'N1', pins: ['U1.D13', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K', 'U1.GND', 'U1.GND3'] },
  ]);
  assert.deepEqual(electricalChecks(grounds, catalog), []);
  assert.deepEqual(supplyIssues(grounds, catalog), []);
  build(grounds);
});

// Pins a controller joins inside, each on a wire of its own: one resistor between them.
const acrossJoined = (id: string, pin: string, joined: string, out: string): Circuit => {
  const nets = [
    { name: 'N5', pins: [`U1.${pin}`, 'R2.1'] },
    { name: 'N6', pins: [`U1.${joined}`, 'R2.2'] },
  ];
  const onGround = nets.find((n) => n.pins.includes('U1.GND'));
  if (onGround) onGround.pins.push('D1.K');
  return {
    format: CIRCUIT_FORMAT,
    title: 'Joined',
    supplies: [],
    parts: [{ ref: 'U1', kind: 'ic', part: id }, { ref: 'R1', kind: 'resistor', value: '330' }, { ref: 'R2', kind: 'resistor', value: '10k' }, { ref: 'D1', kind: 'led', value: 'red' }],
    nets: [{ name: 'N1', pins: [`U1.${out}`, 'R1.1'] }, { name: 'N2', pins: ['R1.2', 'D1.A'] }, ...(onGround ? [] : [{ name: 'GND', pins: ['D1.K', 'U1.GND'] }]), ...nets],
  };
};

test('on every controller, two joined pins on two wires are stopped at Check, where the layout would fail', () => {
  const OUT: Record<string, string> = { 'ARDUINO-UNO': 'D13', 'ARDUINO-NANO': 'D13', 'ESP32-DEVKIT-V1': 'GPIO13', 'ESP32-DEVKITC': 'GPIO13', 'RPI-PICO': 'GP15' };
  for (const [id, out] of Object.entries(OUT)) {
    const entry = catalog.entry(id)!;
    assert.equal(entry.family, 'controller', id);
    for (const pin of entry.pins.filter((p) => p.joined)) {
      const c = acrossJoined(id, pin.name, pin.joined!, out);
      const label = `${id} ${pin.name}/${pin.joined}`;
      assert.deepEqual(validateCircuit(c, catalog), [], label);
      assert.deepEqual(supplyIssues(c, catalog).map((i) => i.code), ['BOARD_PINS_JOINED'], label);
      assert.ok(verifyPlacement(c, catalog, placeCircuit(c, catalog)).some((e) => e.code === 'SHORT'), label);
    }
  }
});

test('two boards that go beside the breadboard are stopped at Check, before the layout', () => {
  const two = (second: string, out: string): Circuit => ({
    format: CIRCUIT_FORMAT,
    title: 'Two boards',
    supplies: [],
    parts: [
      { ref: 'U1', kind: 'ic', part: 'ARDUINO-UNO' },
      { ref: 'U2', kind: 'ic', part: second },
      { ref: 'R1', kind: 'resistor', value: '330' },
      { ref: 'R2', kind: 'resistor', value: '330' },
      { ref: 'D1', kind: 'led', value: 'red' },
      { ref: 'D2', kind: 'led', value: 'red' },
    ],
    nets: [
      { name: 'N1', pins: ['U1.D13', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'N3', pins: [`U2.${out}`, 'R2.1'] },
      { name: 'N4', pins: ['R2.2', 'D2.A'] },
      { name: 'GND', pins: ['D1.K', 'D2.K', 'U1.GND', 'U2.GND'] },
    ],
  });
  const c = two('ESP32-DEVKITC', 'GPIO13');
  assert.throws(() => placeCircuit(c, catalog), /each sit beside the breadboard, and there is room there for one/);
  assert.deepEqual(validateCircuit(c, catalog), []);
  assert.deepEqual(
    supplyIssues(c, catalog).map((i) => `${i.code}: ${i.message}`),
    ['TOO_MANY_BOARDS: Only one board fits beside the breadboard, not U1 and U2. Remove one.'],
  );
  assert.equal(supplyIssues(two('ARDUINO-UNO', 'D13'), catalog)[0]?.code, 'TOO_MANY_BOARDS');
  // A Nano goes on the breadboard itself: with a Uno beside it, both are built.
  const nano = two('ARDUINO-NANO', 'D13');
  assert.deepEqual(supplyIssues(nano, catalog), []);
  build(nano);
});

test('the second check finds a Uno socket in the wrong place, or a wire to no socket', () => {
  const c = unoBlink();
  const placement = placeCircuit(c, catalog);
  const moved = structuredClone(placement);
  moved.beside[0].pins[27].socket.col += 1;
  assert.ok(verifyPlacement(c, catalog, moved).some((e) => e.code === 'IC_PIN_MISPLACED'));
  const astray = structuredClone(placement);
  const wire = astray.jumpers.find((j) => j.purpose === 'board')!;
  if (wire.from.kind === 'socket') wire.from.y += 1;
  assert.ok(verifyPlacement(c, catalog, astray).some((e) => e.code === 'OUT_OF_BOUNDS'));
});

test('only one board fits beside the breadboard', () => {
  const c = uno(
    [
      { name: 'N1', pins: ['U1.D13', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K', 'U1.GND', 'U2.GND'] },
    ],
    [{ ref: 'U2', kind: 'ic', part: 'ARDUINO-UNO' }],
  );
  assert.throws(() => placeCircuit(c, catalog), (e: unknown) => e instanceof PlacementError && e.code === 'NO_ROOM');
});
