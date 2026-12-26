import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import { CIRCUIT_FORMAT } from '../../core/src/circuit.ts';
import type { Circuit, Doubt, Part } from '../../core/src/circuit.ts';
import { loadCatalogEntries } from '../../core/test/helpers.ts';
import { awaitsFirstSight, carried, firstSightOf, parseAnswer, questionsIn, score } from '../score.ts';
import type { Score } from '../score.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

const answer = (parts: Part[], nets: Record<string, string[]>) => parseAnswer({ parts, nets: Object.entries(nets).map(([name, pins]) => ({ name, pins })), supplies: [] }, catalog).answer;
const reading = (parts: Part[], nets: Record<string, string[]>): Circuit => ({
  format: CIRCUIT_FORMAT,
  title: 'read',
  parts,
  nets: Object.entries(nets).map(([name, pins]) => ({ name, pins })),
  supplies: [],
});
const r = (ref: string): Part => ({ ref, kind: 'resistor', value: '1k' });
const chip = (ref: string, part: string): Part => ({ ref, kind: 'ic', part });

test('two chips numbered the other way round are paired by part, not by name', () => {
  const drawn = answer([chip('U1', '7408'), chip('U2', '7404'), r('R1'), r('R2')], { N1: ['R1.2', 'U1.1', 'U2.1'], N2: ['U2.2', 'U1.2'], N3: ['U1.3', 'R2.1'] });
  const read = reading([chip('U1', 'SN74LS04N'), chip('U2', 'SN74LS08N'), r('R1'), r('R2')], { N1: ['R1.2', 'U2.1A', 'U1.1A'], N2: ['U1.1Y', 'U2.1B'], N3: ['U2.1Y', 'R2.1'] });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.partsRight, s.wires], [[], 4, []]);
});

test("a chip's flip-flops taken the other way round are right, but a pin on the wrong flip-flop is still wrong", () => {
  const drawn = answer([chip('U1', '74LS76')], { N1: ['U1.4', 'U1.12'], N2: ['U1.15', 'U1.9'], CLK: ['U1.1', 'U1.6'] });
  const swapped = reading([chip('U1', 'SN74LS76AN')], { N1: ['U1.2J', 'U1.1K'], N2: ['U1.2Q', 'U1.1J'], CLK: ["U1.2CP'", "U1.1CP'"] });
  assert.equal(score(swapped, drawn, catalog).wiresWrong, 0);
  // 1Q where 2Q was drawn: no way of taking the flip-flops makes it right. A pin on the wrong wire is two.
  const wrong = reading([chip('U1', 'SN74LS76AN')], { N1: ['U1.2J', 'U1.1K'], N2: ['U1.1Q', 'U1.1J'], CLK: ["U1.2CP'", "U1.1CP'"] });
  assert.equal(score(wrong, drawn, catalog).wiresWrong, 2);
});

test("an AND gate's inputs taken the other way round are right; an op-amp's are not", () => {
  // Resistors that differ, so that swapping two of them cannot make a wire right.
  const parts = (part: string): Part[] => [chip('U1', part), r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }, { ref: 'R3', kind: 'resistor', value: '3k' }];
  const and = answer(parts('7408'), { A: ['R1.2', 'U1.1'], B: ['R2.2', 'U1.2'], Y: ['U1.3', 'R3.1'] });
  assert.equal(score(reading(parts('SN74LS08N'), { A: ['R1.2', 'U1.1B'], B: ['R2.2', 'U1.1A'], Y: ['U1.1Y', 'R3.1'] }), and, catalog).wiresWrong, 0);

  const opamp = answer(parts('LM358P'), { P: ['R1.2', 'U1.3'], M: ['R2.2', 'U1.2'], O: ['U1.1', 'R3.1'] });
  const flipped = reading(parts('LM358P'), { P: ['R1.2', 'U1.IN1-'], M: ['R2.2', 'U1.IN1+'], O: ['U1.OUT1', 'R3.1'] });
  assert.equal(score(flipped, opamp, catalog).wiresWrong, 4);
});

test('a wire read wrong stays wrong, whatever legs, inputs or flip-flops are taken the other way round', () => {
  const parts = [chip('U1', 'SN74LS08N'), r('R1'), r('R2'), r('R3')];
  const and = answer([chip('U1', '7408'), r('R1'), r('R2'), r('R3')], { A: ['R1.2', 'U1.1'], B: ['R2.2', 'U1.2'], Y: ['U1.3', 'R3.1'] });
  // R3 on the gate's input instead of its output.
  const s = score(reading(parts, { A: ['R1.2', 'U1.1B', 'R3.1'], B: ['R2.2', 'U1.1A'], Y: ['U1.1Y'] }), and, catalog);
  assert.equal(s.wiresWrong, 2);
  assert.equal(s.wiresWrongAfter, 2);
});

test('alike parts on a drawing without names are told apart by their wires', () => {
  // Two 10k resistors and two inverters, numbered the other way round by the reading.
  const k = (ref: string): Part => ({ ref, kind: 'resistor', value: '10k' });
  const drawn = answer([k('R1'), k('R2'), chip('G1', 'inverter'), chip('G2', 'inverter')], { A: ['R1.2', 'G1.IN1'], B: ['R2.2', 'G2.IN1'], Y: ['G1.OUT', 'G2.OUT'] });
  const read = reading([k('R1'), k('R2'), chip('U1', 'inverter'), chip('U2', 'inverter')], { A: ['R2.1', 'U2.IN1'], B: ['R1.2', 'U1.IN1'], Y: ['U1.OUT', 'U2.OUT'] });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.partsRight, s.wiresWrong], [[], 4, 0]);
  // Unlike parts are never swapped to make a wire right.
  const unlike = answer([r('R1'), k('R2')], { A: ['R1.2', 'R2.1'] });
  assert.equal(score(reading([r('R1'), k('R2')], { A: ['R1.2', 'R1.1'] }), unlike, catalog).wiresWrong, 2);
});

