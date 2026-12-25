// What a chip runs from is asked where nothing on the schematic says it, once, with the voltages it
// can take, and the answer wires its power pins.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askPower, givePower } from '../src/ask-power.ts';
import type { PowerAsk } from '../src/ask-power.ts';
import { withBoardPower } from '../src/boards.ts';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

function circuit(supplies: Record<string, number>, parts: string[], nets: Record<string, string>, names: Record<string, string> = {}): Circuit {
  return {
    format: 'circuitplan/circuit@0',
    title: 'Test',
    supplies: Object.entries(supplies).map(([net, volts]) => ({ net, volts })),
    parts: parts.map((line) => {
      const [ref, kind, value] = line.split(' ');
      return kind === 'ic' ? { ref, kind, part: value } : { ref, kind: kind as Circuit['parts'][number]['kind'], ...(value ? { value } : {}) };
    }),
    nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(' ') })),
    ...(Object.keys(names).length ? { terminals: Object.entries(names).map(([name, pin]) => ({ name, pin })) } : {}),
  };
}
const said = (ask: PowerAsk | undefined) => ask && [ask.refs.join(), ask.way, ...ask.choices.map((x) => `${x.plus}/${x.minus}`)].join(' ');
const voltsAt = (c: Circuit, pin: string) => {
  const x = withBoardPower(c, catalog);
  return x.supplies.find((s) => s.net === x.nets.find((n) => n.pins.includes(pin))?.name)?.volts;
};
const unpowered = (c: Circuit) => electricalChecks(c, catalog).filter((x) => x.code === 'CHIP_UNPOWERED');

// An amplifier as a textbook draws it: `plus` is what its + input is on.
const amp = (chip: string, supplies: Record<string, number> = { GND: 0 }, plus = 'U1.IN1+ R3.1', more: Record<string, string> = {}, names: Record<string, string> = {}, extra: string[] = []) =>
  circuit(supplies, [`U1 ic ${chip}`, 'R1 resistor 10k', 'R2 resistor 100k', 'R3 resistor 10k', ...extra], { ...(plus ? { P: plus } : {}), M: 'U1.IN1- R1.2 R2.1', OUT: 'U1.OUT1 R2.2', GND: 'R1.1 R3.2', ...more }, names);

test('an op-amp with no supply pins drawn is asked what it runs from, and the answer wires both', () => {
  const c = amp('LM358P');
  const ask = askPower(c, catalog)!;
  assert.equal(said(ask), 'U1 pair 9/0 12/-12');
  const one = givePower(c, catalog, ask, ask.choices[0]);
  assert.deepEqual([voltsAt(one, 'U1.V+'), voltsAt(one, 'U1.V-')], [9, 0]);
  const two = givePower(c, catalog, ask, ask.choices[1]);
  assert.deepEqual([voltsAt(two, 'U1.V+'), voltsAt(two, 'U1.V-')], [12, -12]);
  for (const x of [one, two]) {
    assert.equal(askPower(x, catalog), undefined);
    assert.deepEqual(unpowered(x), []);
    assert.deepEqual([...validateCircuit(x, catalog), ...supplyIssues(x, catalog)], []);
  }
});

test('plus and minus come first where the schematic shows it needs both', () => {
  // An input straight on ground, or the name V- at the pin.
  assert.equal(said(askPower(amp('LM358P', { GND: 0 }, '', { GND: 'R1.1 U1.IN1+ R3.2' }), catalog)), 'U1 pair 12/-12 9/0');
  const named = amp('LM358P', { GND: 0 }, undefined, {}, { VCC: 'U1.V+', VEE: 'U1.V-' });
  const ask = askPower(named, catalog)!;
  assert.equal(said(ask), 'U1 pair 12/-12 9/0');
  // The names said it was a supply. Now it is one, so no signal is to be connected there.
  assert.deepEqual(givePower(named, catalog, ask, ask.choices[0]).terminals, []);
});

