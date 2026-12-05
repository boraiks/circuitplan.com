// Transistors, potentiometers, buttons, displays, buzzers and zeners, from reading to board.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { checkedBy, createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { compareReadings } from '../src/compare.ts';
import { columnsOf, coveredHoles, isBeside, PACKAGES, pinHole } from '../src/packages.ts';
import type { PackageType } from '../src/packages.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading, ReadPart } from '../src/reading.ts';
import { buildSteps } from '../src/steps.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const part = (ref: string, kind: ReadPart['kind'], more: Partial<ReadPart> = {}): ReadPart => ({ ref, kind, x: 500, y: 500, ...more });
const net = (c: Circuit, pin: string) => c.nets.find((n) => n.pins.includes(pin))?.name;

// A button lights an LED through a transistor.
const transistorSwitch = (): Reading => ({
  parts: [
    part('Q1', 'transistor', { partNumber: '2N3904', polarity: 'npn', x: 600, y: 600 }),
    part('SW1', 'button', { x: 200, y: 300, rotation: 90 }),
    part('R1', 'resistor', { value: '10k', x: 400, y: 600 }),
    part('R2', 'resistor', { value: '330', x: 600, y: 250, rotation: 90 }),
    part('D1', 'led', { value: 'red', x: 600, y: 400, rotation: 90 }),
  ],
  nets: [
    { label: 'VCC', pins: [{ ref: 'SW1' }, { ref: 'R2' }] },
    { pins: [{ ref: 'SW1' }, { ref: 'R1' }] },
    { pins: [{ ref: 'R1' }, { ref: 'Q1', label: 'B' }] },
    { pins: [{ ref: 'R2' }, { ref: 'D1', label: 'A' }] },
    { pins: [{ ref: 'D1', label: 'K' }, { ref: 'Q1', label: 'C' }] },
    { label: 'GND', pins: [{ ref: 'Q1', label: 'E' }] },
  ],
  supplies: [{ label: 'VCC', volts: 5 }],
});

const builds = (c: Circuit) => {
  assert.deepEqual(validateCircuit(c, catalog), []);
  const placement = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, placement), []);
  return placement;
};

test('pin holes of every package: inside its columns, no two the same, none under its own body', () => {
  // A board that lies beside the breadboard has no holes in it.
  for (const type of (Object.keys(PACKAGES) as PackageType[]).filter((t) => !isBeside(t))) {
    const pack = { type, pins: PACKAGES[type].pins ?? 14 };
    const holes = Array.from({ length: pack.pins }, (_, i) => pinHole(pack, i + 1, 10));
    assert.equal(new Set(holes.map((h) => `${h.row}${h.col}`)).size, pack.pins, type);
    assert.ok(holes.every((h) => h.col >= 10 && h.col < 10 + columnsOf(pack)), type);
    const under = new Set(coveredHoles(pack, 10).map((h) => `${h.row}${h.col}`));
    assert.ok(holes.every((h) => !under.has(`${h.row}${h.col}`)), type);
  }
});

test('the feet are where the datasheets say', () => {
  const at = (type: PackageType, pin: number) => {
    const h = pinHole({ type, pins: PACKAGES[type].pins! }, pin, 10);
    return `${h.row}${h.col}`;
  };
  // Flat side towards row j: 1, 2, 3 from left to right.
  assert.deepEqual([1, 2, 3].map((n) => at('TO-92', n)), ['f10', 'f11', 'f12']);
  assert.deepEqual([1, 2, 3].map((n) => at('TRIMMER', n)), ['f11', 'f12', 'f13']);
  // 1 and 2 are joined inside, 3 and 4 too: each pair faces across the channel.
  assert.deepEqual([1, 2, 3, 4].map((n) => at('BUTTON', n)), ['f10', 'e10', 'f12', 'e12']);
  // Digit upright: 1 to 5 along the bottom, 6 to 10 back along the top, six pitches apart.
  assert.deepEqual([1, 5, 6, 10].map((n) => at('DISPLAY', n)), ['g10', 'g14', 'c14', 'c10']);
  assert.deepEqual([1, 2].map((n) => at('ROUND', n)), ['f11', 'f14']);
});