test('alike parts named round in a ring and each turned are still told apart by their wires', () => {
  // Three resistors without values between four capacitors; the reading's names go round by one, and
  // two of them are turned, so no single swap of names makes any wire right.
  const parts = (): Part[] => [r('R1'), r('R2'), r('R3'), ...['1u', '2u', '3u', '4u'].map((value, i): Part => ({ ref: `C${i + 1}`, kind: 'capacitor', value }))];
  const drawn = answer(parts(), { J: ['C1.1', 'R2.1', 'R1.2'], G: ['R1.1', 'C2.1'], C: ['R2.2', 'C3.1'], V: ['R3.2', 'C4.1'] });
  const read = reading(parts(), { V: ['R1.2', 'C4.1'], J: ['C1.1', 'R3.2', 'R2.1'], G: ['R2.2', 'C2.1'], C: ['R3.1', 'C3.1'] });
  assert.equal(score(read, drawn, catalog).wiresWrong, 0);
});

test("a switch that only opens and closes may have its two legs either way round; one with three may not", () => {
  const parts = (): Part[] => [chip('S1', 'EG1218'), r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }];
  const drawn = answer(parts(), { A: ['R1.2', 'S1.COM'], B: ['S1.1', 'R2.1'] });
  assert.equal(score(reading(parts(), { A: ['R1.2', 'S1.1'], B: ['S1.COM', 'R2.1'] }), drawn, catalog).wiresWrong, 0);
  const three = answer(parts(), { A: ['R1.2', 'S1.COM'], B: ['S1.1', 'R2.1'], C: ['S1.3', 'R1.1'] });
  assert.equal(score(reading(parts(), { A: ['R1.2', 'S1.1'], B: ['S1.COM', 'R2.1'], C: ['S1.3', 'R1.1'] }), three, catalog).wiresWrong, 4);
});

test("gates are taken with their inputs right: a selector read right, its chips named the other way round, scores right", () => {
  // A 4-to-1 selector: two inverters, four 3-input ANDs (two SN74LS11N) and three ORs. The reading names
  // the OR chip and the second AND chip the other way round and wires each gate's inputs in another
  // order. Taking the inverters the other way round first fits nearly as well, and then two ANDs.
  const parts = (and: string, or: string): Part[] => [chip('U1', 'SN74LS04N'), chip('U2', 'SN74LS11N'), chip(and, 'SN74LS11N'), chip(or, 'SN74LS32N')];
  const drawn = answer(parts('U3', 'U4'), {
    S1: ['U1.2A', 'U2.3B', 'U3.1B'], S0: ['U1.1A', 'U2.2C', 'U3.1C'], NS0: ['U1.1Y', 'U2.1C', 'U2.3C'], NS1: ['U1.2Y', 'U2.1B', 'U2.2B'],
    T1: ['U2.1Y', 'U4.1A'], T2: ['U2.2Y', 'U4.1B'], T3: ['U2.3Y', 'U4.2A'], T4: ['U3.1Y', 'U4.2B'], O1: ['U4.1Y', 'U4.3A'], O2: ['U4.2Y', 'U4.3B'],
  });
  const read = reading(parts('U4', 'U3'), {
    S1: ['U1.2A', 'U2.3A', 'U4.1A'], S0: ['U1.1A', 'U2.2A', 'U4.1B'], N1: ['U1.1Y', 'U2.1B', 'U2.3C'], N2: ['U1.2Y', 'U2.1C', 'U2.2C'],
    N3: ['U2.1Y', 'U3.1A'], N4: ['U2.2Y', 'U3.1B'], N5: ['U2.3Y', 'U3.3A'], N6: ['U4.1Y', 'U3.3B'], N7: ['U3.1Y', 'U3.2A'], N8: ['U3.3Y', 'U3.2B'],
  });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.wiresWrong], [[], 0]);
});

test('a gate drawn without a part number is paired by its kind, and its inputs may be swapped', () => {
  const drawn = answer([chip('G1', 'OR gate'), chip('G2', 'AND gate'), r('R1')], { A: ['R1.2', 'G2.IN2'], Y: ['G1.OUT', 'G2.IN1'] });
  const read = reading([chip('U1', 'AND gate'), chip('U2', 'OR gate'), r('R1')], { A: ['R1.2', 'U1.IN1'], Y: ['U2.OUT', 'U1.IN2'] });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.wiresWrong], [[], 0]);
  // An op-amp's are not.
  const two = [chip('U1', 'op-amp'), r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' } as Part];
  const opamp = answer(two, { P: ['R1.2', 'U1.IN+'], M: ['R2.2', 'U1.IN-'] });
  assert.equal(score(reading(two, { P: ['R1.2', 'U1.IN-'], M: ['R2.2', 'U1.IN+'] }), opamp, catalog).wiresWrong, 4);
});

test('a battery written +9V is a 9V battery, and a part with no value printed takes any value read', () => {
  const drawn = answer([{ ref: 'BT1', kind: 'battery', value: '9V' }, { ref: 'R1', kind: 'resistor' }], { A: ['BT1.+', 'R1.1'], B: ['BT1.-', 'R1.2'] });
  const read = reading([{ ref: 'BT1', kind: 'battery', value: '+9V' }, { ref: 'R1', kind: 'resistor', value: '1k' }], { A: ['BT1.+', 'R1.1'], B: ['BT1.-', 'R1.2'] });
  assert.equal(score(read, drawn, catalog).partsRight, 2);
  const wrong = reading([{ ref: 'BT1', kind: 'battery', value: '12V' }, { ref: 'R1', kind: 'resistor' }], { A: ['BT1.+', 'R1.1'], B: ['BT1.-', 'R1.2'] });
  assert.deepEqual(score(wrong, drawn, catalog).parts, ['BT1: value 12V, is 9V']);
});

