import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { splitNet } from '../src/edit.ts';
import { shortFor } from '../src/naming.ts';
import { checkReading, DOUBT_CROSSING, normalizeValue, ReadingError } from '../src/reading.ts';
import { READING_PROMPT, READING_SCHEMA } from '../src/reading-prompt.ts';
import type { Reading } from '../src/reading.ts';
import { validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const demo = (): Reading => JSON.parse(readFileSync(new URL('../../fixtures/readings/ne555-blinker.json', import.meta.url), 'utf8'));

// Nets compared as sets of pin sets, so net names and order don't matter.
const connectivity = (c: Circuit) =>
  c.nets
    .map((n) => [...n.pins].sort().join(' '))
    .sort();

// A small reading around one 555 and one resistor, for the edge cases.
const tiny = (pins: Reading['nets'], extra: Reading['parts'] = []): Reading => ({
  parts: [{ ref: 'U1', kind: 'ic', partNumber: 'NE555P', x: 500, y: 500 }, { ref: 'R1', kind: 'resistor', value: '1k', x: 200, y: 500 }, ...extra],
  nets: pins,
  supplies: [],
});

test('a chip printed without a part number is named by its pins when their names and numbers fit one chip', () => {
  const driver = (pins: [string, number][]): Reading => ({
    parts: [{ ref: 'U1', kind: 'ic', x: 500, y: 500 }, { ref: 'R1', kind: 'resistor', value: '10', x: 200, y: 500 }],
    nets: pins.map(([label, number], i) => ({ label: `N${i}`, pins: [{ ref: 'U1', label, number }, ...(i === 0 ? [{ ref: 'R1' }] : [])] })),
    supplies: [],
  });
  const named = checkReading(driver([['HO', 7], ['HIN', 10], ['LIN', 12], ['SD', 11], ['VCC', 3], ['COM', 2]]), catalog);
  assert.equal(named.circuit.parts.find((p) => p.ref === 'U1')?.part, 'IR2110PBF');
  assert.ok(named.notes.some((n) => n.includes('named and numbered as on the IR2110PBF')));
  // Too few to tell, or a name on a number the chip has under another name: no chip is guessed.
  assert.equal(checkReading(driver([['HO', 7], ['HIN', 10], ['LIN', 12]]), catalog).circuit.parts.find((p) => p.ref === 'U1')?.part, undefined);
  assert.equal(checkReading(driver([['HO', 7], ['HIN', 10], ['LIN', 12], ['SD', 11], ['VCC', 4]]), catalog).circuit.parts.find((p) => p.ref === 'U1')?.part, undefined);
});

test('the sample reading becomes the same circuit as the checked fixture', () => {
  const { circuit, notes } = checkReading(demo(), catalog);
  const fixture = loadFixture('ne555-blinker');
  assert.deepEqual(connectivity(circuit), connectivity(fixture));
  assert.deepEqual(validateCircuit(circuit, catalog), []);
  assert.deepEqual(circuit.doubts?.map((d) => d.pins), [['U1.THRES', 'U1.TRIG']]);
  const described = (c: Circuit) => c.parts.map((p) => `${p.ref} ${p.kind} ${p.part ?? p.value}`).sort();
  assert.deepEqual(described(circuit), described(fixture));
  assert.deepEqual(circuit.supplies, [{ net: 'VCC', volts: 9 }, { net: 'GND', volts: 0 }]);
  assert.ok(notes.some((n) => n.includes('NE555') && n.includes('NE555P')));
  assert.deepEqual(circuit.layout?.parts.U1, { x: 400, y: 250 });
  assert.deepEqual(circuit.layout?.sides?.U1, { left: ['DISCH', 'THRES', 'TRIG'], top: ['VCC', 'RESET'], bottom: ['GND'], right: ['OUT', 'CONT'] });
});

test('a printed pin number is mapped through the catalog, never guessed from the label', () => {
  const { circuit } = checkReading(tiny([{ pins: [{ ref: 'U1', number: 2 }, { ref: 'R1' }] }]), catalog);
  assert.deepEqual(connectivity(circuit), ['R1.1 U1.TRIG']);
});

test('a pin number and a label that disagree keep the number and doubt the wire', () => {
  const { circuit } = checkReading(tiny([{ pins: [{ ref: 'R1' }, { ref: 'U1', number: 3, label: 'TRIG' }] }]), catalog);
  assert.deepEqual(connectivity(circuit), ['R1.1 U1.OUT']);
  assert.equal(circuit.doubts?.length, 1);
  assert.deepEqual(circuit.doubts![0].pins, ['R1.1', 'U1.OUT']);
  assert.match(circuit.doubts![0].note, /labelled TRIG.*pin 3 .* is OUT/);
});

test('a short pin name agrees with the printed number, but alone only proposes a pin, which is asked about', () => {
  const wire = (pin: object) => checkReading(tiny([{ pins: [{ ref: 'R1' }, { ref: 'U1', ...pin }] }]), catalog).circuit;
  for (const [number, label, name] of [[4, 'RST', 'RESET'], [4, 'R', 'RESET'], [5, 'CV', 'CONT'], [3, 'Q', 'OUT'], [2, 'TR', 'TRIG']] as const) {
    assert.deepEqual(connectivity(wire({ number, label })), [`R1.1 U1.${name}`]);
    assert.equal(wire({ number, label }).doubts, undefined, label);
  }
  assert.equal(wire({ number: 4, label: 'CV' }).doubts?.length, 1, 'the short name of another pin is still a doubt');
  for (const [label, name] of [['RST', 'RESET'], ['THRS', 'THRES'], ['DSCH', 'DISCH'], ['Q', 'OUT']] as const) {
    const c = wire({ label });
    assert.deepEqual(connectivity(c), [`R1.1 U1.${name}`], label);
    assert.equal(c.doubts?.length, 1, label);
    assert.match(c.doubts![0].note, new RegExp(`labelled ${label} .* taken for ${name}, pin \\d of the NE555P`));
  }
  assert.deepEqual([shortFor('THRS', 'THRES'), shortFor('RST', 'RESET'), shortFor('TRS', 'TRIG'), shortFor('S', 'SET'), shortFor('ST', 'RESET')], [true, true, false, false, false]);
});

test('a printed number with a name that is no pin of the chip, or a name written short with a point, is not asked about', () => {
  const wire = (pin: object) => checkReading(tiny([{ pins: [{ ref: 'R1' }, { ref: 'U1', ...pin }] }]), catalog).circuit;
  // cw1-04 prints TH., TR. and CO. by the pins of its 555.
  for (const [number, label, name] of [[6, 'TH.', 'THRES'], [2, 'TR.', 'TRIG'], [5, 'CO.', 'CONT'], [5, 'CO', 'CONT'], [7, 'X9', 'DISCH']] as const) {
    const c = wire({ number, label });
    assert.deepEqual(connectivity(c), [`R1.1 U1.${name}`], label);
    assert.equal(c.doubts, undefined, label);
  }
  // A name of another pin of the chip still is a doubt, with or without its point.
  assert.equal(wire({ number: 6, label: 'TR.' }).doubts?.length, 1);
  // Alone, a name written short with a point is taken as without one: asked about, as THRS is.
  assert.deepEqual(connectivity(wire({ label: 'THRS.' })), ['R1.1 U1.THRES']);

  // cw1-13 names the pins of its ULN2003 I1, O1, GND and V+, where the catalog has 1B, 1C, E and
  // COM: the numbers stand, and nothing is asked.
  const uln = checkReading(
    {
      parts: [{ ref: 'IC1', kind: 'ic', partNumber: 'ULN2003', x: 500, y: 500 }, { ref: 'R1', kind: 'resistor', value: '2k', x: 200, y: 500 }, { ref: 'R2', kind: 'resistor', value: '1k', x: 800, y: 500 }],
      nets: [
        { pins: [{ ref: 'R1' }, { ref: 'IC1', number: 1, label: 'I1' }] },
        { pins: [{ ref: 'R2' }, { ref: 'IC1', number: 16, label: 'O1' }] },
        { label: '+12V', pins: [{ ref: 'R2' }, { ref: 'IC1', number: 9, label: 'V+' }] },
        { label: 'GND', pins: [{ ref: 'R1' }, { ref: 'IC1', number: 8, label: 'GND' }] },
      ],
      supplies: [{ label: '+12V', volts: 12 }, { label: 'GND', volts: 0 }],
    },
    catalog,
  );
  assert.equal(uln.circuit.doubts, undefined);
  assert.deepEqual(connectivity(uln.circuit), ['IC1.1B R1.1', 'IC1.1C R2.1', 'IC1.COM R2.2', 'IC1.E R1.2']);
  // ST's names for its pins (IN1, OUT1, GND, COMMON) name them without a number too.
  const st = checkReading(
    {
      parts: [{ ref: 'IC1', kind: 'ic', partNumber: 'ULN2003', x: 500, y: 500 }, { ref: 'R1', kind: 'resistor', value: '2k', x: 200, y: 500 }],
      nets: [
        { pins: [{ ref: 'R1' }, { ref: 'IC1', label: 'IN 1' }] },
        { pins: [{ ref: 'R1' }, { ref: 'IC1', label: 'OUT7' }] },
      ],
      supplies: [],
    },
    catalog,
  );
  assert.deepEqual(connectivity(st.circuit), ['IC1.1B R1.1', 'IC1.7C R1.2']);
});

test("a regulator's leg written another way is clear: Vadj is ADJUST", () => {
  const reading: Reading = {
    parts: [{ ref: 'U1', kind: 'ic', partNumber: 'LM317', x: 500, y: 500 }, { ref: 'R1', kind: 'resistor', value: '240', x: 200, y: 500 }],
    nets: [{ pins: [{ ref: 'U1', label: 'Vadj' }, { ref: 'R1' }] }],
    supplies: [],
  };
  const { circuit } = checkReading(reading, catalog);
  assert.deepEqual(connectivity(circuit), ['R1.1 U1.ADJUST']);
  assert.equal(circuit.doubts, undefined);
});

test("a regulator's legs labelled by what they do are its pins: U+ comes in, +1,25V goes out, 0V is ADJUST", () => {
  const box = (labels: [string, string, string], sides?: Reading['parts'][number]['sides']): Reading => ({
    parts: [
      { ref: 'U1', kind: 'ic', partNumber: 'LM317', x: 500, y: 300, ...(sides ? { sides } : {}) },
      { ref: 'C1', kind: 'capacitor', value: '100n', x: 200, y: 400 },
      { ref: 'R1', kind: 'resistor', value: '240', x: 700, y: 400 },
      { ref: 'R2', kind: 'resistor', value: '1k', x: 700, y: 600 },
    ],
    nets: [
      { pins: [{ ref: 'U1', label: labels[0] }, { ref: 'C1' }] },
      { pins: [{ ref: 'U1', label: labels[1] }, { ref: 'R1' }] },
      { pins: [{ ref: 'U1', label: labels[2] }, { ref: 'R1' }, { ref: 'R2' }] },
    ],
    supplies: [],
  });
  const plain = checkReading(box(['U+', '+1,25V', '0V']), catalog);
  assert.deepEqual(connectivity(plain.circuit), ['C1.1 U1.INPUT', 'R1.1 U1.OUTPUT', 'R1.2 R2.1 U1.ADJUST']);
  assert.equal(plain.circuit.doubts, undefined);
  assert.ok(plain.notes.includes('Legs of U1 are labelled U+, +1,25V and 0V on the schematic, so they were taken for its INPUT, OUTPUT and ADJUST. Check them.'), plain.notes.join(' | '));
  // 0V read as OV, beside a name that is one: the same.
  assert.deepEqual(connectivity(checkReading(box(['U+', 'OUT', 'OV']), catalog).circuit), ['C1.1 U1.INPUT', 'R1.1 U1.OUTPUT', 'R1.2 R2.1 U1.ADJUST']);
  // A leg with no label, where one pin is left: taken for that pin, and asked about, as is every leg named by what it does.
  const left = checkReading(box(['U+', '', 'OV']), catalog);
  assert.deepEqual(connectivity(left.circuit), ['C1.1 U1.INPUT', 'R1.1 U1.OUTPUT', 'R1.2 R2.1 U1.ADJUST']);
  assert.deepEqual(left.circuit.doubts?.map((d) => d.note), [
    'This pin is labelled U+ on the schematic; it was taken for INPUT, pin 3 of the LM317KCS.',
    'This wire to U1 has no pin number or label; it was taken for OUTPUT, pin 2 of the LM317KCS.',
    'This pin is labelled OV on the schematic; it was taken for ADJUST, pin 1 of the LM317KCS.',
  ]);
  // The input drawn on the right of the box: nothing is taken from its label, and what can't be told is left out.
  const right = checkReading(box(['U+', 'X', '0V'], { right: ['U+'], left: ['X'] }), catalog);
  assert.deepEqual(connectivity(right.circuit), ['R1.2 R2.1 U1.ADJUST']);
  assert.ok(right.notes.some((n) => n.includes('Couldn\'t tell which pin of U1 "U+" is')));
});

test("a diode's printed type is its value, and tells a diode from a zener", () => {
  const diodes = (kind: 'diode' | 'zener', field: 'value' | 'partNumber', type: string): Reading => ({
    parts: [{ ref: 'D1', kind, [field]: type, x: 500, y: 500 }, { ref: 'R1', kind: 'resistor', value: '1k', x: 200, y: 500 }],
    nets: [{ pins: [{ ref: 'D1', label: 'A' }, { ref: 'R1' }] }, { pins: [{ ref: 'D1', label: 'K' }, { ref: 'R1' }] }],
    supplies: [],
  });
  const read = checkReading(diodes('zener', 'partNumber', '1N4148'), catalog);
  assert.deepEqual(read.circuit.parts[0], { ref: 'D1', kind: 'diode', value: '1N4148' });
  assert.ok(read.notes.includes('D1 is marked 1N4148, which is a plain diode, so it is shown as one.'));
  assert.equal(checkReading(diodes('diode', 'value', 'BZX55C5V1'), catalog).circuit.parts[0].kind, 'zener');
  // A type that says neither keeps the kind drawn.
  assert.deepEqual(checkReading(diodes('zener', 'value', '5V1'), catalog).circuit.parts[0], { ref: 'D1', kind: 'zener', value: '5V1' });
});

test('a voltage printed as a range is no supply, and its wire keeps its name', () => {
  const range = (label: string): Reading => ({
    parts: [{ ref: 'R1', kind: 'resistor', value: '1k', x: 0, y: 0 }, { ref: 'R2', kind: 'resistor', value: '1k', x: 100, y: 0 }],
    nets: [{ label, pins: [{ ref: 'R1' }, { ref: 'R2' }] }, { label: 'GND', pins: [{ ref: 'R1' }, { ref: 'R2' }] }],
    supplies: [{ label, volts: 12 }, { label: 'GND', volts: 0 }],
  });
  for (const label of ['+6V...+12V', '5-12V', '+9 to 12V', '5V to 15V', '9V..12V']) {
    const { circuit, notes } = checkReading(range(label), catalog);
    assert.deepEqual(circuit.supplies, [{ net: 'GND', volts: 0 }], label);
    assert.deepEqual(circuit.terminals, [{ name: label, pin: 'R1.1' }]);
    assert.ok(notes.includes(`${label} is a range, not one voltage, so it isn't taken for a supply.`), notes.join(' | '));
  }
  for (const label of ['+12V', 'POWER +12V', 'VCC', '12V_2']) assert.equal(checkReading(range(label), catalog).circuit.supplies.length, 2, label);
});

test('a rail named above ground but read as 0 V is no supply, and is not joined to ground', () => {
  const reading: Reading = {
    parts: [{ ref: 'R1', kind: 'resistor', value: '1k', x: 0, y: 0 }, { ref: 'R2', kind: 'resistor', value: '1k', x: 100, y: 0 }, { ref: 'R3', kind: 'resistor', value: '1k', x: 200, y: 0 }],
    nets: [{ label: '+VDD', pins: [{ ref: 'R1' }, { ref: 'R3' }] }, { label: 'MID', pins: [{ ref: 'R1' }, { ref: 'R2' }] }, { label: 'GND', pins: [{ ref: 'R2' }, { ref: 'R3' }] }],
    supplies: [{ label: '+VDD', volts: 0 }, { label: 'GND', volts: 0 }],
  };
  const { circuit, notes } = checkReading(reading, catalog);
  assert.deepEqual(circuit.supplies, [{ net: 'GND', volts: 0 }]);
  assert.deepEqual(connectivity(circuit), ['R1.1 R3.1', 'R1.2 R2.1', 'R2.2 R3.2']);
  assert.ok(notes.some((n) => n.includes('+VDD has no voltage')));
  // A ground by another name stays ground.
  const vss = checkReading({ ...reading, nets: reading.nets.map((n) => (n.label === '+VDD' ? { ...n, label: 'VSS' } : n)), supplies: [{ label: 'VSS', volts: 0 }, { label: 'GND', volts: 0 }] }, catalog);
  assert.equal(vss.circuit.supplies.length, 1);
  assert.deepEqual(connectivity(vss.circuit), ['R1.1 R2.2 R3.1 R3.2', 'R1.2 R2.1']);
});

test('a label alone is used only when it names exactly one pin', () => {
  const ok = checkReading(tiny([{ pins: [{ ref: 'U1', label: 'thr' }, { ref: 'R1' }] }]), catalog);
  assert.deepEqual(connectivity(ok.circuit), ['R1.1 U1.THRES']);
  const unknown = checkReading(tiny([{ pins: [{ ref: 'U1', label: 'X9' }, { ref: 'R1' }] }]), catalog);
  assert.deepEqual(unknown.circuit.nets, []);
  assert.ok(unknown.notes.some((n) => n.includes('"X9"')));
});

test('pin numbers the chip does not have are left out with a note', () => {
  const { circuit, notes } = checkReading(tiny([{ pins: [{ ref: 'U1', number: 9 }, { ref: 'R1' }] }]), catalog);
  assert.deepEqual(circuit.nets, []);
  assert.ok(notes.some((n) => n.includes('no pin 9')));
});

test('a chip that is not in the parts list stays unbuildable', () => {
  const reading: Reading = {
    parts: [{ ref: 'U1', kind: 'ic', partNumber: 'CD4089', x: 500, y: 500 }, { ref: 'R1', kind: 'resistor', value: '10k', x: 200, y: 500 }],
    nets: [{ pins: [{ ref: 'U1', number: 2, label: 'IN-' }, { ref: 'R1' }] }],
    supplies: [],
  };
  const { circuit, notes } = checkReading(reading, catalog);
  assert.equal(circuit.parts[0].part, 'CD4089');
  assert.ok(validateCircuit(circuit, catalog).some((i) => i.code === 'UNVERIFIED_PART'));
  assert.ok(notes.some((n) => n.includes('CD4089') && n.includes('not in our parts list')));
});

test('a part number is widened only to a single catalog part', () => {
  const near = checkReading(tiny([], [{ ref: 'U2', kind: 'ic', partNumber: 'ne 555', x: 800, y: 500 }]), catalog);
  assert.equal(near.circuit.parts.find((p) => p.ref === 'U2')?.part, 'NE555P');
  const far = checkReading(tiny([], [{ ref: 'U2', kind: 'ic', partNumber: '55', x: 800, y: 500 }]), catalog);
  assert.equal(far.circuit.parts.find((p) => p.ref === 'U2')?.part, '55');
});

test('one marked leg of a polarized part decides the other', () => {
  const reading: Reading = {
    parts: [{ ref: 'C1', kind: 'capacitor-polarized', value: '10u', x: 0, y: 0 }, { ref: 'R1', kind: 'resistor', value: '1k', x: 100, y: 0 }],
    nets: [{ label: 'A', pins: [{ ref: 'C1' }, { ref: 'R1' }] }, { label: 'GND', pins: [{ ref: 'C1', label: '-' }, { ref: 'R1' }] }],
    supplies: [],
  };
  const { circuit, notes } = checkReading(reading, catalog);
  assert.deepEqual(connectivity(circuit), ['C1.+ R1.1', 'C1.- R1.2']);
  assert.ok(!notes.some((n) => n.includes('wasn\'t marked')));
});

test('a polarized part with no marks gets a note to check its direction', () => {
  const reading: Reading = {
    parts: [{ ref: 'D1', kind: 'led', x: 0, y: 0 }, { ref: 'R1', kind: 'resistor', value: '1k', x: 100, y: 0 }],
    nets: [{ pins: [{ ref: 'D1' }, { ref: 'R1' }] }, { pins: [{ ref: 'D1' }, { ref: 'R1' }] }],
    supplies: [],
  };
  const { notes } = checkReading(reading, catalog);
  assert.ok(notes.some((n) => n.includes('anode leg of D1')));
});

test('a pin on two wires joins them, and the join is doubted', () => {
  const reading: Reading = {
    parts: [
      { ref: 'R1', kind: 'resistor', value: '1k', x: 0, y: 0 },
      { ref: 'R2', kind: 'resistor', value: '1k', x: 100, y: 0 },
      { ref: 'R3', kind: 'resistor', value: '1k', x: 200, y: 0 },
    ],
    nets: [
      { pins: [{ ref: 'R1', label: '2' }, { ref: 'R2', label: '1' }] },
      { pins: [{ ref: 'R2', label: '1' }, { ref: 'R3', label: '1' }] },
    ],
    supplies: [],
  };
  const { circuit } = checkReading(reading, catalog);
  assert.deepEqual(connectivity(circuit), ['R1.2 R2.1 R3.1']);
  assert.deepEqual(circuit.doubts?.map((d) => d.pins), [['R2.1', 'R3.1']]);
});

test('a chip pin number written twice: the one on the supply is the power pin drawn nowhere', () => {
  // A 555 drawn with "4" at the top to the supply and "4" at the bottom to a signal, and no 8.
  const twice = (supplyEnd: Reading['nets'][number]['pins'][number]): Reading => ({
    parts: [
      { ref: 'BT1', kind: 'battery', value: '9V', x: 100, y: 500 },
      { ref: 'U1', kind: 'ic', partNumber: 'NE555P', x: 500, y: 500 },
      { ref: 'R1', kind: 'resistor', value: '1k', x: 300, y: 300 },
      { ref: 'R2', kind: 'resistor', value: '10k', x: 300, y: 700 },
    ],
    nets: [
      { label: 'VCC', pins: [{ ref: 'BT1', label: '+' }, { ref: 'R1' }, supplyEnd] },
      { label: 'GND', pins: [{ ref: 'BT1', label: '-' }, { ref: 'U1', number: 1 }] },
      { pins: [{ ref: 'R1' }, { ref: 'U1', number: 4 }, { ref: 'R2' }] },
      { pins: [{ ref: 'U1', number: 3 }, { ref: 'R2' }] },
    ],
    supplies: [],
  });
  const { circuit } = checkReading(twice({ ref: 'U1', number: 4 }), catalog);
  const net = (pin: string) => circuit.nets.find((n) => n.pins.includes(pin));
  assert.equal(net('U1.VCC')?.name, 'VCC');
  assert.ok(!net('U1.RESET')?.pins.includes('BT1.+'));
  assert.ok(net('U1.RESET')?.pins.includes('R2.1') || net('U1.RESET')?.pins.includes('R2.2'));
  const doubt = circuit.doubts?.find((d) => d.pins.includes('U1.VCC'));
  assert.match(doubt?.note ?? '', /Pin 4 of U1 is written twice .* taken for pin 8 \(VCC\)/);
  // With pin 8 drawn as well, a 4 on two wires is the same pin, and the wires are joined and asked about.
  const both = twice({ ref: 'U1', number: 4 });
  both.nets[0].pins.push({ ref: 'U1', number: 8 });
  const joined = checkReading(both, catalog).circuit;
  assert.ok(joined.nets.find((n) => n.pins.includes('U1.RESET'))?.pins.includes('BT1.+'));
  assert.ok(joined.doubts?.some((d) => d.note.includes('wire')));
});

test('values are tidied the way the value reader understands them', () => {
  assert.equal(normalizeValue('10uF'), '10u');
  assert.equal(normalizeValue('4.7 kΩ'), '4.7k');
  assert.equal(normalizeValue('100µF'), '100u');
  assert.equal(normalizeValue('.01µF'), '0.01u');
  assert.equal(normalizeValue('4k7'), '4k7');
  assert.equal(normalizeValue('4,7 kΩ'), '4.7k');
  assert.equal(normalizeValue('1,000'), '1,000');
  const old = checkReading(tiny([{ pins: [{ ref: 'C1' }, { ref: 'R1' }] }], [{ ref: 'C1', kind: 'capacitor-polarized', value: '22M', x: 0, y: 0 }]), catalog);
  assert.equal(old.circuit.parts.find((p) => p.ref === 'C1')?.value, '22u');
  assert.equal(normalizeValue('big'), 'big');
  // Capital U and P are written small; M stays mega, and a capital N and a diode's type stay as printed.
  assert.deepEqual(['22U', '22UF', '20P', '2U2', '.1U', '1M', '4K7', '100NF', '1N4148'].map(normalizeValue), ['22u', '22u', '20p', '2u2', '0.1u', '1M', '4K7', '100NF', '1N4148']);
  // cw1-13's "22U" is a value that can be built, not one to type again.
  const big = checkReading(tiny([{ pins: [{ ref: 'C1', label: '+' }, { ref: 'R1' }] }, { pins: [{ ref: 'C1', label: '-' }, { ref: 'R1' }] }], [{ ref: 'C1', kind: 'capacitor-polarized', value: '22U', x: 0, y: 0 }]), catalog).circuit;
  assert.equal(big.parts.find((p) => p.ref === 'C1')?.value, '22u');
  assert.ok(!validateCircuit(big, catalog).some((i) => i.code === 'BAD_VALUE'));
});

test('values copied from a drawing as a model may write them are read, with a rating left out', () => {
  assert.deepEqual(['4.7K Ω', '10 kΩ', '1k5Ω', '2.2 µF', '0,1µF', '10Ω', '10E', '4E7', '1meg'].map(normalizeValue), ['4.7K', '10k', '1k5', '2.2u', '0.1u', '10', '10E', '4E7', '1meg']);
  const read = checkReading(
    tiny(
      [{ pins: [{ ref: 'C1' }, { ref: 'R2' }, { ref: 'C2' }, { ref: 'R1' }] }],
      [
        { ref: 'C1', kind: 'capacitor', value: '100 nF/50V', x: 0, y: 0 },
        { ref: 'C2', kind: 'capacitor', value: '20PF', x: 100, y: 0 },
        { ref: 'R2', kind: 'resistor', value: '100Ω 1W', x: 200, y: 0 },
      ],
    ),
    catalog,
  );
  assert.deepEqual(['C1', 'C2', 'R2'].map((ref) => read.circuit.parts.find((p) => p.ref === ref)?.value), ['100n', '20p', '100']);
  // Not a value, and so kept as read.
  assert.deepEqual(['2.2k2', 'RL', '10k log', '100K-'].map(normalizeValue), ['2.2k2', 'RL', '10k log', '100K-']);
});

test('ground counts as 0 V even when no supply was listed for it', () => {
  const reading: Reading = {
    parts: [{ ref: 'R1', kind: 'resistor', value: '1k', x: 0, y: 0 }, { ref: 'R2', kind: 'resistor', value: '1k', x: 100, y: 0 }],
    nets: [{ label: 'gnd', pins: [{ ref: 'R1' }, { ref: 'R2' }] }],
    supplies: [{ label: '+9V', volts: 9 }],
  };
  const { circuit, notes } = checkReading(reading, catalog);
  assert.deepEqual(circuit.supplies, [{ net: 'GND', volts: 0 }]);
  assert.ok(notes.some((n) => n.includes('+9V')));
});

test('two parts read with the same ref are told apart', () => {
  const reading: Reading = {
    parts: [{ ref: 'R1', kind: 'resistor', value: '1k', x: 0, y: 0 }, { ref: 'r1', kind: 'resistor', value: '2k', x: 100, y: 0 }],
    nets: [],
    supplies: [],
  };
  const { circuit, notes } = checkReading(reading, catalog);
  assert.deepEqual(circuit.parts.map((p) => p.ref), ['R1', 'R2']);
  assert.ok(notes.some((n) => n.includes('R2')));
});

test('a reading with nothing usable is refused', () => {
  assert.throws(() => checkReading('hello', catalog), ReadingError);
  assert.throws(() => checkReading({ parts: [], nets: [] }, catalog), ReadingError);
  assert.throws(() => checkReading({ parts: [{ ref: 'X1', kind: 'transformer' }], nets: [] }, catalog), ReadingError);
});

test('where each part was in the photo is kept, unless the reading gave no place', () => {
  const { circuit } = checkReading(tiny([{ pins: [{ ref: 'U1', number: 2 }, { ref: 'R1' }] }]), catalog);
  assert.deepEqual(circuit.layout?.seen, { R1: [{ x: 200, y: 500 }] });
});

test('jacks and connectors stay off the breadboard, and their wires end at names', () => {
  // A jack read as a switch, one read as a box with no part number, and one read as a connector.
  const { circuit, notes } = checkReading(
    {
      parts: [
        { ref: 'J1', kind: 'switch', x: 100, y: 500 },
        { ref: 'R1', kind: 'resistor', value: '1M', x: 300, y: 500 },
        { ref: 'C1', kind: 'capacitor', value: '100n', x: 500, y: 500 },
        { ref: 'J2', kind: 'ic', x: 900, y: 500 },
        { ref: 'CN1', kind: 'connector', x: 500, y: 100 },
      ],
      nets: [
        { pins: [{ ref: 'J1', label: 'T' }, { ref: 'R1' }, { ref: 'C1' }] },
        { label: 'OUT', pins: [{ ref: 'C1' }, { ref: 'J2', label: 'T' }] },
        { label: 'GND', pins: [{ ref: 'J1', label: 'S' }, { ref: 'R1' }, { ref: 'J2', label: 'S' }, { ref: 'CN1', number: 2 }] },
        { label: '+9V', pins: [{ ref: 'CN1', number: 1 }] },
      ],
      supplies: [{ label: '+9V', volts: 9 }, { label: 'GND', volts: 0 }],
    },
    catalog,
  );
  assert.deepEqual(circuit.parts.map((p) => p.ref), ['R1', 'C1']);
  assert.deepEqual(circuit.terminals, [{ name: 'J1', pin: 'R1.1' }, { name: 'OUT', pin: 'C1.2' }]);
  assert.ok(notes.includes('J1, J2 and CN1 are jacks or connectors, so they stay off the breadboard. "Connect your signals" shows where J1 and OUT go.'), notes.join(' | '));
  // Any other part named J is what it was read as.
  const fet = checkReading(tiny([{ pins: [{ ref: 'J1', label: 'G' }, { ref: 'R1' }] }], [{ ref: 'J1', kind: 'jfet', polarity: 'n', partNumber: '2N5457', x: 700, y: 500 }]), catalog);
  assert.ok(fet.circuit.parts.some((p) => p.ref === 'J1'));
});

test('a box with a name but no part number and no wires is left out', () => {
  const nets: Reading['nets'] = [{ label: 'IN', pins: [{ ref: 'C1' }, { ref: 'R1' }] }, { label: 'GND', pins: [{ ref: 'R1' }] }];
  const { circuit, notes } = checkReading(
    {
      parts: [
        { ref: 'U1', kind: 'ic', partNumber: '音楽プレーヤー', x: 500, y: 100 },
        { ref: 'U2', kind: 'ic', partNumber: 'NJU7032D', x: 500, y: 900 },
        { ref: 'C1', kind: 'capacitor', value: '220u', x: 500, y: 400 },
        { ref: 'R1', kind: 'resistor', value: '4.7k', x: 500, y: 600 },
      ],
      nets,
      supplies: [{ label: 'GND', volts: 0 }],
    },
    catalog,
  );
  // A chip with a part number stays, wires or not: it is asked about.
  assert.deepEqual(circuit.parts.map((p) => p.ref), ['U2', 'C1', 'R1']);
  assert.ok(notes.includes("U1 (音楽プレーヤー) has no wires and isn't a part for the breadboard, so it was left out."), notes.join(' | '));
});

// Two lines that cross: R1 to R2 along one, R3 to R4 and R5 along the other.
const crossing = (names: { a?: string[]; b?: string[] } = {}, labels: { a?: string; b?: string } = {}): Reading => ({
  parts: ['R1', 'R2', 'R3', 'R4', 'R5'].map((ref, i) => ({ ref, kind: 'resistor', value: '1k', x: 100 + i * 150, y: 300 })),
  nets: [
    { ...(labels.a ? { label: labels.a } : {}), pins: [{ ref: 'R1', label: '2' }, { ref: 'R2', label: '1' }], ...(names.a ? { crossings: names.a } : {}) },
    { ...(labels.b ? { label: labels.b } : {}), pins: [{ ref: 'R3', label: '2' }, { ref: 'R4', label: '1' }, { ref: 'R5', label: '1' }], ...(names.b ? { crossings: names.b } : {}) },
  ],
  supplies: [],
});
const netWith = (c: Circuit, pin: string) => c.nets.find((n) => n.pins.includes(pin));

test('the reader is told that lines crossing without a dot are not joined, and how to say it cannot tell', () => {
  assert.match(READING_PROMPT, /Lines that cross are not joined unless there is a dot/);
  assert.match(READING_PROMPT, /crossings: in a hand drawing/);
  assert.ok('crossings' in READING_SCHEMA.properties.nets.items.properties);
});

test('the reader is asked which way the page lies, and nothing in the circuit depends on it', () => {
  assert.match(READING_PROMPT, /turn: if the page lies turned in the picture/);
  assert.deepEqual(READING_SCHEMA.properties.turn.enum, [90, 180, 270]);
  assert.ok(!(READING_SCHEMA.required as readonly string[]).includes('turn'));
  const upright = checkReading(demo(), catalog);
  const turned = checkReading({ ...demo(), turn: 180 }, catalog);
  assert.deepEqual(turned, upright);
});

test('lines that cross are two wires; where the reader could not tell, they are joined and asked about', () => {
  const apart = checkReading(crossing(), catalog).circuit;
  assert.deepEqual(connectivity(apart), ['R1.2 R2.1', 'R3.2 R4.1 R5.1']);
  assert.equal(apart.doubts, undefined);
  assert.equal(checkReading(crossing({ a: ['X1'] }), catalog).circuit.doubts, undefined, 'a crossing named on one wire only joins nothing');

  const { circuit } = checkReading(crossing({ a: ['X1'], b: [' x1'] }), catalog);
  assert.deepEqual(connectivity(circuit), ['R1.2 R2.1 R3.2 R4.1 R5.1']);
  // The shorter wire is the one that leaves if the join is removed.
  assert.deepEqual(circuit.doubts, [{ pins: ['R3.2', 'R1.2'], note: DOUBT_CROSSING, away: ['R1.2', 'R2.1'] }]);
  // Removing it, as the Check screen does, gives back the two wires.
  const removed = splitNet(circuit, circuit.nets[0].name, circuit.doubts![0].away!);
  assert.deepEqual(connectivity(removed), connectivity(apart));
  assert.equal(removed.doubts, undefined);
});

test('at an unclear crossing a supply stays where it is, and two supplies are never joined', () => {
  const ground = checkReading(crossing({ a: ['X1'], b: ['X1'] }, { a: 'GND' }), catalog).circuit;
  assert.equal(netWith(ground, 'R3.2')?.name, 'GND');
  assert.deepEqual(ground.doubts?.map((d) => d.away), [['R3.2', 'R4.1', 'R5.1']]);

  const two = checkReading({ ...crossing({ a: ['X1'], b: ['X1'] }, { a: 'GND', b: 'VCC' }), supplies: [{ label: 'VCC', volts: 5 }] }, catalog).circuit;
  assert.deepEqual(connectivity(two), ['R1.2 R2.1', 'R3.2 R4.1 R5.1']);
  assert.equal(two.doubts, undefined);
});

test('a wire that crosses two others unclearly gives one question for each crossing', () => {
  const reading: Reading = {
    parts: ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'].map((ref, i) => ({ ref, kind: 'resistor', value: '1k', x: 100 + i * 120, y: 300 })),
    nets: [
      { pins: [{ ref: 'R1', label: '2' }, { ref: 'R2', label: '1' }], crossings: ['X1', 'X2'] },
      { pins: [{ ref: 'R3', label: '2' }, { ref: 'R4', label: '1' }], crossings: ['X1'] },
      { pins: [{ ref: 'R5', label: '2' }, { ref: 'R6', label: '1' }], crossings: ['X2'] },
    ],
    supplies: [],
  };
  const { circuit } = checkReading(reading, catalog);
  assert.deepEqual(connectivity(circuit), ['R1.2 R2.1 R3.2 R4.1 R5.2 R6.1']);
  assert.deepEqual(circuit.doubts?.map((d) => [d.pins, d.away]), [
    [['R1.2', 'R3.2'], ['R3.2', 'R4.1']],
    [['R1.2', 'R5.2'], ['R5.2', 'R6.1']],
  ]);
  // Deciding one leaves the other to decide.
  const removed = splitNet(circuit, circuit.nets[0].name, circuit.doubts![0].away!);
  assert.deepEqual(connectivity(removed), ['R1.2 R2.1 R5.2 R6.1', 'R3.2 R4.1']);
  assert.deepEqual(removed.doubts?.map((d) => d.pins), [['R1.2', 'R5.2']]);
});

// A 74151 drawn as a box, as a logic lab sheet draws it.
const selector = (pins: Reading['nets'], partNumber = '74151', supplies: Reading['supplies'] = []): Reading => ({
  parts: [{ ref: 'U1', kind: 'ic', partNumber, x: 500, y: 500 }, { ref: 'R1', kind: 'resistor', value: '1k', x: 200, y: 500 }],
  nets: pins,
  supplies,
});

test("another maker's pin names, from its datasheet, name the pin: I0 for D0, S for the strobe", () => {
  const wire = (pin: object) => checkReading(selector([{ pins: [{ ref: 'R1' }, { ref: 'U1', ...pin }] }]), catalog).circuit;
  for (const [label, name] of [['S', "G'"], ['STROBE', "G'"], ['EN', "G'"], ["E'", "G'"], ['I0', 'D0'], ['I7', 'D7'], ['S0', 'A'], ['S2', 'C']]) {
    assert.deepEqual(connectivity(wire({ label })), [`R1.1 U1.${name}`], label);
  }
  assert.equal(wire({ number: 7, label: 'S' }).doubts, undefined);
  assert.equal(wire({ number: 4, label: 'I0' }).doubts, undefined);
  assert.equal(wire({ number: 5, label: 'I0' }).doubts?.length, 1, 'still a doubt on the wrong pin');
  // Only where a datasheet prints them: the 555's pins have no such names.
  assert.deepEqual(checkReading(tiny([{ pins: [{ ref: 'R1' }, { ref: 'U1', label: 'S' }] }]), catalog).circuit.nets, []);
});

test('an 8:1 MUX with no part number is built with the 74151, and the student is told', () => {
  for (const printed of ['8:1 MUX', 'MUX 8x1', '8-to-1 multiplexer', '8 to 1 data selector']) {
    const { circuit, notes } = checkReading(selector([{ pins: [{ ref: 'R1' }, { ref: 'U1', label: 'I3' }] }], printed), catalog);
    assert.equal(circuit.parts.find((p) => p.ref === 'U1')!.part, 'SN74LS151N', printed);
    assert.deepEqual(connectivity(circuit), ['R1.1 U1.D3']);
    assert.ok(notes.includes(`U1 is marked "${printed}" with no part number, so it is built with the SN74LS151N, the usual 8 to 1 data selector. If yours is another chip, change it.`), notes.join(' | '));
  }
  const other = checkReading(selector([{ pins: [{ ref: 'R1' }, { ref: 'U1', label: 'I3' }] }], '4:1 MUX'), catalog);
  assert.equal(other.circuit.parts.find((p) => p.ref === 'U1')!.part, '4:1 MUX');
});

test('a supply marked 1 on a logic drawing is logic high: the chips get 5 V', () => {
  const power: Reading['nets'] = [
    { label: 'VCC', pins: [{ ref: 'U1', number: 16 }, { ref: 'U1', label: 'I2' }] },
    { label: 'GND', pins: [{ ref: 'U1', number: 8 }, { ref: 'R1' }] },
  ];
  const { circuit, notes } = checkReading(selector(power, '74151', [{ label: 'VCC', volts: 1 }, { label: 'GND', volts: 0 }]), catalog);
  assert.deepEqual(circuit.supplies, [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }]);
  assert.ok(notes.includes('VCC was read as 1 V, but on a logic drawing a 1 means high, not 1 V. SN74LS151N runs on 5 V, so VCC is +5 V. Check it.'), notes.join(' | '));
  // A 555 is not a logic chip: 1 V stays what was read, and the checks say it is too little.
  const timer = tiny([{ label: 'VCC', pins: [{ ref: 'U1', number: 8 }, { ref: 'R1' }] }]);
  timer.supplies = [{ label: 'VCC', volts: 1 }];
  assert.deepEqual(checkReading(timer, catalog).circuit.supplies.find((x) => x.net === 'VCC'), { net: 'VCC', volts: 1 });
});