test('a transistor switch with a button is read, checked and built', () => {
  const { circuit, notes, unclear } = checkReading(transistorSwitch(), catalog);
  assert.equal(unclear, 0);
  assert.equal(circuit.parts.find((p) => p.ref === 'Q1')?.part, '2N3904');
  assert.equal(circuit.parts.find((p) => p.ref === 'SW1')?.part, 'B3F-1000');
  assert.ok(notes.some((n) => n.startsWith('SW1 is built with the B3F-1000')));
  assert.equal(net(circuit, 'SW1.1'), 'VCC');
  assert.equal(net(circuit, 'SW1.3'), net(circuit, 'R1.1'));
  assert.equal(net(circuit, 'Q1.E'), 'GND');
  assert.deepEqual(circuit.layout?.symbols, { Q1: 'npn', SW1: 'button' });
  assert.deepEqual(electricalChecks(circuit, catalog), []);
  const placement = builds(circuit);
  const steps = buildSteps(circuit, catalog, placement);
  const q = steps.find((s) => s.title === 'Place Q1 (2N3904)')!;
  assert.match(q.notes.join(' '), /emitter in f\d+, base in f\d+, collector in f\d+/);
  // Said before the power goes on, for every part no person has checked yet.
  const check = steps.find((s) => s.checklist)!.checklist!.join(' ');
  for (const ic of placement.ics) assert.equal(check.includes(`${ic.ref} (${ic.part})`), checkedBy(catalog.entry(ic.part)!) === 'ai', ic.ref);
  const groups = steps.map((s) => s.group);
  assert.ok(groups.indexOf('Parts') > groups.lastIndexOf('Wires'));
});

test('a transistor without a part number is not guessed', () => {
  const r = transistorSwitch();
  delete r.parts[0].partNumber;
  const { circuit, unclear } = checkReading(r, catalog);
  assert.ok(unclear > 0);
  assert.ok(validateCircuit(circuit, catalog).some((x) => x.code === 'UNVERIFIED_PART'));
  assert.deepEqual(circuit.layout?.symbols?.Q1, 'npn');
  assert.equal(net(circuit, 'Q1.E'), 'GND');
  const pnp = transistorSwitch();
  pnp.parts[0].polarity = 'pnp';
  assert.ok(checkReading(pnp, catalog).notes.some((n) => n.includes('drawn as PNP')));
});

test('the two makers of the same job have their own leg order', () => {
  const legs = (id: string) => catalog.entry(id)!.pins.map((p) => p.name).join('');
  assert.equal(legs('2N3904'), 'EBC');
  assert.equal(legs('BC547'), 'CBE');
});

test('a base straight on the supply is a danger', () => {
  const r = transistorSwitch();
  r.nets[2] = { pins: [{ ref: 'R1' }] };
  r.nets[0].pins.push({ ref: 'Q1', label: 'B' });
  assert.ok(electricalChecks(checkReading(r, catalog).circuit, catalog).some((c) => c.code === 'BASE_NO_RESISTOR'));
});

