import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holeName } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit, Net, Supply } from '../src/circuit.ts';
import { stillToDo } from '../src/draw.ts';
import { matchPart } from '../src/naming.ts';
import { checkReading } from '../src/reading.ts';
import { coveredHoles, pinHole } from '../src/packages.ts';
import { placeCircuit } from '../src/place.ts';
import { buildSteps } from '../src/steps.ts';
import { supplyIssues } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const PICO = { type: 'PICO' as const, pins: 40 };

function circuit(nets: Net[], supplies: Supply[] = []): Circuit {
  return {
    format: CIRCUIT_FORMAT,
    title: 'Pico',
    supplies,
    parts: [{ ref: 'U1', kind: 'ic', part: 'RPI-PICO' }, { ref: 'R1', kind: 'resistor', value: '330' }, { ref: 'D1', kind: 'led', value: 'red' }],
    nets,
  };
}

// An LED blinked from GP15, through a resistor to the board's ground.
const blink = () =>
  circuit([
    { name: 'N1', pins: ['U1.GP15', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'N3', pins: ['D1.K', 'U1.GND'] },
  ]);

test('the Pico sits across the channel in rows c and h, pin 1 at the bottom left, USB to the left', () => {
  const at = (pin: number) => holeName(pinHole(PICO, pin, 10));
  assert.deepEqual([1, 20, 21, 40].map(at), ['h10', 'h29', 'c29', 'c10']);
  const entry = catalog.entry('RPI-PICO')!;
  const named = (name: string) => at(entry.pins.find((p) => p.name === name)!.number);
  assert.deepEqual(['GP0', 'GP15', 'GP16', 'VBUS', 'VSYS', 'GND', 'GND7', 'AGND'].map(named), ['h10', 'h29', 'c29', 'c10', 'c11', 'h12', 'c12', 'c17']);
  const covered = new Set(coveredHoles(PICO, 10).map(holeName));
  // Under the board: the rows between its pins. Its ends are only 1.37 mm past them.
  for (const h of ['d10', 'e20', 'f29', 'g15', 'd29', 'g10']) assert.ok(covered.has(h), h);
  // Rows a, b, i and j stay free, the holes of the pins themselves, and the columns either side.
  for (const h of ['a10', 'b29', 'i10', 'j29', 'c10', 'h29', 'c9', 'h30', 'd9', 'g30']) assert.ok(!covered.has(h), h);
});

test('schematics name it Raspberry Pi Pico, Pico or Pico H, and its pins GP15, GPIO15 or ADC0', () => {
  for (const name of ['Raspberry Pi Pico', 'Pico', 'Pico H', 'RPI-PICO', 'SC0915']) assert.equal(matchPart(name, catalog).entry?.id, 'RPI-PICO', name);
  const labels = ['GP15', 'GPIO2', 'GP22', 'ADC0', '3V3(OUT)', 'VSYS', 'GND', 'RUN'];
  const { circuit: c, notes } = checkReading(
    {
      parts: [
        { ref: 'U1', kind: 'ic', partNumber: 'Raspberry Pi Pico', x: 500, y: 500 },
        ...labels.map((_, i) => ({ ref: `R${i + 1}`, kind: 'resistor', value: '1k', x: 100, y: 80 * i })),
      ],
      nets: [...labels.map((label, i) => ({ pins: [{ ref: 'U1', label }, { ref: `R${i + 1}` }] })), { label: 'X', pins: labels.map((_, i) => ({ ref: `R${i + 1}` })) }],
      supplies: [],
    },
    catalog,
  );
  assert.deepEqual(notes.filter((n) => /pin|wire/i.test(n)), []);
  const at = (i: number) => c.nets.find((n) => n.name !== 'X' && n.pins.some((p) => p.startsWith(`R${i + 1}.`)))?.pins.find((p) => p.startsWith('U1.'));
  assert.deepEqual(labels.map((_, i) => at(i)), ['GP15', 'GP2', 'GP22', 'GP26', '3V3', 'VSYS', 'GND', 'RUN'].map((n) => `U1.${n}`));

  // A bare 22 could be GP22 or pin 22 (GP17), so it is asked about, not guessed.
  const bare = checkReading(
    {
      parts: [
        { ref: 'U1', kind: 'ic', partNumber: 'Pico', x: 500, y: 500 },
        { ref: 'R1', kind: 'resistor', value: '1k', x: 100, y: 0 },
      ],
      nets: [{ pins: [{ ref: 'U1', label: '22' }, { ref: 'R1' }] }],
      supplies: [],
    },
    catalog,
  );
  assert.ok(bare.notes.some((n) => n.includes('"22"')), bare.notes.join(' | '));
});

test('a Pico blink: the board goes in first, over USB, its ground feeding the rail', () => {
  const c = blink();
  assert.deepEqual(stillToDo(c, catalog), []);
  assert.deepEqual(electricalChecks(c, catalog), []);
  const placement = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, placement), []);
  assert.deepEqual([placement.ics[0].ref, placement.ics[0].startCol], ['U1', 1]);
  assert.deepEqual(placement.supplies.map((s) => [s.volts, s.by]), [[0, 'U1']]);
  const steps = buildSteps(c, catalog, placement);
  const kit = steps[0].kit!.map((k) => k.label);
  assert.ok(kit.includes('Raspberry Pi Pico') && kit.includes('USB cable, Micro-B'), kit.join(', '));
  const place = steps.find((s) => s.title === 'Place U1 (Raspberry Pi Pico)')!;
  const gp0 = holeName(placement.ics[0].pins.find((p) => p.name === 'GP0')!.hole);
  const vbus = holeName(placement.ics[0].pins.find((p) => p.name === 'VBUS')!.hole);
  assert.ok(place.notes.includes(`Pin 1 (GP0) goes in ${gp0}, at the bottom left, by the USB socket, and VBUS in ${vbus}, above it.`), place.notes.join(' | '));
  assert.equal(steps.find((s) => s.title === 'Power on')!.detail, 'USB');
});

