import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CIRCUIT_FORMAT } from '../../core/src/circuit.ts';
import type { Circuit, Doubt, Part } from '../../core/src/circuit.ts';
import { askLabels, giveLabels } from '../../core/src/ask-labels.ts';
import { askPower } from '../../core/src/ask-power.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import { DOUBT_STRONG_ONLY } from '../../core/src/compare.ts';
import { missingChips } from '../../core/src/stand-in.ts';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { countOf, coveredByCard, forPartCards, mayBeMisread, powerLabel, powerLine, questionsOf, readQuestions, refOf } from '../src/check/asks.ts';
import { asExample } from '../src/check/cards.ts';
import { settled } from '../src/check/says.ts';
import { EXAMPLES } from '../src/examples.ts';

const wire: Doubt = { pins: ['C1.2', 'C4.1'], note: DOUBT_STRONG_ONLY };
const turn: Doubt = { pins: ['D1.A', 'D1.K'], note: 'The two reads saw D1 the other way round.', turn: true };
const legs: Doubt = { pins: ['Q1.C', 'Q1.E'], note: 'The reads put the legs of Q1 on different wires.', legs: [{ label: 'CBE', take: {} }, { label: 'EBC', take: { C: 'E', E: 'C' } }] };

// The Check screen of the photo the owner sent: V1 read as 5 and 5V, V3 as 24 and 24V, C1 as 1037
// and 1.037, and a wire only one read of three saw, with the notes the reading gave before.
function ownerCase(): { circuit: Circuit; notes: string[] } {
  const parts: Part[] = [
    { ref: 'V1', kind: 'battery', value: '5' },
    { ref: 'V3', kind: 'battery', value: '24' },
    { ref: 'C1', kind: 'capacitor', value: '1037' },
    { ref: 'C4', kind: 'capacitor', value: '100n' },
    { ref: 'R1', kind: 'resistor', value: '10k' },
  ];
  const circuit: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'Your circuit',
    supplies: [{ net: 'VCC', volts: 12 }],
    parts,
    nets: [
      { name: 'VCC', pins: ['R1.1'] },
      { name: 'A', pins: ['V1.+', 'R1.2', 'C1.1'] },
      { name: 'B', pins: ['C1.2', 'C4.1'] },
      { name: 'GND', pins: ['V1.-', 'V3.-', 'C4.2'] },
      { name: 'C', pins: ['V3.+'] },
    ],
    doubts: [wire],
  };
  const notes = [
    'The first two reads differed or were unclear in places, so the schematic was read once more, by a stronger AI.',
    'V1 was read as 5 once and 5V once; 5 is used. Check it.',
    'V3 was read as 24 twice and 24V once; 24 is used. Check it.',
    'C1 was read as 1037 once and 1.037 once; 1037 is used. Check it.',
  ];
  return { circuit, notes };
}

test("the owner's photo asks one thing besides the parts: the wire only one read saw", () => {
  const { circuit, notes } = ownerCase();
  const read = readQuestions(circuit, notes);
  const asked = questionsOf(circuit.doubts ?? [], read, []);
  assert.deepEqual(
    asked.map((q) => q.kind),
    ['wire'],
  );
  // Which value V1, V3 and C1 have is for each part's own card: not among the notes either.
  for (const n of notes.slice(1)) assert.equal(coveredByCard(circuit, n), true, n);
  assert.equal(coveredByCard(circuit, notes[0]), false);
  assert.equal(refOf(asked[0]), 'C1');
});

test('which way round a part goes, or where its legs go, is left to its own card; a wire is asked', () => {
  const c: Circuit = { format: CIRCUIT_FORMAT, title: '', supplies: [], parts: [], nets: [], doubts: [wire, turn, legs] };
  assert.deepEqual(forPartCards(c).doubts, [wire]);
  assert.equal(forPartCards({ ...c, doubts: [turn] }).doubts, undefined);
  // Nothing to leave: the same circuit.
  const plain = { ...c, doubts: [wire] };
  assert.equal(forPartCards(plain), plain);
  // A turn or legs doubt from work kept before is still asked, one at a time, after the wire.
  assert.deepEqual(
    questionsOf([wire, turn, legs], { volts: [], nears: [], bare: [] }, []).map((q) => [q.kind, refOf(q)]),
    [
      ['wire', 'C1'],
      ['turn', 'D1'],
      ['legs', 'Q1'],
    ],
  );
});

test('a supply read as two voltages, a number that is no part and a supply with none are asked, in that order after the wires', () => {
  const c: Circuit = {
    format: CIRCUIT_FORMAT,
    title: '',
    supplies: [{ net: 'VCC', volts: 9 }],
    parts: [{ ref: 'U1', kind: 'ic', part: 'LM385' }, { ref: 'R1', kind: 'resistor', value: '1k' }],
    nets: [
      { name: 'VCC', pins: ['R1.1'] },
      { name: 'VEE', pins: ['R1.2'] },
    ],
    terminals: [{ name: 'VEE', pin: 'R1.2' }],
  };
  const notes = [
    'VCC was read as 9 V once and 12 V once; 9 V is used. Check it.',
    'U1 is marked LM385, which isn\'t a part we know; it may be LM358. Check it.',
    'VEE has no voltage on the schematic. Give the one you use.',
    'R1 was read as 1k once and 10k once; 1k is used. Check it.',
  ];
  const read = readQuestions(c, notes);
  assert.deepEqual(read.volts.map((d) => d.name), ['VCC']);
  assert.deepEqual(read.nears.map((d) => d.refs), [['U1']]);
  assert.deepEqual(read.bare.map((d) => d.name), ['VEE']);
  assert.deepEqual(
    questionsOf([wire], read, []).map((q) => q.kind),
    ['near', 'wire', 'volts', 'bare'],
  );
  // Answered ones are gone; so is a supply that has a voltage now.
  assert.deepEqual(readQuestions(c, notes, [notes[0], notes[1]]).volts, []);
  assert.deepEqual(readQuestions({ ...c, supplies: [...c.supplies, { net: 'VEE', volts: -9 }] }, notes).bare, []);
  // The value of R1 is for its own card.
  assert.equal(coveredByCard(c, notes[3]), true);
  assert.equal(coveredByCard(c, notes[0]), false);
  assert.equal(coveredByCard(c, 'D1 was read as an LED once and a diode twice; it is shown as a diode. Check it.'), true);
  assert.equal(coveredByCard(c, 'C2 was read as 470n, which is unusual for an electrolytic capacitor, so 470u is used. Check it.'), true);
});

