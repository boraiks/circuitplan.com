// Schematics drawn gate by gate: the symbols must come together as the right chips.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { halfOf } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { compareReadings } from '../src/compare.ts';
import { removePart } from '../src/edit.ts';
import { buildSteps } from '../src/steps.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading, ReadPart, ReadPin } from '../src/reading.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

type GateKind = NonNullable<ReadPart['gate']>;
const gate = (ref: string, kind: GateKind, x: number, y: number, partNumber?: string): ReadPart => ({ ref, kind: 'gate', gate: kind, x, y, partNumber });
const i = (ref: string, number?: number): ReadPin => ({ ref, label: 'in', number });
const o = (ref: string, number?: number): ReadPin => ({ ref, label: 'out', number });
const wires = (c: Circuit) => c.nets.map((n) => [...n.pins].sort().join(' ')).sort();
const part = (c: Circuit, ref: string) => c.parts.find((p) => p.ref === ref)?.part;

const halfAdder = (): Reading => ({
  parts: [gate('G1', 'xor', 500, 300), gate('G2', 'and', 500, 600)],
  nets: [
    { label: 'A', pins: [i('G1'), i('G2')] },
    { label: 'B', pins: [i('G1'), i('G2')] },
    { label: 'S', pins: [o('G1')] },
    { label: 'C', pins: [o('G2')] },
  ],
  supplies: [],
});

test('a half adder with nothing printed becomes one 7486 and one 7408, with power', () => {
  const { circuit, notes, unclear } = checkReading(halfAdder(), catalog);
  assert.equal(unclear, 0);
  assert.equal(part(circuit, 'U1'), 'SN74LS86AN');
  assert.equal(part(circuit, 'U2'), 'SN74LS08N');
  assert.deepEqual(wires(circuit), ['U1.1A U2.1A', 'U1.1B U2.1B', 'U1.GND U2.GND', 'U1.VCC U2.VCC']);
  assert.deepEqual(circuit.supplies, [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }]);
  assert.deepEqual(circuit.terminals, [
    { name: 'A', pin: 'U1.1A' },
    { name: 'B', pin: 'U1.1B' },
    { name: 'S', pin: 'U1.1Y' },
    { name: 'C', pin: 'U2.1Y' },
  ]);
  assert.ok(notes.some((n) => n.includes('A is U1 pin 1') && n.includes('S is U1 pin 3')));
  assert.ok(notes.some((n) => n.includes('power pins of U1 and U2')));
  assert.deepEqual(circuit.layout?.units?.U1, [{ unit: 1, gate: 'xor', x: 400, y: 280 }]);
  assert.deepEqual(validateCircuit(circuit, catalog), []);
  assert.deepEqual(electricalChecks(circuit, catalog), []);
  assert.deepEqual(verifyPlacement(circuit, catalog, placeCircuit(circuit, catalog)), []);
});

test('U1A and U1B with printed pins are one chip, and the printed pins decide', () => {
  for (const [a, b] of [['U1A', 'U1B'], ['U1:A', 'U1:B'], ['u1.a', 'U1-B']]) {
    const { circuit, unclear } = checkReading(
      {
        parts: [gate(a, 'nand', 300, 300, '74LS00'), gate(b, 'nand', 600, 300)],
        nets: [
          { label: 'X', pins: [i(a, 1)] },
          { label: 'Y', pins: [i(a, 2)] },
          { pins: [o(a, 3), i(b, 12), i(b, 13)] },
          { label: 'F', pins: [o(b, 11)] },
        ],
        supplies: [],
      },
      catalog,
    );
    assert.equal(unclear, 0);
    assert.equal(circuit.parts.length, 1);
    assert.equal(part(circuit, 'U1'), 'SN74LS00N');
    // B is usually the second gate, but the pins printed here are those of the fourth.
    assert.ok(wires(circuit).includes('U1.1Y U1.4A U1.4B'));
    assert.deepEqual(circuit.layout?.units?.U1.map((u) => u.unit), [1, 4]);
  }
});

test('letters alone choose the gate', () => {
  const { circuit } = checkReading(
    { parts: [gate('U3C', 'nor', 300, 300, '74LS02'), gate('U3A', 'nor', 600, 300, '74LS02')], nets: [{ pins: [o('U3C'), i('U3A')] }, { label: 'B', pins: [i('U3A')] }], supplies: [] },
    catalog,
  );
  assert.ok(wires(circuit).includes('U3.1A U3.3Y'));
});