test('a transistor with its emitter on the wrong supply is a danger', () => {
  const upside = (id: string, emitterOn: 'HIGH' | 'LOW') => {
    const circuit: Circuit = {
      format: 'circuitplan/circuit@0',
      title: 'Test',
      supplies: [{ net: 'HIGH', volts: 9 }, { net: 'LOW', volts: -9 }, { net: 'GND', volts: 0 }],
      parts: [{ ref: 'Q1', kind: 'ic', part: id }, { ref: 'R1', kind: 'resistor', value: '10' }, { ref: 'R2', kind: 'resistor', value: '4k7' }],
      nets: [
        { name: 'HIGH', pins: emitterOn === 'HIGH' ? ['Q1.E'] : ['R2.1'] },
        { name: 'LOW', pins: emitterOn === 'LOW' ? ['Q1.E'] : ['R2.1'] },
        { name: 'OUT', pins: ['Q1.C', 'R1.1'] },
        { name: 'GND', pins: ['R1.2'] },
        { name: 'BASE', pins: ['Q1.B', 'R2.2'] },
      ],
    };
    return electricalChecks(circuit, catalog).some((c) => c.code === 'TRANSISTOR_UPSIDE_DOWN');
  };
  assert.equal(upside('2N3906', 'LOW'), true);
  assert.equal(upside('2N3906', 'HIGH'), false);
  assert.equal(upside('2N3904', 'HIGH'), true);
  assert.equal(upside('2N3904', 'LOW'), false);
});