test("a chip drawn as a box gets the power pins the drawing leaves out, from the drawing's supplies", () => {
  const supplies = [{ label: 'VCC', volts: 5 }, { label: 'GND', volts: 0 }];
  const inputs: Reading['nets'] = [{ label: 'VCC', pins: [{ ref: 'U1', label: 'I2' }, { ref: 'R1' }] }, { label: 'GND', pins: [{ ref: 'U1', label: 'I7' }] }];
  const none = checkReading(selector(inputs, '74151', supplies), catalog);
  assert.deepEqual(connectivity(none.circuit), ['R1.1 U1.D2 U1.VCC', 'U1.D7 U1.GND']);
  assert.ok(none.notes.includes("The power pins of U1 aren't drawn: pin 16 (VCC) goes to +5 V and pin 8 (GND) to ground."), none.notes.join(' | '));

  const half = checkReading(selector([{ label: 'VCC', pins: [{ ref: 'U1', number: 16 }, { ref: 'R1' }] }, inputs[1]], '74151', supplies), catalog);
  assert.deepEqual(connectivity(half.circuit), ['R1.1 U1.VCC', 'U1.D7 U1.GND']);
  assert.ok(half.notes.includes("The power pin of U1 isn't drawn: pin 8 (GND) goes to ground."), half.notes.join(' | '));

  // With no supply drawn there is nothing to join them to.
  assert.deepEqual(connectivity(checkReading(selector([{ pins: [{ ref: 'U1', label: 'I2' }, { ref: 'R1' }] }]), catalog).circuit), ['R1.1 U1.D2']);
});