test('more gates than one chip has, and gates of different kinds', () => {
  const parts = Array.from({ length: 5 }, (_, n) => gate(`G${n + 1}`, 'and', 200 + n * 100, 300));
  const nets = parts.flatMap((p) => [{ label: 'A', pins: [i(p.ref)] }]).concat(parts.map((p) => ({ label: `O${p.ref}`, pins: [o(p.ref)] })));
  const { circuit } = checkReading({ parts, nets: [{ label: 'A', pins: parts.flatMap((p) => [i(p.ref), i(p.ref)]) }, ...nets.slice(5)], supplies: [] }, catalog);
  assert.deepEqual(circuit.parts.map((p) => p.part), ['SN74LS08N', 'SN74LS08N']);
  assert.equal(circuit.nets.find((n) => n.name === 'A')?.pins.length, 10);
});

test('gates each marked 7400 without a chip reference share a chip', () => {
  const { circuit } = checkReading(
    { parts: [gate('G1', 'nand', 200, 300, '7400'), gate('G2', 'nand', 500, 300, '7400')], nets: [{ pins: [o('G1'), i('G2'), i('G2')] }, { label: 'A', pins: [i('G1'), i('G1')] }], supplies: [] },
    catalog,
  );
  assert.deepEqual(circuit.parts.map((p) => p.part), ['SN74LS00N']);
});

test('gates each drawn as a chip of their own (U1, U2, U3) but printed 7400 share one chip', () => {
  const { circuit, notes } = checkReading(
    {
      parts: [gate('U1', 'nand', 200, 300, '7400'), gate('U2', 'nand', 400, 300, '7400'), gate('U3', 'nand', 600, 300, '7400')],
      nets: [{ label: 'A', pins: [i('U1'), i('U1')] }, { pins: [o('U1'), i('U2'), i('U3')] }, { label: 'B', pins: [i('U2'), i('U3')] }, { label: 'X', pins: [o('U2')] }, { label: 'Y', pins: [o('U3')] }],
      supplies: [],
    },
    catalog,
  );
  assert.deepEqual(circuit.parts.map((p) => `${p.ref} ${p.part}`), ['U1 SN74LS00N']);
  assert.ok(notes.some((n) => n.includes('U1, U2 and U3') && n.includes('one chip')), notes.join('\n'));
  assert.deepEqual(validateCircuit(circuit, catalog).filter((x) => x.severity === 'error'), []);
});

test('gates drawn as chips of their own that print the same pins stay apart', () => {
  const { circuit } = checkReading(
    { parts: [gate('U1', 'nand', 200, 300, '7400'), gate('U2', 'nand', 400, 300, '7400')], nets: [{ label: 'A', pins: [i('U1', 1), i('U1', 2)] }, { pins: [o('U1', 3), i('U2', 1), i('U2', 2)] }, { label: 'Y', pins: [o('U2', 3)] }], supplies: [] },
    catalog,
  );
  assert.deepEqual(circuit.parts.map((p) => p.part), ['SN74LS00N', 'SN74LS00N']);
});

test('an inverter with nothing printed uses a spare NAND gate instead of a chip of its own', () => {
  const { circuit, notes } = checkReading(
    {
      parts: [gate('G1', 'nand', 200, 300), gate('G2', 'nand', 200, 600), gate('G3', 'not', 500, 300)],
      nets: [{ label: 'A', pins: [i('G1'), i('G2')] }, { label: 'B', pins: [i('G1')] }, { label: 'C', pins: [i('G2')] }, { pins: [o('G1'), i('G3')] }, { label: 'Y', pins: [o('G3')] }, { label: 'Z', pins: [o('G2')] }],
      supplies: [],
    },
    catalog,
  );
  assert.deepEqual(circuit.parts.map((p) => p.part), ['SN74LS00N']);
  assert.ok(notes.some((n) => /G3.*NAND gate.*both inputs/.test(n)), notes.join('\n'));
  // Both inputs of the spare gate are on the wire that went into the inverter.
  const into = circuit.nets.find((n) => n.pins.includes('U1.1Y') || n.pins.includes('U1.3A'));
  assert.ok(into, wires(circuit).join('\n'));
  const spare = circuit.nets.find((n) => n.name !== 'A' && n.pins.filter((p) => /^U1\.\d[AB]$/.test(p)).length === 2);
  assert.ok(spare, wires(circuit).join('\n'));
  assert.deepEqual(electricalChecks(circuit, catalog).filter((x) => x.code === 'PIN_OPEN' || x.severity === 'error'), []);
  assert.deepEqual(verifyPlacement(circuit, catalog, placeCircuit(circuit, catalog)), []);
});

test('an inverter keeps its own chip when no NAND or NOR gate is spare', () => {
  const parts = [...Array.from({ length: 4 }, (_, n) => gate(`G${n + 1}`, 'nand', 200, 200 + n * 100)), gate('G5', 'not', 500, 300)];
  const nets = [{ label: 'A', pins: parts.slice(0, 4).flatMap((p) => [i(p.ref), i(p.ref)]) }, { pins: [o('G1'), i('G5')] }, ...['G2', 'G3', 'G4', 'G5'].map((r) => ({ label: `O${r}`, pins: [o(r)] }))];
  const { circuit } = checkReading({ parts, nets, supplies: [] }, catalog);
  assert.deepEqual(circuit.parts.map((p) => p.part), ['SN74LS00N', 'SN74LS04N']);
});

