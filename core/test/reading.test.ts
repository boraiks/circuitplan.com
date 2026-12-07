import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { checkReading, normalizeValue, ReadingError } from '../src/reading.ts';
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
  assert.deepEqual(circuit.layout?.parts.U1, { x: 360, y: 230 });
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

test('a short pin name agrees with the printed number, but never decides the pin by itself', () => {
  const wire = (pin: object) => checkReading(tiny([{ pins: [{ ref: 'R1' }, { ref: 'U1', ...pin }] }]), catalog).circuit;
  for (const [number, label, name] of [[4, 'RST', 'RESET'], [4, 'R', 'RESET'], [5, 'CV', 'CONT'], [3, 'Q', 'OUT'], [2, 'TR', 'TRIG']] as const) {
    assert.deepEqual(connectivity(wire({ number, label })), [`R1.1 U1.${name}`]);
    assert.equal(wire({ number, label }).doubts, undefined, label);
  }
  assert.equal(wire({ number: 4, label: 'CV' }).doubts?.length, 1, 'the short name of another pin is still a doubt');
  assert.deepEqual(wire({ label: 'RST' }).nets, [], 'no number, no guess');
});

test('a label alone is used only when it names exactly one pin', () => {
  const ok = checkReading(tiny([{ pins: [{ ref: 'U1', label: 'thr' }, { ref: 'R1' }] }]), catalog);
  assert.deepEqual(connectivity(ok.circuit), ['R1.1 U1.THRES']);
  const unknown = checkReading(tiny([{ pins: [{ ref: 'U1', label: 'Q' }, { ref: 'R1' }] }]), catalog);
  assert.deepEqual(unknown.circuit.nets, []);
  assert.ok(unknown.notes.some((n) => n.includes('"Q"')));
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

test('values are tidied the way the value reader understands them', () => {
  assert.equal(normalizeValue('10uF'), '10u');
  assert.equal(normalizeValue('4.7 kΩ'), '4.7k');
  assert.equal(normalizeValue('100µF'), '100u');
  assert.equal(normalizeValue('4k7'), '4k7');
  assert.equal(normalizeValue('big'), 'big');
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