test('a wire drawn to an arrow that says where it goes is joined there: TO PIN6 to pin 6, TO V+ to V+', () => {
  const reading: Reading = {
    parts: [
      { ref: 'U1', kind: 'ic', partNumber: '4151', x: 500, y: 500 },
      { ref: 'RB', kind: 'resistor', value: '100k', x: 300, y: 600 },
      { ref: 'RO', kind: 'resistor', value: '6.8k', x: 300, y: 800 },
      { ref: 'RL', kind: 'resistor', value: '5.1k', x: 700, y: 600 },
    ],
    nets: [
      { label: 'TO PIN6', pins: [{ ref: 'U1', number: 1 }] },
      { pins: [{ ref: 'U1', number: 6 }, { ref: 'RB' }] },
      { label: 'GND', pins: [{ ref: 'RB' }, { ref: 'U1', number: 4 }] },
      { label: 'V+', pins: [{ ref: 'U1', number: 8 }] },
      { pins: [{ ref: 'U1', number: 5 }, { ref: 'RO' }] },
      { label: 'TO V+', pins: [{ ref: 'RO' }] },
      { pins: [{ ref: 'U1', number: 3 }, { ref: 'RL' }] },
      { label: 'TO +VL', pins: [{ ref: 'RL' }] },
    ],
    supplies: [{ label: 'GND', volts: 0 }],
  };
  const { circuit, notes } = checkReading(reading, catalog);
  // Which leg of a resistor is 1 doesn't matter.
  assert.deepEqual(connectivity(circuit), ['RB.1 U1.1 U1.6', 'RB.2 U1.4', 'RL.1 U1.3', 'RO.1 U1.8', 'RO.2 U1.5']);
  assert.equal(circuit.nets.find((n) => n.pins.includes('U1.8'))!.name, 'V+');
  assert.ok(circuit.terminals?.some((t) => t.name === '+VL' && t.pin === 'RL.2'), JSON.stringify(circuit.terminals));
  assert.ok(notes.includes('"TO PIN6" is read as a wire to U1 pin 6.'), notes.join(' | '));
});

