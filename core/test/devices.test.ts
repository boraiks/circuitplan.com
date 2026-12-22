// Transistors, SCRs, potentiometers, buttons, relays, displays, buzzers, speakers and zeners, from
// reading to board.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { holeName } from '../src/board.ts';
import { checkedBy, createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { compareReadings } from '../src/compare.ts';
import { nearPart, readNear } from '../src/naming.ts';
import { columnsOf, coveredHoles, isBeside, PACKAGES, pinHole, pinNumbers } from '../src/packages.ts';
import type { PackageType } from '../src/packages.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading, ReadPart } from '../src/reading.ts';
import { missingChips } from '../src/stand-in.ts';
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
    const holes = pinNumbers(pack).map((n) => pinHole(pack, n, 10));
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
  // The relay's pins where a 16-pin DIP has the same numbers: the coil (1, 16) at the left end,
  // then 4 and 13 three columns on, 6 and 11 two more, 8 and 9 at the far end.
  assert.deepEqual([1, 4, 6, 8, 9, 11, 13, 16].map((n) => at('RELAY', n)), ['f10', 'f13', 'f15', 'f17', 'e17', 'e15', 'e13', 'e10']);
  // The speaker's two pins either side of the channel.
  assert.deepEqual([1, 2].map((n) => at('SPEAKER', n)), ['e13', 'f13']);
});