test('a potentiometer: the wiper is the middle leg, the ends are interchangeable', () => {
  const reading = (first: string, second: string): Reading => ({
    parts: [part('RV1', 'potentiometer', { value: '10k' }), part('R1', 'resistor', { value: '1k', x: 800 }), part('D1', 'led', { value: 'red', x: 900, y: 700 })],
    nets: [
      { label: first, pins: [{ ref: 'RV1' }] },
      { label: second, pins: [{ ref: 'RV1' }, ...(second === 'GND' ? [{ ref: 'D1', label: 'K' }] : [])] },
      { pins: [{ ref: 'RV1', label: 'W' }, { ref: 'R1' }] },
      { pins: [{ ref: 'R1' }, { ref: 'D1', label: 'A' }] },
      ...(second === 'GND' ? [] : [{ label: 'GND', pins: [{ ref: 'D1', label: 'K' }] }]),
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  });
  const a = checkReading(reading('VCC', 'GND'), catalog);
  assert.equal(a.unclear, 0);
  assert.equal(a.circuit.parts.find((p) => p.ref === 'RV1')?.value, '10k');
  assert.equal(net(a.circuit, 'RV1.W'), net(a.circuit, 'R1.1'));
  builds(a.circuit);
  // Read the other way round by another model: still the same circuit.
  const b = checkReading(reading('GND', 'VCC'), catalog);
  assert.notEqual(net(a.circuit, 'RV1.1'), net(b.circuit, 'RV1.1'));
  assert.deepEqual(compareReadings(a, b, catalog).circuit.doubts ?? [], []);
  const bare = reading('VCC', 'GND');
  delete bare.parts[0].value;
  assert.ok(checkReading(bare, catalog).notes.some((n) => n.includes('RV1 has no value')));
});

test('resistors read with their legs the other way round are no disagreement', () => {
  const r = transistorSwitch();
  const turned = structuredClone(r);
  turned.nets.reverse();
  const both = compareReadings(checkReading(r, catalog), checkReading(turned, catalog), catalog);
  assert.deepEqual(both.circuit.doubts ?? [], []);
});

test('a display: which kind follows from its common pin', () => {
  const reading = (com: string): Reading => ({
    parts: [part('DS1', 'display'), ...['a', 'b', 'c'].map((_, i) => part(`R${i + 1}`, 'resistor', { value: '330', x: 200 + i * 100, y: 200 }))],
    nets: [
      { label: com, pins: [{ ref: 'DS1', label: 'COM' }] },
      ...['a', 'b', 'c'].map((s, i) => ({ pins: [{ ref: 'DS1', label: s }, { ref: `R${i + 1}` }] })),
      { label: com === 'VCC' ? 'GND' : 'VCC', pins: [{ ref: 'R1' }, { ref: 'R2' }, { ref: 'R3' }] },
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  });
  const anode = checkReading(reading('VCC'), catalog);
  assert.equal(anode.unclear, 0);
  assert.equal(anode.circuit.parts[0].part, 'SA56-11EWA');
  assert.equal(checkReading(reading('GND'), catalog).circuit.parts[0].part, 'SC56-11EWA');
  assert.deepEqual(electricalChecks(anode.circuit, catalog), []);
  builds(anode.circuit);
  // Without resistors it is warned about.
  const bare = reading('VCC');
  bare.parts = bare.parts.slice(0, 1);
  bare.nets = [bare.nets[0], { label: 'GND', pins: [{ ref: 'DS1', label: 'a' }] }];
  assert.ok(electricalChecks(checkReading(bare, catalog).circuit, catalog).some((c) => c.code === 'DISPLAY_NO_RESISTOR'));
});

test('a buzzer: its plus, its voltage and its holes', () => {
  const reading = (volts: number, plus = 'VCC'): Reading => ({
    parts: [part('BZ1', 'buzzer')],
    nets: [
      { label: plus, pins: [{ ref: 'BZ1', label: '+' }] },
      { label: plus === 'VCC' ? 'GND' : 'VCC', pins: [{ ref: 'BZ1', label: '-' }] },
    ],
    supplies: [{ label: 'VCC', volts }],
  });
  const ok = checkReading(reading(5), catalog);
  assert.equal(ok.unclear, 0);
  assert.deepEqual(electricalChecks(ok.circuit, catalog), []);
  builds(ok.circuit);
  const codes = (r: Reading) => electricalChecks(checkReading(r, catalog).circuit, catalog).map((c) => `${c.code} ${c.severity}`);
  assert.deepEqual(codes(reading(9)), ['BUZZER_VOLTAGE danger']);
  assert.deepEqual(codes(reading(5, 'GND')), ['BUZZER_VOLTAGE danger']);
  assert.deepEqual(codes(reading(2)), ['BUZZER_VOLTAGE warning']);
});

test('a zener regulator is built; a zener without a resistor is a danger', () => {
  const reading = (): Reading => ({
    parts: [part('R1', 'resistor', { value: '330' }), part('D1', 'zener', { value: '5V1', x: 700 })],
    nets: [
      { label: 'VCC', pins: [{ ref: 'R1' }] },
      { label: 'VOUT', pins: [{ ref: 'R1' }, { ref: 'D1', label: 'K' }] },
      { label: 'GND', pins: [{ ref: 'D1', label: 'A' }] },
    ],
    supplies: [{ label: 'VCC', volts: 12 }],
  });
  const { circuit, unclear } = checkReading(reading(), catalog);
  assert.equal(unclear, 0);
  assert.deepEqual(electricalChecks(circuit, catalog), []);
  builds(circuit);
  const bare = reading();
  bare.parts = bare.parts.slice(1);
  bare.nets = [{ label: 'VCC', pins: [{ ref: 'D1', label: 'K' }] }, { label: 'GND', pins: [{ ref: 'D1', label: 'A' }] }];
  assert.ok(electricalChecks(checkReading(bare, catalog).circuit, catalog).some((c) => c.code === 'ZENER_NO_RESISTOR'));
});

test('nothing is pushed in under a body', () => {
  const { circuit } = checkReading(transistorSwitch(), catalog);
  const placement = builds(circuit);
  const q = placement.ics.find((i) => i.ref === 'Q1')!;
  const moved = structuredClone(placement);
  const display = { type: 'DISPLAY' as const, pins: 10 };
  // A display's own columns hide rows d, e and f.
  assert.deepEqual([...new Set(coveredHoles(display, 10).filter((h) => h.col === 12).map((h) => h.row))], ['d', 'e', 'f']);
  moved.ics.find((i) => i.ref === 'Q1')!.pins[0].hole = { ...q.pins[0].hole, row: 'g' };
  assert.ok(verifyPlacement(circuit, catalog, moved).some((x) => x.code === 'IC_PIN_MISPLACED'));
});

test('a board that lies beside the breadboard has no holes in it', () => {
  const uno = { type: 'UNO' as const, pins: 32 };
  assert.throws(() => pinHole(uno, 1, 10), RangeError);
  assert.throws(() => columnsOf(uno), RangeError);
});