test('a battery read where the answer draws supplies is the supplies it gives, and the other way round', () => {
  const supplied = parseAnswer({ parts: [r('R1')], nets: [{ name: '+9V', pins: ['R1.1'] }, { name: 'GND', pins: ['R1.2'] }], supplies: [{ net: '+9V', volts: 9 }, { net: 'GND', volts: 0 }] }, catalog).answer;
  const cell = reading([{ ref: 'BT1', kind: 'battery', value: '9V' }, r('R1')], { A: ['BT1.+', 'R1.1'], B: ['BT1.-', 'R1.2'] });
  const s = score(cell, supplied, catalog);
  assert.deepEqual([s.parts, s.wires, s.supplies], [[], [], []]);
  const drawn = answer([{ ref: 'BT1', kind: 'battery', value: '9V' }, r('R1')], { A: ['BT1.+', 'R1.1'], B: ['BT1.-', 'R1.2'] });
  const rails = { ...reading([r('R1')], { '+9V': ['R1.1'], GND: ['R1.2'] }), supplies: [{ net: '+9V', volts: 9 }, { net: 'GND', volts: 0 }] };
  assert.deepEqual([score(rails, drawn, catalog).parts, score(rails, drawn, catalog).wires], [[], []]);
  // A battery the wrong way round is still wrong.
  const turned = reading([{ ref: 'BT1', kind: 'battery', value: '9V' }, r('R1')], { A: ['BT1.-', 'R1.1'], B: ['BT1.+', 'R1.2'] });
  assert.equal(score(turned, supplied, catalog).supplies.length, 2);
  // One joined to nothing that is grounded can't become supplies: its wires and supplies are wrong, not its part.
  const loose = { ...reading([{ ref: 'BT1', kind: 'battery', value: '9V' }, r('R1')], { A: ['BT1.+', 'R1.1'], B: ['BT1.-'], GND: ['R1.2'] }), supplies: [{ net: 'GND', volts: 0 }] };
  const l = score(loose, supplied, catalog);
  assert.deepEqual([l.parts, l.supplies], [[], ['no supply read on +9V (9 V)']]);
});

test("a chip's supply pins count only where the answer draws them", () => {
  const drawn = answer([chip('U1', 'SN74LS00N'), r('R1')], { A: ['R1.2', 'U1.1A', 'U1.1B'], Y: ['U1.1Y'] });
  const powered = { ...reading([chip('U1', 'SN74LS00N'), r('R1')], { A: ['R1.2', 'U1.1A', 'U1.1B'], Y: ['U1.1Y'], '+5V': ['U1.VCC', 'R1.1'], GND: ['U1.GND'] }), supplies: [{ net: '+5V', volts: 5 }] };
  assert.equal(score(powered, drawn, catalog).wiresWrong, 0);
  // Drawn, they count: VCC on the wrong wire is wrong.
  const vcc = answer([chip('U1', 'SN74LS00N'), r('R1')], { A: ['R1.2', 'U1.1A', 'U1.1B'], Y: ['U1.1Y'], V: ['U1.14'] });
  const wrong = reading([chip('U1', 'SN74LS00N'), r('R1')], { A: ['R1.2', 'U1.1A', 'U1.1B', 'U1.VCC'], Y: ['U1.1Y'] });
  assert.equal(score(wrong, vcc, catalog).wiresWrong, 1);
});

test('a capacitor read without its plus is one part wrong, and its wires are right either way round', () => {
  const drawn = answer([{ ref: 'C1', kind: 'capacitor-polarized', value: '10u' }, r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }], { A: ['R1.2', 'C1.-'], B: ['C1.+', 'R2.1'] });
  const plain = reading([{ ref: 'C1', kind: 'capacitor', value: '10u' }, r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }], { A: ['R1.2', 'C1.1'], B: ['C1.2', 'R2.1'] });
  const s = score(plain, drawn, catalog);
  assert.deepEqual([s.parts, s.wiresWrong], [['C1: kind capacitor, is capacitor-polarized'], 0]);
  // Read with a plus, it has to be the right way round: the wrong way round is one mistake, not
  // every wire it puts wrong (as scored before, four).
  const backwards = reading([{ ref: 'C1', kind: 'capacitor-polarized', value: '10u' }, r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }], { A: ['R1.2', 'C1.+'], B: ['C1.-', 'R2.1'] });
  const b = score(backwards, drawn, catalog);
  assert.deepEqual([b.wiresWrong, b.turns], [0, ['C1 is the wrong way round']]);
  assert.deepEqual([score(backwards, drawn, catalog, [], [], { before: true }).wiresWrong, score(backwards, drawn, catalog, [], [], { before: true }).turns], [4, []]);
  // Drawn without one, a plus read either way is right.
  const flat = answer([{ ref: 'C1', kind: 'capacitor', value: '10u' }, r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }], { A: ['R1.2', 'C1.1'], B: ['C1.2', 'R2.1'] });
  assert.equal(score(backwards, flat, catalog).wiresWrong, 0);
  // Read as another kind under a made-up name that is another part's: still one part wrong.
  const two = answer([{ ref: 'C1', kind: 'capacitor-polarized', value: '100n' }, { ref: 'C2', kind: 'capacitor-polarized', value: '1u' }, r('R1')], { A: ['R1.2', 'C1.+', 'C2.+'], B: ['C1.-', 'C2.-', 'R1.1'] });
  const crossed = reading([{ ref: 'C1', kind: 'capacitor-polarized', value: '1u' }, { ref: 'C2', kind: 'capacitor', value: '0.1u' }, r('R1')], { A: ['R1.2', 'C2.1', 'C1.+'], B: ['C2.2', 'C1.-', 'R1.1'] });
  assert.deepEqual(score(crossed, two, catalog).parts, ['C1 (read as C2): kind capacitor, is capacitor-polarized']);
});

test('a part asked about which way round it goes is turned round where the drawing has it the other way', () => {
  const parts = (): Part[] => [{ ref: 'C1', kind: 'capacitor-polarized', value: '10u' }, r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }];
  const drawn = answer(parts(), { A: ['R1.2', 'C1.-'], B: ['C1.+', 'R2.1'] });
  const turn = { pins: ['C1.+', 'C1.-'] as [string, string], note: 'Which way round?', turn: true as const };
  const backwards = { ...reading(parts(), { A: ['R1.2', 'C1.+'], B: ['C1.-', 'R2.1'] }), doubts: [turn] };
  const s = score(backwards, drawn, catalog);
  assert.deepEqual([s.turns.length, s.wiresWrong, s.asked.map((q) => q.keep), s.turnsAfter.length, s.wiresWrongAfter], [1, 0, [false], 0, 0]);
  const right = { ...reading(parts(), { A: ['R1.2', 'C1.-'], B: ['C1.+', 'R2.1'] }), doubts: [turn] };
  const t = score(right, drawn, catalog);
  assert.deepEqual([t.turns.length, t.wiresWrong, t.asked.map((q) => q.keep), t.wiresWrongAfter], [0, 0, [true], 0]);
  // Not asked about, it is still the wrong way round after the questions.
  const u = score({ ...backwards, doubts: undefined }, drawn, catalog);
  assert.deepEqual([u.turnsAfter, u.wiresWrongAfter], [['C1 is the wrong way round'], 0]);
});

