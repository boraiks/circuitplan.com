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
  // Read with a plus, it has to be the right way round.
  const backwards = reading([{ ref: 'C1', kind: 'capacitor-polarized', value: '10u' }, r('R1'), { ref: 'R2', kind: 'resistor', value: '2k' }], { A: ['R1.2', 'C1.+'], B: ['C1.-', 'R2.1'] });
  assert.equal(score(backwards, drawn, catalog).wiresWrong, 4);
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
  assert.deepEqual([s.wiresWrong, s.asked.map((q) => q.keep), s.wiresWrongAfter], [4, [false], 0]);
  const right = { ...reading(parts(), { A: ['R1.2', 'C1.-'], B: ['C1.+', 'R2.1'] }), doubts: [turn] };
  const t = score(right, drawn, catalog);
  assert.deepEqual([t.wiresWrong, t.asked.map((q) => q.keep), t.wiresWrongAfter], [0, [true], 0]);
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
  const notes = ['C1 was read as 470n, which is unusual for an electrolytic capacitor; it may be 470u. Check it.', 'C2 was read as 1u once and 2u once; 1u is used. Check it.', 'Only one of the two reads saw R1. Remove it if it isn\'t on your schematic.'];
  const asked = questionsIn(read, notes);
  assert.deepEqual([asked.parts, asked.values.map((v) => [v.name, ...v.seen])], [['R1'], [['C1', '470n', '470u']]]);
});

test('a first sight is taken once, from the first read, with the code it was read with', () => {
  const doubt = { pins: ['U1.1A', 'U1.1B'] } as unknown as Doubt;
  const scored = (wires: number, caught = 0): Score => ({
    parts: [],
    partsRight: 0,
    partsAsked: 0,
    valuesAsked: 0,
    partsCaught: 0,
    valuesRight: [],
    partsAfter: 0,
    wires: [],
    wiresWrong: wires,
    supplies: [],
    asked: [...Array(caught)].map(() => ({ doubt, crossing: false, keep: false })).concat({ doubt, crossing: false, keep: true }),
    wiresWrongAfter: wires - caught,
    after: [],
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