test('flip-flops drawn as boxes (J, K, CLK, S, R, Q) are the flip-flops of one chip, wired by what each pin does', () => {
  const ff = (ref: string, x: number): Reading['parts'][number] => ({ ref, kind: 'ic', partNumber: '74LS76', x, y: 450 });
  const reading: Reading = {
    parts: [
      ff('FFA', 450),
      ff('FFB', 680),
      { ref: 'G1', kind: 'gate', gate: 'and', partNumber: '7408', x: 250, y: 420 },
      { ref: 'G2', kind: 'gate', gate: 'and', partNumber: '7408', x: 830, y: 300 },
      { ref: 'G3', kind: 'gate', gate: 'not', partNumber: '7404', x: 250, y: 560 },
    ],
    nets: [
      { label: 'X', pins: [{ ref: 'G1', label: 'in' }, { ref: 'FFB', label: 'J' }, { ref: 'G3', label: 'in' }] },
      { pins: [{ ref: 'G3', label: 'out' }, { ref: 'FFA', label: 'K' }] },
      { pins: [{ ref: 'G1', label: 'out' }, { ref: 'FFA', label: 'J' }] },
      { label: 'A', pins: [{ ref: 'FFA', label: 'Q' }, { ref: 'FFB', label: 'K' }, { ref: 'G2', label: 'in' }] },
      { label: 'B', pins: [{ ref: 'FFB', label: 'Q' }, { ref: 'G2', label: 'in' }, { ref: 'G1', label: 'in' }] },
      { label: 'Y', pins: [{ ref: 'G2', label: 'out' }] },
      { label: 'CLK', pins: [{ ref: 'FFA', label: 'CLK' }, { ref: 'FFB', label: 'CLK' }] },
      { label: 'RESET', pins: [{ ref: 'FFA', label: 'R' }, { ref: 'FFB', label: 'R' }] },
      { label: 'VCC', pins: [{ ref: 'FFA', label: 'S' }, { ref: 'FFB', label: 'S' }] },
    ],
    supplies: [{ label: 'VCC', volts: 5 }],
  };
  const { circuit, notes } = checkReading(reading, catalog);
  const flipflops = circuit.parts.filter((p) => p.part === 'SN74LS76AN');
  assert.equal(flipflops.length, 1, 'one chip holds both');
  const u = flipflops[0].ref;
  const net = (pin: string) => circuit.nets.find((n) => n.pins.includes(`${u}.${pin}`))?.name;
  assert.ok(notes.includes(`FFA and FFB are parts of one chip, ${u} (SN74LS76AN).`), notes.join(' | '));
  assert.ok(!notes.some((n) => n.startsWith("Couldn't tell")), notes.join(' | '));
  assert.ok(net("1CP'") && net("1CP'") === net("2CP'"), 'one clock');
  assert.ok(net("1CD'") && net("1CD'") === net("2CD'"), 'one reset');
  assert.equal(net("1SD'"), 'VCC');
  assert.equal(net("2SD'"), 'VCC');
  assert.equal(net('1Q'), net('2K'));
  assert.equal(net('2J'), 'X');
  assert.ok(circuit.nets.find((n) => n.name === 'X')!.pins.length === 3);
  assert.deepEqual(circuit.layout?.units?.[u]?.map((d) => [d.unit, d.gate]), [[1, undefined], [2, undefined]]);
  assert.deepEqual(validateCircuit(circuit, catalog), []);

  // A box drawn as the whole chip, with each flip-flop's own names, stays one box.
  const whole = checkReading(
    { parts: [ff('U1', 500)], nets: [{ label: 'CLK', pins: [{ ref: 'U1', label: "1CP'" }, { ref: 'U1', label: "2CP'" }] }, { label: 'X', pins: [{ ref: 'U1', label: '1J' }, { ref: 'U1', label: '2J' }] }], supplies: [] },
    catalog,
  );
  assert.deepEqual(connectivity(whole.circuit), ["U1.1CP' U1.2CP'", 'U1.1J U1.2J']);
  assert.equal(whole.circuit.layout?.units, undefined);
});