test('a transistor read with two legs swapped is one mistake, and a question about one of those legs is answered as drawn', () => {
  const parts = (): Part[] => [chip('Q1', '2N3904'), r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }, { ref: 'R3', kind: 'resistor', value: '3k' }];
  const drawn = answer(parts(), { C: ['R1.2', 'Q1.C'], B: ['R2.2', 'Q1.B'], E: ['Q1.E', 'R3.1'] });
  // The collector read as the emitter: the read's "E" is the drawn collector.
  const asked = { pins: ['Q1.E', 'R1.2'] as [string, string], note: 'Only one of the two reads saw this wire.', away: ['R1.2'] };
  const swapped = { ...reading(parts(), { C: ['R1.2', 'Q1.E'], B: ['R2.2', 'Q1.B'], E: ['Q1.C', 'R3.1'] }), doubts: [asked] };
  const s = score(swapped, drawn, catalog);
  assert.deepEqual([s.turns, s.wiresWrong, s.asked.map((q) => q.keep), s.turnsAfter.length, s.wiresWrongAfter], [['Q1 has its collector and emitter swapped'], 0, [true], 1, 0]);
  // As scored before: four wires, and the question removes a wire that is there.
  const old = score(swapped, drawn, catalog, [], [], { before: true });
  assert.deepEqual([old.turns, old.wiresWrong, old.asked.map((q) => q.keep)], [[], 4, [false]]);
  // One leg on a wrong wire is no turn: turning puts right only one of its two wrong wires.
  const off = score(reading(parts(), { C: ['R1.2', 'Q1.C', 'R3.1'], B: ['R2.2', 'Q1.B'], E: ['Q1.E'] }), drawn, catalog);
  assert.deepEqual([off.turns, off.wiresWrong], [[], 2]);
});

test("the op-amps of one chip read as another op-amp chip and as op-amps of their own are that chip, wire by wire", () => {
  const rs = [r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }, { ref: 'R3', kind: 'resistor', value: '3k' }, { ref: 'R4', kind: 'resistor', value: '4k' }] as Part[];
  const drawn = answer([chip('U1', 'LM324N'), ...rs], {
    A: ['R1.1', 'U1.1'], B: ['R1.2', 'U1.2'], C: ['R2.1', 'U1.3'], D: ['U1.14', 'R3.1'], E: ['R3.2', 'U1.13'], F: ['R2.2', 'U1.12'], V: ['U1.4', 'R4.1'], G: ['U1.11', 'R4.2'],
  });
  const nets = (f: string) => ({ A: ['R1.1', 'U1.OUT1'], B: ['R1.2', 'U1.IN1-'], C: ['R2.1', 'U1.IN1+'], D: ['U1B.OUT', 'R3.1'], E: ['R3.2', 'U1B.IN-'], F: [f, 'U1B.IN+'], V: ['U1.V+', 'U1B.V+', 'R4.1'], G: ['U1.V-', 'R4.2'] });
  const read = reading([chip('U1', 'LM358P'), chip('U1B', 'op-amp'), ...rs], nets('R2.2'));
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.wiresWrong, s.partsRead], [['U1: part LM358P, is LM324N'], 0, 5]);
  // A wire on the wrong input of the loose op-amp is still wrong.
  const wrong = score(reading([chip('U1', 'LM358P'), chip('U1B', 'op-amp'), ...rs], { ...nets('R2.2'), E: ['R3.2', 'U1B.IN+'], F: ['R2.2', 'U1B.IN-'] }), drawn, catalog);
  assert.equal(wrong.wiresWrong, 4);
  // As scored before: an extra part, and every wire of the chip wrong.
  const old = score(read, drawn, catalog, [], [], { before: true });
  assert.ok(old.parts.includes('extra part U1B (op-amp)') && old.wiresWrong > 6, `${old.parts} ${old.wiresWrong}`);
});

test("a chip read by its pin numbers, without a part number, is compared by number with the answer's chip", () => {
  const drawn = answer([chip('IC1', 'NE555'), r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }], { V: ['IC1.8', 'IC1.4', 'R1.1'], T: ['R1.2', 'IC1.6', 'IC1.2', 'R2.1'], G: ['IC1.1', 'R2.2'] });
  const read = reading([{ ref: 'IC1', kind: 'ic' }, r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }], { V: ['IC1.8', 'IC1.4', 'R1.1'], T: ['R1.2', 'IC1.6', 'IC1.2', 'R2.1'], G: ['IC1.1', 'R2.2'] });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.wiresWrong], [['IC1: part none, is NE555'], 0]);
  // A number on the wrong wire is still wrong.
  assert.equal(score(reading(read.parts, { V: ['IC1.8', 'R1.1'], T: ['R1.2', 'IC1.6', 'IC1.2', 'R2.1', 'IC1.4'], G: ['IC1.1', 'R2.2'] }), drawn, catalog).wiresWrong, 2);
  assert.ok(score(read, drawn, catalog, [], [], { before: true }).wiresWrong > 0);
});

