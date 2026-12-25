// FETs, regulators, sensors, switches, comparators and the like: from a reading to the board.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import type { CatalogEntry } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit, Net, Part } from '../src/circuit.ts';
import { pinsInWords } from '../src/describe.ts';
import { stillToDo } from '../src/draw.ts';
import { addPart } from '../src/edit.ts';
import { matchPart, nearPart } from '../src/naming.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { ReadPart, Reading } from '../src/reading.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { buildWith, missingChips } from '../src/stand-in.ts';
import { buildSteps } from '../src/steps.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const codes = (c: Circuit) => electricalChecks(c, catalog).map((x) => `${x.severity} ${x.code}`);
const net = (c: Circuit, pin: string) => c.nets.find((n) => n.pins.includes(pin));
const together = (c: Circuit, a: string, b: string) => !!net(c, a) && net(c, a) === net(c, b);
const builds = (c: Circuit) => {
  assert.deepEqual(validateCircuit(c, catalog), []);
  const p = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, p), []);
  return buildSteps(c, catalog, p);
};
const GND = { label: 'GND', volts: 0 };
const part = (ref: string, kind: ReadPart['kind'], rest: Partial<ReadPart> = {}): ReadPart => ({ ref, kind, x: 300, y: 300, ...rest });
const circuit = (parts: Part[], nets: Record<string, string[]>, supplies: Record<string, number>): Circuit => ({
  format: 'circuitplan/circuit@0',
  title: 'Test',
  supplies: Object.entries(supplies).map(([n, volts]) => ({ net: n, volts })),
  parts,
  nets: Object.entries(nets).map(([name, pins]): Net => ({ name, pins })),
});
const ic = (ref: string, id: string): Part => ({ ref, kind: 'ic', part: id });
const r = (ref: string, value = '10k'): Part => ({ ref, kind: 'resistor', value });

// --- reading ---

// A MOSFET that switches an LED, with a slide switch at its gate.
const lamp: Reading = {
  parts: [part('M1', 'mosfet', { partNumber: '2N7000', polarity: 'n' }), part('R1', 'resistor', { value: '330' }), part('R2', 'resistor', { value: '10k' }), part('D1', 'led', { value: 'red' }), part('S1', 'switch', {})],
  nets: [
    { label: '+5V', pins: [{ ref: 'D1', label: 'A' }, { ref: 'S1' }] },
    { pins: [{ ref: 'D1', label: 'K' }, { ref: 'R1' }] },
    { pins: [{ ref: 'R1' }, { ref: 'M1', label: 'D' }] },
    { pins: [{ ref: 'S1', label: 'COM' }, { ref: 'M1', label: 'G' }, { ref: 'R2' }] },
    { label: 'GND', pins: [{ ref: 'M1', label: 'S' }, { ref: 'M1', label: 'B' }, { ref: 'R2' }, { ref: 'S1' }] },
  ],
  supplies: [{ label: '+5V', volts: 5 }, GND],
};

test('a MOSFET and a switch are read, built, and nothing is wrong with them', () => {
  const { circuit: c, notes, unclear } = checkReading(lamp, catalog);
  assert.equal(unclear, 0, notes.join(' '));
  assert.equal(c.parts.find((p) => p.ref === 'M1')?.part, '2N7000');
  assert.equal(c.parts.find((p) => p.ref === 'S1')?.part, 'EG1218');
  assert.deepEqual(c.layout?.symbols, { M1: 'nmos', S1: 'switch' });
  assert.ok(together(c, 'M1.G', 'S1.COM') && net(c, 'M1.S')?.name === 'GND');
  assert.deepEqual([net(c, 'S1.1')?.name, net(c, 'S1.3')?.name].sort(), ['+5V', 'GND']);
  assert.deepEqual(codes(c), []);
  const steps = builds(c);
  assert.ok(steps.some((s) => s.title === 'Place M1 (2N7000)' && s.notes.some((n) => /source in f\d+, gate in f\d+, drain in f\d+/.test(n))));
});

test('a MOSFET read as a transistor, or a transistor read as a MOSFET, is what its number says', () => {
  const { circuit: c, notes } = checkReading({ ...lamp, parts: lamp.parts.map((p) => (p.ref === 'M1' ? part('M1', 'transistor', { partNumber: '2N7000', polarity: 'npn' }) : p)), nets: lamp.nets.map((n) => ({ ...n, pins: n.pins.map((p) => (p.ref === 'M1' ? { ...p, label: { D: 'C', G: 'B', S: 'E', B: '' }[p.label!] } : p)).filter((p) => p.label !== '') })) }, catalog);
  assert.equal(c.layout?.symbols?.M1, 'nmos');
  assert.ok(notes.some((n) => n.includes('M1 is drawn as a transistor')));
  assert.equal(net(c, 'M1.S')?.name, 'GND');
  assert.ok(together(c, 'M1.G', 'S1.COM'));
});