test('"2 of 6" counts those answered here', () => {
  assert.deepEqual(countOf(0, 6), { at: 1, total: 6 });
  assert.deepEqual(countOf(1, 5), { at: 2, total: 6 });
  assert.deepEqual(countOf(5, 1), { at: 6, total: 6 });
});

test('what was found carries a word about misreading only while there is something to compare', () => {
  assert.equal(mayBeMisread({ aiRead: true, found: 2, open: 3 }), true);
  // Nothing found, nothing open, or not read by AI: nothing more is said.
  assert.equal(mayBeMisread({ aiRead: true, found: 0, open: 3 }), false);
  assert.equal(mayBeMisread({ aiRead: true, found: 2, open: 0 }), false);
  assert.equal(mayBeMisread({ aiRead: false, found: 2, open: 3 }), false);
});

test('which labels a module has is asked after all that is about the schematic, with the module ringed', () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const { parts, ...rest } = loadFixture('flame-arduino');
  const c: Circuit = { ...rest, parts: parts.map(({ labels: _, ...p }) => p) };
  const labels = askLabels(c, catalog);
  const asked = questionsOf([wire], { volts: [], nears: [], bare: [{ note: 'n', name: 'VCC' }] }, [], { ground: { wires: [] }, labels });
  assert.deepEqual(asked.map((q) => q.kind), ['wire', 'bare', 'ground', 'labels']);
  assert.equal(refOf(asked[3]), 'U2');
  // Nobody shares it before, as whoever got it would be asked in the student's place.
  assert.equal(settled({ questions: labels.length, leftOut: 0 }), false);
  assert.deepEqual(askLabels(giveLabels(c, 'U2', 'vcc-gnd-do-ao'), catalog), []);
});

test('one of our own circuits is opened with nothing to ask, its wires as it has them', () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const asked = (c: Circuit) => questionsOf(c.doubts ?? [], readQuestions(c, []), missingChips(c, catalog)).map((q) => q.kind);
  for (const { file } of EXAMPLES) {
    const { doubts: _, ...circuit } = loadFixture(file);
    assert.deepEqual(asExample(loadFixture(file)), circuit, file);
    assert.deepEqual(asked(asExample(loadFixture(file))), [], file);
  }
  // The blinker has a wire in doubt, to try the reading's question with.
  assert.deepEqual(asked(loadFixture('ne555-blinker')), ['wire']);
});

test('what a chip runs from is asked last, once, in short words, with its chip ringed', () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const chips = ['U1', 'U2', 'U3', 'U4'].map((ref): Part => ({ ref, kind: 'ic', part: 'LM358P' }));
  const c: Circuit = { format: CIRCUIT_FORMAT, title: '', supplies: [{ net: 'GND', volts: 0 }], parts: [...chips, { ref: 'R1', kind: 'resistor', value: '1k' }], nets: [{ name: 'GND', pins: ['R1.1'] }] };
  const ask = askPower(c, catalog)!;
  const asked = questionsOf([wire], { volts: [], nears: [], bare: [{ note: 'n', name: 'VCC' }] }, [], { ground: { wires: [] }, power: ask });
  assert.deepEqual(asked.map((q) => q.kind), ['wire', 'bare', 'ground', 'power']);
  assert.deepEqual([refOf(asked[2]), refOf(asked[3])], [undefined, 'U1']);
  const label = (pin: string) => pin.replace('.', ' ');
  assert.equal(powerLine(ask, label), 'What do U1, U2 and 2 more run from?');
  assert.equal(powerLine({ ...ask, refs: ['U1'] }, label), 'What does U1 run from?');
  assert.equal(powerLine({ ...ask, refs: ['U1'], way: 'minus', pins: [{ pin: 'U1.V-', to: 'minus' }] }, label), 'What does U1 V- go to?');
  assert.equal(powerLine({ ...ask, way: 'minus' }, label), 'What do the minus pins of U1, U2 and 2 more go to?');
  assert.deepEqual(ask.choices.map((x) => powerLabel(ask.way, x)), ['+9 V and ground', '\u00b112 V']);
  assert.deepEqual([powerLabel('pair', { plus: 12, minus: -5 }), powerLabel('plus', { plus: 5, minus: 0 }), powerLabel('minus', { plus: 9, minus: 0 }), powerLabel('minus', { plus: 9, minus: -9 })], ['+12 V and -5 V', '+5 V', 'Ground', '-9 V']);
});