test('alike parts named the other way round are paired by their wires, also where only one has a value drawn', () => {
  const cap = (ref: string, value?: string): Part => ({ ref, kind: 'capacitor-polarized', ...(value ? { value } : {}) });
  const rs = [r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }, { ref: 'R3', kind: 'resistor', value: '3k' }, { ref: 'R4', kind: 'resistor', value: '4k' }] as Part[];
  // C1 at the base has no value drawn, C2 at the collector is 22u. The read names them the other
  // way round and gives both 22u.
  const drawn = answer([cap('C1'), cap('C2', '22u'), ...rs], { BASE: ['R1.2', 'C1.+'], COL: ['R2.2', 'C2.+'], X: ['C1.-', 'R3.1'], Y: ['C2.-', 'R4.1'] });
  const read = reading([cap('C1', '22u'), cap('C2', '22u'), ...rs], { BASE: ['R1.2', 'C2.+'], COL: ['R2.2', 'C1.+'], X: ['C2.-', 'R3.1'], Y: ['C1.-', 'R4.1'] });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.wiresWrong], [[], 0]);
  assert.equal(score(read, drawn, catalog, [], [], { before: true }).wiresWrong, 8);
  // Values that are drawn are never swapped to make wires right: two capacitors put in each other's place are wrong.
  const both = answer([cap('C1', '10u'), cap('C2', '22u'), ...rs], { BASE: ['R1.2', 'C1.+'], COL: ['R2.2', 'C2.+'], X: ['C1.-', 'R3.1'], Y: ['C2.-', 'R4.1'] });
  const crossed = reading([cap('C1', '10u'), cap('C2', '22u'), ...rs], { BASE: ['R1.2', 'C2.+'], COL: ['R2.2', 'C1.+'], X: ['C2.-', 'R3.1'], Y: ['C1.-', 'R4.1'] });
  assert.equal(score(crossed, both, catalog).wiresWrong, 8);
});

test('values written in other ways are the same value', () => {
  const one = (value: string): Part[] => [{ ref: 'BT1', kind: 'battery', value }, { ref: 'C1', kind: 'capacitor', value: '0,1uF' }, { ref: 'R1', kind: 'resistor', value: '4K7' }, { ref: 'D1', kind: 'diode', value: '1N4148' }];
  const nets = { A: ['BT1.+', 'C1.1', 'R1.1', 'D1.A'], B: ['BT1.-', 'C1.2', 'R1.2', 'D1.K'] };
  const drawn = answer(one('9V'), nets);
  for (const battery of ['9VDC', '9 V', '+9V', '9V DC']) {
    const read = reading([{ ref: 'BT1', kind: 'battery', value: battery }, { ref: 'C1', kind: 'capacitor', value: '0.1u' }, { ref: 'R1', kind: 'resistor', value: '4.7k' }, { ref: 'D1', kind: 'diode', value: '1n4148' }], nets);
    assert.deepEqual(score(read, drawn, catalog).parts, [], battery);
  }
  const old = reading([{ ref: 'BT1', kind: 'battery', value: '9VDC' }, ...one('9V').slice(1)], nets);
  assert.deepEqual(score(old, drawn, catalog, [], [], { before: true }).parts, ['BT1: value 9VDC, is 9V']);
  assert.deepEqual(score(reading(one('12VDC'), nets), drawn, catalog).parts, ['BT1: value 12VDC, is 9V']);
  // A resistor given by its colour bands has the value they spell.
  const tenK = answer([{ ref: 'R1', kind: 'resistor', value: '10k' }], { A: ['R1.1'], B: ['R1.2'] });
  const bands = reading([{ ref: 'R1', kind: 'resistor', value: 'Brown, Black, Orange' }], { A: ['R1.1'], B: ['R1.2'] });
  assert.deepEqual(score(bands, tenK, catalog).parts, []);
  assert.deepEqual(score(bands, tenK, catalog, [], [], { before: true }).parts, ['R1: value Brown, Black, Orange, is 10k']);
});

test("pieces of one chip read as boxes of their own, wired to none of each other's pins, are that chip", () => {
  const drawn = answer([chip('U1', 'SN74LS04N'), r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }], { A: ['R1.2', 'U1.1'], B: ['U1.2', 'U1.3'], Y: ['U1.4', 'R2.1'], V: ['U1.14', 'R1.1'], G: ['U1.7', 'R2.2'] });
  // Each box powered by the reading.
  const read = reading([chip('U1', 'SN74LS04N'), chip('U2', 'SN74LS04N'), r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }], {
    A: ['R1.2', 'U1.1A'], B: ['U1.1Y', 'U2.2A'], Y: ['U2.2Y', 'R2.1'], V: ['U1.VCC', 'U2.VCC', 'R1.1'], G: ['U1.GND', 'U2.GND', 'R2.2'],
  });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.wiresWrong, s.partsRead], [[], 0, 3]);
  // Two boxes wired to the same pin are two chips.
  const two = reading(read.parts, { A: ['R1.2', 'U1.1A'], B: ['U1.1Y', 'U2.1A'], Y: ['U2.1Y', 'R2.1'] });
  assert.ok(score(two, drawn, catalog).parts.includes('extra part U2 (SN74LS04N)'));
  assert.ok(score(read, drawn, catalog, [], [], { before: true }).parts.includes('extra part U2 (SN74LS04N)'));
});

test('an LED read for a diode is one part wrong, and two alike parts each read the wrong way round are two turns', () => {
  const pt = (ref: string): Part => ({ ref, kind: 'phototransistor' });
  const k = (ref: string): Part => ({ ref, kind: 'resistor', value: `${ref.slice(1)}k` });
  const drawn = answer([pt('PT1'), pt('PT2'), k('R1'), k('R2'), k('R3'), k('R4'), { ref: 'D1', kind: 'diode' }, { ref: 'LED1', kind: 'led' }], {
    A: ['R1.2', 'PT1.C'], B: ['PT1.E', 'R2.1'], C: ['R3.2', 'PT2.C'], D: ['PT2.E', 'R4.1'], E: ['R2.2', 'D1.A'], F: ['D1.K', 'LED1.A'], G: ['LED1.K', 'R4.2'],
  });
  const read = reading([pt('Q1'), pt('Q2'), k('R1'), k('R2'), k('R3'), k('R4'), { ref: 'D1', kind: 'led' }, { ref: 'D2', kind: 'led' }], {
    A: ['R1.2', 'Q1.E'], B: ['Q1.C', 'R2.1'], C: ['R3.2', 'Q2.E'], D: ['Q2.C', 'R4.1'], E: ['R2.2', 'D1.A'], F: ['D1.K', 'D2.A'], G: ['D2.K', 'R4.2'],
  });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.turns.length, s.wiresWrong], [['D1: kind led, is diode'], 2, 0]);
  assert.ok(score(read, drawn, catalog, [], [], { before: true }).parts.length >= 2);
});