test('a gate no verified chip has is shown but not built', () => {
  const { circuit, notes, unclear } = checkReading(
    { parts: [gate('G1', 'xnor', 500, 300)], nets: [{ label: 'A', pins: [i('G1')] }, { label: 'B', pins: [i('G1')] }, { label: 'C', pins: [i('G1')] }], supplies: [] },
    catalog,
  );
  assert.ok(unclear > 0);
  assert.ok(notes.some((n) => n.includes('3-input XNOR gate')));
  assert.ok(validateCircuit(circuit, catalog).some((x) => x.code === 'UNVERIFIED_PART'));
});

test('without a usable chip nothing is assumed', () => {
  const none = createCatalog(loadCatalogEntries(), { minReviews: 99 });
  const { circuit } = checkReading(halfAdder(), none);
  assert.ok(validateCircuit(circuit, none).some((x) => x.code === 'UNVERIFIED_PART'));
  assert.deepEqual(circuit.supplies, []);
  // Still shown as drawn, with each input on its own wire.
  assert.deepEqual(wires(circuit), ['G1.IN1 G2.IN1', 'G1.IN2 G2.IN2']);
  assert.equal(circuit.layout?.units?.G1[0].gate, 'xor');
});

test('a symbol and a part number that disagree are flagged, and no pins are invented', () => {
  const wrongKind = checkReading({ parts: [gate('U1A', 'and', 500, 300, '7400')], nets: [{ label: 'A', pins: [i('U1A', 1), i('U1A', 2)] }], supplies: [] }, catalog);
  assert.ok(wrongKind.notes.some((n) => n.includes('AND gate') && n.includes('NAND gates')));
  const noGate = checkReading({ parts: [gate('U1', 'and', 500, 300, 'NE555')], nets: [{ label: 'A', pins: [i('U1'), i('U1')] }], supplies: [] }, catalog);
  assert.ok(noGate.unclear > 0);
  assert.ok(!noGate.circuit.nets.some((n) => n.pins.some((p) => p === 'U1.TRIG' || p === 'U1.THRES')));
  const swapped = checkReading({ parts: [gate('U1A', 'nand', 500, 300, '7400')], nets: [{ label: 'F', pins: [o('U1A', 1)] }], supplies: [] }, catalog);
  assert.ok(swapped.notes.some((n) => n.includes('Pin 1 is drawn as an output')));
});

test('an inverting amplifier: inputs by sign, power by what is drawn', () => {
  const amp = (partNumber: string, supplies: Reading['supplies']): Reading => ({
    parts: [
      gate('U1', 'opamp', 500, 400, partNumber),
      { ref: 'R1', kind: 'resistor', value: '1k', x: 250, y: 380 },
      { ref: 'R2', kind: 'resistor', value: '10k', x: 500, y: 200 },
    ],
    nets: [
      { label: 'VIN', pins: [{ ref: 'R1' }] },
      { pins: [{ ref: 'R1' }, { ref: 'R2' }, { ref: 'U1', label: '-' }] },
      { label: 'GND', pins: [{ ref: 'U1', label: '+' }] },
      { label: 'VOUT', pins: [{ ref: 'U1', label: 'out' }, { ref: 'R2' }] },
      ...supplies.filter((s) => s.volts !== 0).map((s) => ({ label: s.label, pins: [] })),
    ],
    supplies,
  });
  const { circuit, notes, unclear } = checkReading(amp('LM741', [{ label: 'V+', volts: 12 }, { label: 'V-', volts: -12 }]), catalog);
  assert.equal(unclear, 0);
  assert.equal(part(circuit, 'U1'), 'LM741CN');
  const net = (pin: string) => circuit.nets.find((n) => n.pins.includes(pin))?.name;
  assert.equal(net('U1.V+'), 'V+');
  assert.equal(net('U1.V-'), 'V-');
  assert.equal(net('U1.IN+'), 'GND');
  assert.ok(circuit.nets.some((n) => n.pins.includes('U1.IN-') && n.pins.includes('R2.2')) || circuit.nets.some((n) => n.pins.includes('U1.IN-') && n.pins.includes('R2.1')));
  assert.ok(notes.some((n) => n.includes('VIN is the free leg of R1')));
  assert.deepEqual(validateCircuit(circuit, catalog), []);
  assert.deepEqual(verifyPlacement(circuit, catalog, placeCircuit(circuit, catalog)), []);

  // The last step says which hole the signal goes into: on the strip of R1's free leg.
  const placement = placeCircuit(circuit, catalog);
  const step = buildSteps(circuit, catalog, placement).at(-2)!;
  const leg = placement.parts.find((p) => p.ref === 'R1')!.legs.find((l) => l.pin === '1')!.hole;
  const [vin] = step.targets;
  assert.equal(step.title, 'Connect your signals');
  assert.ok(vin.kind === 'hole' && vin.col === leg.col && halfOf(vin.row) === halfOf(leg.row) && vin.row !== leg.row);

  // Two free legs on one strip are noticed.
  const crowded = structuredClone(placement);
  crowded.parts.find((p) => p.ref === 'R1')!.legs.find((l) => l.pin === '1')!.hole = { ...placement.ics[0].pins.find((p) => p.number === 1)!.hole, row: 'g' };
  assert.ok(verifyPlacement(circuit, catalog, crowded).some((x) => x.code === 'UNEXPECTED_CONNECTION'));

  // One supply: fine for an LM358, not enough to know for a 741.
  const single = checkReading(amp('LM358', [{ label: 'VCC', volts: 9 }]), catalog).circuit;
  assert.ok(single.nets.find((n) => n.name === 'GND')?.pins.includes('U1.V-'));
  const low = checkReading(amp('LM741', [{ label: 'VCC', volts: 9 }]), catalog).circuit;
  assert.ok(electricalChecks(low, catalog).some((c) => c.code === 'CHIP_UNPOWERED'));
});