test('a body that is not on the source is said', () => {
  const { notes } = checkReading({ ...lamp, nets: lamp.nets.map((n) => (n.label === 'GND' ? { ...n, pins: n.pins.filter((p) => p.label !== 'B') } : n.label === '+5V' ? { ...n, pins: [...n.pins, { ref: 'M1', label: 'B' }] } : n)) }, catalog);
  assert.ok(notes.some((n) => n.includes('body of M1')));
});

test('a transistor or FET without a part number is offered parts of its kind', () => {
  const { circuit: c } = checkReading({ ...lamp, parts: lamp.parts.map((p) => (p.ref === 'M1' ? part('M1', 'mosfet', { polarity: 'n' }) : p)) }, catalog);
  const [m] = missingChips(c, catalog);
  assert.equal(m.symbol, 'nmos');
  assert.deepEqual(m.choices.map((e) => e.id).slice(0, 2).sort(), ['2N7000', 'BS170']);
  for (const e of m.choices) builds(buildWith(c, catalog, m, e.id));
  const npn = checkReading({ parts: [part('Q1', 'transistor', { polarity: 'pnp' }), part('R1', 'resistor', { value: '1k' })], nets: [{ pins: [{ ref: 'Q1', label: 'B' }, { ref: 'R1' }] }], supplies: [] }, catalog).circuit;
  assert.ok(missingChips(npn, catalog)[0].choices.every((e) => e.polarity === 'pnp'));
});

// A CMOS inverter out of a CD4007, with the pin numbers at the legs.
const inverter: Reading = {
  parts: [part('M1', 'mosfet', { partNumber: 'CD4007', polarity: 'p', y: 200 }), part('M2', 'mosfet', { partNumber: 'CD4007', polarity: 'n', y: 600 })],
  nets: [
    { label: 'VIN', pins: [{ ref: 'M1', number: 6, label: 'G' }, { ref: 'M2', number: 6, label: 'G' }] },
    { label: 'VOUT', pins: [{ ref: 'M1', number: 13, label: 'D' }, { ref: 'M2', number: 8, label: 'D' }] },
    { label: 'VDD', pins: [{ ref: 'M1', number: 14, label: 'S' }] },
    { label: 'GND', pins: [{ ref: 'M2', number: 7, label: 'S' }] },
  ],
  supplies: [{ label: 'VDD', volts: 5 }, GND],
};

test('the MOSFETs of a CD4007 become one chip by their pin numbers', () => {
  const { circuit: c, notes } = checkReading(inverter, catalog);
  assert.deepEqual(c.parts, [{ ref: 'U1', kind: 'ic', part: 'CD4007UBE' }]);
  assert.equal(net(c, 'U1.VDD')?.name, 'VDD');
  assert.ok(together(c, 'U1.Q1(P)', 'U1.Q1(N) D'));
  assert.ok(notes.some((n) => n.includes('M1 and M2 are inside one chip, U1')));
  assert.deepEqual(c.terminals?.map((t) => t.name), ['VIN', 'VOUT']);
  // The same pin on two wires can't be one chip.
  const two = { ...inverter, parts: [...inverter.parts, part('M3', 'mosfet', { partNumber: 'CD4007', polarity: 'n' })], nets: [...inverter.nets, { label: 'X', pins: [{ ref: 'M3', number: 6, label: 'G' }] }, { label: 'Y', pins: [{ ref: 'M3', number: 8, label: 'D' }] }] };
  assert.deepEqual(checkReading(two, catalog).circuit.parts.map((p) => p.ref), ['U1', 'U2']);
  // Without numbers nobody knows which of the three it is.
  const bare = { ...inverter, nets: inverter.nets.map((n) => ({ ...n, pins: n.pins.map(({ ref, label }) => ({ ref, label })) })) };
  assert.ok(validateCircuit(checkReading(bare, catalog).circuit, catalog).some((i) => i.code === 'UNVERIFIED_PART'));
});