test('a transistor read with all three legs moved round is one mistake', () => {
  const parts = (): Part[] => [chip('Q1', 'BC547'), r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }, { ref: 'R3', kind: 'resistor', value: '3k' }];
  const drawn = answer(parts(), { C: ['R1.2', 'Q1.C'], B: ['R2.2', 'Q1.B'], E: ['Q1.E', 'R3.1'] });
  const moved = reading(parts(), { C: ['R1.2', 'Q1.B'], B: ['R2.2', 'Q1.E'], E: ['Q1.C', 'R3.1'] });
  const s = score(moved, drawn, catalog);
  assert.deepEqual([s.turns, s.wiresWrong], [['Q1 has its base, collector and emitter on the wrong wires'], 0]);
  assert.equal(score(moved, drawn, catalog, [], [], { before: true }).wiresWrong, 6);
});

test('a part whose legs the Check screen asks to pick takes the choice the drawing has; a kind to pick is right once answered', () => {
  const parts = (): Part[] => [chip('Q1', '2N3904'), r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }, { ref: 'R3', kind: 'resistor', value: '3k' }];
  const drawn = answer(parts(), { C: ['R1.2', 'Q1.C'], B: ['R2.2', 'Q1.B'], E: ['Q1.E', 'R3.1'] });
  const legs = { pins: ['Q1.E', 'Q1.C'] as [string, string], note: 'Q1?', legs: [{ label: 'as shown', take: {} }, { label: 'turned', take: { C: 'E', E: 'C' } }] };
  const swapped = { ...reading(parts(), { C: ['R1.2', 'Q1.E'], B: ['R2.2', 'Q1.B'], E: ['Q1.C', 'R3.1'] }), doubts: [legs] };
  const s = score(swapped, drawn, catalog);
  assert.deepEqual([s.turns.length, s.asked.map((q) => q.keep), s.turnsAfter.length, s.wiresWrongAfter], [1, [false], 0, 0]);
  const right = score({ ...swapped, nets: reading(parts(), { C: ['R1.2', 'Q1.C'], B: ['R2.2', 'Q1.B'], E: ['Q1.E', 'R3.1'] }).nets }, drawn, catalog);
  assert.deepEqual(right.asked.map((q) => q.keep), [true]);

  const led = answer([{ ref: 'D1', kind: 'led' }, r('R1')], { A: ['R1.2', 'D1.A'] });
  const diode = reading([{ ref: 'D1', kind: 'diode' }, r('R1')], { A: ['R1.2', 'D1.A'] });
  const notes = ['D1 was read as a diode twice and an LED once. It is shown as a diode. Check it.'];
  const asked = questionsIn(diode, notes);
  assert.deepEqual(asked.kinds.map((k) => [k.name, ...k.kinds]), [['D1', 'diode', 'led']]);
  const k = score(diode, led, catalog, [], [], { kinds: asked.kinds });
  assert.deepEqual([k.parts, k.kindsAsked, k.partsCaught, k.partsAfter], [['D1: kind diode, is led (asked about)'], 1, 1, 0]);
  assert.equal(score(diode, led, catalog).partsAfter, 1);
});

test('an extra part the Check screen asks about is gone once answered; one nobody asked about stays', () => {
  const drawn = answer([r('R1')], { A: ['R1.1'], B: ['R1.2'] });
  const read = reading([r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }, { ref: 'R3', kind: 'resistor', value: '3k' }], { A: ['R1.1'], B: ['R1.2'] });
  const s = score(read, drawn, catalog, ['R2', 'R1']);
  assert.deepEqual([s.parts.length, s.partsAsked, s.partsCaught, s.partsAfter], [2, 2, 1, 1]);
  assert.match(s.parts.join('\n'), /extra part R2 .*\(asked about\)/);
});

test('a value the Check screen asks to pick is right once answered where the drawn one is a choice', () => {
  const caps = (c1: string): Part[] => [{ ref: 'C1', kind: 'capacitor-polarized', value: c1 }, { ref: 'C2', kind: 'capacitor-polarized', value: '10u' }, r('R1')];
  const nets = { A: ['R1.1', 'C1.+', 'C2.+'], B: ['R1.2', 'C1.-', 'C2.-'] };
  const drawn = answer(caps('470u'), nets);
  const read = reading(caps('470n'), nets);
  const s = score(read, drawn, catalog, [], [{ name: 'C1', seen: ['470n', '470u'] }, { name: 'C2', seen: ['10u', '10m'] }]);
  assert.deepEqual([s.parts.length, s.valuesAsked, s.partsCaught, s.partsAfter, s.valuesRight], [1, 2, 1, 0, ['C2']]);
  assert.match(s.parts[0], /C1: value 470n, is 470u \(asked about\)/);
  // Neither choice is the drawn value: still wrong after.
  assert.equal(score(read, drawn, catalog, [], [{ name: 'C1', seen: ['470n', '470m'] }]).partsAfter, 1);
  // The questions in a read's notes, while the part still has one of the values.
  const notes = ['C1 was read as 470n, which is unusual for an electrolytic capacitor. It may be 470u. Check it.', 'C2 was read as 1u once and 2u once. 1u is used. Check it.', 'Only one of the two reads saw R1. Remove it if it isn\'t on your schematic.'];
  const asked = questionsIn(read, notes);
  assert.deepEqual([asked.parts, asked.values.map((v) => [v.name, ...v.seen])], [['R1'], [['C1', '470n', '470u']]]);
});