test('an op-amp with no part number: the pin numbers drawn choose the chip', () => {
  // Offset pins 1 and 5 to a trimmer: a single op-amp such as the LM741, not half of an LM358.
  const nulled = (numbered: boolean): Reading => {
    const pin = (label: string | undefined, number: number): ReadPin => ({ ref: 'U1', ...(label ? { label } : {}), ...(numbered || !label ? { number } : {}) });
    return {
      parts: [gate('U1', 'opamp', 500, 400), { ref: 'R1', kind: 'resistor', value: '10k', x: 250, y: 380 }, { ref: 'R2', kind: 'resistor', value: '100k', x: 500, y: 200 }, { ref: 'RV1', kind: 'resistor', value: '10k', x: 500, y: 600 }],
      nets: [
        { pins: [{ ref: 'R1' }, { ref: 'R2' }, pin('-', 2)] },
        { label: 'GND', pins: [pin('+', 3), { ref: 'R1' }] },
        { label: 'VOUT', pins: [pin('out', 6), { ref: 'R2' }] },
        { label: 'V+', pins: [pin('V+', 7)] },
        { label: 'V-', pins: [pin('V-', 4)] },
        { pins: [pin(undefined, 1), { ref: 'RV1' }] },
        { pins: [pin(undefined, 5), { ref: 'RV1' }] },
      ],
      supplies: [{ label: 'V+', volts: 9 }, { label: 'V-', volts: -9 }],
    };
  };
  for (const numbered of [true, false]) {
    const { circuit } = checkReading(nulled(numbered), catalog);
    assert.equal(part(circuit, 'U1'), 'LM741CN');
    const net = (pin: string) => circuit.nets.find((n) => n.pins.includes(pin));
    assert.ok(net('U1.OFFSET NULL 1')?.pins.some((p) => p.startsWith('RV1.')));
    assert.ok(net('U1.OFFSET NULL 2')?.pins.some((p) => p.startsWith('RV1.')));
    assert.equal(net('U1.IN+')?.name, 'GND');
  }
  // Without the numbers any op-amp fits, and none is assumed.
  const bare = nulled(false);
  bare.nets = bare.nets.slice(0, 5);
  assert.equal(part(checkReading(bare, catalog).circuit, 'U1'), 'op-amp');
});

test("an op-amp's output read again on a wire of its own is the one output, so its pin numbers still choose the chip", () => {
  const read = (again: Reading['nets']): Reading => ({
    parts: [gate('U1', 'opamp', 500, 400), { ref: 'R1', kind: 'resistor', value: '10k', x: 250, y: 380 }, { ref: 'R2', kind: 'resistor', value: '100k', x: 500, y: 200 }],
    nets: [
      { pins: [{ ref: 'R1' }, { ref: 'R2' }, { ref: 'U1', label: '-', number: 2 }] },
      { label: 'IN', pins: [{ ref: 'U1', label: '+', number: 3 }, { ref: 'R1' }] },
      { label: 'OUT', pins: [{ ref: 'R2' }, { ref: 'U1', label: 'out' }] },
      ...again,
      { label: 'V+', pins: [{ ref: 'U1', label: 'V+', number: 7 }] },
      { label: 'V-', pins: [{ ref: 'U1', label: 'V-', number: 4 }] },
    ],
    supplies: [],
  });
  const once = checkReading(read([]), catalog);
  const twice = checkReading(read([{ label: 'C', pins: [{ ref: 'U1', label: 'out' }] }]), catalog);
  assert.equal(part(once.circuit, 'U1'), 'LM741CN');
  assert.equal(part(twice.circuit, 'U1'), 'LM741CN');
  assert.deepEqual(wires(twice.circuit), wires(once.circuit));
  // A wire of its own at an input is that input.
  const inputs = checkReading({ parts: [gate('U1', 'nand', 500, 400), { ref: 'R1', kind: 'resistor', value: '10k', x: 250, y: 380 }], nets: [{ label: 'A', pins: [i('U1')] }, { label: 'B', pins: [i('U1'), { ref: 'R1' }] }, { pins: [o('U1'), { ref: 'R1' }] }], supplies: [] }, catalog);
  assert.deepEqual(wires(inputs.circuit).filter((w) => /U1\.1[AB]/.test(w)).length, 1);
  assert.equal(inputs.circuit.terminals?.length, 2);
});