test('a wire read twice is one wire, but two wires between unlabelled legs stay two', () => {
  const and = (ref: string, x: number): Reading['parts'][number] => ({ ref, kind: 'gate', gate: 'and', partNumber: '7408', x, y: 400 });
  const out = { ref: 'G1', label: 'out' };
  const twice = checkReading(
    {
      parts: [and('G1', 300), and('G2', 600)],
      nets: [
        { label: 'A', pins: [{ ref: 'G1', label: 'in' }] },
        { label: 'B', pins: [{ ref: 'G1', label: 'in' }] },
        { pins: [out, { ref: 'G2', label: 'in' }] },
        { pins: [{ ref: 'G2', label: 'in' }, out] },
        { label: 'C', pins: [{ ref: 'G2', label: 'in' }] },
        { label: 'Y', pins: [{ ref: 'G2', label: 'out' }] },
      ],
      supplies: [],
    },
    catalog,
  );
  assert.ok(!twice.notes.some((n) => n.includes("doesn't fit")), twice.notes.join(' | '));
  const u = twice.circuit.parts[0].ref;
  assert.ok(connectivity(twice.circuit).includes(`${u}.1Y ${u}.2A`), connectivity(twice.circuit).join(' | '));

  const side = checkReading(
    {
      parts: [
        { ref: 'R1', kind: 'resistor', value: '1k', x: 300, y: 400, rotation: 90 },
        { ref: 'R2', kind: 'resistor', value: '1k', x: 500, y: 400, rotation: 90 },
      ],
      nets: [{ pins: [{ ref: 'R1' }, { ref: 'R2' }] }, { pins: [{ ref: 'R1' }, { ref: 'R2' }] }],
      supplies: [],
    },
    catalog,
  );
  assert.equal(side.circuit.nets.length, 2);
});

