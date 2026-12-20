import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit, Doubt, Net, Part, Supply } from '../src/circuit.ts';
import { askCommon, askReversed, askUnusual, askVolts, bareSupplies, commonNote, compareReadings, DOUBT_ONE_READ, DOUBT_STRONG_ONLY, DOUBT_TWO_OF_THREE, ledNote, legsNote, middleNote, needsSecondRead, readKinds, readTwoWays, seenOnce, takeUsual, turnNote, wireNamed } from '../src/compare.ts';
import { unlitLeds } from '../src/checks.ts';
import { moveLegs, splitNet, swapLegs } from '../src/edit.ts';
import { onScale, readSchematic, SECOND_READ_NOTE, THIRD_READ_NOTE, TURNED_NOTE } from '../src/read-flow.ts';
import type { ReadStep } from '../src/read-flow.ts';
import { checkReading, DOUBT_CROSSING, DOUBT_UNSURE, NotSchematicError, ReadingError } from '../src/reading.ts';
import type { Reading, ReadingResult } from '../src/reading.ts';
import { twinPins } from '../src/twins.ts';
import { validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const reading = (name: string): Reading =>
  JSON.parse(readFileSync(new URL(`../../fixtures/readings/${name}.json`, import.meta.url), 'utf8'));
// The cheap first read (unsure of the wire to pin 2) and the stronger second read (sure of
// everything, but it missed the wire to pin 7).
const firstRead = () => reading('ne555-blinker');
const secondRead = () => reading('ne555-blinker-second');
const sure = (): Reading => {
  const r = firstRead();
  for (const n of r.nets) for (const p of n.pins) delete p.unsure;
  return r;
};

const connectivity = (c: Circuit) => c.nets.map((n) => [...n.pins].sort().join(' ')).sort();
const netWith = (c: Circuit, pin: string) => c.nets.find((n) => n.pins.includes(pin));

// A checked read built by hand, for the edge cases. Parts were seen 200 apart in the photo
// unless placed.
function result(parts: Part[], nets: Net[], extra: { supplies?: Supply[]; at?: Record<string, number>; doubts?: Doubt[] } = {}): ReadingResult {
  const spot = (ref: string, i: number) => ({ x: extra.at?.[ref] ?? 100 + i * 200, y: 100 });
  return {
    circuit: {
      format: CIRCUIT_FORMAT,
      title: 'Your circuit',
      supplies: extra.supplies ?? [],
      parts,
      nets,
      layout: { parts: Object.fromEntries(parts.map((p, i) => [p.ref, spot(p.ref, i)])), seen: Object.fromEntries(parts.map((p, i) => [p.ref, [spot(p.ref, i)]])) },
      ...(extra.doubts ? { doubts: extra.doubts } : {}),
    },
    notes: [],
    unclear: 0,
  };
}
const resistors = (n: number): Part[] => Array.from({ length: n }, (_, i) => ({ ref: `R${i + 1}`, kind: 'resistor', value: '1k' }));

test('a read that left nothing unclear needs no second read', () => {
  assert.equal(needsSecondRead(checkReading(firstRead(), catalog), catalog), true);
  assert.equal(needsSecondRead(checkReading(sure(), catalog), catalog), false);
});

test('two reads that agree give the same circuit and no doubts', () => {
  const r = checkReading(sure(), catalog);
  const merged = compareReadings(r, structuredClone(r), catalog);
  assert.deepEqual(connectivity(merged.circuit), connectivity(r.circuit));
  assert.equal(merged.circuit.doubts, undefined);
  assert.equal(merged.notes[0], 'The two reads agree on every wire.');
  assert.deepEqual(merged.circuit.supplies, r.circuit.supplies);
  assert.deepEqual(merged.circuit.layout, r.circuit.layout);
});

test('the sure read settles the unsure wire, and the wire only one read saw is doubted', () => {
  const merged = compareReadings(checkReading(secondRead(), catalog), checkReading(firstRead(), catalog), catalog);
  assert.deepEqual(merged.circuit.doubts, [{ pins: ['R1.2', 'U1.DISCH'], note: DOUBT_ONE_READ, away: ['U1.DISCH'] }]);
  assert.match(merged.notes[0], /disagree on 1 wire/);
  assert.ok(merged.notes.some((n) => n.includes('NE555P')), 'the main read\'s own notes come along');

  // Keeping it gives the checked circuit; removing it takes only pin 7 off.
  const kept = { ...merged.circuit, doubts: undefined };
  assert.deepEqual(connectivity(kept), connectivity(loadFixture('ne555-blinker')));
  assert.deepEqual(validateCircuit(kept, catalog), []);
  const removed = splitNet(merged.circuit, netWith(merged.circuit, 'U1.DISCH')!.name, merged.circuit.doubts![0].away!);
  assert.equal(netWith(removed, 'U1.DISCH'), undefined);
  assert.deepEqual(netWith(removed, 'R1.2')!.pins.sort(), ['R1.2', 'R2.1']);
  assert.equal(removed.doubts, undefined);
  assert.deepEqual(merged.circuit.layout?.parts.U1, { x: 400, y: 250 });
});

test('removing a doubted join takes away exactly what the one read added', () => {
  const parts = resistors(4);
  const joined = result(parts, [{ name: 'A', pins: ['R1.2', 'R2.1', 'R3.1', 'R4.1'] }]);
  const apart = result(parts, [{ name: 'A', pins: ['R1.2', 'R2.1'] }, { name: 'B', pins: ['R3.1', 'R4.1'] }]);
  for (const [main, other] of [[joined, apart], [apart, joined]]) {
    const merged = compareReadings(main, other, catalog);
    assert.deepEqual(connectivity(merged.circuit), ['R1.2 R2.1 R3.1 R4.1']);
    assert.equal(merged.circuit.doubts?.length, 1);
    const d = merged.circuit.doubts![0];
    assert.deepEqual(d.away, ['R3.1', 'R4.1']);
    const removed = splitNet(merged.circuit, merged.circuit.nets[0].name, d.away!);
    assert.deepEqual(connectivity(removed), connectivity(apart.circuit));
  }
});

test('a wire one read missed entirely is doubted, not dropped or taken as agreed', () => {
  const parts = resistors(2);
  const merged = compareReadings(result(parts, [{ name: 'X', pins: ['R1.2', 'R2.1'] }]), result(parts, []), catalog);
  assert.deepEqual(connectivity(merged.circuit), ['R1.2 R2.1']);
  assert.deepEqual(merged.circuit.doubts, [{ pins: ['R1.2', 'R2.1'], note: DOUBT_ONE_READ, away: ['R2.1'] }]);
});

test('a pin read on two different supplies never joins them', () => {
  const parts = resistors(2);
  const supplies = [{ net: 'GND', volts: 0 }, { net: 'VCC', volts: 9 }];
  const main = result(parts, [{ name: 'GND', pins: ['R1.2', 'R2.2'] }, { name: 'VCC', pins: ['R1.1', 'R2.1'] }], { supplies });
  const other = result(parts, [{ name: 'GND', pins: ['R1.2'] }, { name: 'VCC', pins: ['R1.1', 'R2.1', 'R2.2'] }], { supplies });
  const merged = compareReadings(main, other, catalog);
  assert.deepEqual(netWith(merged.circuit, 'R2.2')?.name, 'GND');
  assert.deepEqual(netWith(merged.circuit, 'R1.1')?.pins.sort(), ['R1.1', 'R2.1']);
  assert.ok(merged.notes.some((n) => /R2 2 is on GND or on VCC; it is shown on GND/.test(n)));
  assert.deepEqual(merged.circuit.supplies, supplies);
});

test('two reads that went wrong in different places never short a part between them', () => {
  // Each read has the diode's legs on two wires, but chaining the other read's wire onto the
  // main read's would put both legs on one.
  const parts: Part[] = [{ ref: 'D1', kind: 'diode' }, ...resistors(3)];
  const main = result(parts, [
    { name: 'N1', pins: ['D1.A', 'R1.1'] },
    { name: 'N2', pins: ['D1.K', 'R2.1', 'R3.1'] },
  ]);
  const other = result(parts, [
    { name: 'N1', pins: ['D1.A', 'R1.1', 'R2.1'] },
    { name: 'N2', pins: ['D1.K', 'R3.1'] },
  ]);
  const merged = compareReadings(main, other, catalog);
  assert.deepEqual(connectivity(merged.circuit), connectivity(main.circuit));
  assert.ok(merged.notes.includes('The two reads joined the legs of D1 in different ways, so its wires follow the first read. Check them.'), merged.notes.join(' | '));
  // A join one read saw by itself is still offered.
  const third = result(parts, [
    { name: 'N1', pins: ['D1.A', 'R1.1', 'R2.2'] },
    { name: 'N2', pins: ['D1.K', 'R2.1', 'R3.1'] },
  ]);
  assert.equal(compareReadings(main, third, catalog).circuit.doubts?.length, 1);
});

test('parts are matched by where they sit when the two reads named them differently', () => {
  const main = result(resistors(2), [{ name: 'A', pins: ['R1.2', 'R2.1'] }], { at: { R1: 100, R2: 300 } });
  // The other read called the left resistor R2 and the right one R1.
  const other = result(resistors(2), [{ name: 'A', pins: ['R2.2', 'R1.1'] }], { at: { R1: 300, R2: 100 } });
  const merged = compareReadings(main, other, catalog);
  assert.deepEqual(connectivity(merged.circuit), ['R1.2 R2.1']);
  assert.equal(merged.circuit.doubts, undefined);
});

test('parts are matched by where the reads saw them in the photo, not by their layouts, which each read spreads by its own parts', () => {
  const main = result(resistors(2), [{ name: 'A', pins: ['R1.2', 'R2.1'] }], { at: { R1: 100, R2: 300 } });
  const other = result(resistors(2), [{ name: 'A', pins: ['R2.2', 'R1.1'] }], { at: { R1: 300, R2: 100 } });
  other.circuit.layout!.parts = { R1: { x: 660, y: 100 }, R2: { x: 220, y: 100 } };
  const merged = compareReadings(main, other, catalog);
  assert.deepEqual(connectivity(merged.circuit), ['R1.2 R2.1']);
  assert.equal(merged.circuit.doubts, undefined);
});

test('a part each read has one of is one part, however differently the reads named and placed it', () => {
  const at = { R1: 100, RS1: 700, R2: 300, R3: 500 };
  const main = result([{ ref: 'R1', kind: 'resistor', value: '100k' }, { ref: 'RS1', kind: 'resistor', value: '12k' }], [{ name: 'A', pins: ['R1.2', 'RS1.1'] }], { at });
  const other = result([{ ref: 'R1', kind: 'resistor', value: '100k' }, { ref: 'R2', kind: 'resistor', value: '12k' }], [{ name: 'A', pins: ['R1.2', 'R2.1'] }], { at });
  const merged = compareReadings(main, other, catalog);
  assert.deepEqual(merged.circuit.parts.map((p) => p.ref), ['R1', 'RS1']);
  assert.deepEqual(connectivity(merged.circuit), ['R1.2 RS1.1']);

  // Two of them in one read: which is which can't be told, so both stay.
  const two = result([...other.circuit.parts, { ref: 'R3', kind: 'resistor', value: '12k' }], [{ name: 'A', pins: ['R1.2', 'R2.1', 'R3.1'] }], { at });
  assert.equal(compareReadings(main, two, catalog).circuit.parts.length, 4);
});

test('a polarized part the two reads saw the other way round is one question, not a list of wires', () => {
  const parts = (kind: Part['kind']): Part[] => [{ ref: 'R1', kind: 'resistor', value: '1k' }, { ref: 'C1', kind, value: '10u' }, { ref: 'R2', kind: 'resistor', value: '2k' }];
  const legs = (kind: Part['kind']) => (kind === 'capacitor' ? ['1', '2'] : ['+', '-']);
  for (const kind of ['capacitor-polarized', 'capacitor'] as const) {
    const [x, y] = legs(kind);
    const main = result(parts(kind), [{ name: 'A', pins: ['R1.2', `C1.${x}`] }, { name: 'B', pins: [`C1.${y}`, 'R2.1'] }]);
    const other = result(parts(kind), [{ name: 'A', pins: ['R1.2', `C1.${y}`] }, { name: 'B', pins: [`C1.${x}`, 'R2.1'] }]);
    const merged = compareReadings(main, other, catalog);
    assert.deepEqual(connectivity(merged.circuit), connectivity(main.circuit));
    if (kind === 'capacitor') {
      // Its legs are alike: nothing to ask.
      assert.equal(merged.circuit.doubts, undefined);
      continue;
    }
    assert.deepEqual(merged.circuit.doubts, [{ pins: ['C1.+', 'C1.-'], note: turnNote('C1', '+'), turn: true }]);
    assert.match(merged.circuit.doubts![0].note, /plus leg/);
    // Turned round, it is as the other read saw it.
    assert.deepEqual(connectivity(swapLegs({ ...merged.circuit, doubts: undefined }, 'C1.+', 'C1.-')), connectivity(other.circuit));
  }
});

test('a part only one read saw is kept with a note, and its wires are not doubted', () => {
  const main = result(resistors(3), [{ name: 'A', pins: ['R1.2', 'R2.1', 'R3.1'] }]);
  const other = result(resistors(2), [{ name: 'A', pins: ['R1.2', 'R2.1'] }]);
  const merged = compareReadings(main, other, catalog);
  assert.deepEqual(connectivity(merged.circuit), ['R1.2 R2.1 R3.1']);
  assert.equal(merged.circuit.doubts, undefined);
  assert.ok(merged.notes.some((n) => n.includes('Only one of the two reads saw R3')));

  const extra = compareReadings(other, main, catalog);
  assert.ok(extra.circuit.parts.some((p) => p.ref === 'R3'));
  assert.deepEqual(connectivity(extra.circuit), ['R1.2 R2.1 R3.1']);
  assert.equal(extra.circuit.doubts, undefined);
});

test('a part only the cheaper read saw is left out of a closer look, with a note; one only the closer look saw stays', () => {
  const diode = { ref: 'D1', kind: 'diode', value: '1N' } as const;
  const closer = result(resistors(2), [{ name: 'A', pins: ['R1.2', 'R2.1'] }]);
  const cheap = result([...resistors(2), diode], [{ name: 'A', pins: ['R1.2', 'R2.1', 'D1.A'] }]);
  const merged = compareReadings(closer, cheap, catalog, true);
  assert.deepEqual(merged.circuit.parts.map((p) => p.ref), ['R1', 'R2']);
  assert.deepEqual(connectivity(merged.circuit), ['R1.2 R2.1']);
  assert.equal(merged.circuit.doubts, undefined);
  assert.deepEqual(seenOnce(merged.notes), []);
  assert.ok(merged.notes.includes("One read saw a diode marked 1N that the stronger read didn't, so it is left out. Add it if it is on your schematic."), merged.notes.join(' | '));

  const own = compareReadings(cheap, closer, catalog, true);
  assert.deepEqual(own.circuit.parts.map((p) => p.ref), ['R1', 'R2', 'D1']);
  assert.deepEqual(seenOnce(own.notes), ['D1']);
});

test('the closer look leaves out a part both cheaper reads saw but it did not', async () => {
  const withExtra = (r: Reading): Reading => ({ ...r, parts: [...r.parts, { ref: 'R9', kind: 'resistor', value: '1k', x: 900, y: 900 }] });
  const out = await readSchematic({ first: async () => withExtra(sure()), twin: async () => withExtra(secondRead()), second: async () => sure() }, catalog);
  assert.equal(out.reads, 3);
  assert.ok(!out.circuit.parts.some((p) => p.ref === 'R9'));
  assert.ok(out.notes.some((n) => n.startsWith('One read saw a resistor marked 1k that the stronger read')), out.notes.join(' | '));
});

test('parts both reads named alike are paired by ref where their spots cannot pair them, as when a read gave some in pixels', () => {
  // Four coils in a row; the main read gave the last three across in pixels of a picture 615 wide.
  const coils = (): Part[] => ['L1', 'L2', 'L3', 'L4'].map((ref) => ({ ref, kind: 'inductor' }));
  const chain = [
    { name: 'A', pins: ['L1.2', 'L2.1'] },
    { name: 'B', pins: ['L2.2', 'L3.1'] },
    { name: 'C', pins: ['L3.2', 'L4.1'] },
  ];
  const main = result(coils(), chain, { at: { L1: 203, L2: 313, L3: 503, L4: 603 } });
  const other = result(coils(), chain, { at: { L1: 203, L2: 509, L3: 818, L4: 980 } });
  const merged = compareReadings(main, other, catalog);
  assert.deepEqual(merged.circuit.parts.map((p) => p.ref), ['L1', 'L2', 'L3', 'L4']);
  assert.equal(merged.circuit.doubts, undefined);
  assert.deepEqual(seenOnce(merged.notes), []);
  assert.deepEqual(connectivity(merged.circuit), connectivity(main.circuit));
});

test('a part without a value that each read has just one of is one part, however the reads named and placed it', () => {
  const loop = (ref: string) => [
    { name: 'VCC', pins: [`${ref}.+`, 'R1.1'] },
    { name: 'GND', pins: [`${ref}.-`, 'R1.2'] },
  ];
  const main = result([...resistors(1), { ref: 'BT1', kind: 'battery' }], loop('BT1'), { at: { R1: 500, BT1: 100 } });
  const other = result([...resistors(1), { ref: 'B1', kind: 'battery' }], loop('B1'), { at: { R1: 500, B1: 400 } });
  const merged = compareReadings(main, other, catalog);
  assert.deepEqual(merged.circuit.parts.map((p) => p.ref), ['R1', 'BT1']);
  assert.equal(merged.circuit.doubts, undefined);
  // Two of them in one read: which is which can't be told, so both stay.
  const two = result([...resistors(1), { ref: 'B1', kind: 'battery' }, { ref: 'B2', kind: 'battery' }], loop('B1'), { at: { R1: 500, B1: 400, B2: 800 } });
  assert.equal(compareReadings(main, two, catalog).circuit.parts.length, 4);
});

test('an electrolytic read once as a plain capacitor with its legs the other way is turned to compare, and asked about', () => {
  const parts = (kind: Part['kind']): Part[] => [{ ref: 'R1', kind: 'resistor', value: '1k' }, { ref: 'C1', kind, value: '10u' }, { ref: 'R2', kind: 'resistor', value: '2k' }];
  const main = result(parts('capacitor-polarized'), [{ name: 'A', pins: ['R1.2', 'C1.+'] }, { name: 'B', pins: ['C1.-', 'R2.1'] }]);
  const plain = result(parts('capacitor'), [{ name: 'A', pins: ['R1.2', 'C1.2'] }, { name: 'B', pins: ['C1.1', 'R2.1'] }]);
  const merged = compareReadings(main, plain, catalog);
  assert.deepEqual(connectivity(merged.circuit), connectivity(main.circuit));
  assert.deepEqual(merged.circuit.doubts, [{ pins: ['C1.+', 'C1.-'], note: turnNote('C1', '+'), turn: true }]);
  // Its legs in the same order: nothing to ask.
  const same = result(parts('capacitor'), [{ name: 'A', pins: ['R1.2', 'C1.1'] }, { name: 'B', pins: ['C1.2', 'R2.1'] }]);
  assert.equal(compareReadings(main, same, catalog).circuit.doubts, undefined);
  // Shown as a plain capacitor, neither way round is wrong.
  const flat = compareReadings(plain, main, catalog);
  assert.deepEqual(connectivity(flat.circuit), connectivity(plain.circuit));
  assert.equal(flat.circuit.doubts, undefined);
});

test('values: the main read wins with a note, and a value only one read made out is used', () => {
  const nets = [{ name: 'A', pins: ['R1.2', 'R2.1'] }];
  const main = result([{ ref: 'R1', kind: 'resistor', value: '1k' }, { ref: 'R2', kind: 'resistor' }], nets);
  const other = result([{ ref: 'R1', kind: 'resistor', value: '1.0k' }, { ref: 'R2', kind: 'resistor', value: '47k' }], nets);
  const merged = compareReadings(main, other, catalog);
  assert.deepEqual(merged.circuit.parts.map((p) => p.value), ['1k', '47k']);
  assert.ok(!merged.notes.some((n) => n.includes('R1')), '1k and 1.0k are the same value');
  assert.ok(merged.notes.some((n) => n.includes('value of R2 (47k)')));
  const differ = compareReadings(main, result([{ ref: 'R1', kind: 'resistor', value: '10k' }, { ref: 'R2', kind: 'resistor' }], nets), catalog);
  assert.equal(differ.circuit.parts[0].value, '1k');
  assert.ok(differ.notes.some((n) => n.includes('R1 was read as 1k once and 10k once')));
  // A value the part can't have loses to one it can; one without its unit is not known to be wrong.
  const cap = (value: string) => result([{ ref: 'C1', kind: 'capacitor-polarized', value }], []);
  assert.equal(compareReadings(cap('470F'), cap('470u'), catalog).circuit.parts[0].value, '470u');
  assert.equal(compareReadings(cap('470'), cap('470u'), catalog).circuit.parts[0].value, '470');
  // The Check screen asks which one: values and supply voltages, not a chip's part number.
  const supplies = compareReadings(result(resistors(1), [{ name: 'VCC', pins: ['R1.1'] }], { supplies: [{ net: 'VCC', volts: 9 }] }), result(resistors(1), [{ name: 'VCC', pins: ['R1.1'] }], { supplies: [{ net: 'VCC', volts: 12 }] }), catalog);
  const notes = [...differ.notes, ...supplies.notes, 'U1 was read as NE555 once and LM555 once; it is shown as NE555P. Check it.'];
  assert.deepEqual(
    readTwoWays(notes).map((d) => [d.name, ...d.seen]),
    [
      ['R1', '1k', '10k'],
      ['VCC', '9 V', '12 V'],
    ],
  );
});

test('with a third read, a value two reads saw wins and is still asked about; one only one read saw is not taken', () => {
  const nets = [{ name: 'A', pins: ['R1.2', 'R2.1', 'C1.1'] }];
  const read = (r1: string, r2?: string, c1?: string) =>
    result([{ ref: 'R1', kind: 'resistor', value: r1 }, { ref: 'R2', kind: 'resistor', ...(r2 ? { value: r2 } : {}) }, { ref: 'C1', kind: 'capacitor', ...(c1 ? { value: c1 } : {}) }], nets);
  const main = read('33K', '10k', '22u');
  const merged = compareReadings(main, read('3.3K'), catalog, true, read('3.3K'));
  assert.deepEqual(merged.circuit.parts.map((p) => p.value), ['3.3K', undefined, undefined]);
  assert.deepEqual(readTwoWays(merged.notes).map((d) => [d.name, ...d.seen]), [['R1', '3.3K', '33K']]);
  assert.ok(merged.notes.includes('R1 was read as 3.3K twice and 33K once; 3.3K is used. Check it.'), merged.notes.join(' | '));
  assert.ok(merged.notes.includes('Only one of three reads saw a value for C1 (22u), so it has none. Add it if your schematic shows one.'));
  // Nor is one the other cheap read alone made out.
  assert.equal(compareReadings(read('33K'), read('33K', '47k'), catalog, true, read('33K')).circuit.parts[1].value, undefined);
  // Without a third, as before: the main read's value, and the other's where the main read has none.
  assert.deepEqual(compareReadings(main, read('3.3K', undefined, undefined), catalog, true).circuit.parts.map((p) => p.value), ['33K', '10k', '22u']);
  // A value no resistor is made in doesn't win over one that is.
  assert.equal(compareReadings(read('470'), read('420'), catalog, true, read('420')).circuit.parts[0].value, '470');
  // Nor over another such value the closer look saw; it is still asked about.
  const drawn = compareReadings(read('8k'), read('6k'), catalog, true, read('6k'));
  assert.equal(drawn.circuit.parts[0].value, '8k');
  assert.deepEqual(readTwoWays(drawn.notes).map((d) => [d.name, ...d.seen]), [['R1', '6k', '8k']]);
  // Two reads that number the parts the other way round from the main read back no change.
  const crossed = compareReadings(read('10k', '4k7'), read('4k7', '10k'), catalog, true, read('4k7', '10k'));
  assert.deepEqual(crossed.circuit.parts.map((p) => p.value), ['10k', '4k7', undefined]);
  // An electrolytic one read took for a plain capacitor still counts for its value.
  const caps = (c1: string, kind: Part['kind'] = 'capacitor-polarized') => result([{ ref: 'C1', kind, value: c1 }, { ref: 'C2', kind: 'capacitor-polarized', value: '100u' }], []);
  assert.equal(compareReadings(caps('100u'), caps('10u', 'capacitor'), catalog, true, caps('10u')).circuit.parts[0].value, '10u');
});

test('values written two ways are one value, one a part cannot have gives way, and neither leaves it as read: none is asked', () => {
  const one = (kind: Part['kind'], ref: string, value: string) => result([{ ref, kind, value }], []);
  const merge = (kind: Part['kind'], ref: string, x: string, y: string, w?: string) => compareReadings(one(kind, ref, x), one(kind, ref, y), catalog, !!w, w === undefined ? undefined : one(kind, ref, w));
  const valueOf = (r: ReadingResult) => r.circuit.parts[0].value;
  // What is said about the part.
  const said = (r: ReadingResult) => r.notes.filter((n) => n.includes(r.circuit.parts[0].ref));
  // 24 and 24V on a battery, 4k7 and 4.7k on a resistor: the main read's way of writing it, nothing said.
  for (const [kind, ref, x, y] of [['battery', 'V3', '24', '24V'], ['battery', 'V1', '5V', '5'], ['resistor', 'R1', '4k7', '4.7k'], ['capacitor', 'C1', '100n', '0.1u']] as const) {
    const r = merge(kind, ref, x, y);
    assert.equal(valueOf(r), x);
    assert.deepEqual(said(r), [], `${x} ${y}`);
  }
  // 1037 and 1.037 on a capacitor: neither can be a capacitor's value, and it may be none at all. It
  // stays as the main read saw it, or as two reads of three saw it.
  assert.equal(valueOf(merge('capacitor', 'C1', '1037', '1.037')), '1037');
  assert.deepEqual(said(merge('capacitor', 'C1', '1037', '1.037')), []);
  assert.equal(valueOf(merge('capacitor', 'C1', '1037', '1.037', '1.037')), '1.037');
  // One that can't be loses to one that can, with nothing said.
  assert.equal(valueOf(merge('capacitor', 'C1', '1037', '100n')), '100n');
  assert.equal(valueOf(merge('led', 'D1', '20mA', 'red')), 'red');
  assert.equal(valueOf(merge('resistor', 'R1', '1m', '1M')), '1M');
  assert.deepEqual(said(merge('resistor', 'R1', '1m', '1M')), []);
  // Two values that both can be really differ: the main read's is shown, with a note, and the part's
  // own card on the Check screen is where the student says which.
  for (const [x, y] of [['10k', '10M'], ['47', '4.7']]) {
    const r = merge('resistor', 'R1', x, y);
    assert.equal(valueOf(r), x);
    assert.deepEqual(said(r), [`R1 was read as ${x} once and ${y} once; ${x} is used. Check it.`]);
  }
  // Two reads of three with the closer look among them: taken, nothing said. Without it, said.
  assert.deepEqual(said(merge('resistor', 'R1', '10k', '10M', '10k')), []);
  assert.equal(said(merge('resistor', 'R1', '10k', '100k', '100k')).length, 1);
});

// Four resistors, and the wires each read saw.
const four = (nets: Record<string, string[]>) => result(['1k', '2k', '3k', '4k'].map((value, i): Part => ({ ref: `R${i + 1}`, kind: 'resistor', value })), Object.entries(nets).map(([name, pins]) => ({ name, pins })));

test("with a third read, the stronger read's wires stand: a join one cheap read made is not asked, one both made is joined and asked", () => {
  const strong = four({ A: ['R1.2', 'R2.1'], B: ['R2.2', 'R3.1'] });
  const joined = four({ A: ['R1.2', 'R2.1', 'R4.1'], B: ['R2.2', 'R3.1'] });
  // Only one cheap read joined R4.
  const one = compareReadings(strong, joined, catalog, true, strong);
  assert.deepEqual(connectivity(one.circuit), connectivity(strong.circuit));
  assert.equal(one.circuit.doubts, undefined);
  // Both did: two reads of three saw it, so it is shown, and asked about.
  const both = compareReadings(strong, joined, catalog, true, structuredClone(joined));
  assert.deepEqual(connectivity(both.circuit), connectivity(joined.circuit));
  assert.deepEqual(both.circuit.doubts?.map((d) => [d.note, d.away]), [[DOUBT_TWO_OF_THREE, ['R4.1']]]);
});

test('with a third read, a join only the stronger read made is asked only where both cheap reads put those pins on one other wire', () => {
  const strong = four({ A: ['R1.2', 'R2.1'], B: ['R2.2', 'R3.1', 'R4.2'] });
  const apart = four({ A: ['R1.2', 'R2.1'], B: ['R2.2', 'R3.1'], C: ['R4.2', 'R1.1'] });
  const asked = compareReadings(strong, apart, catalog, true, structuredClone(apart));
  assert.deepEqual(asked.circuit.doubts?.map((d) => [d.note, d.away]), [
    [DOUBT_STRONG_ONLY, ['R4.2', 'R1.1']],
    [DOUBT_TWO_OF_THREE, ['R1.1']],
  ]);
  // Removed, the wires are the cheap reads'.
  assert.deepEqual(connectivity(splitNet(asked.circuit, 'B', asked.circuit.doubts![0].away!)), connectivity(apart.circuit));
  // The cheap reads only missed it: no question.
  const missed = four({ A: ['R1.2', 'R2.1'], B: ['R2.2', 'R3.1'] });
  assert.equal(compareReadings(strong, missed, catalog, true, structuredClone(missed)).circuit.doubts, undefined);
  // Nor where the two put it on different wires.
  const elsewhere = four({ A: ['R1.2', 'R2.1'], B: ['R2.2', 'R3.1'], C: ['R4.2', 'R2.1'] });
  assert.equal(compareReadings(strong, apart, catalog, true, elsewhere).circuit.doubts, undefined);
});

test('with a third read, a diode two reads saw where the stronger read saw an LED is shown as a diode, and asked about', () => {
  const read = (kind: Part['kind'], value?: string) => result([{ ref: 'D1', kind, ...(value ? { value } : {}) }, ...resistors(1)], [{ name: 'A', pins: ['R1.2', 'D1.A'] }]);
  const merged = compareReadings(read('led'), read('diode', '1N4148'), catalog, true, read('diode', '1N4148'));
  assert.deepEqual(merged.circuit.parts[0], { ref: 'D1', kind: 'diode', value: '1N4148' });
  assert.ok(merged.notes.includes('D1 was read as an LED once and a diode twice; it is shown as a diode. Check it.'), merged.notes.join(' | '));
  assert.deepEqual(readKinds(merged.notes).map((d) => [d.name, ...d.kinds]), [['D1', 'diode', 'led']]);
  // Two of three with the stronger read: its kind, and no question.
  const kept = compareReadings(read('led'), read('diode'), catalog, true, read('led'));
  assert.equal(kept.circuit.parts[0].kind, 'led');
  assert.deepEqual(readKinds(kept.notes), []);
  // Without a third read, as before: the stronger read's kind, with a note.
  assert.equal(compareReadings(read('led'), read('diode'), catalog, true).circuit.parts[0].kind, 'led');
});

test("parts are paired by place on one scale, though a read saw them all further down, and a part much nearer beats one of the same ref", () => {
  // Five resistors in a column; the other read gives each spot 1.36 times further down, so its R4
  // sits nearest the main read's R5.
  const column = (scale: number) => {
    const r = result(resistors(5), [{ name: 'A', pins: ['R1.2', 'R2.1'] }, { name: 'B', pins: ['R2.2', 'R3.1'] }, { name: 'C', pins: ['R3.2', 'R4.1'] }, { name: 'D', pins: ['R4.2', 'R5.1'] }]);
    r.circuit.layout!.seen = Object.fromEntries(r.circuit.parts.map((p, i) => [p.ref, [{ x: 300, y: Math.round((300 + i * 100) * scale) }]]));
    return r;
  };
  const renamed = (r: ReadingResult) => ({ ...r, circuit: { ...r.circuit, parts: r.circuit.parts.map((p) => ({ ...p, value: '1k' })) } });
  const merged = compareReadings(renamed(column(1)), renamed(column(1.36)), catalog, true);
  assert.equal(merged.circuit.doubts, undefined);
  assert.deepEqual(seenOnce(merged.notes), []);
  // Two capacitors the reads numbered the other way round, a little apart: each is where the other read saw it.
  const caps = (c1: number, c2: number) => {
    const [near, far] = c1 < c2 ? ['C1', 'C2'] : ['C2', 'C1'];
    const r = result([{ ref: 'C1', kind: 'capacitor', value: '1u' }, { ref: 'C2', kind: 'capacitor', value: '1u' }, ...resistors(2)], [{ name: 'A', pins: ['R1.2', `${near}.1`] }, { name: 'B', pins: ['R2.2', `${far}.1`] }]);
    r.circuit.layout!.seen = { C1: [{ x: c1, y: 300 }], C2: [{ x: c2, y: 300 }], R1: [{ x: 100, y: 600 }], R2: [{ x: 700, y: 600 }] };
    return r;
  };
  const crossed = compareReadings(caps(200, 320), caps(330, 210), catalog, true);
  assert.equal(crossed.circuit.doubts, undefined);
});

test("a transistor whose legs the two reads put on different wires is one question, its choices each read's legs", () => {
  const parts: Part[] = [{ ref: 'Q1', kind: 'ic', part: '2N3904' }, { ref: 'R1', kind: 'resistor', value: '1k' }, { ref: 'R2', kind: 'resistor', value: '2k' }, { ref: 'R3', kind: 'resistor', value: '3k' }];
  const main = result(parts, [{ name: 'C', pins: ['R1.2', 'Q1.C'] }, { name: 'B', pins: ['R2.2', 'Q1.B'] }, { name: 'E', pins: ['Q1.E', 'R3.1'] }]);
  const other = result(parts, [{ name: 'C', pins: ['R1.2', 'Q1.E'] }, { name: 'B', pins: ['R2.2', 'Q1.B'] }, { name: 'E', pins: ['Q1.C', 'R3.1'] }]);
  const merged = compareReadings(main, other, catalog, true);
  assert.deepEqual(connectivity(merged.circuit), connectivity(main.circuit));
  assert.deepEqual(merged.circuit.doubts, [
    {
      pins: ['Q1.E', 'Q1.C'],
      note: legsNote('Q1'),
      legs: [
        { label: 'emitter to R3, base to R2, collector to R1', take: {} },
        { label: 'emitter to R1, base to R2, collector to R3', take: { C: 'E', E: 'C' } },
      ],
    },
  ]);
  assert.equal(merged.circuit.doubts![0].note, 'The reads put the legs of Q1 on different wires. Pick the one your schematic shows.');
  // Picking the other read's legs gives its wires.
  assert.deepEqual(connectivity(moveLegs({ ...merged.circuit, doubts: undefined }, 'Q1', merged.circuit.doubts![0].legs![1].take)), connectivity(other.circuit));
  // All three legs moved round: still one question.
  const round = result(parts, [{ name: 'C', pins: ['R1.2', 'Q1.B'] }, { name: 'B', pins: ['R2.2', 'Q1.E'] }, { name: 'E', pins: ['Q1.C', 'R3.1'] }]);
  const three = compareReadings(main, round, catalog, true);
  assert.deepEqual(connectivity(three.circuit), connectivity(main.circuit));
  assert.equal(three.circuit.doubts?.length, 1);
  assert.deepEqual(connectivity(moveLegs({ ...three.circuit, doubts: undefined }, 'Q1', three.circuit.doubts![0].legs![1].take)), connectivity(round.circuit));
});

test('a switch with two legs wired, which the reads named the other way round, is no question', () => {
  const parts: Part[] = [{ ref: 'S1', kind: 'ic', part: 'EG1218' }, { ref: 'R1', kind: 'resistor', value: '1k' }, { ref: 'R2', kind: 'resistor', value: '2k' }];
  const main = result(parts, [{ name: 'A', pins: ['R1.2', 'S1.COM'] }, { name: 'B', pins: ['S1.1', 'R2.1'] }]);
  const other = result(parts, [{ name: 'A', pins: ['R1.2', 'S1.1'] }, { name: 'B', pins: ['S1.COM', 'R2.1'] }]);
  const merged = compareReadings(main, other, catalog, true);
  assert.deepEqual(connectivity(merged.circuit), connectivity(main.circuit));
  assert.equal(merged.circuit.doubts, undefined);
});

test('an electrolytic from an NPN collector, minus leg there, to a base, plus leg there, is asked about which way round it goes', () => {
  const parts: Part[] = [{ ref: 'T1', kind: 'ic', part: '2N3904' }, { ref: 'T2', kind: 'ic', part: '2N3904' }, { ref: 'C1', kind: 'capacitor-polarized', value: '10u' }, ...resistors(2)];
  const odd = askReversed(result(parts, [{ name: 'A', pins: ['T1.B', 'C1.+'] }, { name: 'B', pins: ['C1.-', 'T2.C'] }]), catalog);
  assert.deepEqual(odd.circuit.doubts, [
    {
      pins: ['C1.+', 'C1.-'],
      note: 'C1 looks the wrong way round: its plus leg is on the base of T1 and its minus leg on the collector of T2, which is the higher side. Keep it if your schematic shows it so; otherwise turn it round.',
      turn: true,
    },
  ]);
  // The usual way round, a PNP pair, or a part asked about already: nothing more is asked.
  assert.equal(askReversed(result(parts, [{ name: 'A', pins: ['T2.C', 'C1.+'] }, { name: 'B', pins: ['C1.-', 'T1.B'] }]), catalog).circuit.doubts, undefined);
  const pnp = parts.map((p) => (p.kind === 'ic' ? { ...p, part: '2N3906' } : p));
  assert.equal(askReversed(result(pnp, [{ name: 'A', pins: ['T1.B', 'C1.+'] }, { name: 'B', pins: ['C1.-', 'T2.C'] }]), catalog).circuit.doubts, undefined);
  const asked = { pins: ['C1.+', 'C1.-'] as [string, string], note: turnNote('C1', '+'), turn: true as const };
  assert.deepEqual(askReversed(result(parts, [{ name: 'A', pins: ['T1.B', 'C1.+'] }, { name: 'B', pins: ['C1.-', 'T2.C'] }], { doubts: [asked] }), catalog).circuit.doubts, [asked]);
});

test('an LED that can never light as read, and could turned round, is asked about; a diode across a coil is not', () => {
  // cw1-13: a ULN2003 drives a relay coil from +12 V on O2; the LED and a resistor go from O2 to O1.
  // Read with its anode on the resistor, the LED's anode leads only to O1, which only pulls down, and
  // its cathode to the coil on +12 V.
  const parts: Part[] = [
    { ref: 'IC1', kind: 'ic', part: 'ULN2003AN' },
    { ref: 'K1', kind: 'ic', part: 'G5V-2' },
    { ref: 'R2', kind: 'resistor', value: '1k' },
    { ref: 'R3', kind: 'resistor', value: '1k' },
    { ref: 'D2', kind: 'led' },
  ];
  const supplies = [{ net: '+12V', volts: 12 }, { net: 'GND', volts: 0 }];
  const nets = (anodeOnResistor: boolean): Net[] => [
    { name: '+12V', pins: ['K1.COIL2', 'IC1.COM'] },
    { name: 'GND', pins: ['IC1.E'] },
    { name: 'O1', pins: ['IC1.1C', 'R2.1', 'R3.1'] },
    { name: 'LED', pins: ['R2.2', anodeOnResistor ? 'D2.A' : 'D2.K'] },
    { name: 'O2', pins: [anodeOnResistor ? 'D2.K' : 'D2.A', 'R3.2', 'IC1.2C', 'K1.COIL1'] },
  ];
  const turned = askReversed(result(parts, nets(true), { supplies }), catalog);
  assert.deepEqual(turned.circuit.doubts, [{ pins: ['D2.A', 'D2.K'], note: ledNote('D2'), turn: true }]);
  assert.deepEqual(unlitLeds(result(parts, nets(true), { supplies }).circuit, catalog).map((u) => u.ref), ['D2']);
  // The right way round, nothing is asked.
  assert.equal(askReversed(result(parts, nets(false), { supplies }), catalog).circuit.doubts, undefined);
  // Nor about a diode across the coil, which stands the other way on purpose.
  const diode = parts.map((p) => (p.ref === 'D2' ? { ...p, kind: 'diode' as const } : p));
  assert.equal(askReversed(result(diode, nets(true), { supplies }), catalog).circuit.doubts, undefined);
  // Asked about already: not again.
  const asked = { pins: ['D2.A', 'D2.K'] as [string, string], note: turnNote('D2', 'A'), turn: true as const };
  assert.deepEqual(askReversed(result(parts, nets(true), { supplies, doubts: [asked] }), catalog).circuit.doubts, [asked]);
  // Without a supply it can't be told: nothing is asked.
  assert.equal(askReversed(result(parts, nets(true)), catalog).circuit.doubts, undefined);
});

test('a capacitor value unusual for its kind takes the value it more likely has, with a note and no question', async () => {
  const cap = (kind: Part['kind'], value: string, notes: string[] = []) => ({ ...result([{ ref: 'C1', kind, value }], []), notes });
  const odd = takeUsual(cap('capacitor-polarized', '470n'));
  assert.equal(odd.circuit.parts[0].value, '470u');
  assert.deepEqual(odd.notes, ['C1 was read as 470n, which is unusual for an electrolytic capacitor, so 470u is used. Check it.']);
  // Nothing to pick from: the part's own card on the Check screen is where the student checks it.
  assert.deepEqual(readTwoWays(odd.notes), []);
  const milli = takeUsual(cap('capacitor', '470m'));
  assert.equal(milli.circuit.parts[0].value, '470u');
  assert.deepEqual(milli.notes, ['C1 was read as 470m, which is unusual for a capacitor, so 470u is used. Check it.']);
  // A usual value, a value without its unit, and a value the reads saw differently are left as they are.
  for (const c of [cap('capacitor', '470n'), cap('capacitor-polarized', '470'), cap('capacitor-polarized', '470n', ['C1 was read as 470n once and 470m once; 470n is used. Check it.'])]) {
    assert.equal(takeUsual(c), c);
  }
  // Brought in through the MCP server, it is only said, with the value left as read.
  const said = askUnusual(cap('capacitor-polarized', '470n'));
  assert.equal(said.circuit.parts[0].value, '470n');
  assert.deepEqual(said.notes, ['C1 was read as 470n, which is unusual for an electrolytic capacitor; it may be 470u. Check it.']);
  // A read of the photo takes it at the end.
  const r = sure();
  r.parts.find((p) => p.ref === 'C1')!.value = '10nF';
  const out = await readSchematic({ first: async () => r }, catalog);
  assert.equal(out.circuit.parts.find((p) => p.ref === 'C1')?.value, '10u');
  assert.ok(out.notes.includes('C1 was read as 10n, which is unusual for an electrolytic capacitor, so 10u is used. Check it.'), out.notes.join(' | '));
});

test('a verified chip beats an unverified one, with its pins from the read that knew it', () => {
  const r = { ref: 'R1', kind: 'resistor', value: '1k' } as const;
  const main = result([{ ref: 'U1', kind: 'ic', part: 'NE556' }, r], [{ name: 'A', pins: ['U1.3', 'R1.1'] }]);
  const other = result([{ ref: 'U1', kind: 'ic', part: 'NE555P' }, r], [{ name: 'A', pins: ['U1.OUT', 'R1.1'] }]);
  const merged = compareReadings(main, other, catalog);
  assert.equal(merged.circuit.parts[0].part, 'NE555P');
  assert.deepEqual(connectivity(merged.circuit), ['R1.1 U1.OUT']);
  assert.equal(merged.circuit.doubts, undefined);
  assert.ok(merged.notes.some((n) => n.includes('NE556') && n.includes('shown as NE555P')));
});

test('doubts each read raised: unsure is settled by a sure read, a label mismatch stays', () => {
  const both = compareReadings(checkReading(firstRead(), catalog), checkReading(firstRead(), catalog), catalog);
  assert.deepEqual(both.circuit.doubts?.map((d) => d.pins), [['U1.THRES', 'U1.TRIG']], 'both unsure: still doubted, once');

  const tiny = (): Reading => ({
    parts: [{ ref: 'U1', kind: 'ic', partNumber: 'NE555P', x: 500, y: 500 }, { ref: 'R1', kind: 'resistor', value: '1k', x: 200, y: 500 }],
    nets: [{ pins: [{ ref: 'R1' }, { ref: 'U1', number: 3, label: 'TRIG' }] }],
    supplies: [],
  });
  const label = compareReadings(checkReading(tiny(), catalog), checkReading(tiny(), catalog), catalog);
  assert.equal(label.circuit.doubts?.length, 1);
  assert.match(label.circuit.doubts![0].note, /labelled TRIG/);
});

test('a clear first read is used alone', async () => {
  const steps: ReadStep[] = [];
  const out = await readSchematic(
    { first: async () => sure(), second: async () => assert.fail('no second read was needed') },
    catalog,
    (s) => steps.push(s),
  );
  assert.equal(out.reads, 1);
  assert.deepEqual(steps, ['reading', 'checking']);
  assert.equal(out.circuit.doubts, undefined);
});

test('a picture with no schematic in it is refused after one look', async () => {
  const none = { schematic: false, parts: [], nets: [], supplies: [] };
  await assert.rejects(
    readSchematic({ first: async () => none, second: async () => assert.fail('a closer look finds no schematic either') }, catalog),
    (e) => e instanceof NotSchematicError,
  );
  // With two looks, one that saw a circuit still stands.
  const out = await readSchematic({ first: async () => none, twin: async () => sure() }, catalog);
  assert.equal(out.reads, 1);
});

test('an unclear first read is read again and the two compared', async () => {
  const steps: ReadStep[] = [];
  const out = await readSchematic({ first: async () => firstRead(), second: async () => secondRead() }, catalog, (s) => steps.push(s));
  assert.equal(out.reads, 2);
  assert.deepEqual(steps, ['reading', 'checking', 'rereading', 'comparing']);
  assert.equal(out.notes[0], SECOND_READ_NOTE);
  assert.deepEqual(out.circuit.doubts?.map((d) => d.pins), [['R1.2', 'U1.DISCH']]);
});

test('when one read is unusable or fails, the other stands', async () => {
  const fromSecond = await readSchematic({ first: async () => 'not a schematic', second: async () => sure() }, catalog);
  assert.equal(fromSecond.reads, 2);
  assert.notEqual(fromSecond.notes[0], SECOND_READ_NOTE);
  assert.deepEqual(connectivity(fromSecond.circuit), connectivity(loadFixture('ne555-blinker')));

  const offline = await readSchematic({ first: async () => firstRead(), second: () => Promise.reject(new Error('offline')) }, catalog);
  assert.equal(offline.reads, 1);
  assert.deepEqual(offline.circuit.doubts?.map((d) => d.pins), [['U1.THRES', 'U1.TRIG']]);

  const garbled = await readSchematic({ first: async () => firstRead(), second: async () => ({ parts: [] }) }, catalog);
  assert.equal(garbled.reads, 1);
});

test('two reads at once that agree are the result, without a third', async () => {
  const steps: ReadStep[] = [];
  const second = async () => assert.fail('no third read was needed');
  const out = await readSchematic({ first: async () => sure(), twin: async () => sure(), second }, catalog, (s) => steps.push(s));
  assert.equal(out.reads, 2);
  assert.deepEqual(steps, ['reading', 'checking']);
  assert.equal(out.circuit.doubts, undefined);
  assert.deepEqual(connectivity(out.circuit), connectivity(loadFixture('ne555-blinker')));

  // What one of them was unsure of, the other saw.
  const settled = await readSchematic({ first: async () => firstRead(), twin: async () => sure(), second }, catalog);
  assert.equal(settled.reads, 2);
  assert.equal(settled.circuit.doubts, undefined);
});

test('two reads that agree keep a supply only one of them saw', async () => {
  const second = async () => assert.fail('no third read was needed');
  const noSupply = () => ({ ...sure(), supplies: sure().supplies.filter((s) => s.label !== 'VCC') });
  for (const [first, twin] of [[noSupply, sure], [sure, noSupply]]) {
    const out = await readSchematic({ first: async () => first(), twin: async () => twin(), second }, catalog);
    assert.equal(out.reads, 2);
    assert.deepEqual(out.circuit.supplies.find((s) => s.net === 'VCC'), { net: 'VCC', volts: 9 });
  }
});

test('two reads that differ are settled by a third that agrees with either of them', async () => {
  for (const [first, twin] of [
    [sure, secondRead],
    [secondRead, sure],
  ]) {
    const steps: ReadStep[] = [];
    const out = await readSchematic({ first: async () => first(), twin: async () => twin(), second: async () => sure() }, catalog, (s) => steps.push(s));
    assert.equal(out.reads, 3);
    assert.deepEqual(steps, ['reading', 'checking', 'rereading', 'comparing']);
    assert.equal(out.notes[0], THIRD_READ_NOTE);
    assert.equal(out.circuit.doubts, undefined);
    assert.deepEqual(connectivity(out.circuit), connectivity(loadFixture('ne555-blinker')));
  }
});

test('two reads that differ are still compared when there is no third', async () => {
  const offline = () => Promise.reject(new Error('limit'));
  for (const second of [undefined, offline, async () => 'not a schematic']) {
    const out = await readSchematic({ first: async () => sure(), twin: async () => secondRead(), second }, catalog);
    assert.equal(out.reads, 2);
    assert.deepEqual(out.circuit.doubts?.map((d) => d.pins), [['R1.2', 'U1.DISCH']]);
  }
});

test('one of two reads failing is no reason to stop', async () => {
  const offline = () => Promise.reject(new Error('busy'));
  const one = await readSchematic({ first: offline, twin: async () => sure() }, catalog);
  assert.equal(one.reads, 1);
  assert.equal(one.circuit.doubts, undefined);
  await assert.rejects(readSchematic({ first: offline, twin: offline, second: async () => sure() }, catalog), /busy/);

  // One saw no schematic at all: that is a disagreement.
  const settled = await readSchematic({ first: async () => 'nothing', twin: async () => sure(), second: async () => sure() }, catalog);
  assert.equal(settled.reads, 2);
  assert.equal(settled.notes[0], THIRD_READ_NOTE);
  // Neither saw one: a picture of something else isn't worth a third read.
  await assert.rejects(readSchematic({ first: async () => 'x', twin: async () => 'y', second: async () => assert.fail('not asked') }, catalog), ReadingError);

  const cancel = () => Promise.reject(new DOMException('Reading was cancelled.', 'AbortError'));
  await assert.rejects(readSchematic({ first: async () => sure(), twin: cancel }, catalog), { name: 'AbortError' });
});

test('cancelling stops the reading, and two unusable reads are refused', async () => {
  const cancel = () => Promise.reject(new DOMException('Reading was cancelled.', 'AbortError'));
  await assert.rejects(readSchematic({ first: async () => firstRead(), second: cancel }, catalog), { name: 'AbortError' });
  await assert.rejects(readSchematic({ first: async () => 'x', second: async () => 'y' }, catalog), ReadingError);
  await assert.rejects(readSchematic({ first: async () => 'x' }, catalog), ReadingError);
});

// Two lines that cross, as a read gives them: apart, or with a crossing it couldn't make out.
// `turned` lists the second wire's pins the other way round, as another read might.
const crossingReading = (unclear: boolean, turned = false): Reading => {
  const long = [{ ref: 'R3', label: '2' }, { ref: 'R4', label: '1' }, { ref: 'R5', label: '1' }];
  return {
    parts: ['R1', 'R2', 'R3', 'R4', 'R5'].map((ref, i) => ({ ref, kind: 'resistor', value: '1k', x: 100 + i * 150, y: 300 })),
    nets: [
      { pins: [{ ref: 'R1', label: '2' }, { ref: 'R2', label: '1' }], ...(unclear ? { crossings: ['X1'] } : {}) },
      { pins: turned ? long.reverse() : long, ...(unclear ? { crossings: ['X1'] } : {}) },
    ],
    supplies: [],
  };
};
const crossingRead = (unclear: boolean, turned = false) => checkReading(crossingReading(unclear, turned), catalog);

test('a crossing one read could not make out is asked about as a crossing, whichever read is the main one', () => {
  for (const [main, other] of [
    [crossingRead(true), crossingRead(false)],
    [crossingRead(false), crossingRead(true)],
  ]) {
    const merged = compareReadings(main, other, catalog);
    assert.deepEqual(connectivity(merged.circuit), ['R1.2 R2.1 R3.2 R4.1 R5.1']);
    assert.deepEqual(merged.circuit.doubts?.map((d) => [d.note, d.away]), [[DOUBT_CROSSING, ['R1.2', 'R2.1']]]);
    const removed = splitNet(merged.circuit, merged.circuit.nets[0].name, merged.circuit.doubts![0].away!);
    assert.deepEqual(connectivity(removed), ['R1.2 R2.1', 'R3.2 R4.1 R5.1']);
  }
});

test('an unclear crossing is one question when both reads raise it, and a read that joined it does not settle it', () => {
  const both = compareReadings(crossingRead(true), crossingRead(true, true), catalog);
  assert.deepEqual(both.circuit.doubts?.map((d) => d.note), [DOUBT_CROSSING]);

  const joined = checkReading({ ...crossingReading(false), nets: [{ pins: crossingReading(false).nets.flatMap((n) => n.pins) }] }, catalog);
  const merged = compareReadings(joined, crossingRead(true), catalog);
  assert.deepEqual(merged.circuit.doubts?.map((d) => [d.note, d.away]), [[DOUBT_CROSSING, ['R1.2', 'R2.1']]]);
});

test('an unclear crossing in the two cheap reads is read once more, and still asked about', async () => {
  const steps: ReadStep[] = [];
  const out = await readSchematic(
    { first: async () => crossingReading(true), twin: async () => crossingReading(true, true), second: async () => crossingReading(false) },
    catalog,
    (s) => steps.push(s),
  );
  assert.equal(out.reads, 3);
  assert.deepEqual(steps, ['reading', 'checking', 'rereading', 'comparing']);
  assert.deepEqual(out.circuit.doubts?.map((d) => d.note), [DOUBT_CROSSING]);
});

// A page that lies upside down in the photo: read that way up, the wire to pin 7 goes astray in
// both cheap looks alike, as a transistor's legs do.
const upsideDown = (): Reading => ({ ...secondRead(), turn: 180 });
const turnedTo = (turn: number) => async (): Promise<Reading> => ({ ...sure(), turn: turn as Reading['turn'] });

test('a page both cheap looks find turned is turned upright and read again', async () => {
  const steps: ReadStep[] = [];
  const turns: number[] = [];
  const out = await readSchematic(
    {
      first: async () => upsideDown(),
      twin: async () => upsideDown(),
      second: async () => assert.fail('the closer look is at the turned picture'),
      photo: { width: 1600, height: 1200 },
      turned: (turn) => {
        turns.push(turn);
        return { first: async () => sure(), twin: async () => sure(), second: async () => assert.fail('no third look was needed'), photo: { width: 1200, height: 1600 } };
      },
    },
    catalog,
    (s) => steps.push(s),
  );
  assert.deepEqual(turns, [180]);
  assert.equal(out.turn, 180);
  assert.equal(out.reads, 2);
  assert.deepEqual(steps, ['reading', 'turning', 'checking']);
  assert.equal(out.notes[0], TURNED_NOTE);
  assert.equal(out.circuit.doubts, undefined);
  assert.deepEqual(connectivity(out.circuit), connectivity(loadFixture('ne555-blinker')));

  // Upright, the two differ: the closer look is at the turned picture too.
  const closer = await readSchematic(
    {
      first: async () => upsideDown(),
      twin: async () => upsideDown(),
      second: async () => assert.fail('the closer look is at the turned picture'),
      turned: () => ({ first: async () => sure(), twin: async () => secondRead(), second: async () => sure() }),
    },
    catalog,
  );
  assert.equal(closer.turn, 180);
  assert.equal(closer.reads, 3);
  assert.deepEqual(closer.notes.slice(0, 2), [TURNED_NOTE, THIRD_READ_NOTE]);
  assert.deepEqual(connectivity(closer.circuit), connectivity(loadFixture('ne555-blinker')));
});

test('a page is read as it lies unless every look finds it turned the same way and it can be turned', async () => {
  const turned = () => assert.fail('the picture is not turned');
  for (const [first, twin] of [
    [turnedTo(180), async () => sure()],
    [turnedTo(90), turnedTo(270)],
    [turnedTo(45), turnedTo(45)],
  ]) {
    const out = await readSchematic({ first, twin, turned }, catalog);
    assert.equal(out.turn, undefined);
    assert.equal(out.reads, 2);
    assert.ok(!out.notes.includes(TURNED_NOTE));
  }
  // A pasted answer can't be read again turned.
  const pasted = await readSchematic({ first: turnedTo(180) }, catalog);
  assert.equal(pasted.turn, undefined);
  assert.equal(pasted.reads, 1);
  // One look failed: the one that answered decides.
  const one = await readSchematic({ first: () => Promise.reject(new Error('busy')), twin: turnedTo(90), turned: () => ({ first: async () => sure() }) }, catalog);
  assert.equal(one.turn, 90);
});

test('turned looks that fail leave the looks there are, and a cancel stops them', async () => {
  const offline = () => Promise.reject(new Error('busy'));
  for (const turned of [() => ({ first: offline, twin: offline }), () => assert.fail("the picture couldn't be turned")]) {
    const out = await readSchematic({ first: turnedTo(180), twin: turnedTo(180), turned }, catalog);
    assert.equal(out.turn, undefined);
    assert.equal(out.reads, 2);
    assert.deepEqual(connectivity(out.circuit), connectivity(loadFixture('ne555-blinker')));
  }
  const cancel = () => Promise.reject(new DOMException('Reading was cancelled.', 'AbortError'));
  await assert.rejects(readSchematic({ first: turnedTo(180), twin: turnedTo(180), turned: () => ({ first: cancel, twin: async () => sure() }) }, catalog), { name: 'AbortError' });
});

test('a page the quick look finds turned is read upright from the start', async () => {
  const steps: ReadStep[] = [];
  const turns: number[] = [];
  const out = await readSchematic(
    {
      orient: async () => ({ turn: 90 }),
      first: async () => assert.fail('the page is not read as it lies'),
      twin: async () => assert.fail('the page is not read as it lies'),
      turned: (turn) => {
        turns.push(turn);
        return { first: async () => sure(), twin: async () => sure() };
      },
    },
    catalog,
    (s) => steps.push(s),
  );
  assert.deepEqual(turns, [90]);
  assert.equal(out.turn, 90);
  assert.equal(out.reads, 2);
  assert.deepEqual(steps, ['reading', 'turning', 'checking']);
  assert.equal(out.notes[0], TURNED_NOTE);
});

test('a page the quick look turned is read as it lay when the cheap looks all find it still turned', async () => {
  const still = (turn: number) => async () => ({ ...sure(), turn });
  // Upright after all: read as it lay, and the turned page is not read closer.
  const steps: ReadStep[] = [];
  const turns: number[] = [];
  const back = await readSchematic(
    {
      orient: async () => ({ turn: 180 }),
      first: async () => sure(),
      twin: async () => sure(),
      turned: (turn) => {
        turns.push(turn);
        return { first: still(180), twin: still(180), second: async () => assert.fail('the turned page is not read closer') };
      },
    },
    catalog,
    (s) => steps.push(s),
  );
  assert.deepEqual(turns, [180]);
  assert.equal(back.turn, undefined);
  assert.equal(back.reads, 2);
  assert.deepEqual(steps, ['reading', 'turning', 'checking']);
  assert.ok(!back.notes.includes(TURNED_NOTE));

  // Found turned another way: the looks disagree, so it is read as it lay too, and not turned again.
  const more: number[] = [];
  const rest = await readSchematic(
    {
      orient: async () => ({ turn: 270 }),
      first: async () => sure(),
      twin: async () => sure(),
      turned: (turn) => {
        more.push(turn);
        return { first: still(180), twin: still(180) };
      },
    },
    catalog,
  );
  assert.deepEqual(more, [270]);
  assert.equal(rest.turn, undefined);
  const notAsItLies = async () => assert.fail('the page is not read as it lies');

  // One cheap look that finds it still turned is not enough.
  const one = await readSchematic({ orient: async () => ({ turn: 180 }), first: notAsItLies, twin: notAsItLies, turned: () => ({ first: still(180), twin: async () => sure() }) }, catalog);
  assert.equal(one.turn, 180);
});

test('a quick look that says upright, fails or makes no sense leaves the page as it lies', async () => {
  const turned = () => assert.fail('the picture is not turned');
  for (const orient of [async () => ({ turn: 0 }), async () => ({ turn: 45 }), async () => null, () => Promise.reject(new Error('busy'))]) {
    const out = await readSchematic({ orient, first: async () => sure(), twin: async () => sure(), turned }, catalog);
    assert.equal(out.turn, undefined);
    assert.equal(out.reads, 2);
  }
  // Upright by the quick look, but every cheap look finds it turned: it is still turned.
  const late = await readSchematic({ orient: async () => ({ turn: 0 }), first: turnedTo(180), twin: turnedTo(180), turned: () => ({ first: async () => sure() }) }, catalog);
  assert.equal(late.turn, 180);
  // Turned by the quick look, but the turned picture can't be read: it is read as it lies, and not turned twice.
  let tries = 0;
  const offline = () => Promise.reject(new Error('busy'));
  const back = await readSchematic({ orient: async () => ({ turn: 180 }), first: turnedTo(180), twin: turnedTo(180), turned: () => (tries++, { first: offline }) }, catalog);
  assert.equal(back.turn, undefined);
  assert.equal(tries, 1);
  // Where the page can't be turned, there is no quick look.
  const pasted = await readSchematic({ orient: async () => assert.fail('no quick look'), first: async () => sure() }, catalog);
  assert.equal(pasted.reads, 1);
  // A cancel during the quick look stops everything.
  const cancel = () => Promise.reject(new DOMException('Reading was cancelled.', 'AbortError'));
  await assert.rejects(readSchematic({ orient: cancel, first: async () => sure(), turned }, catalog), { name: 'AbortError' });
});

// Two 10k resistors in a row, the left one named first; at is where each was seen.
const divider = (names: [string, string], at: [number, number][]) => ({
  parts: names.map((ref, i) => ({ ref, kind: 'resistor', value: '10k', x: at[i][0], y: at[i][1] })),
  nets: [
    { label: 'VCC', pins: [{ ref: names[0] }] },
    { pins: [{ ref: names[0] }, { ref: names[1] }] },
    { label: 'GND', pins: [{ ref: names[1] }] },
  ],
  supplies: [
    { label: 'VCC', volts: 5 },
    { label: 'GND', volts: 0 },
  ],
});

test('a look that gave its positions in pixels is put on the asked scale, one way or both', () => {
  const photo = { width: 1600, height: 1200 };
  const seen = (raw: unknown) => (raw as { parts: { x: number; y: number }[] }).parts.map((p) => [p.x, p.y]);
  const onTheScale = divider(['R1', 'R2'], [[450, 200], [450, 800]]);
  // Past 1000 across: that way is pixels. Down, the other look says it is pixels too.
  assert.deepEqual(seen(onScale(divider(['R1', 'R2'], [[720, 240], [1120, 960]]), [divider(['R1', 'R2'], [[450, 200], [700, 800]])], photo)), [[450, 200], [700, 800]]);
  // Past 1000 down only, and across already on the scale: only down is turned into it.
  assert.deepEqual(seen(onScale(divider(['R1', 'R2'], [[450, 240], [450, 1100]]), [onTheScale], photo)), [[450, 200], [450, 917]]);
  // Within 1000 both ways, but where the other look saw the parts once on the scale.
  assert.deepEqual(seen(onScale(divider(['R1', 'R2'], [[720, 240], [720, 960]]), [onTheScale], photo)), [[450, 200], [450, 800]]);
  // A look already on the scale stays as it is, whatever the other looks say.
  const pixels = divider(['R1', 'R2'], [[720, 240], [720, 960]]);
  assert.equal(onScale(onTheScale, [pixels], photo), onTheScale);
  assert.equal(onScale(onTheScale, [], photo), onTheScale);
  // With no other look and nothing past 1000, or no size of the picture, nothing can be told.
  assert.equal(onScale(pixels, [], photo), pixels);
  assert.equal(onScale(pixels, [onTheScale], undefined), pixels);
  // Past the picture itself: no pixels of it either.
  const wild = divider(['R1', 'R2'], [[720, 240], [1700, 960]]);
  assert.equal(onScale(wild, [onTheScale], photo), wild);
});

test('two looks that agree are matched part by part, though one gave its positions in pixels', async () => {
  const photo = { width: 1600, height: 1200 };
  // The other look named the left resistor R2, and gave pixels.
  const first = async () => divider(['R1', 'R2'], [[450, 200], [450, 800]]);
  const twin = async () => divider(['R2', 'R1'], [[720, 240], [720, 960]]);
  const out = await readSchematic({ first, twin, photo }, catalog);
  assert.equal(out.circuit.doubts, undefined);
  assert.deepEqual(seenOnce(out.notes), []);
  assert.deepEqual(connectivity(out.circuit), connectivity(checkReading(await first(), catalog, photo).circuit));
  // Without the size of the picture, the two can't be matched by place, and the wires disagree.
  const blind = await readSchematic({ first, twin }, catalog);
  assert.notDeepEqual(connectivity(blind.circuit), connectivity(out.circuit));
  assert.ok(blind.notes.some((n) => n.includes('disagree')));
});

// Nets by name.
const nets = (by: Record<string, string[]>): Net[] => Object.entries(by).map(([name, pins]) => ({ name, pins }));

test('two parts side by side, one of them read the other way round, are one question about that one', () => {
  const diode: Part = { ref: 'D1', kind: 'diode' };
  const q: Part = { ref: 'Q1', kind: 'ic', part: '2N3904' };
  const rest = { B: ['Q1.B', 'R2.1'], E: ['Q1.E', 'R2.2'] };
  const drawn = nets({ V: ['R1.1', 'D1.A'], C: ['R1.2', 'D1.K', 'Q1.C'], ...rest });
  const reversed = nets({ V: ['R1.1', 'D1.K'], C: ['R1.2', 'D1.A', 'Q1.C'], ...rest });
  // Whichever part a read lists first, and whichever way round it took the resistor's legs.
  const legsTurned = drawn.map((n) => ({ ...n, pins: n.pins.map((p) => (p === 'R1.1' ? 'R1.2' : p === 'R1.2' ? 'R1.1' : p)) }));
  for (const parts of [[diode, ...resistors(2), q], [...resistors(2), diode, q]]) {
    for (const wires of [drawn, legsTurned]) {
      const merged = compareReadings(result(parts, reversed), result(parts, wires), catalog, true, result(parts, drawn));
      assert.deepEqual(merged.circuit.doubts, [{ pins: ['D1.A', 'D1.K'], note: turnNote('D1', 'A'), turn: true }]);
    }
    // Only the resistor's legs named the other way round: nothing to ask.
    assert.equal(compareReadings(result(parts, drawn), result(parts, legsTurned), catalog, true, result(parts, drawn)).circuit.doubts, undefined);
  }
});

test('a voltage only cheap reads give is taken where the name of its wire says it, and else asked for', () => {
  const wires = (name: string) => nets({ [name]: ['R1.1', 'R2.1'], MID: ['R1.2', 'R3.1'], GND: ['R2.2', 'R3.2'] });
  const ground = { net: 'GND', volts: 0 };
  const read = (name: string, volts?: number) => result(resistors(3), wires(name), { supplies: [ground, ...(volts === undefined ? [] : [{ net: name, volts }])] });
  const merged = (strong: string, cheap: string, volts: number) => askVolts(compareReadings(read(strong), read(cheap, volts), catalog, true, read(cheap, volts)), catalog);
  // Both cheap reads made up the same voltage for a bare VCC.
  const bare = merged('VCC', 'VCC', 5);
  assert.deepEqual(bare.circuit.supplies, [ground]);
  assert.deepEqual(bareSupplies(bare.notes).map((d) => d.name), ['VCC']);
  assert.deepEqual(wireNamed(bare.circuit, 'VCC')?.pins, ['R1.1', 'R2.1']);
  // It is printed at the wire.
  const printed = merged('N1', '+9V', 9);
  assert.deepEqual(printed.circuit.supplies, [ground, { net: '+9V', volts: 9 }]);
  assert.deepEqual(bareSupplies(printed.notes), []);
  // The closer look's own voltage stands.
  assert.deepEqual(compareReadings(read('VCC', 9), read('VCC'), catalog, true, read('VCC')).circuit.supplies, [ground, { net: 'VCC', volts: 9 }]);
  // A chip that runs on nothing but 5 V gets it.
  const logic: Part = { ref: 'U1', kind: 'ic', part: 'SN74LS08N' };
  const gate = (supplies: Supply[]) => result([...resistors(1), logic], nets({ VCC: ['U1.VCC', 'R1.1'], GND: ['U1.GND', 'R1.2'] }), { supplies });
  assert.deepEqual(compareReadings(gate([ground]), gate([ground, { net: 'VCC', volts: 5 }]), catalog, true, gate([ground])).circuit.supplies, [ground, { net: 'VCC', volts: 5 }]);
});

test('no voltage is asked for where a battery or another supply gives it', () => {
  const ground = { net: 'GND', volts: 0 };
  const parts = resistors(2);
  const wires = nets({ VCC: ['R1.1', 'R2.1'], GND: ['R1.2', 'R2.2'] });
  const asked = (r: ReadingResult) => bareSupplies(askVolts(r, catalog).notes).map((d) => d.name);
  assert.deepEqual(asked(result(parts, wires, { supplies: [ground] })), ['VCC']);
  assert.deepEqual(asked(result(parts, nets({ '-VCC': ['R1.1', 'R2.1'], GND: ['R1.2', 'R2.2'] }), { supplies: [ground, { net: '+12V', volts: 12 }] })), ['-VCC']);
  assert.deepEqual(asked(result(parts, wires, { supplies: [ground, { net: 'VCC', volts: 5 }] })), []);
  assert.deepEqual(asked(result(parts, wires, { supplies: [ground, { net: '+9V', volts: 9 }] })), []);
  assert.deepEqual(asked(result([...parts, { ref: 'BT1', kind: 'battery', value: '9V' }], wires, { supplies: [ground] })), []);
  // A range is asked about by the name printed.
  const range = result(parts, nets({ '+6V+12V': ['R1.1', 'R2.1'], GND: ['R1.2', 'R2.2'] }), { supplies: [ground] });
  range.circuit.terminals = [{ name: '+6V...+12V', pin: 'R1.1' }];
  assert.deepEqual(asked(range), ['+6V...+12V']);
});

test('a battery is the supply: a voltage only one of two cheap reads gives the wire behind its switch is not taken', () => {
  const parts: Part[] = [{ ref: 'BT1', kind: 'battery', value: '9V' }, { ref: 'SW1', kind: 'ic', part: 'EG1218' }, ...resistors(1)];
  const wires = nets({ VCC: ['SW1.COM', 'R1.1'], N1: ['BT1.+', 'SW1.1'], GND: ['BT1.-', 'R1.2'] });
  const ground = { net: 'GND', volts: 0 };
  const [made, plain] = [result(parts, wires, { supplies: [{ net: 'VCC', volts: 9 }, ground] }), result(parts, wires, { supplies: [ground] })];
  for (const [a, b] of [[made, plain], [plain, made]]) assert.deepEqual(compareReadings(a, b, catalog).circuit.supplies, [ground]);
});

test("a cheap read's ground goes to the wire most of its pins are on, not to another it had a pin of there by mistake", () => {
  const parts = resistors(6);
  const main = result(parts, nets({ IN: ['R1.1', 'R2.1'], MID: ['R1.2', 'R3.1', 'R4.1'], LOW: ['R3.2', 'R4.2', 'R5.2', 'R6.2'], TOP: ['R2.2', 'R5.1', 'R6.1'] }));
  const cheap = result(parts, nets({ IN: ['R1.1'], MID: ['R1.2', 'R3.1', 'R4.1'], GND: ['R2.1', 'R3.2', 'R4.2', 'R5.2', 'R6.2'], TOP: ['R2.2', 'R5.1', 'R6.1'] }), { supplies: [{ net: 'GND', volts: 0 }] });
  const { circuit } = compareReadings(main, cheap, catalog, true, main);
  assert.deepEqual(circuit.nets.find((n) => n.name === 'GND')?.pins.sort(), ['R3.2', 'R4.2', 'R5.2', 'R6.2']);
  assert.deepEqual(netWith(circuit, 'R2.1')?.name, 'IN');
});

test('a switch between two ways whose middle leg both cheap reads put on another wire is one question', () => {
  const parts: Part[] = [{ ref: 'SW1', kind: 'ic', part: 'EG1218' }, ...resistors(3)];
  const at = (com: string, one: string, three: string) => result(parts, nets({ A: ['R1.1', 'R2.1', `SW1.${com}`], B: ['R1.2', 'R3.1', `SW1.${one}`], C: ['R2.2', 'R3.2', `SW1.${three}`] }));
  const [main, cheap] = [at('COM', '1', '3'), at('1', 'COM', '3')];
  const { doubts } = compareReadings(main, cheap, catalog, true, cheap).circuit;
  assert.equal(doubts?.length, 1);
  assert.equal(doubts![0].note, middleNote('SW1'));
  // R1 is on both wires, so the parts beside it tell them apart.
  assert.deepEqual(doubts![0].legs?.map((c) => c.label), ['middle to R1 and R2', 'middle to R1 and R3']);
  const merged = compareReadings(main, cheap, catalog, true, cheap).circuit;
  assert.deepEqual(connectivity(moveLegs({ ...merged, doubts: undefined }, 'SW1', doubts![0].legs![1].take)), connectivity(cheap.circuit));
  // One cheap read alone against the other two, or the two ways it goes to named the other way round: no question.
  assert.equal(compareReadings(main, cheap, catalog, true, main).circuit.doubts, undefined);
  assert.equal(compareReadings(main, at('COM', '3', '1'), catalog, true, at('COM', '3', '1')).circuit.doubts, undefined);
});

test('a crossing one cheap read was unsure of is asked about where the closer look joined it and the other cheap read did not', () => {
  const parts = resistors(4);
  const joined = nets({ A: ['R1.1', 'R2.1', 'R3.1', 'R4.1'], B: ['R1.2', 'R2.2'], C: ['R3.2', 'R4.2'] });
  const apart = nets({ A: ['R1.1', 'R2.1'], X: ['R3.1', 'R4.1'], B: ['R1.2', 'R2.2'], C: ['R3.2', 'R4.2'] });
  const unsure = result(parts, joined, { doubts: [{ pins: ['R1.1', 'R3.1'], note: DOUBT_CROSSING, away: ['R3.1', 'R4.1'] }] });
  const question = [{ pins: ['R1.1', 'R3.1'], note: DOUBT_CROSSING, away: ['R3.1', 'R4.1'] }];
  // Whichever of the two cheap reads it is compared with.
  assert.deepEqual(compareReadings(result(parts, joined), unsure, catalog, true, result(parts, apart)).circuit.doubts, question);
  assert.deepEqual(compareReadings(result(parts, joined), result(parts, apart), catalog, true, unsure).circuit.doubts, question);
  // Not where the other two reads see the crossing alike, joined or apart.
  assert.equal(compareReadings(result(parts, joined), unsure, catalog, true, result(parts, joined)).circuit.doubts, undefined);
  assert.equal(compareReadings(result(parts, apart), unsure, catalog, true, result(parts, apart)).circuit.doubts, undefined);
});

test('a zener and a diode at one spot are one part, and a read that named no leg of it says nothing about which way round it goes', () => {
  const parts = (kind: Part['kind'], ref: string): Part[] => [...resistors(2), { ref, kind }];
  const way = (ref: string, a: string, k: string) => nets({ A: ['R1.1', `${ref}.${a}`], B: ['R1.2', 'R2.1'], C: ['R2.2', `${ref}.${k}`] });
  const main = result(parts('zener', 'Z1'), way('Z1', 'A', 'K'));
  const guessed = { ...result(parts('diode', 'D1'), way('D1', 'K', 'A')), unmarked: ['D1'] };
  const named = result(parts('diode', 'D1'), way('D1', 'K', 'A'));
  const merged = compareReadings(main, guessed, catalog, true, guessed);
  assert.deepEqual(merged.circuit.parts[2], { ref: 'Z1', kind: 'diode' });
  assert.deepEqual(readKinds(merged.notes).map((d) => [d.name, ...d.kinds]), [['Z1', 'diode', 'zener']]);
  assert.equal(merged.circuit.doubts, undefined);
  // One read that named its legs, against the closer look, is not enough; two are.
  assert.equal(compareReadings(main, named, catalog, true, guessed).circuit.doubts, undefined);
  assert.deepEqual(compareReadings(main, named, catalog, true, named).circuit.doubts?.map((d) => d.turn), [true]);
});

test('a JFET or a MOSFET without a part number goes by two reads of three, with its wires compared', () => {
  const fet = (part: string) => result([{ ref: 'Q1', kind: 'ic', part }, ...resistors(3)], nets({ D: ['Q1.D', 'R1.1'], G: ['Q1.G', 'R2.1'], S: ['Q1.S', 'R3.1'], N: ['R1.2', 'R2.2', 'R3.2'] }));
  const [mos, jf] = [fet('MOSFET'), fet('JFET')];
  mos.circuit.layout!.symbols = { Q1: 'nmos' };
  jf.circuit.layout!.symbols = { Q1: 'njf' };
  const merged = compareReadings(mos, jf, catalog, true, jf);
  assert.equal(merged.circuit.parts[0].part, 'JFET');
  assert.equal(merged.circuit.layout?.symbols?.Q1, 'njf');
  assert.ok(merged.notes.includes('Q1 was read as JFET twice and MOSFET once; it is shown as JFET. Check it.'), merged.notes.join(' | '));
  assert.equal(merged.circuit.doubts, undefined);
  assert.equal(compareReadings(fet('MOSFET'), fet('JFET'), catalog, true, fet('MOSFET')).circuit.parts[0].part, 'MOSFET');
});

test("a switch between two ways whose middle leg the read didn't mark is asked about, each of its three wires a choice", () => {
  const parts: Part[] = [{ ref: 'S1', kind: 'ic', part: 'EG1218' }, ...resistors(3)];
  const unmarked = "The middle contact of S1 (the one that moves) wasn't marked. Check its wires.";
  const read = (wires: Record<string, string[]>, notes: string[]): ReadingResult => ({ ...result(parts, nets(wires)), notes });
  const three = { A: ['R1.1', 'S1.COM'], B: ['R2.1', 'S1.1'], C: ['R3.1', 'S1.3'] };
  const asked = askCommon(read(three, [unmarked]), catalog);
  assert.deepEqual(asked.notes, []);
  assert.equal(asked.circuit.doubts?.length, 1);
  assert.equal(asked.circuit.doubts![0].note, commonNote('S1'));
  assert.deepEqual(asked.circuit.doubts![0].legs?.map((c) => c.label), ['middle to R1', 'middle to R2', 'middle to R3']);
  // The second choice puts the middle leg on R2's wire, and the leg that was there on R1's.
  const moved = moveLegs(asked.circuit, 'S1', asked.circuit.doubts![0].legs![1].take);
  assert.deepEqual(connectivity(moved), connectivity(read({ A: ['R1.1', 'S1.1'], B: ['R2.1', 'S1.COM'], C: ['R3.1', 'S1.3'] }, []).circuit));
  // Marked, or wired at two legs only: no question.
  assert.equal(askCommon(read(three, []), catalog).circuit.doubts, undefined);
  assert.equal(askCommon(read({ A: ['R1.1', 'S1.COM'], B: ['R2.1', 'S1.1'] }, [unmarked]), catalog).circuit.doubts, undefined);
});

test("an end the stronger read wasn't sure of, which no cheap read put on any wire, is asked about", () => {
  const parts = resistors(4);
  // The stronger read joined R3 to R1 and R2, unsure; the cheap reads have R3's leg on no wire.
  const strong = result(parts, nets({ A: ['R1.2', 'R2.1', 'R3.1'], B: ['R3.2', 'R4.1'] }), { doubts: [{ pins: ['R1.2', 'R3.1'], note: DOUBT_UNSURE, away: ['R3.1'] }] });
  const cheap = result(parts, nets({ A: ['R1.2', 'R2.1'], B: ['R3.2', 'R4.1'] }));
  const merged = compareReadings(strong, cheap, catalog, true, cheap).circuit;
  assert.deepEqual(merged.doubts, [{ pins: ['R1.2', 'R3.1'], note: DOUBT_UNSURE, away: ['R3.1'] }]);
  // A cheap read that put it on another wire settles nothing alone: the reads' own questions stand, not this one.
  const elsewhere = result(parts, nets({ A: ['R1.2', 'R2.1'], B: ['R3.2', 'R4.1'], C: ['R3.1', 'R4.2'] }));
  assert.ok(!compareReadings(strong, elsewhere, catalog, true, elsewhere).circuit.doubts?.some((d) => d.note === DOUBT_UNSURE));
});

test("the same pin on another piece of a chip, however the chip marks its pieces in the names", () => {
  const twins = (id: string, from: number, to: number) => Object.fromEntries([...(twinPins(catalog.entry(id)!, from, to) ?? [])].map(([name, pin]) => [name, pin.name]));
  assert.deepEqual(twins('LM833N', 1, 2), { 'OUT A': 'OUT B', 'IN A-': 'IN B-', 'IN A+': 'IN B+' });
  assert.deepEqual(twins('LM358P', 2, 1), { 'IN2+': 'IN1+', 'IN2-': 'IN1-', OUT2: 'OUT1' });
  assert.deepEqual(twins('MCP6002-I-P', 1, 2), { VOUTA: 'VOUTB', 'VINA-': 'VINB-', 'VINA+': 'VINB+' });
  assert.deepEqual(twins('CD4518BE', 1, 2)['Q3A'], 'Q3B');
  // Gates named pin by pin: the inputs of one gate are the inputs of the other, and the output its output.
  const nand = twins('CD4011BE', 1, 2);
  assert.equal(nand.J, 'K');
  assert.deepEqual([nand.A, nand.B].sort(), ['C', 'D']);
});