test('four op-amps whose pin numbers only a quad has are one LM324N, with a note, however they are named', () => {
  const pin = (ref: string, label: string, number: number): ReadPin => ({ ref, label, number });
  // The pins of op-amps 1 to 4 of a quad, and its supply on 4 and 11.
  const quad = (refs: string[]): Reading => ({
    parts: [...refs.map((ref, k) => gate(ref, 'opamp', 200 + 200 * k, 400)), ...[1, 2, 3, 4].map((k) => ({ ref: `R${k}`, kind: 'resistor' as const, value: `${k}k`, x: 200 * k, y: 700 }))],
    nets: [
      { pins: [pin(refs[0], 'out', 1), pin(refs[0], '-', 2), { ref: 'R1' }] },
      { pins: [pin(refs[0], '+', 3), pin(refs[1], 'out', 7), { ref: 'R2' }] },
      { pins: [pin(refs[1], '+', 5), pin(refs[1], '-', 6), pin(refs[2], 'out', 8)] },
      { pins: [pin(refs[2], '-', 9), pin(refs[2], '+', 10), { ref: 'R3' }] },
      { pins: [pin(refs[3], '+', 12), pin(refs[3], '-', 13), pin(refs[3], 'out', 14), { ref: 'R4' }] },
      { label: '+12V', pins: [pin(refs[3], 'V+', 4), { ref: 'R1' }, { ref: 'R2' }] },
      { label: 'GND', pins: [pin(refs[3], 'V-', 11), { ref: 'R3' }, { ref: 'R4' }] },
    ],
    supplies: [{ label: '+12V', volts: 12 }, { label: 'GND', volts: 0 }],
  });
  for (const refs of [['U1A', 'U1B', 'U1C', 'U1D'], ['U1', 'U2', 'U3', 'U4']]) {
    const { circuit, notes } = checkReading(quad(refs), catalog);
    assert.deepEqual(circuit.parts.filter((p) => p.kind === 'ic').map((p) => [p.ref, p.part]), [['U1', 'LM324N']], refs.join());
    assert.ok(notes.includes('No part number is printed for U1, but its pin numbers fit the LM324N (op-amps), so it is built with that. If yours is another chip, change it.'), notes.join(' | '));
    assert.ok(circuit.nets.some((n) => n.pins.includes('U1.4OUT') && n.pins.includes('U1.4IN-') && n.pins.includes('U1.4IN+')));
    assert.ok(circuit.nets.find((n) => n.name === '+12V')?.pins.includes('U1.VCC+'));
  }
  // Pins 1 to 3 alone fit the usual pair, as before.
  const half = quad(['U1A', 'U1B', 'U1C', 'U1D']);
  half.parts = half.parts.filter((p) => p.ref === 'U1A' || p.kind === 'resistor');
  half.nets = half.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => p.ref !== 'U1B' && p.ref !== 'U1C' && p.ref !== 'U1D') }));
  assert.equal(part(checkReading(half, catalog).circuit, 'U1'), 'LM358P');
});