test('only voltages the chip takes are offered', () => {
  // The LM741 needs 20 V from end to end; the MCP6002 takes 6 V at most.
  assert.equal(said(askPower(circuit({ GND: 0 }, ['U1 ic LM741CN', 'R1 resistor 1k'], { GND: 'R1.1', A: 'R1.2 U1.IN+' }), catalog)), 'U1 pair 12/-12 24/0');
  assert.match(said(askPower(circuit({ GND: 0 }, ['U1 ic MCP6002-I-P', 'R1 resistor 1k'], { GND: 'R1.1' }), catalog))!, /^U1 pair 5\/0$/);
  for (const entry of catalog.entries()) {
    const c = circuit({ GND: 0 }, [`U1 ic ${entry.id}`, 'R1 resistor 1k'], { GND: 'R1.1' });
    const ask = askPower(c, catalog);
    const range = entry.limits?.supplyVolts;
    for (const x of ask?.choices ?? []) {
      if (range) assert.ok(x.plus - x.minus >= (range.min ?? 0) && x.plus - x.minus <= range.max, `${entry.id} ${x.plus}/${x.minus}`);
      const given = givePower(c, catalog, ask!, x);
      assert.deepEqual(electricalChecks(given, catalog).filter((y) => /^CHIP_(OVER|UNDER|SUPPLY_REV)/.test(y.code)), [], entry.id);
      assert.equal(askPower(given, catalog), undefined, entry.id);
    }
  }
});

test('the voltages the circuit has are offered, a battery and a board among them', () => {
  const two = amp('LM358P', { V5: 5, V12: 12, GND: 0 }, undefined, { V5: 'R3.1', V12: 'R9.1', X: 'R9.2 D9.A' }, {}, ['R9 resistor 1k', 'D9 led red']);
  assert.equal(said(askPower(two, catalog)), 'U1 pair 12/0 5/0');
  assert.equal(said(askPower(amp('LM358P', { VP: 9, VN: -9, GND: 0 }, undefined, { VP: 'R9.1', VN: 'R9.2' }, {}, ['R9 resistor 10k']), catalog)), 'U1 pair 9/-9 9/0');
  const battery = (value: string) => circuit({}, ['U1 ic NE555P', `BT1 battery ${value}`, 'R1 resistor 1k', 'D1 led red'], { A: 'BT1.+ R1.1', B: 'R1.2 D1.A', C: 'D1.K BT1.-' });
  const c = battery('6V');
  const ask = askPower(c, catalog)!;
  assert.equal(said(ask), 'U1 plus 6/0');
  const given = givePower(c, catalog, ask, ask.choices[0]);
  // On the battery's own wires, not on a supply beside it.
  assert.deepEqual(given.supplies, []);
  assert.ok(given.nets.find((n) => n.pins.includes('BT1.+'))!.pins.includes('U1.VCC'));
  assert.ok(given.nets.find((n) => n.pins.includes('BT1.-'))!.pins.includes('U1.GND'));
  // Without its voltage yet, that comes first: the build waits for it.
  assert.equal(askPower(battery(''), catalog), undefined);
});

test('one question for all the chips one answer powers, and only for what nothing feeds', () => {
  const both = circuit({ GND: 0 }, ['U1 ic LM358P', 'U2 ic NE555P', 'R1 resistor 1k'], { GND: 'R1.1' });
  const ask = askPower(both, catalog)!;
  assert.equal(said(ask), 'U1,U2 pair 9/0 12/-12');
  const given = givePower(both, catalog, ask, { plus: 12, minus: -12 });
  assert.deepEqual(['U1.V+', 'U1.V-', 'U2.VCC', 'U2.GND'].map((p) => voltsAt(given, p)), [12, -12, 12, 0]);
  // A 3.3 V part and an LM741 can't run from one voltage: one after the other.
  const apart = circuit({ GND: 0 }, ['U1 ic LM741CN', 'U2 ic MCP6002-I-P', 'R1 resistor 1k'], { GND: 'R1.1' });
  assert.deepEqual(askPower(apart, catalog)!.refs, ['U1']);
  assert.deepEqual(askPower(apart, catalog, { refs: ['U1'] })!.refs, ['U2']);
  // Its plus pin is wired: only where the minus pin goes is asked.
  const minus = amp('LM358P', { VCC: 9, GND: 0 }, undefined, { VCC: 'U1.V+' });
  assert.equal(said(askPower(minus, catalog)), 'U1 minus 9/0 9/-9');
  assert.equal(voltsAt(givePower(minus, catalog, askPower(minus, catalog)!, { plus: 9, minus: 0 }), 'U1.V-'), 0);
});