test('a relay has no pins where its DIP layout leaves gaps', () => {
  const relay = { type: 'RELAY' as const, pins: 8 };
  for (const n of [2, 3, 5, 7, 10, 12, 14, 15]) assert.throws(() => pinHole(relay, n, 10), RangeError);
  // The holes between its pins in rows e and f are under its body.
  const under = new Set(coveredHoles(relay, 10).map((h) => `${h.row}${h.col}`));
  for (const h of ['e11', 'e12', 'f14', 'f16']) assert.ok(under.has(h), h);
  assert.ok(!under.has('d11') && !under.has('g11'));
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
  // Said before the power goes on, for a part no person has checked yet whose pins matter: not the button.
  assert.equal(checkedBy(catalog.entry('2N3904')!), 'ai');
  const check = steps.find((s) => s.checklist)!;
  assert.ok(check.checklist!.includes("Check Q1's pins against its datasheet: only AI has checked them."), check.checklist!.join(' / '));
  // Its jumper wires go in after the parts.
  const groups = steps.map((s) => s.group);
  assert.ok(groups.lastIndexOf('Parts') < groups.indexOf('Wires'));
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

test('a type printed where the part number goes ("NPN") is no part number: the student picks the transistor', () => {
  // KiCad's generic symbol prints NPN there (cw1-10).
  for (const [printed, polarity, symbol] of [['NPN', 'npn', 'npn'], ['PNP', undefined, 'pnp'], ['npn', undefined, 'npn']] as const) {
    const r = transistorSwitch();
    r.parts[0].partNumber = printed;
    if (polarity) r.parts[0].polarity = polarity;
    else delete r.parts[0].polarity;
    const { circuit, notes } = checkReading(r, catalog);
    assert.equal(circuit.parts.find((p) => p.ref === 'Q1')?.part, 'transistor', printed);
    assert.equal(circuit.layout?.symbols?.Q1, symbol, printed);
    assert.ok(notes.includes('Q1 has no part number on the schematic. Each type of transistor has its own leg order, so pick the one you have.'), notes.join(' | '));
    assert.ok(!notes.some((n) => n.includes("can't be built")));
    assert.deepEqual(missingChips(circuit, catalog).map((m) => [m.part, m.symbol]), [['transistor', symbol]]);
  }
});

test('a part number one character off a transistor of the kind drawn is asked about, not changed', () => {
  // "BC 5467" printed under both transistors (cw1-05): the BC547, also printed BC546.
  const r = transistorSwitch();
  r.parts[0].partNumber = 'BC 5467';
  r.parts.push(part('Q2', 'transistor', { partNumber: 'BC 5467', polarity: 'npn', x: 800, y: 600 }));
  r.nets.push({ pins: [{ ref: 'Q2', label: 'E' }, { ref: 'Q1', label: 'E' }] });
  const { circuit, notes, unclear } = checkReading(r, catalog);
  assert.ok(unclear > 0);
  assert.deepEqual(circuit.parts.filter((p) => p.ref.startsWith('Q')).map((p) => p.part), ['BC 5467', 'BC 5467']);
  assert.ok(notes.includes("Q1 and Q2 are marked BC 5467, which isn't a part we know; it may be BC547. Check it."), notes.join(' | '));
  assert.ok(!notes.some((n) => n.includes("can't be built")));
  assert.deepEqual(readNear(notes), [{ note: notes.find((n) => n.startsWith('Q1 and Q2 are marked'))!, refs: ['Q1', 'Q2'], printed: 'BC 5467', near: 'BC547' }]);
  // Drawn as a PNP, the BC547 isn't one: no proposal.
  const pnp = transistorSwitch();
  pnp.parts[0].partNumber = 'BC 5467';
  pnp.parts[0].polarity = 'pnp';
  assert.ok(checkReading(pnp, catalog).notes.some((n) => n.includes("not in our parts list yet, so it can't be built")));
});

test('only a number one character off exactly one part of the kind drawn is proposed', () => {
  const npn = (e: { family?: string; polarity?: string }) => e.family === 'transistor' && e.polarity === 'npn';
  assert.equal(nearPart('BC 5467', catalog, npn)?.id, 'BC547');
  assert.equal(nearPart('BC547X', catalog, npn)?.id, 'BC547');
  // Known parts, type words and short ones are left alone.
  assert.equal(nearPart('BC547', catalog, npn), undefined);
  assert.equal(nearPart('NPN', catalog, npn), undefined);
  // 2N3905 is one off both the 2N3904 and the 2N3906: no proposal.
  assert.equal(nearPart('2N3905', catalog, () => true), undefined);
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

test('a variable resistor, drawn with two legs, is built with an end and the wiper so that it still varies', () => {
  const reading: Reading = {
    parts: [part('RS', 'potentiometer', { value: '5k' }), part('R1', 'resistor', { value: '12k', x: 300 })],
    nets: [{ label: 'VCC', pins: [{ ref: 'R1' }] }, { pins: [{ ref: 'R1' }, { ref: 'RS' }] }, { label: 'GND', pins: [{ ref: 'RS' }] }],
    supplies: [{ label: 'VCC', volts: 5 }],
  };
  const { circuit, notes } = checkReading(reading, catalog);
  assert.equal(net(circuit, 'RS.1'), net(circuit, 'R1.2'));
  assert.equal(net(circuit, 'RS.W'), 'GND');
  assert.equal(net(circuit, 'RS.3'), undefined);
  assert.ok(notes.includes('RS is drawn as a variable resistor, so it uses an end leg and the middle leg (wiper): turning it changes the resistance.'));
  builds(circuit);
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
  assert.deepEqual(codes(reading(5, 'GND')), ['BUZZER_REVERSED danger']);
  assert.deepEqual(codes(reading(2)), ['BUZZER_VOLTAGE warning']);
});

test('an SCR: its legs by its part number, and without one the student picks it', () => {
  // A push button fires the SCR, which keeps the LED on.
  const reading = (partNumber?: string): Reading => ({
    parts: [
      part('Q1', 'scr', { ...(partNumber ? { partNumber } : {}), x: 600, y: 600 }),
      part('SW1', 'button', { x: 200, y: 300, rotation: 90 }),
      part('R1', 'resistor', { value: '1k', x: 400, y: 600 }),
      part('R2', 'resistor', { value: '330', x: 600, y: 250, rotation: 90 }),
      part('D1', 'led', { value: 'red', x: 600, y: 400, rotation: 90 }),
    ],
    nets: [
      { label: 'VCC', pins: [{ ref: 'SW1' }, { ref: 'R2' }] },
      { pins: [{ ref: 'SW1' }, { ref: 'R1' }] },
      { pins: [{ ref: 'R1' }, { ref: 'Q1', label: 'G' }] },
      { pins: [{ ref: 'R2' }, { ref: 'D1', label: 'A' }] },
      { pins: [{ ref: 'D1', label: 'K' }, { ref: 'Q1', label: 'A' }] },
      { label: 'GND', pins: [{ ref: 'Q1', label: 'K' }] },
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  });
  for (const id of ['2N5060', 'TYN612']) {
    const { circuit, unclear } = checkReading(reading(id), catalog);
    assert.equal(unclear, 0, id);
    assert.equal(circuit.parts[0].part, id);
    assert.equal(net(circuit, 'Q1.K'), 'GND');
    assert.equal(net(circuit, 'Q1.A'), net(circuit, 'D1.K'));
    assert.deepEqual(electricalChecks(circuit, catalog), [], id);
    const placement = builds(circuit);
    const steps = buildSteps(circuit, catalog, placement).map((s) => [s.title, ...s.notes].join(' ')).join(' ');
    assert.match(steps, id === '2N5060' ? /cathode in f\d+, gate in f\d+, anode in f\d+/ : /cathode in f\d+, anode in f\d+, gate in f\d+/, id);
  }
  // Every type has its own leg order: without a number it isn't guessed.
  const { circuit } = checkReading(reading(), catalog);
  assert.equal(circuit.parts[0].part, 'SCR');
  assert.deepEqual(missingChips(circuit, catalog)[0].choices.map((e) => e.id).sort(), ['2N5060', 'BT151-500R', 'TYN612']);
});

test('a relay: its ends by name, its diode, its coil voltage and its holes', () => {
  // A button turns the relay on through a transistor; its contact lights an LED.
  const reading = (labels = { coil: ['COIL', 'COIL'], com: 'COM', no: 'NO' }, diode = true): Reading => ({
    parts: [
      part('K1', 'relay', { x: 600, y: 300 }),
      part('Q1', 'transistor', { partNumber: '2N3904', polarity: 'npn', x: 600, y: 600 }),
      part('SW1', 'button', { x: 200, y: 300, rotation: 90 }),
      part('R1', 'resistor', { value: '4k7', x: 400, y: 600 }),
      part('R2', 'resistor', { value: '330', x: 800, y: 250, rotation: 90 }),
      part('D2', 'led', { value: 'red', x: 800, y: 400, rotation: 90 }),
      ...(diode ? [part('D1', 'diode', { value: '1N4148', x: 500, y: 300, rotation: 90 })] : []),
    ],
    nets: [
      { label: 'VCC', pins: [{ ref: 'SW1' }, { ref: 'K1', label: labels.coil[0] }, { ref: 'K1', label: labels.com }, ...(diode ? [{ ref: 'D1', label: 'K' }] : [])] },
      { pins: [{ ref: 'SW1' }, { ref: 'R1' }] },
      { pins: [{ ref: 'R1' }, { ref: 'Q1', label: 'B' }] },
      { pins: [{ ref: 'K1', label: labels.coil[1] }, { ref: 'Q1', label: 'C' }, ...(diode ? [{ ref: 'D1', label: 'A' }] : [])] },
      { pins: [{ ref: 'K1', label: labels.no }, { ref: 'R2' }] },
      { pins: [{ ref: 'R2' }, { ref: 'D2', label: 'A' }] },
      { label: 'GND', pins: [{ ref: 'Q1', label: 'E' }, { ref: 'D2', label: 'K' }] },
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  });
  const { circuit, unclear, notes } = checkReading(reading(), catalog);
  assert.equal(unclear, 0);
  // The catalog has one relay, so a relay without a number is built with it.
  assert.equal(circuit.parts[0].part, 'G5V-2');
  assert.ok(notes.some((n) => /K1 is built with the G5V-2/.test(n)));
  assert.equal(net(circuit, 'K1.COM1'), 'VCC');
  assert.equal(net(circuit, 'K1.NO1'), net(circuit, 'R2.1') ?? net(circuit, 'R2.2'));
  assert.deepEqual(electricalChecks(circuit, catalog), []);
  const placement = builds(circuit);
  const k1 = placement.ics.find((i) => i.ref === 'K1')!;
  const at = (name: string) => k1.pins.find((p) => p.name === name)!.hole;
  // Coil end on the left, the pins of a 16-pin DIP's 1 and 16; the contacts further on.
  assert.deepEqual([at('COIL1').row, at('COIL2').row, at('COIL1').col], ['f', 'e', at('COIL2').col]);
  assert.deepEqual([at('COM1').col - at('COIL1').col, at('NC1').col - at('COM1').col, at('NO1').col - at('NC1').col], [3, 2, 2]);
  // The IEC numbers say the same.
  const iec = checkReading(reading({ coil: ['A1', 'A2'], com: '11', no: '14' }), catalog);
  assert.equal(iec.unclear, 0);
  assert.equal(net(iec.circuit, 'K1.COM1'), 'VCC');
  assert.equal(net(iec.circuit, 'K1.COIL2'), net(iec.circuit, 'Q1.C'));
  // Without the diode, and with a coil straight across too much or too little.
  const codes = (r: Reading) => electricalChecks(checkReading(r, catalog).circuit, catalog).map((c) => `${c.code} ${c.severity}`);
  assert.deepEqual(codes(reading(undefined, false)), ['RELAY_NO_DIODE warning']);
  const across = (volts: number): Reading => ({
    parts: [part('K1', 'relay'), part('D1', 'diode', { value: '1N4148', x: 300 })],
    nets: [
      { label: 'VCC', pins: [{ ref: 'K1', label: 'COIL' }, { ref: 'D1', label: 'K' }] },
      { label: 'GND', pins: [{ ref: 'K1', label: 'COIL' }, { ref: 'D1', label: 'A' }] },
    ],
    supplies: [{ label: 'VCC', volts }],
  });
  assert.deepEqual(codes(across(5)), []);
  assert.deepEqual(codes(across(12)), ['RELAY_COIL_VOLTAGE danger']);
  assert.deepEqual(codes(across(3)), ['RELAY_COIL_VOLTAGE warning']);
});

test('a speaker goes across the channel, either way round', () => {
  const reading = (): Reading => ({
    parts: [part('LS1', 'speaker', { x: 700 }), part('C1', 'capacitor-polarized', { value: '220u', x: 400 })],
    nets: [
      { label: 'OUT', pins: [{ ref: 'C1', label: '+' }] },
      { pins: [{ ref: 'C1', label: '-' }, { ref: 'LS1' }] },
      { label: 'GND', pins: [{ ref: 'LS1' }] },
    ],
    supplies: [],
  });
  const read = checkReading(reading(), catalog);
  const { circuit, unclear } = read;
  assert.equal(unclear, 0);
  assert.equal(circuit.parts[0].part, 'AST-01508MR-R');
  assert.equal(net(circuit, 'LS1.2'), 'GND');
  const placement = builds(circuit);
  const ls = placement.ics.find((i) => i.ref === 'LS1')!;
  assert.deepEqual(ls.pins.map((p) => p.hole.row).sort(), ['e', 'f']);
  assert.equal(ls.pins[0].hole.col, ls.pins[1].hole.col);
  // Read with its legs the other way round by another model: still the same circuit.
  const turned = reading();
  turned.nets = [turned.nets[0], turned.nets[2], turned.nets[1]];
  const other = checkReading(turned, catalog);
  assert.equal(net(other.circuit, 'LS1.1'), 'GND');
  assert.deepEqual(compareReadings(read, other, catalog).circuit.doubts ?? [], []);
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

test('a wide chip has its legs in rows c and g, and its body hides the rows between', () => {
  const wide = { type: 'DIP' as const, pins: 24, wide: true as const };
  assert.deepEqual(pinHole(wide, 1, 10), { kind: 'hole', col: 10, row: 'g' });
  assert.deepEqual(pinHole(wide, 24, 10), { kind: 'hole', col: 10, row: 'c' });
  assert.deepEqual(pinHole(wide, 13, 10), { kind: 'hole', col: 21, row: 'c' });
  assert.deepEqual([...new Set(coveredHoles(wide, 10).map((h) => h.row))].sort(), ['d', 'e', 'f']);
  assert.deepEqual([...new Set(coveredHoles(wide, 10).map((h) => h.col))].sort((a, b) => a - b), Array.from({ length: 12 }, (_, i) => 10 + i));
  // A narrow one only lies over the channel.
  assert.deepEqual(coveredHoles({ type: 'DIP', pins: 24 }, 10), []);
});

test('a diac goes in either way round, like a resistor', () => {
  const reading: Reading = {
    parts: [part('R1', 'resistor', { value: '1k', x: 300, y: 300 }), part('D1', 'diac', { value: 'DB3', x: 500, y: 300 }), part('D2', 'led', { value: 'red', x: 700, y: 400, rotation: 90 })],
    nets: [
      { label: 'VCC', pins: [{ ref: 'R1' }] },
      { pins: [{ ref: 'R1' }, { ref: 'D1' }] },
      { pins: [{ ref: 'D1' }, { ref: 'D2', label: 'A' }] },
      { label: 'GND', pins: [{ ref: 'D2', label: 'K' }] },
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  };
  const { circuit, unclear } = checkReading(reading, catalog);
  assert.equal(unclear, 0);
  assert.equal(circuit.parts[1].kind, 'diac');
  const placement = builds(circuit);
  const step = buildSteps(circuit, catalog, placement).find((s) => s.title.includes('D1'))!;
  assert.match([step.detail, ...step.notes].join(' '), /Diac, DB3.*Either direction works/);
});

test('a phototransistor, a photodiode and a microphone: each leg by its mark, and the steps tell them apart', () => {
  // A light sensor pulls OUT down; the photodiode and the microphone each hang off a resistor.
  const reading: Reading = {
    parts: [
      part('R1', 'resistor', { value: '10k', x: 300, y: 200, rotation: 90 }),
      part('Q1', 'phototransistor', { x: 300, y: 500, rotation: 90 }),
      part('D1', 'photodiode', { x: 500, y: 200, rotation: 270 }),
      part('R2', 'resistor', { value: '100k', x: 500, y: 500, rotation: 90 }),
      part('R3', 'resistor', { value: '2k2', x: 700, y: 200, rotation: 90 }),
      part('MK1', 'microphone', { x: 700, y: 500, rotation: 90 }),
    ],
    nets: [
      { label: 'VCC', pins: [{ ref: 'R1' }, { ref: 'D1', label: 'K' }, { ref: 'R3' }] },
      { label: 'OUT', pins: [{ ref: 'R1' }, { ref: 'Q1', label: 'C' }] },
      { label: 'PD', pins: [{ ref: 'D1', label: 'A' }, { ref: 'R2' }] },
      { label: 'MIC', pins: [{ ref: 'R3' }, { ref: 'MK1', label: '+' }] },
      { label: 'GND', pins: [{ ref: 'Q1', label: 'E' }, { ref: 'R2' }, { ref: 'MK1', label: '-' }] },
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  };
  const { circuit, unclear } = checkReading(reading, catalog);
  assert.equal(unclear, 0);
  // A C on a phototransistor is its collector, not a cathode.
  assert.equal(net(circuit, 'Q1.C'), 'OUT');
  assert.equal(net(circuit, 'Q1.E'), 'GND');
  assert.equal(net(circuit, 'D1.K'), 'VCC');
  assert.equal(net(circuit, 'MK1.-'), 'GND');
  const placement = builds(circuit);
  const steps = buildSteps(circuit, catalog, placement);
  const words = (ref: string) => {
    const step = steps.find((s) => s.title === `Place ${ref}`)!;
    return [step.detail, ...step.notes].join(' ');
  };
  assert.match(words('Q1'), /^Phototransistor Short leg \(collector, on the flat side of the rim\) in \w+, long leg \(emitter\) in \w+\. Not the way round of an LED\.$/);
  assert.match(words('D1'), /^Photodiode Short leg \(cathode, on the flat side of the rim\) in \w+, long leg \(anode\) in \w+\.$/);
  assert.match(words('MK1'), /^Electret microphone The minus pin, the one joined to the metal case, in \w+/);
  // The holes the steps name are the holes of those legs.
  const hole = (pin: string) => placement.parts.find((p) => p.ref === pin.split('.')[0])!.legs.find((l) => l.pin === pin.split('.')[1])!.hole;
  assert.ok(words('Q1').includes(`collector, on the flat side of the rim) in ${holeName(hole('Q1.C'))},`));
  assert.ok(words('MK1').includes(`metal case, in ${holeName(hole('MK1.-'))};`));
  assert.deepEqual(electricalChecks(circuit, catalog).filter((c) => c.severity === 'danger'), []);
});

test('a DIP switch sits over the channel like a chip, ON away from you, each switch across the channel', () => {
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
  const { circuit, unclear } = checkReading(reading, catalog);
  assert.equal(unclear, 0);
  assert.equal(circuit.parts[0].part, '206-4');
  assert.deepEqual(electricalChecks(circuit, catalog), []);
  const placement = builds(circuit);
  const sw = placement.ics.find((i) => i.ref === 'SW1')!;
  const at = (name: string) => sw.pins.find((p) => p.name === name)!.hole;
  // Pin 1 near you on the left, the pin its switch joins it to straight across the channel.
  assert.deepEqual([at('1').row, at('8').row, at('8').col - at('1').col, at('4').col - at('1').col, at('5').col - at('4').col], ['f', 'e', 0, 3, 0]);
  const steps = buildSteps(circuit, catalog, placement);
  const step = steps.find((s) => s.title === 'Place SW1 (206-4)')!;
  assert.match(step.notes.join(' '), new RegExp(`side marked ON away from you.*joins ${holeName(at('1'))} and ${holeName(at('8'))}`));
  assert.equal(step.need?.label, 'DIP switch, 4 ways (206-4)');
  assert.ok(steps.find((s) => s.title === 'Before you power on')!.checklist!.includes('SW1 side marked ON is away from you.'));
});

test('a UJT and a PUT: their legs by their part numbers, and without one the student picks it', () => {
  // Relaxation oscillators: the capacitor charges through R1 until the emitter (or the anode)
  // fires, and the pulse comes out across R3.
  const ujt = (partNumber?: string): Reading => ({
    parts: [
      part('Q1', 'ujt', { ...(partNumber ? { partNumber } : {}), x: 600, y: 500 }),
      part('R1', 'resistor', { value: '47k', x: 300, y: 300, rotation: 90 }),
      part('C1', 'capacitor', { value: '100n', x: 300, y: 700, rotation: 90 }),
      part('R2', 'resistor', { value: '470', x: 650, y: 250, rotation: 90 }),
      part('R3', 'resistor', { value: '47', x: 650, y: 750, rotation: 90 }),
    ],
    nets: [
      { label: 'VCC', pins: [{ ref: 'R1' }, { ref: 'R2' }] },
      { pins: [{ ref: 'R1' }, { ref: 'C1' }, { ref: 'Q1', label: 'E' }] },
      { pins: [{ ref: 'R2' }, { ref: 'Q1', label: 'B2' }] },
      { pins: [{ ref: 'R3' }, { ref: 'Q1', label: 'B1' }] },
      { label: 'GND', pins: [{ ref: 'C1' }, { ref: 'R3' }] },
    ],
    supplies: [{ label: 'VCC', volts: 12 }],
  });
  for (const id of ['2N2646', '2N2647']) {
    const { circuit, unclear } = checkReading(ujt(id), catalog);
    assert.equal(unclear, 0, id);
    assert.equal(circuit.parts[0].part, id);
    assert.equal(net(circuit, 'Q1.E'), net(circuit, 'C1.1') ?? net(circuit, 'C1.2'));
    const placement = builds(circuit);
    const steps = buildSteps(circuit, catalog, placement).map((s) => [s.title, ...s.notes].join(' ')).join(' ');
    assert.match(steps, /tab on the rim of the can points left.*base 2 in f\d+, emitter in f\d+, base 1 in f\d+/, id);
  }
  const { circuit } = checkReading(ujt(), catalog);
  assert.equal(circuit.parts[0].part, 'UJT');
  assert.deepEqual(missingChips(circuit, catalog)[0].choices.map((e) => e.id).sort(), ['2N2646', '2N2647']);

  const put: Reading = {
    parts: [
      part('Q1', 'put', { partNumber: '2N6027', x: 600, y: 500 }),
      part('R1', 'resistor', { value: '100k', x: 400, y: 300, rotation: 90 }),
      part('C1', 'capacitor', { value: '100n', x: 400, y: 700, rotation: 90 }),
      part('R2', 'resistor', { value: '10k', x: 800, y: 300, rotation: 90 }),
      part('R3', 'resistor', { value: '10k', x: 800, y: 700, rotation: 90 }),
      part('R4', 'resistor', { value: '47', x: 600, y: 750, rotation: 90 }),
    ],
    nets: [
      { label: 'VCC', pins: [{ ref: 'R1' }, { ref: 'R2' }] },
      { pins: [{ ref: 'R1' }, { ref: 'C1' }, { ref: 'Q1', label: 'A' }] },
      { pins: [{ ref: 'R2' }, { ref: 'R3' }, { ref: 'Q1', label: 'G' }] },
      { pins: [{ ref: 'R4' }, { ref: 'Q1', label: 'K' }] },
      { label: 'GND', pins: [{ ref: 'C1' }, { ref: 'R3' }, { ref: 'R4' }] },
    ],
    supplies: [{ label: 'VCC', volts: 12 }],
  };
  const read = checkReading(put, catalog);
  assert.equal(read.unclear, 0);
  const placement = builds(read.circuit);
  const steps = buildSteps(read.circuit, catalog, placement).map((s) => [s.title, ...s.notes].join(' ')).join(' ');
  assert.match(steps, /anode in f\d+, gate in f\d+, cathode in f\d+/);
});

test('a wide chip goes over the channel with its legs in rows c and g, and nothing lands under it', () => {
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
  assert.equal(circuit.parts[0].part, 'ADC0808CCN');
  const placement = builds(circuit);
  const u1 = placement.ics.find((i) => i.ref === 'U1')!;
  assert.equal(u1.pins.find((p) => p.number === 1)!.hole.row, 'g');
  assert.equal(u1.pins.find((p) => p.number === 28)!.hole.row, 'c');
  const under = new Set(coveredHoles(u1.package, u1.startCol).map((h) => `${h.row}${h.col}`));
  const used = [...placement.parts.flatMap((p) => p.legs.map((l) => l.hole)), ...placement.jumpers.flatMap((j) => [j.from, j.to])].filter((h) => h.kind === 'hole');
  assert.ok(used.every((h) => !under.has(`${h.row}${h.col}`)));
  const step = buildSteps(circuit, catalog, placement).find((s) => s.title.includes('U1'))!;
  assert.match(step.notes.join(' '), /rows c and g/);
});

test('a triac: its legs by its part number, and without one the student picks it', () => {
  // A push button fires the triac, which keeps the LED on.
  const reading = (partNumber?: string): Reading => ({
    parts: [
      part('Q1', 'triac', { ...(partNumber ? { partNumber } : {}), x: 600, y: 600 }),
      part('SW1', 'button', { x: 200, y: 300, rotation: 90 }),
      part('R1', 'resistor', { value: '330', x: 400, y: 600 }),
      part('R2', 'resistor', { value: '330', x: 600, y: 250, rotation: 90 }),
      part('D1', 'led', { value: 'red', x: 600, y: 400, rotation: 90 }),
    ],
    nets: [
      { label: 'VCC', pins: [{ ref: 'SW1' }, { ref: 'R2' }] },
      { pins: [{ ref: 'SW1' }, { ref: 'R1' }] },
      { pins: [{ ref: 'R1' }, { ref: 'Q1', label: 'G' }] },
      { pins: [{ ref: 'R2' }, { ref: 'D1', label: 'A' }] },
      { pins: [{ ref: 'D1', label: 'K' }, { ref: 'Q1', label: 'MT2' }] },
      { label: 'GND', pins: [{ ref: 'Q1', label: 'A1' }] },
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  });
  for (const id of ['BT136-600E', 'Z0103MA', 'MAC97A8']) {
    const { circuit, unclear } = checkReading(reading(id), catalog);
    assert.equal(unclear, 0, id);
    assert.equal(circuit.parts[0].part, id);
    // A1 is another name for MT1.
    assert.equal(net(circuit, 'Q1.MT1'), 'GND');
    assert.equal(net(circuit, 'Q1.MT2'), net(circuit, 'D1.K'));
    const placement = builds(circuit);
    const steps = buildSteps(circuit, catalog, placement).map((s) => [s.title, ...s.notes].join(' ')).join(' ');
    assert.match(steps, id === 'BT136-600E' ? /main terminal 1 in f\d+, main terminal 2 in f\d+, gate in f\d+/ : /main terminal 1 in f\d+, gate in f\d+, main terminal 2 in f\d+/, id);
  }
  // A printed BT136 is the BT136-600E, with a note about it.
  assert.equal(checkReading(reading('BT136'), catalog).circuit.parts[0].part, 'BT136-600E');
  const { circuit } = checkReading(reading(), catalog);
  assert.equal(circuit.parts[0].part, 'triac');
  // The first few of the eight, as for any part with many stand-ins.
  const choices = missingChips(circuit, catalog)[0].choices;
  assert.ok(choices.length >= 2 && choices.every((e) => e.family === 'triac'));
});