test('a node read twice, the second time under its name, is one wire, and the leg it repeats stays where it was', () => {
  // cw1-09: R1, the collector and R2 on one wire, then "out" with the collector and R2 again.
  const hartley = (twice: boolean, label = 'out'): Reading => ({
    parts: [
      { ref: 'R1', kind: 'resistor', value: '100', x: 300, y: 100 },
      { ref: 'R2', kind: 'resistor', value: '1k', x: 500, y: 200 },
      { ref: 'Q1', kind: 'transistor', polarity: 'npn', x: 300, y: 400 },
      { ref: 'C1', kind: 'capacitor', value: '633n', x: 600, y: 500 },
    ],
    nets: [
      { label: '+5V', pins: [{ ref: 'R1' }] },
      { pins: [{ ref: 'R1' }, { ref: 'Q1', label: 'C' }, { ref: 'R2' }] },
      ...(twice ? [{ label, pins: [{ ref: 'Q1', label: 'C' }, { ref: 'R2' }] }] : []),
      { pins: [{ ref: 'C1' }, { ref: 'R2' }] },
      { label: 'GND', pins: [{ ref: 'Q1', label: 'E' }, { ref: 'C1' }, { ref: 'Q1', label: 'B' }] },
    ],
    supplies: [{ label: '+5V', volts: 5 }, { label: 'GND', volts: 0 }],
  });
  const once = checkReading(hartley(false), catalog).circuit;
  const twice = checkReading(hartley(true), catalog);
  assert.deepEqual(connectivity(twice.circuit), connectivity(once));
  assert.equal(twice.circuit.doubts, undefined);
  assert.ok(!twice.notes.some((n) => n.includes('more than two places')));
  assert.ok(twice.circuit.nets.some((n) => n.name === 'OUT' && n.pins.includes('Q1.C')));
  // Two different names are two wires the reading meant apart: they are joined at the pin on both, and asked about, as before.
  const apart = hartley(true, 'TANK');
  apart.nets[1] = { ...apart.nets[1], label: 'OUT' };
  const named = checkReading(apart, catalog);
  assert.ok(named.notes.some((n) => n.includes('R2 was read as connected in more than two places')));
});