test('a part number the Check screen proposes for one that is no part is right once answered where it is the drawn part', () => {
  const parts = (q: string): Part[] => [chip('Q1', q), chip('Q2', q), r('R1')];
  const nets = { C: ['R1.2', 'Q1.C', 'Q2.B'], E: ['Q1.E', 'Q2.E', 'R1.1'] };
  const drawn = answer(parts('BC547'), nets);
  const read = reading(parts('BC 5467'), nets);
  const notes = ["Q1 and Q2 are marked BC 5467, which isn't a part we know. It may be BC547. Check it."];
  const asked = questionsIn(read, notes);
  assert.deepEqual(asked.numbers.map((n) => [n.refs, n.near]), [[['Q1', 'Q2'], 'BC547']]);
  const s = score(read, drawn, catalog, [], [], { numbers: asked.numbers });
  assert.deepEqual([s.parts, s.numbersAsked, s.partsCaught, s.partsAfter], [['Q1: part BC 5467, is BC547 (asked about)', 'Q2: part BC 5467, is BC547 (asked about)'], 2, 2, 0]);
  assert.equal(score(read, drawn, catalog).partsAfter, 2);
  // Another part proposed than the drawn one catches nothing; a part no longer marked so isn't asked.
  assert.equal(score(read, drawn, catalog, [], [], { numbers: [{ refs: ['Q1', 'Q2'], near: 'BC548' }] }).partsAfter, 2);
  assert.deepEqual(questionsIn(reading(parts('BC547'), nets), notes).numbers, []);
});

test('a first sight is taken once, from the first read, with the code it was read with', () => {
  const doubt = { pins: ['U1.1A', 'U1.1B'] } as unknown as Doubt;
  const scored = (wires: number, caught = 0): Score => ({
    parts: [],
    partsRight: 0,
    partsAsked: 0,
    valuesAsked: 0,
    kindsAsked: 0,
    numbersAsked: 0,
    partsCaught: 0,
    valuesRight: [],
    partsAfter: 0,
    wires: [],
    wiresWrong: wires,
    supplies: [],
    asked: [...Array(caught)].map(() => ({ doubt, crossing: false, keep: false })).concat({ doubt, crossing: false, keep: true }),
    wiresWrongAfter: wires - caught,
    after: [],
    turns: [],
    turnsAfter: [],
    partsRead: 0,
  });

  const first = carried(undefined, 'aaa');
  assert.deepEqual(first, { code: 'aaa' });
  assert.ok(awaitsFirstSight(first, 'aaa'));
  const sight = firstSightOf(first, 'aaa', scored(3, 1), '2026-12-07');
  assert.deepEqual(sight, { code: 'aaa', date: '2026-12-07', parts: 0, wires: 3, asked: 2, caught: 1, after: 2 });

  // Scored again after a fix, with the same code or another: the first sight stays as it was.
  const kept = { ...first, firstSight: sight };
  assert.equal(firstSightOf(kept, 'aaa', scored(0), '2026-12-08'), undefined);
  assert.equal(firstSightOf(kept, 'bbb', scored(0), '2026-12-08'), undefined);
  // The answer written only after the code changed: the code may have been fixed for this photo.
  assert.equal(firstSightOf(first, 'bbb', scored(0), '2026-12-08'), undefined);

  // Read again (--fresh): the first sight goes with it, and a photo read before without one never gets one.
  assert.deepEqual(carried(kept, 'bbb'), { firstSight: sight });
  assert.deepEqual(carried(first, 'aaa'), {});
  assert.equal(firstSightOf(carried(first, 'aaa'), 'aaa', scored(0), '2026-12-08'), undefined);
  // A read kept from before first sights were kept.
  assert.equal(firstSightOf({}, 'aaa', scored(0), '2026-12-08'), undefined);
});

test('a part read the wrong way round beside a resistor is one turn, and the question about it catches it', () => {
  const diode: Part = { ref: 'D1', kind: 'diode' };
  const parts = [diode, r('R1'), chip('Q1', '2N3904')];
  const drawn = answer(parts, { V: ['D1.A', 'R1.1'], C: ['D1.K', 'R1.2', 'Q1.C'] });
  const read = reading([diode, r('R1'), chip('Q1', '2N3904')], { V: ['D1.K', 'R1.1'], C: ['D1.A', 'R1.2', 'Q1.C'] });
  const turn = { pins: ['D1.A', 'D1.K'] as [string, string], note: 'Which way round?', turn: true as const };
  const s = score({ ...read, doubts: [turn] }, drawn, catalog);
  assert.deepEqual([s.turns, s.wiresWrong, s.asked.map((q) => q.keep), s.turnsAfter, s.wiresWrongAfter], [['D1 is the wrong way round'], 0, [false], [], 0]);
});

test('supplies the read has on a wire the drawing gives no voltage are counted apart', () => {
  const parts = [r('R1'), r('R2'), { ref: 'R3', kind: 'resistor', value: '2k' } as Part];
  const wires = { VCC: ['R1.1', 'R2.1'], MID: ['R1.2', 'R3.1'], LOW: ['R2.2', 'R3.2'] };
  const read = { ...reading(parts, wires), supplies: [{ net: 'VCC', volts: 5 }, { net: 'LOW', volts: 0 }] };
  const bare = score(read, answer(parts, wires), catalog);
  assert.deepEqual([bare.supplies, bare.suppliesAdded], [[], ['VCC (5 V) on R1.1 R2.1', 'LOW (0 V) on R2.2 R3.2']]);
  // A wire named for its voltage gives it, and so does a supply of the answer; another voltage there is said as before.
  const named = { ...answer(parts, { VCC: wires.VCC, MID: wires.MID, GND: wires.LOW }), supplies: [{ net: 'VCC', volts: 9 }] };
  const s = score(read, named, catalog);
  assert.deepEqual([s.supplies, s.suppliesAdded], [['VCC read as 5 V, is 9 V'], []]);
});

test("a regulator box read without a part number is scored by the names at its legs: VI and VO are the answer's IN and OUT", () => {
  const rs = [r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }] as Part[];
  const drawn = answer([chip('U1', 'LM7805'), ...rs], { IN: ['R1.2', 'U1.1'], G: ['U1.2', 'R2.2'], OUT: ['U1.3', 'R2.1'] });
  const read = reading([{ ref: 'U1', kind: 'ic' }, ...rs], { IN: ['R1.2', 'U1.VI'], G: ['U1.GND', 'R2.2'], OUT: ['U1.VO', 'R2.1'] });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.wiresWrong], [['U1: part none, is LM7805'], 0]);
  // A name on the wrong wire is still wrong, and as scored before the names count for nothing.
  assert.equal(score(reading(read.parts, { IN: ['R1.2', 'U1.VO'], G: ['U1.GND', 'R2.2'], OUT: ['U1.VI', 'R2.1'] }), drawn, catalog).wiresWrong, 4);
  assert.equal(score(read, drawn, catalog, [], [], { before: true }).wiresWrong, 4);
});