test('two "1/4 TL074" op-amps printed with a single op-amp\'s pin numbers are one TL074, wired by what the symbols show', () => {
  // As cw1-14 draws them: 2 (-), 3 (+) and 6 (out) on each, though pin 6 of a TL074 is 2IN-.
  const pin = (ref: string, label: string, number: number): ReadPin => ({ ref, label, number });
  const filter = (printed: string): Reading => ({
    parts: [gate('U1', 'opamp', 290, 300, printed), gate('U2', 'opamp', 610, 480, printed), ...[1, 2, 3].map((k) => ({ ref: `R${k}`, kind: 'resistor' as const, value: '10k', x: 200 * k, y: 700 }))],
    nets: [
      { pins: [pin('U1', '-', 2), { ref: 'R1' }] },
      { pins: [pin('U1', 'out', 6), { ref: 'R1' }, { ref: 'R2' }] },
      { label: 'GND', pins: [pin('U1', '+', 3), pin('U2', '+', 3), { ref: 'R3' }] },
      { pins: [pin('U2', '-', 2), { ref: 'R2' }, { ref: 'R3' }] },
      { label: 'OUT', pins: [pin('U2', 'out', 6)] },
    ],
    supplies: [{ label: 'GND', volts: 0 }],
  });
  const { circuit, notes } = checkReading(filter('1/4 TL074'), catalog);
  assert.deepEqual(circuit.parts.filter((p) => p.kind === 'ic').map((p) => [p.ref, p.part]), [['U1', 'TL074CN']]);
  const net = (pin: string) => circuit.nets.find((n) => n.pins.includes(pin))?.pins.sort();
  assert.deepEqual(net('U1.1OUT'), ['R1.2', 'R2.1', 'U1.1OUT']);
  assert.deepEqual(net('U1.1IN-'), ['R1.1', 'U1.1IN-']);
  assert.deepEqual(net('U1.2IN-'), ['R2.2', 'R3.2', 'U1.2IN-']);
  assert.ok(net('U1.1IN+')?.includes('U1.2IN+'));
  assert.ok(circuit.terminals?.some((t) => t.name === 'OUT' && t.pin === 'U1.2OUT'));
  assert.deepEqual(circuit.layout?.units?.U1.map((u) => u.unit), [1, 2]);
  assert.ok(notes.includes("The pin numbers on U1 and U2 don't fit the TL074CN, so their pins are taken by what the symbol shows (+, - and out). Check them."), notes.join(' | '));
  assert.ok(notes.includes('U1 and U2 are parts of one chip, U1 (TL074CN).'), notes.join(' | '));
  assert.ok(!notes.some((n) => n.includes("can't be built")));
  // Printed as whole chips, U1 and U2 stay two, each wired by its symbol.
  const whole = checkReading(filter('TL074'), catalog).circuit;
  assert.deepEqual(whole.parts.filter((p) => p.kind === 'ic').map((p) => p.ref), ['U1', 'U2']);
  assert.ok(whole.nets.some((n) => n.pins.includes('U2.1OUT') && n.name === 'OUT') || whole.terminals?.some((t) => t.pin === 'U2.1OUT'));
});

test('pin numbers on one op-amp of the chip that disagree with its signs stay, and are flagged', () => {
  // The second op-amp of a TL082 read with "-" on 7 and "out" on 6: the numbers are its own.
  const { circuit, notes } = checkReading(
    {
      parts: [gate('U1B', 'opamp', 300, 600, 'TL082'), { ref: 'C1', kind: 'capacitor', value: '1n', x: 500, y: 600 }, { ref: 'R1', kind: 'resistor', value: '1k', x: 500, y: 700 }],
      nets: [
        { label: 'B', pins: [{ ref: 'U1B', number: 7, label: '-' }, { ref: 'C1' }] },
        { label: 'D', pins: [{ ref: 'U1B', number: 6, label: 'out' }, { ref: 'C1' }, { ref: 'R1' }] },
        { label: 'GND', pins: [{ ref: 'U1B', number: 5, label: '+' }, { ref: 'R1' }] },
      ],
      supplies: [{ label: 'GND', volts: 0 }],
    },
    catalog,
  );
  assert.ok(circuit.nets.find((n) => n.name === 'B')?.pins.includes('U1.2OUT'));
  assert.ok(notes.some((n) => n.includes('Pin 6 is drawn as an output')));
  assert.ok(!notes.some((n) => n.includes("don't fit")));
});

