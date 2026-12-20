import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit, Net, Supply } from '../src/circuit.ts';
import { stillToDo } from '../src/draw.ts';
import { matchPart } from '../src/naming.ts';
import { checkReading } from '../src/reading.ts';
import { placeCircuit } from '../src/place.ts';
import { socketOf } from '../src/beside.ts';
import { buildSteps } from '../src/steps.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

const board = (part: string, nets: Net[], supplies: Supply[] = []): Circuit => ({
  format: CIRCUIT_FORMAT,
  title: 'ESP32',
  supplies,
  parts: [{ ref: 'U1', kind: 'ic', part }, { ref: 'R1', kind: 'resistor', value: '330' }, { ref: 'D1', kind: 'led', value: 'red' }],
  nets,
});
const blink = (part: string, pin = 'GPIO2') =>
  board(part, [
    { name: 'N1', pins: [`U1.${pin}`, 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K', 'U1.GND'] },
  ]);

const build = (c: Circuit) => {
  const placement = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, placement), []);
  return { placement, steps: buildSteps(c, catalog, placement) };
};

const at = (id: string, name: string) => {
  const entry = catalog.entry(id)!;
  const s = socketOf(entry.package.type as 'DEVKITC', 'U1', entry.pins.find((p) => p.name === name)!);
  return [Number(s.col.toFixed(2)), Number(s.y.toFixed(2)), s.mark];
};

test("the DevKitC lies the right way up, USB on the left: J2 along the far side, J3 along the near one", () => {
  // J2 from 5V at the USB end to 3V3 at the antenna end, J3 from CLK to GND, a pitch apart.
  assert.deepEqual(at('ESP32-DEVKITC', '5V'), [-23.99, 0.5, '5V']);
  assert.deepEqual(at('ESP32-DEVKITC', '3V3'), [-5.99, 0.5, '3V3']);
  assert.deepEqual(at('ESP32-DEVKITC', 'GPIO6'), [-23.99, 10.5, 'CLK']);
  assert.deepEqual(at('ESP32-DEVKITC', 'GND2'), [-5.99, 10.5, 'GND']);
  assert.deepEqual(at('ESP32-DEVKITC', 'GPIO36'), [-7.99, 0.5, 'VP']);
  assert.deepEqual(at('ESP32-DEVKITC', 'GPIO23'), [-6.99, 10.5, '23']);
  // The rows 25.4 mm apart, and every pin left of the breadboard.
  for (const p of catalog.entry('ESP32-DEVKITC')!.pins) {
    const s = socketOf('DEVKITC', 'U1', p);
    assert.ok(s.col < -3 && (s.y === 0.5 || s.y === 10.5), p.name);
  }
});

test("the DevKit V1 lies the right way up too: VIN to EN far, 3V3 to D23 near", () => {
  assert.deepEqual(at('ESP32-DEVKIT-V1', 'VIN'), [-19.6, 0.5, 'VIN']);
  assert.deepEqual(at('ESP32-DEVKIT-V1', 'EN'), [-5.6, 0.5, 'EN']);
  assert.deepEqual(at('ESP32-DEVKIT-V1', '3V3'), [-19.6, 10.5, '3V3']);
  assert.deepEqual(at('ESP32-DEVKIT-V1', 'GPIO23'), [-5.6, 10.5, 'D23']);
  assert.deepEqual(at('ESP32-DEVKIT-V1', 'GPIO1'), [-7.6, 10.5, 'TX0']);
  assert.deepEqual(at('ESP32-DEVKIT-V1', 'GPIO26'), [-13.6, 0.5, 'D26']);
});

test('schematics name them by board', () => {
  for (const name of ['ESP32-DevKitC V4', 'ESP32-DevKitC', 'ESP32-DevKitC-32E', 'DevKitC']) assert.equal(matchPart(name, catalog).entry?.id, 'ESP32-DEVKITC', name);
  for (const name of ['ESP32 DevKit V1', 'DOIT ESP32 DevKit V1', 'ESP32 DevKit', 'ESP32-DEVKIT-V1']) assert.equal(matchPart(name, catalog).entry?.id, 'ESP32-DEVKIT-V1', name);
});

test('pins drawn as boards and schematics print them: 23, IO4, D2, TX, VP, GPIO_15', () => {
  const labels = ['23', 'IO4', 'D2', 'TX', 'VP', 'GPIO_15', '3.3V', 'G21'];
  const { circuit: c, notes } = checkReading(
    {
      parts: [
        { ref: 'U1', kind: 'ic', partNumber: 'ESP32-DevKitC V4', x: 500, y: 500 },
        ...labels.map((_, i) => ({ ref: `R${i + 1}`, kind: 'resistor', value: '1k', x: 100, y: 80 * i })),
      ],
      nets: [...labels.map((label, i) => ({ pins: [{ ref: 'U1', label }, { ref: `R${i + 1}` }] })), { label: 'X', pins: labels.map((_, i) => ({ ref: `R${i + 1}` })) }],
      supplies: [],
    },
    catalog,
  );
  assert.deepEqual(notes.filter((n) => /pin|wire/i.test(n)), []);
  const on = (i: number) => c.nets.find((n) => n.name !== 'X' && n.pins.some((p) => p.startsWith(`R${i + 1}.`)))?.pins.find((p) => p.startsWith('U1.'));
  assert.deepEqual(labels.map((_, i) => on(i)), ['GPIO23', 'GPIO4', 'GPIO2', 'GPIO1', 'GPIO36', 'GPIO15', '3V3', 'GPIO21'].map((n) => `U1.${n}`));
});