test("a push button's legs are joined in pairs inside it: a read with one leg of each pair is the drawing's four", () => {
  const rs = [r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }] as Part[];
  const drawn = answer([chip('S1', 'B3F-1000'), ...rs], { A: ['R1.2', 'S1.1', 'S1.2'], B: ['S1.3', 'S1.4', 'R2.1'] });
  assert.equal(score(reading([chip('S1', 'B3F-1000'), ...rs], { A: ['R1.2', 'S1.1'], B: ['S1.3', 'R2.1'] }), drawn, catalog).wiresWrong, 0);
  assert.equal(score(reading([chip('S1', 'B3F-1000'), ...rs], { A: ['R1.2', 'S1.2'], B: ['S1.4', 'R2.1'] }), drawn, catalog).wiresWrong, 0);
  // The two sides on one wire is still wrong.
  assert.ok(score(reading([chip('S1', 'B3F-1000'), ...rs], { A: ['R1.2', 'S1.1', 'S1.3', 'R2.1'] }), drawn, catalog).wiresWrong > 0);
});

test('a potentiometer whose wiper is joined to an end is the same variable resistor, whichever end that is', () => {
  const rs = [r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }] as Part[];
  const drawn = answer([chip('RV1', '3296W'), ...rs], { A: ['R1.2', 'RV1.3', 'RV1.W'], B: ['RV1.1', 'R2.1'] });
  assert.equal(score(reading([chip('RV1', '3296W'), ...rs], { A: ['R1.2', 'RV1.1'], B: ['RV1.W', 'RV1.3', 'R2.1'] }), drawn, catalog).wiresWrong, 0);
  // Its wiper on a wire of its own is another circuit.
  assert.ok(score(reading([chip('RV1', '3296W'), ...rs], { A: ['R1.2', 'RV1.3'], B: ['RV1.1', 'R2.1'], C: ['RV1.W'] }), drawn, catalog).wiresWrong > 0);
});

// cw2-03: two slide switches, two transistors and two 1k resistors, all named as on the drawing,
// each switch read with its legs 1 and 3 the other way round. The transistors are of two types here,
// which keeps the test quick: two alike transistors without a type are tried every way round.
const gate = (): { drawn: ReturnType<typeof answer>; parts: Part[] } => {
  const parts: Part[] = [
    { ref: 'BAT2', kind: 'battery', value: '9V' },
    chip('U2', 'LM7805'),
    { ref: 'R6', kind: 'resistor', value: '220' },
    { ref: 'D1', kind: 'led' },
    chip('T4', 'BC547'),
    chip('S4', 'EG1218'),
    chip('T1', '2N3904'),
    chip('S1', 'EG1218'),
    r('R2'),
    r('R1'),
  ];
  const drawn = answer(parts, {
    P: ['BAT2.+', 'U2.IN'], VO: ['U2.OUT', 'R6.1', 'R2.2', 'R1.1'], LA: ['R6.2', 'D1.A'], LK: ['D1.K', 'T4.E'], MID: ['T4.C', 'T1.E'],
    B4: ['T4.B', 'S4.COM'], S4UP: ['S4.1', 'R2.1'], B1: ['T1.B', 'S1.COM'], S1UP: ['S1.1', 'R1.2'], M: ['BAT2.-', 'U2.GND', 'S4.3', 'T1.C', 'S1.3'],
  });
  return { drawn, parts };
};

test('alike parts the read names as the drawing does keep those names where that leaves fewer mistakes', () => {
  const { drawn, parts } = gate();
  const read = reading(parts, {
    P: ['BAT2.+', 'U2.IN'], VO: ['U2.OUT', 'R6.1', 'R2.1', 'R1.1'], LA: ['R6.2', 'D1.A'], LK: ['D1.K', 'T4.E'], MID: ['T4.C', 'T1.E'],
    B4: ['T4.B', 'S4.COM'], N6: ['S4.3', 'R2.2'], B1: ['T1.B', 'S1.COM'], N7: ['S1.3', 'R1.2'], M: ['BAT2.-', 'U2.GND', 'S4.1', 'S1.1', 'T1.C'],
  });
  const s = score(read, drawn, catalog);
  assert.deepEqual([s.parts, s.wiresWrong, s.turns], [[], 0, []]);
});

test("each switch's middle leg asked about takes the wire the drawing has, and the parts are taken anew once answered", () => {
  const { drawn, parts } = gate();
  // Both middle legs read on the minus wire.
  const read = reading(parts, {
    P: ['BAT2.+', 'U2.IN'], VO: ['U2.OUT', 'R6.1', 'R2.1', 'R1.1'], LA: ['R6.2', 'D1.A'], LK: ['D1.K', 'T4.E'], MID: ['T4.C', 'T1.E'],
    B4: ['T4.B', 'S4.1'], N6: ['S4.3', 'R2.2'], B1: ['T1.B', 'S1.1'], N7: ['S1.3', 'R1.2'], M: ['BAT2.-', 'U2.GND', 'S4.COM', 'S1.COM', 'T1.C'],
  });
  const middle = (ref: string): Doubt => ({
    pins: [`${ref}.1`, `${ref}.3`],
    note: `The middle leg of ${ref}?`,
    legs: [
      { label: 'as shown', take: {} },
      { label: 'leg 1', take: { 1: 'COM', COM: '1' } },
      { label: 'leg 3', take: { 3: 'COM', COM: '3' } },
    ],
  });
  const s = score({ ...read, doubts: [middle('S4'), middle('S1')] }, drawn, catalog);
  assert.ok(s.wiresWrong > 0);
  assert.deepEqual([s.asked.map((q) => q.keep), s.wiresWrongAfter, s.turnsAfter], [[false, false], 0, []]);
});