const supply5 = (volts: number): Reading => ({
  parts: [part('U1', 'ic', { partNumber: '7805' }), part('C1', 'capacitor', { value: '0.33uF' }), part('R1', 'resistor', { value: '1k' }), part('U2', 'ic', { partNumber: '74LS04', x: 700 })],
  nets: [
    { label: 'VS', pins: [{ ref: 'U1', label: 'VIN' }, { ref: 'C1' }] },
    { label: '+5V', pins: [{ ref: 'U1', label: 'VOUT' }, { ref: 'R1' }, { ref: 'U2', number: 14 }] },
    { label: 'GND', pins: [{ ref: 'U1', label: 'GND' }, { ref: 'C1' }, { ref: 'U2', number: 7 }, { ref: 'U2', number: 1 }] },
    { pins: [{ ref: 'U2', number: 2 }, { ref: 'R1' }] },
  ],
  supplies: [{ label: 'VS', volts }, { label: '+5V', volts: 5 }, GND],
});

test('a regulator is read by the names at its legs, and what it makes is no supply', () => {
  const { circuit: c, notes } = checkReading(supply5(12), catalog);
  assert.ok(together(c, 'U1.OUT', 'U2.VCC'));
  assert.equal(net(c, 'U1.IN')?.name, 'VS');
  assert.deepEqual(c.supplies.map((s) => s.volts), [12, 0]);
  assert.ok(notes.some((n) => n.includes('+5V comes out of U1')));
  // The chip on its output has power.
  assert.deepEqual(codes(c), []);
  builds(c);
});

test('a regulator gets a voltage it can take', () => {
  assert.deepEqual(codes(checkReading(supply5(6), catalog).circuit), ['warning CHIP_UNDERVOLTAGE']);
  assert.deepEqual(codes(checkReading(supply5(24), catalog).circuit), ['warning CHIP_OVERVOLTAGE']);
  assert.deepEqual(codes(checkReading(supply5(40), catalog).circuit), ['danger CHIP_OVERVOLTAGE']);
  assert.deepEqual(codes(checkReading(supply5(-12), catalog).circuit), ['danger REGULATOR_REVERSED']);
});

test('a chip on a regulator is checked with the voltage that comes out', () => {
  const c = circuit([ic('U1', 'LM7812CT'), ic('U2', 'SN74LS04N'), r('R1')], { V: ['U1.IN'], GND: ['U1.GND', 'U2.GND', 'R1.2'], OUT: ['U1.OUT', 'U2.VCC'], A: ['U2.1A', 'R1.1'] }, { V: 18, GND: 0 });
  assert.deepEqual(codes(c), ['danger CHIP_OVERVOLTAGE']);
});

test('a supply on a regulator output, a ground that is missing and a negative regulator', () => {
  const on = circuit([ic('U1', 'LM7805CT'), r('R1')], { V: ['U1.IN'], P: ['U1.OUT', 'R1.1'], GND: ['R1.2'] }, { V: 12, P: 5, GND: 0 });
  // Dangers come first.
  assert.deepEqual(codes(on), ['danger SUPPLY_ON_OUTPUT', 'warning PIN_OPEN']);
  const minus = (v: number) => circuit([ic('U1', 'LM7905CT'), r('R1')], { V: ['U1.IN'], O: ['U1.OUT', 'R1.1'], GND: ['U1.GND', 'R1.2'] }, { V: v, GND: 0 });
  assert.deepEqual(codes(minus(-12)), []);
  assert.deepEqual(codes(minus(12)), ['danger REGULATOR_REVERSED']);
  assert.deepEqual(codes(minus(-30)), ['danger CHIP_OVERVOLTAGE']);
});

test('a MOSFET upside down, or with nothing at its gate', () => {
  const c = (g: string[], s: string, d: string) => circuit([ic('Q1', '2N7000'), r('R1', '1k'), r('R2')], { V: [s === 'V' ? 'Q1.S' : 'R1.1', 'R2.1'], GND: [s === 'V' ? 'R1.1' : 'Q1.S'], D: [d, 'R1.2'], G: [...g, 'R2.2'] }, { V: 5, GND: 0 });
  assert.deepEqual(codes(c(['Q1.G'], 'GND', 'Q1.D')), []);
  assert.deepEqual(codes(c(['Q1.G'], 'V', 'Q1.D')), ['danger TRANSISTOR_UPSIDE_DOWN']);
  assert.deepEqual(codes(c([], 'GND', 'Q1.D')), ['warning INPUT_FLOATING']);
});