test('a resistor marked only with its colour bands has the value they spell', () => {
  const read = checkReading(tiny([{ pins: [{ ref: 'R1', label: '1' }, { ref: 'U1', number: 2 }] }], [{ ref: 'R2', kind: 'resistor', value: 'Brown, Black, Orange', x: 300, y: 500 }]), catalog);
  assert.equal(read.circuit.parts.find((p) => p.ref === 'R2')?.value, '10k');
  assert.ok(read.notes.includes('R2 is marked with colour bands (Brown, Black, Orange), which spell 10k.'), read.notes.join(' | '));
  // Colour words on anything else, or words that are not all colours, are kept as read.
  const led = checkReading(tiny([{ pins: [{ ref: 'R1', label: '1' }, { ref: 'D1', label: 'A' }] }], [{ ref: 'D1', kind: 'led', value: 'red', x: 300, y: 500 }]), catalog);
  assert.equal(led.circuit.parts.find((p) => p.ref === 'D1')?.value, 'red');
});

test('a motor or pump drawn in the circuit stays off the breadboard like a connector, its wire ending at its name', () => {
  const { circuit, notes } = checkReading(
    {
      parts: [
        { ref: 'R1', kind: 'resistor', value: '1k', x: 300, y: 500 },
        { ref: 'R2', kind: 'resistor', value: '2k', x: 500, y: 500 },
        { ref: 'M1', kind: 'ic', value: 'irrigation pump', x: 700, y: 500 },
      ],
      nets: [
        { pins: [{ ref: 'R1' }, { ref: 'R2' }, { ref: 'M1' }] },
        { label: 'GND', pins: [{ ref: 'R1' }, { ref: 'M1' }] },
        { pins: [{ ref: 'R2' }] },
      ],
      supplies: [{ label: 'GND', volts: 0 }],
    },
    catalog,
  );
  assert.deepEqual(circuit.parts.map((p) => p.ref), ['R1', 'R2']);
  assert.ok(notes.includes('M1 (irrigation pump) is a motor or pump, so it stays off the breadboard. "Connect your signals" shows where M1 goes.'), notes.join(' | '));
  assert.ok(circuit.terminals?.some((t) => t.name === 'M1'));
});