test('op-amps whose supply pins no read gave share a V+ and a V- wire, with no voltage made up', () => {
  // Two 741s with their supply pins on named flags the reads left out (cw1-11).
  const pair = (more: Reading['nets'], supplies: Reading['supplies']): Reading => ({
    parts: [gate('U1', 'opamp', 260, 500, 'uA741'), gate('U2', 'opamp', 720, 500, 'uA741'), { ref: 'R1', kind: 'resistor', value: '1k', x: 540, y: 500 }],
    nets: [
      { label: 'GND', pins: [{ ref: 'U1', number: 2, label: '-' }, { ref: 'U2', number: 3, label: '+' }] },
      { pins: [{ ref: 'U1', number: 6, label: 'out' }, { ref: 'R1' }, { ref: 'U1', number: 3, label: '+' }] },
      { pins: [{ ref: 'R1' }, { ref: 'U2', number: 2, label: '-' }, { ref: 'U2', number: 6, label: 'out' }] },
      ...more,
    ],
    supplies,
  });
  const { circuit, notes, unclear } = checkReading(pair([], [{ label: 'GND', volts: 0 }]), catalog);
  assert.equal(unclear, 0);
  const net = (name: string) => circuit.nets.find((n) => n.name === name)?.pins.sort();
  assert.deepEqual(net('V+'), ['U1.VCC+', 'U2.VCC+']);
  assert.deepEqual(net('V-'), ['U1.VCC-', 'U2.VCC-']);
  assert.deepEqual(circuit.supplies, [{ net: 'GND', volts: 0 }]);
  assert.ok(notes.includes('No supply was read for U1 and U2, so their supply pins are put on V+ and V-. Connect V+ and V- to the supply your schematic shows.'), notes.join(' | '));
  assert.ok(electricalChecks(circuit, catalog).some((c) => c.code === 'CHIP_UNPOWERED'));
  // Rails the drawing names without a voltage are used.
  const named = checkReading(pair([{ label: 'VCC', pins: [{ ref: 'R1' }] }, { label: 'VEE', pins: [] }], [{ label: 'GND', volts: 0 }]), catalog).circuit;
  assert.ok(named.nets.find((n) => n.name === 'VCC')?.pins.includes('U2.VCC+'));
  assert.deepEqual(named.nets.find((n) => n.name === 'VEE')?.pins.sort(), ['U1.VCC-', 'U2.VCC-']);
  // A drawn supply is used as before, and then nothing is said about rails.
  const fed = checkReading(pair([], [{ label: 'V+', volts: 12 }, { label: 'V-', volts: -12 }]), catalog);
  assert.ok(!fed.notes.some((n) => n.startsWith('No supply was read')));
  assert.deepEqual(fed.circuit.nets.find((n) => n.name === 'V+')?.pins.sort(), ['U1.VCC+', 'U2.VCC+']);
  assert.deepEqual(fed.circuit.supplies.find((s) => s.net === 'V+')?.volts, 12);
});

test('a power piece drawn on its own belongs to the chip', () => {
  const { circuit, unclear } = checkReading(
    {
      parts: [gate('U1A', 'nand', 300, 300, '74LS00'), { ref: 'U1E', kind: 'ic', partNumber: '74LS00', x: 800, y: 300 }],
      nets: [
        { label: 'A', pins: [i('U1A', 1), i('U1A', 2)] },
        { label: 'VCC', pins: [{ ref: 'U1E', number: 14, label: 'VCC' }] },
        { label: 'GND', pins: [{ ref: 'U1E', number: 7, label: 'GND' }] },
      ],
      supplies: [{ label: 'VCC', volts: 5 }],
    },
    catalog,
  );
  assert.equal(unclear, 0);
  assert.equal(circuit.parts.length, 1);
  assert.deepEqual(wires(circuit), ['U1.1A U1.1B', 'U1.GND', 'U1.VCC']);
});

test("a box of a chip's power pins named as the chip itself is its power piece, not a second chip", () => {
  // A TL082 drawn as IC1a and IC1b, with its supply in a box of its own named IC1 (U+ and U-, as
  // German drawings write them), and a CD4030 whose power box is IC2P with no part number.
  const opamp = (ref: string, y: number): ReadPart => ({ ref, kind: 'gate', gate: 'opamp', partNumber: 'TL082', x: 300, y });
  const sign = (ref: string, label: string): ReadPin => ({ ref, label });
  const { circuit, unclear } = checkReading(
    {
      parts: [
        opamp('IC1a', 300),
        opamp('IC1b', 600),
        { ref: 'IC1', kind: 'ic', partNumber: 'TL082', x: 800, y: 500 },
        gate('IC2A', 'xor', 500, 900, '4030N'),
        { ref: 'IC2P', kind: 'ic', x: 100, y: 900 },
      ],
      nets: [
        { label: 'IN', pins: [sign('IC1a', '+'), i('IC2A')] },
        { pins: [sign('IC1a', '-'), sign('IC1a', 'out'), sign('IC1b', '+')] },
        { pins: [sign('IC1b', '-'), sign('IC1b', 'out'), i('IC2A')] },
        { label: 'OUT', pins: [o('IC2A')] },
        { label: 'VCC', pins: [sign('IC1', 'U+'), sign('IC2P', 'VDD')] },
        { label: 'GND', pins: [sign('IC1', 'U-'), sign('IC2P', 'VSS')] },
      ],
      supplies: [{ label: 'VCC', volts: 9 }],
    },
    catalog,
  );
  assert.equal(unclear, 0);
  assert.deepEqual(circuit.parts.map((p) => `${p.ref} ${p.part}`).sort(), ['IC1 TL082CP', 'IC2 CD4030BE']);
  const net = (pin: string) => circuit.nets.find((n) => n.pins.includes(pin))?.name;
  assert.deepEqual([net('IC1.VCC+'), net('IC1.VCC-'), net('IC2.VDD'), net('IC2.VSS')], ['VCC', 'GND', 'VCC', 'GND']);
});