test('a transistor leg with nothing connected is a warning', () => {
  const c = (collector: string[]) => circuit([ic('Q1', 'BC547'), r('R1', '1k'), r('R2', '10k')], { V: ['R1.1', 'R2.1'], C: [...collector, 'R1.2'], B: ['Q1.B', 'R2.2'], GND: ['Q1.E'] }, { V: 5, GND: 0 });
  assert.deepEqual(codes(c(['Q1.C'])), []);
  assert.deepEqual(codes(c([])), ['warning TRANSISTOR_LEG_OPEN']);
});

test('an open collector needs a resistor, unless something else pulls its wire up', () => {
  const c = (extra: string[]) =>
    circuit([ic('U1', 'SN74LS03N'), ic('U2', 'SN74LS04N'), r('R1')], { V: ['U1.VCC', 'U2.VCC', 'R1.1'], GND: ['U1.GND', 'U2.GND', 'U1.1A', 'U1.1B'], Y: ['U1.1Y', 'U2.1A', ...extra], ...(extra.length ? {} : { X: ['R1.2', 'U2.2A'] }) }, { V: 5, GND: 0 });
  assert.deepEqual(codes(c(['R1.2'])), []);
  assert.deepEqual(codes(c([])), ['warning PULLUP_MISSING']);
});

test('a comparator is drawn like an op-amp, and its emitter pin is asked for', () => {
  const c = checkReading(
    {
      parts: [part('U1', 'gate', { gate: 'opamp', partNumber: 'LM311' }), part('R1', 'resistor', { value: '1k' }), part('R2', 'resistor', { value: '1k' })],
      nets: [
        { label: 'VIN', pins: [{ ref: 'U1', label: '+' }, { ref: 'R2' }] },
        { label: 'GND', pins: [{ ref: 'U1', label: '-' }, { ref: 'R2' }] },
        { label: 'OUT', pins: [{ ref: 'U1', label: 'out' }, { ref: 'R1' }] },
        { label: '+12V', pins: [{ ref: 'R1' }] },
        { label: '-12V', pins: [{ ref: 'U1', label: 'V-' }] },
      ],
      supplies: [{ label: '+12V', volts: 12 }, { label: '-12V', volts: -12 }, GND],
    },
    catalog,
  ).circuit;
  assert.equal(c.parts.find((p) => p.ref === 'U1')?.part, 'LM311P');
  assert.ok(together(c, 'U1.COL OUT', 'R1.1'));
  assert.deepEqual(codes(c), ['warning PIN_OPEN']);
});

test('an unnamed gate is built with the usual 74LS chip, and never with an open collector', () => {
  const gate = (gate: ReadPart['gate'], inputs: number) =>
    checkReading({ parts: [part('G1', 'gate', { gate })], nets: [...Array(inputs).keys()].map((n) => ({ label: `A${n}`, pins: [{ ref: 'G1', label: 'in' }] })).concat({ label: 'Y', pins: [{ ref: 'G1', label: 'out' }] }), supplies: [] }, catalog).circuit.parts[0].part;
  assert.deepEqual([gate('nand', 2), gate('nand', 3), gate('nand', 4), gate('nand', 8)], ['SN74LS00N', 'SN74LS10N', 'SN74LS20N', 'SN74LS30N']);
  assert.deepEqual([gate('not', 1), gate('nor', 2), gate('nor', 3), gate('and', 3), gate('xor', 2)], ['SN74LS04N', 'SN74LS02N', 'SN74LS27N', 'SN74LS11N', 'SN74LS86AN']);
  assert.notEqual(gate('xnor', 2), 'SN74LS266N');
});

test('a line over a name may be printed in any of the usual ways', () => {
  const pin = (label: string) => {
    const c = checkReading({ parts: [part('U1', 'ic', { partNumber: '74LS193' }), part('R1', 'resistor', { value: '1k' })], nets: [{ pins: [{ ref: 'U1', label }, { ref: 'R1' }] }], supplies: [] }, catalog).circuit;
    return c.nets[0]?.pins.find((p) => p.startsWith('U1.'))?.slice(3);
  };
  for (const label of ["LOAD'", '/LOAD', '~LOAD', '!LOAD', 'LOAD*', 'LOAD_BAR', 'LOAD']) assert.equal(pin(label), "LOAD'", label);
  for (const label of ["CO'", '~CO']) assert.equal(pin(label), "CO'", label);
});

// --- every part ---