test('5 V on a GPIO is too much for the Pico, and VSYS takes 1.8 to 5.5 V', () => {
  const five = circuit(
    [
      { name: '+5V', pins: ['U1.GP2', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K', 'U1.GND'] },
    ],
    [
      { net: '+5V', volts: 5 },
      { net: 'GND', volts: 0 },
    ],
  );
  const danger = electricalChecks(five, catalog).filter((x) => x.severity === 'danger');
  assert.deepEqual(danger.map((x) => x.code), ['BOARD_PIN_VOLTAGE']);
  assert.match(danger[0].message, /U1 pin GP2 takes at most 3.6 V/);

  const nine = circuit(
    [
      { name: '+9V', pins: ['U1.VSYS', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K', 'U1.GND'] },
    ],
    [
      { net: '+9V', volts: 9 },
      { net: 'GND', volts: 0 },
    ],
  );
  const checks = electricalChecks(nine, catalog);
  assert.deepEqual(checks.map((x) => x.code), ['BOARD_VIN']);
  assert.equal(checks[0].message, 'U1 pin VSYS takes 1.8 to 5.5 V, and this circuit gives it +9 V.');

  // 3V3_EN is pulled up to VSYS on the board, so 5 V on it is no harm.
  const enable = circuit(
    [
      { name: '+5V', pins: ['U1.VSYS', 'U1.3V3_EN', 'R1.1'] },
      { name: 'N2', pins: ['R1.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K', 'U1.GND'] },
    ],
    [
      { net: '+5V', volts: 5 },
      { net: 'GND', volts: 0 },
    ],
  );
  assert.deepEqual(electricalChecks(enable, catalog), []);
});

test('its seven GND pins are one, AGND is a ground of its own', () => {
  const apart = circuit([
    { name: 'N1', pins: ['U1.GP15', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'N3', pins: ['D1.K', 'U1.GND'] },
    { name: 'N4', pins: ['U1.GND5'] },
  ]);
  assert.match(supplyIssues(apart, catalog).find((x) => x.code === 'BOARD_PINS_JOINED')?.message ?? '', /^U1 pins GND and GND5 are joined inside the board/);
  // Without a wire to GND itself, two of the others on two wires are joined all the same.
  const others = circuit([
    { name: 'N1', pins: ['U1.GP15', 'R1.1'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'N3', pins: ['D1.K', 'U1.GND2'] },
    { name: 'N4', pins: ['U1.GND5', 'U1.GP14'] },
  ]);
  assert.ok(verifyPlacement(others, catalog, placeCircuit(others, catalog)).some((e) => e.code === 'SHORT'));
  assert.deepEqual(
    supplyIssues(others, catalog).map((i) => i.message),
    ['U1 pins GND2 and GND5 are joined inside the board, so they are one wire. Here GND2 goes to D1 cathode, and GND5 to U1 GP14. Put them on one wire, or use other pins.'],
  );
  const entry = catalog.entry('RPI-PICO')!;
  assert.equal(entry.pins.filter((p) => p.joined === 'GND').length, 6);
  assert.equal(entry.pins.find((p) => p.name === 'AGND')!.joined, undefined);
});