test('a box of power pins named otherwise goes to the only chip drawn in pieces with its part number', () => {
  const opamp = (ref: string, y: number): ReadPart => ({ ref, kind: 'gate', gate: 'opamp', partNumber: 'TL082', x: 300, y });
  const reading = (box: string): Reading => ({
    parts: [opamp('U1A', 300), opamp('U1B', 600), { ref: box, kind: 'ic', partNumber: 'TL082', x: 800, y: 500 }],
    nets: [
      { label: 'IN', pins: [{ ref: 'U1A', label: '+', number: 3 }] },
      { pins: [{ ref: 'U1A', label: '-', number: 2 }, { ref: 'U1A', label: 'out', number: 1 }, { ref: 'U1B', label: '+', number: 5 }] },
      { label: 'OUT', pins: [{ ref: 'U1B', label: '-', number: 6 }, { ref: 'U1B', label: 'out', number: 7 }] },
      { label: 'V+', pins: [{ ref: box, label: 'V+', number: 8 }] },
      { label: 'V-', pins: [{ ref: box, label: 'V-', number: 4 }] },
    ],
    supplies: [{ label: 'V+', volts: 9 }, { label: 'V-', volts: -9 }],
  });
  assert.deepEqual(checkReading(reading('IC1'), catalog).circuit.parts.map((p) => p.ref), ['U1']);
  // Not a chip's name: a header of power pins, say, stays what it was read as.
  assert.equal(checkReading(reading('J1'), catalog).circuit.parts.length, 2);
});

test('a box named as a chip drawn in pieces stays a part of its own when it has more than power pins', () => {
  const { circuit } = checkReading(
    {
      parts: [gate('U1A', 'nand', 300, 300, '74LS00'), { ref: 'U1', kind: 'ic', partNumber: 'NE555', x: 800, y: 300 }],
      nets: [
        { label: 'A', pins: [i('U1A', 1), i('U1A', 2)] },
        { label: 'VCC', pins: [{ ref: 'U1', label: 'VCC' }] },
        { label: 'T', pins: [{ ref: 'U1', label: 'TRIG' }, o('U1A', 3)] },
      ],
      supplies: [{ label: 'VCC', volts: 5 }],
    },
    catalog,
  );
  assert.equal(circuit.parts.length, 2);
});

test('two halves of a 7474 drawn as boxes are one chip', () => {
  const { circuit, unclear } = checkReading(
    {
      parts: [
        { ref: 'U1A', kind: 'ic', partNumber: '7474', x: 300, y: 300 },
        { ref: 'U1B', kind: 'ic', partNumber: '7474', x: 700, y: 300 },
      ],
      nets: [
        { pins: [{ ref: 'U1A', label: 'Q' }, { ref: 'U1B', label: 'D' }] },
        { label: 'CLK', pins: [{ ref: 'U1A', label: 'CLK' }, { ref: 'U1B', label: 'CLK', number: 11 }] },
      ],
      supplies: [],
    },
    catalog,
  );
  assert.equal(unclear, 0);
  assert.deepEqual(circuit.parts.map((p) => p.part), ['SN74LS74AN']);
  assert.ok(wires(circuit).includes('U1.1Q U1.2D'));
  assert.ok(wires(circuit).includes('U1.1CLK U1.2CLK'));
});

test('two reads that take the gates in a different order still agree', () => {
  const parts = [gate('G1', 'nand', 300, 300), gate('G2', 'nand', 300, 305)];
  const nets = [
    { label: 'A', pins: [i('G1'), i('G1')] },
    { label: 'B', pins: [i('G2'), i('G2')] },
  ];
  parts[1].x = 600;
  const a = checkReading({ parts, nets, supplies: [] }, catalog);
  const b = checkReading({ parts: [{ ...parts[0], y: 310 }, { ...parts[1], y: 300 }], nets, supplies: [] }, catalog);
  assert.notDeepEqual(a.circuit.layout?.units, b.circuit.layout?.units);
  const both = compareReadings(a, b, catalog);
  assert.deepEqual(both.circuit.doubts ?? [], []);
  assert.deepEqual(wires(both.circuit), wires(a.circuit));
  assert.deepEqual(both.circuit.terminals, a.circuit.terminals);
});

test('removing the chip takes its gates and names with it', () => {
  const { circuit } = checkReading(halfAdder(), catalog);
  const after = removePart(circuit, 'U1');
  assert.deepEqual(Object.keys(after.layout?.units ?? {}), ['U2']);
  assert.deepEqual(after.terminals, [{ name: 'C', pin: 'U2.1Y' }]);
});

test('every piece of a chip keeps its own place in the photo', () => {
  const { circuit } = checkReading({ parts: [gate('U1A', 'nand', 300, 300, '74LS00'), gate('U1B', 'nand', 600, 350)], nets: [{ pins: [o('U1A'), i('U1B')] }], supplies: [] }, catalog);
  assert.deepEqual(circuit.layout?.units?.U1.map((u) => u.unit), [1, 2]);
  assert.deepEqual(circuit.layout?.seen?.U1, [{ x: 300, y: 300 }, { x: 600, y: 350 }]);
});