// Every part by itself: its supply pins on supplies, two of the others on resistors.
function alone(e: CatalogEntry): Circuit {
  const range = e.limits?.supplyVolts ?? e.pins.find((p) => p.takes)?.takes;
  const two = e.pins.some((p) => p.type === 'negative-supply') && e.pins.some((p) => p.type === 'supply');
  const least = range?.min ?? 0;
  const volts = range ? (least <= 5 && range.max >= 5 ? 5 : Math.min(Math.ceil(least), range.max)) : e.module?.wires ? 5 : 10;
  const supplies: Record<string, number> = { GND: 0 };
  const nets: Record<string, string[]> = { GND: [] };
  const parts: Part[] = [{ ...ic('X1', e.id), ...(e.module?.sets[0].id ? { labels: e.module.sets[0].id } : {}) }];
  for (const p of e.pins) {
    const pin = `X1.${p.name}`;
    // A plug goes in as a whole, some pins are never wired, and what a jumper decides is left to it.
    if (p.type === 'nc' || p.leave || p.end === 'socket' || p.end === 'column' || e.module?.jumpers?.some((j) => new Set(j.places.map((x) => x.pins[p.name]?.type)).size > 1)) continue;
    if (p.type === 'ground') nets.GND.push(pin);
    else if (p.type === 'supply') {
      supplies.P = two ? volts / 2 : volts;
      (nets.P ??= []).push(pin);
    } else if (p.type === 'negative-supply') {
      supplies.M = two ? -volts / 2 : -volts;
      (nets.M ??= []).push(pin);
    } else if (parts.length < 3) {
      const ref = `R${parts.length}`;
      parts.push(r(ref));
      nets.GND.push(`${ref}.2`);
      nets[`N${ref}`] = [pin, `${ref}.1`];
    }
  }
  return circuit(parts, nets, supplies);
}

test('every part in the catalog goes on the board, and its layout passes the second check', () => {
  // A plug alone goes nowhere: the stepper motor is built with its board (robots.test.ts).
  for (const e of catalog.entries().filter((x) => !x.pins.every((p) => p.end === 'plug'))) {
    const c = alone(e);
    assert.deepEqual(validateCircuit(c, catalog), [], e.id);
    const p = placeCircuit(c, catalog);
    assert.deepEqual(verifyPlacement(c, catalog, p), [], e.id);
    const steps = buildSteps(c, catalog, p);
    const step = steps.find((s) => s.item?.id === 'X1')!;
    assert.ok(step.need?.label && step.notes.length > 0, e.id);
    assert.ok(!JSON.stringify(steps).includes('undefined'), e.id);
    assert.ok(!electricalChecks(c, catalog).some((x) => x.code === 'CHIP_UNPOWERED' || x.code === 'CHIP_OVERVOLTAGE' || x.code === 'CHIP_UNDERVOLTAGE' || x.code === 'REGULATOR_REVERSED'), `${e.id}: ${codes(c).join(', ')}`);
    assert.ok(pinsInWords(c, catalog, e.pins.map((x) => `X1.${x.name}`)).every((x) => !x.name.includes('undefined')), e.id);
  }
});

test('every part can be drawn, and its link gives the same circuit', async () => {
  let c: Circuit = { format: 'circuitplan/circuit@0', title: 'All', supplies: [], parts: [], nets: [], layout: { parts: {} } };
  for (const e of catalog.entries()) c = addPart(c, 'ic', undefined, e.id, e.family).circuit;
  for (const [kind, value] of [['inductor', '1m'], ['photoresistor', undefined], ['thermistor', '10k']] as const) c = addPart(c, kind, value).circuit;
  assert.equal(new Set(c.parts.map((p) => p.ref)).size, c.parts.length);
  assert.ok(stillToDo(c, catalog).every((t) => !t.wrong));
  const some: Circuit = { ...c, parts: [c.parts[0], ...c.parts.slice(-4)] };
  assert.deepEqual((await fromShareCode(await toShareCode(some), catalog)).parts, JSON.parse(JSON.stringify(some.parts)));
});