// Each pin by the name printed beside it, its row, and its place from the USB end.
for (const [part, title, row, onto] of [
  ['ESP32-DEVKITC', 'ESP32-DevKitC V4', 'from CLK to GND', 'The female end goes onto the pin marked 2 on U1, the 5th from the USB end in the row from CLK to GND.'],
  ['ESP32-DEVKIT-V1', 'ESP32 DevKit V1', 'from 3V3 to D23', 'The female end goes onto the pin marked D2 on U1, the 4th from the USB end in the row from 3V3 to D23.'],
] as const) {
  test(`${title} blink: the board beside the breadboard, a female-to-male wire from each pin it uses`, () => {
    const c = blink(part);
    assert.deepEqual(stillToDo(c, catalog), []);
    assert.deepEqual(electricalChecks(c, catalog), []);
    const { placement, steps } = build(c);
    assert.deepEqual(placement.beside.map((b) => b.ref), ['U1']);
    const wires = placement.jumpers.filter((j) => j.purpose === 'board');
    assert.deepEqual(wires.map((j) => (j.from.kind === 'socket' ? j.from.pin : '')).sort(), ['GND', 'GPIO2']);

    const kit = steps[0].kit!;
    assert.ok(kit.some((k) => k.label === title) && kit.some((k) => k.label === 'USB cable, Micro-B'), kit.map((k) => k.label).join(', '));
    assert.equal(kit.filter((k) => k.label === 'Female-to-male jumper wire').reduce((n, k) => n + k.count, 0), 2);
    const place = steps.find((s) => s.title === `Place U1 (${title})`)!;
    assert.ok(place.notes.some((n) => n.startsWith('Lay it on the table') && n.includes('USB socket at the far left')));
    assert.ok(place.notes.some((n) => n.includes('onto a pin under the board') && n.includes('on top of the board')));
    assert.ok(place.notes.some((n) => n.includes(row)));
    assert.ok(place.notes.some((n) => n.includes('female-to-male')));
    const wire = steps.find((s) => s.title === 'Wire U1 pin GPIO2')!;
    assert.match(wire.detail, /^Female-to-male jumper wire/);
    assert.equal(wire.at[0], `U1 ${part === 'ESP32-DEVKITC' ? '2' : 'D2'}`);
    assert.equal(wire.notes[0], onto);
    assert.ok(steps.indexOf(wire) > steps.indexOf(place));
  });
}

test("its 3.3 V pin feeds the rail, and its GPIOs take no more than 3.6 V", () => {
  const ok = board('ESP32-DEVKIT-V1', [
    { name: 'P3', pins: ['U1.3V3', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'N3', pins: ['D1.K', 'U1.GPIO4'] },
    { name: 'GND', pins: ['U1.GND'] },
  ]);
  assert.deepEqual(electricalChecks(ok, catalog), []);
  const { placement } = build(ok);
  assert.ok(placement.supplies.some((s) => s.net === 'P3' && s.volts === 3.3 && s.by === 'U1'), JSON.stringify(placement.supplies));

  // A GPIO wired straight to the DevKitC's 5V pin.
  const direct = board('ESP32-DEVKITC', [
    { name: 'P5', pins: ['U1.5V', 'U1.GPIO4', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K', 'U1.GND'] },
  ]);
  const over = electricalChecks(direct, catalog).filter((x) => x.code === 'BOARD_PIN_VOLTAGE');
  assert.equal(over.length, 1);
  assert.equal(
    over[0].message,
    'U1 pin GPIO4 takes at most 3.6 V, and here it is on +5 V. That can damage the board; its pins work at 3.3 V. Join it to 3.3 V instead, or bring a 5 V signal down with two resistors as a divider, or a level shifter.',
  );
});

test("the DevKitC's flash memory pins are not for wires", () => {
  const c = blink('ESP32-DEVKITC', 'GPIO6');
  const found = electricalChecks(c, catalog).filter((x) => x.code === 'BOARD_RESERVED_PIN');
  assert.equal(found.length, 1);
  assert.match(found[0].message, /^U1 pin GPIO6 is wired to the board's flash memory/);
  assert.deepEqual(electricalChecks(blink('ESP32-DEVKITC', 'GPIO16'), catalog), []);
});