test('any DC motor of a schematic is a motor, not the small one that kits have', () => {
  for (const partNumber of ['DC Motor', 'DC MOTOR']) {
    const { circuit, notes } = checkReading({ parts: [{ ref: 'R1', kind: 'resistor', value: '1k', x: 300, y: 500 }, { ref: 'M1', kind: 'ic', partNumber, x: 700, y: 500 }], nets: [{ pins: [{ ref: 'R1' }, { ref: 'M1' }] }], supplies: [] }, catalog);
    assert.deepEqual(circuit.parts.map((p) => p.ref), ['R1']);
    assert.ok(notes.some((n) => n.startsWith(`M1 (${partNumber}) is a motor or pump`)), notes.join(' | '));
  }
});

test('a display whose wires all go to ends no 7-segment display has is an instrument drawn on the circuit, and left out', () => {
  const counter = (labels: string[]) =>
    checkReading(
      tiny(
        [
          { pins: [{ ref: 'U1', number: 3 }, { ref: 'R1' }, ...labels.slice(0, 1).map((label) => ({ ref: 'U2', label }))] },
          { label: 'GND', pins: [{ ref: 'U1', number: 1 }, { ref: 'R1' }, ...labels.slice(1).map((label) => ({ ref: 'U2', label }))] },
        ],
        [{ ref: 'U2', kind: 'display', x: 800, y: 500 }],
      ),
      catalog,
    );
  const { circuit, notes } = counter(['CLK', 'RST']);
  assert.ok(!circuit.parts.some((p) => p.ref === 'U2'));
  assert.ok(notes.includes('U2 is drawn as a display, but its wires go to CLK and RST, which no 7-segment display has. It looks like a counter or meter drawn on the circuit, so it was left out. Add it if it is a part you build.'), notes.join(' | '));
  // One wire to a segment, and it is a display.
  assert.ok(counter(['a', 'COM']).circuit.parts.some((p) => p.ref === 'U2'));
});

test('a tab, a new line or anything else that prints nothing never gets from a reading into the circuit', () => {
  const odd = (s: string) => `\u0007${s.slice(0, 1)}${s.slice(1)}\r\n\tof lab\u0085two\u0000`;
  const read = checkReading(
    {
      title: 'Fig 3\n\tLED\u000btest',
      parts: [
        { ref: 'R\t1', kind: 'resistor', value: '330\n', x: 200, y: 300 },
        { ref: 'D1\n', kind: 'led', value: 'red\t', x: 500, y: 300 },
        { ref: 'D2', kind: 'zener', value: odd('5V1'), x: 500, y: 600 },
        { ref: 'U1', kind: 'ic', partNumber: odd('XR2206'), x: 800, y: 300 },
      ],
      nets: [
        { label: '+5V\n', pins: [{ ref: 'R 1', number: 1 }, { ref: 'U1', number: 4 }] },
        { label: odd('OUT'), pins: [{ ref: 'R1', number: 2 }, { ref: 'D1', label: 'A\t' }, { ref: 'D2', label: '\nK' }] },
        { label: 'GND', pins: [{ ref: 'D1', label: 'K' }, { ref: 'D2', label: 'A' }], marks: [odd('scope')] },
      ],
      supplies: [{ label: '+5V\n', volts: 5 }],
    } as unknown as Reading,
    catalog,
  ).circuit;
  assert.doesNotMatch(JSON.stringify(read, (_, v) => (typeof v === 'string' ? v.replace(/\p{Cc}/gu, 'CONTROL') : v)), /CONTROL/);
  assert.equal(read.title, 'Fig 3 LED test');
  assert.deepEqual(read.parts.map((p) => p.ref), ['R1', 'D1', 'D2', 'U1']);
});

test('a part drawn with a dot in its name keeps its wires: R1. is R1, and A0.1 and A0.2 stay two parts', () => {
  const read = checkReading(
    {
      parts: [{ ref: 'R1.', kind: 'resistor', value: '330', x: 200, y: 300 }, { ref: 'A0.1', kind: 'led', x: 500, y: 300 }, { ref: 'A0.2', kind: 'led', x: 800, y: 300 }],
      nets: [
        { label: '+5V', pins: [{ ref: 'R1.', number: 1 }] },
        { pins: [{ ref: 'R1', number: 2 }, { ref: 'A0.1', label: 'A' }, { ref: 'A0.2', label: 'A' }] },
        { label: 'GND', pins: [{ ref: 'A0.1', label: 'K' }, { ref: 'A0.2', label: 'K' }] },
      ],
      supplies: [{ label: '+5V', volts: 5 }],
    } as unknown as Reading,
    catalog,
  ).circuit;
  assert.deepEqual(read.parts.map((p) => p.ref), ['R1', 'A0-1', 'A0-2']);
  assert.deepEqual(Object.keys(read.layout!.parts), ['R1', 'A0-1', 'A0-2']);
  assert.deepEqual(validateCircuit(read, catalog), []);
});