test('a coil, a photoresistor and a thermistor are read and built', () => {
  const { circuit: c, unclear } = checkReading(
    {
      parts: [part('L1', 'inductor', { value: '1 mH' }), part('LDR1', 'photoresistor'), part('TH1', 'thermistor', { value: '10kΩ' }), part('R1', 'resistor', { value: '1k' })],
      nets: [
        { label: '+5V', pins: [{ ref: 'L1' }, { ref: 'LDR1' }] },
        { pins: [{ ref: 'L1' }, { ref: 'TH1' }] },
        { pins: [{ ref: 'LDR1' }, { ref: 'R1' }] },
        { label: 'GND', pins: [{ ref: 'TH1' }, { ref: 'R1' }] },
      ],
      supplies: [{ label: '+5V', volts: 5 }, GND],
    },
    catalog,
  );
  assert.equal(unclear, 0);
  assert.deepEqual(c.parts.map((p) => p.value), ['1m', undefined, '10k', '1k']);
  const kit = builds(c)[0].kit!.map((k) => k.label);
  for (const label of ['1 mH', 'Photoresistor', '10 kΩ thermistor']) assert.ok(kit.includes(label), label);
});

test('a transistor without a part number waits for one, and a regulator may be called that', () => {
  const said = checkReading({
    supplies: [{ label: '+9V', volts: 9 }, { label: 'GND', volts: 0 }],
    parts: [
      { ref: 'Q1', kind: 'mosfet', polarity: 'n' },
      { ref: 'R1', kind: 'resistor', value: '330' },
      // Not a kind the prompt names, but a clear one.
      { ref: 'U1', kind: 'regulator', partNumber: '7805' },
    ],
    nets: [
      { label: '+9V', pins: [{ ref: 'U1', label: 'IN' }, { ref: 'R1' }] },
      { pins: [{ ref: 'R1' }, { ref: 'Q1', label: 'D' }] },
      { label: 'GND', pins: [{ ref: 'Q1', label: 'S' }, { ref: 'U1', label: 'GND' }] },
    ],
  }, catalog);
  assert.equal(said.circuit.parts.find((p) => p.ref === 'U1')?.part, 'LM7805CT');
  assert.ok(said.notes.some((n) => n.startsWith('Q1 has no part number')), said.notes.join('\n'));
  assert.ok(validateCircuit(said.circuit, catalog).some((i) => i.message === 'Q1 has no part number.'));
});

test('names as lab sheets print them find their part, and a near name does not', () => {
  const id = (name: string) => matchPart(name, catalog).entry?.id;
  for (const [name, want] of Object.entries({
    '555': 'NE555P', LM555: 'NE555P', NE555N: 'NE555P', '556': 'NE556N', '741': 'LM741CN', '7400': 'SN74LS00N', '7805': 'LM7805CT',
    BC548B: 'BC548', BC546B: 'BC547', BD139: 'BD139', BD137: 'BD135', J111: 'J113', '4N37': '4N35', BC558: 'BC558', BC556: 'BC557',
    LM317T: 'LM317KCS', LM317L: 'LM317LZ',
  })) assert.equal(id(name), want, name);
  // A smaller LM337, another family of gates, a transistor nobody read.
  for (const name of ['LM337LZ', '74ALS00', 'BC177']) assert.equal(id(name), undefined, name);
});

test('a transistor with its gain group after it is the transistor, also under another name', () => {
  const id = (name: string) => matchPart(name, catalog).entry?.id;
  // BC550 is a name of the BC547, BC556 and BC560 of the BC557 and BC559: A, B or C after them
  // is only how much gain.
  for (const [name, want] of Object.entries({ BC550C: 'BC547', BC550B: 'BC547', 'BC550-A': 'BC547', BC556C: 'BC557', BC560B: 'BC559', BC549A: 'BC549' })) assert.equal(id(name), want, name);
  // As before: exact numbers, the names listed with a group, and parts whose number goes on
  // with that letter.
  for (const [name, want] of Object.entries({ BC547: 'BC547', BC550: 'BC547', BC547C: 'BC547', BC546B: 'BC547', PN2222A: 'PN2222A', '2N2222A': 'PN2222A', BF245C: 'BF245A', TL072C: 'TL072CP', '2N7000': '2N7000' })) assert.equal(id(name), want, name);
  // No gain group: another letter, two of them, a digit, a number no transistor has, or a
  // JEDEC number whose A is a newer part. MOSFETs have no gain groups.
  for (const name of ['BC550D', 'BC550CC', 'BC5500', 'BC551C', '2N3904A', '2N3906B', 'BS170A', '2N700']) assert.equal(id(name), undefined, name);
  // One character off is still only proposed (nearPart), not matched.
  const npn = (e: { family?: string; polarity?: string }) => e.family === 'transistor' && e.polarity === 'npn';
  assert.equal(nearPart('BC550X', catalog, npn)?.id, 'BC547');
  assert.equal(nearPart('BC550C', catalog, npn), undefined);
});