test('not asked where a wire leads on, where its own question asks, or where the catalog says too little', () => {
  // Fed through a resistor: its voltage is the circuit's business.
  assert.equal(askPower(amp('LM358P', { V9: 9, GND: 0 }, undefined, { V9: 'R9.1', S: 'U1.V+ R9.2', GND: 'R1.1 R3.2 U1.V-' }, {}, ['R9 resistor 100']), catalog), undefined);
  // On a wire marked V+ whose voltage is asked for by that name.
  const marked = circuit({ GND: 0 }, ['U1 ic LM358P', 'U2 ic LM358P', 'R1 resistor 1k'], { GND: 'R1.1 U1.V- U2.V-', 'V+': 'U1.V+ U2.V+' });
  assert.equal(askPower(marked, catalog, { wires: ['V+'] }), undefined);
  assert.deepEqual(askPower(marked, catalog)!.refs, ['U1', 'U2']);
  // Two supply pins that do different things, a minus supply beside a ground, a part not in the list.
  for (const part of ['L293DNE', 'LM7905CT', 'NOT-A-PART']) assert.equal(askPower(circuit({ GND: 0 }, [`U1 ic ${part}`, 'R1 resistor 1k'], { GND: 'R1.1' }), catalog), undefined, part);
});

test('a chip whose power pin is on no wire is always asked about or found', () => {
  for (const entry of catalog.entries()) {
    if (entry.family && entry.family !== 'sensor' && entry.family !== 'regulator') continue;
    const power = entry.pins.filter((p) => p.type === 'supply' || p.type === 'negative-supply');
    const rest = entry.pins.find((p) => !power.includes(p) && p.type !== 'nc' && p.type !== 'ground')!;
    if (!power.length || !rest) continue;
    for (const names of [{}, Object.fromEntries(power.map((p) => [`N ${p.name}`, `U1.${p.name}`]))]) {
      const c = circuit({ GND: 0 }, [`U1 ic ${entry.id}`, 'R1 resistor 1k'], { GND: 'R1.1', A: `R1.2 U1.${rest.name}` }, names);
      const found = unpowered(c);
      for (const p of power) assert.ok(found.some((x) => x.message.includes(`pin ${p.number} (`)), `${entry.id} ${p.name}`);
    }
  }
});

test('a rail with no name and no voltage anywhere is asked about by its chip', () => {
  // cghd-d6-c71: the 555 and two resistors on one wire, and nothing in the circuit gives a voltage.
  const parts = ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 1k', 'C1 capacitor 10n'];
  const nets = { V: 'U1.VCC U1.RESET R1.1 R2.1', D: 'U1.DISCH R1.2', T: 'U1.TRIG U1.THRES R2.2 C1.1', GND: 'U1.GND C1.2' };
  const c = circuit({ GND: 0 }, parts, nets);
  const ask = askPower(c, catalog)!;
  assert.equal(said(ask), 'U1 plus 9/0 5/0 12/0');
  const given = givePower(c, catalog, ask, ask.choices[0]);
  assert.deepEqual(['U1.VCC', 'U1.RESET', 'R1.1', 'R2.1'].map((p) => voltsAt(given, p)), [9, 9, 9, 9]);
  // With a voltage in the circuit, a resistor may lead to it; so may one that ends at a name.
  assert.equal(askPower(circuit({ V9: 9, GND: 0 }, [...parts, 'R3 resistor 1k'], { ...nets, V: `${nets.V} R3.1`, V9: 'R3.2' }), catalog), undefined);
  assert.equal(askPower(circuit({ GND: 0 }, [...parts, 'R3 resistor 1k'], { ...nets, V: `${nets.V} R3.1` }, { VIN: 'R3.2' }), catalog), undefined);
  // Fed through a diode or a transistor's emitter.
  assert.equal(askPower(circuit({ GND: 0 }, [...parts, 'D1 diode 1N4007'], { ...nets, V: `${nets.V} D1.K` }), catalog), undefined);
});
