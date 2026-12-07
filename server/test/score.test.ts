import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import { CIRCUIT_FORMAT } from '../../core/src/circuit.ts';
import type { Circuit, Doubt, Part } from '../../core/src/circuit.ts';
import { loadCatalogEntries } from '../../core/test/helpers.ts';
import { awaitsFirstSight, carried, firstSightOf, parseAnswer, score } from '../score.ts';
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

test('a first sight is taken once, from the first read, with the code it was read with', () => {
  const doubt = { pins: ['U1.1A', 'U1.1B'] } as unknown as Doubt;
  const scored = (wires: number, caught = 0): Score => ({
    parts: [],
    partsRight: 0,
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
