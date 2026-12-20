// Correct circuits the electrical checks must leave alone, each beside the mistake that still has
// to be caught. The circuits are cut down from real schematics.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { askVolts, bareSupplies } from '../src/compare.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// A circuit from short lines: parts as "R1 resistor 1k" or "Q1 ic BC547", nets as "R1.2 Q1.B".
function circuit(supplies: Record<string, number>, parts: string[], nets: Record<string, string>, more: Partial<Circuit> = {}): Circuit {
  return {
    format: 'circuitplan/circuit@0',
    title: 'Test',
    supplies: Object.entries(supplies).map(([net, volts]) => ({ net, volts })),
    parts: parts.map((line) => {
      const [ref, kind, value] = line.split(' ');
      return kind === 'ic' ? { ref, kind, part: value } : { ref, kind: kind as Circuit['parts'][number]['kind'], ...(value ? { value } : {}) };
    }),
    nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(' ') })),
    ...more,
  };
}
const found = (c: Circuit, code: string) => electricalChecks(c, catalog).filter((r) => r.code === code);

// A 555 astable whose supply pin is on whatever `vcc` holds.
const astable = (vcc: string, more: Partial<Circuit> = {}, supplies: Record<string, number> = { GND: 0 }, parts: string[] = []) =>
  circuit(supplies, ['U1 ic NE555P', 'R1 resistor 10k', 'R2 resistor 100k', 'C1 capacitor 10n', ...parts], { ...(vcc ? { VCC: vcc } : {}), D: 'R1.2 U1.DISCH R2.1', T: 'R2.2 U1.TRIG U1.THRES C1.1', GND: 'U1.GND C1.2' }, more);

test('a chip power pin wired to a supply whose voltage is not known is not said to be loose', () => {
  // On a rail named VCC or Ucc with no voltage printed (cw2-01, cw1-04).
  assert.deepEqual(found(astable('U1.VCC U1.RESET R1.1'), 'CHIP_UNPOWERED'), []);
  // On a battery whose voltage isn't written yet (cw1-02).
  assert.deepEqual(found(astable('U1.VCC U1.RESET R1.1 B1.+', {}, { GND: 0 }, ['B1 battery']), 'CHIP_UNPOWERED'), []);
  // An op-amp whose supply pins only carry the names V+ and V- (cw1-14, cghd-d7-c78), or that is fed
  // through the emitter of a transistor with no part number (cghd-d20-c232).
  const amp = (more: Partial<Circuit>, nets: Record<string, string> = {}) =>
    circuit({ GND: 0 }, ['U1 ic UA741CP', 'R1 resistor 10k', 'R2 resistor 100k', 'Q1 ic transistor', 'Q2 ic transistor'], { IN: 'R1.2 U1.IN- R2.1', OUT: 'U1.OUT R2.2', GND: 'U1.IN+', ...nets }, more);
  assert.deepEqual(found(amp({ terminals: [{ name: 'V+', pin: 'U1.VCC+' }, { name: 'V-', pin: 'U1.VCC-' }] }), 'CHIP_UNPOWERED'), []);
  assert.deepEqual(found(amp({}, { P: 'Q1.E U1.VCC+', M: 'Q2.E U1.VCC-' }), 'CHIP_UNPOWERED'), []);
});

test('a chip power pin with no wire, or one only to its own pins, still is', () => {
  const loose = found(astable(''), 'CHIP_UNPOWERED');
  assert.deepEqual(
    loose.map((r) => r.message),
    ["U1 pin 8 (VCC) has no wire. It goes to the supply; the chip won't work without it."],
  );
  const own = found(astable('U1.VCC U1.RESET'), 'CHIP_UNPOWERED');
  assert.deepEqual(
    own.map((r) => r.message),
    ["U1 pin 8 (VCC) has no wire except to other pins of U1. It goes to the supply; the chip won't work without it."],
  );
  // A regulator's input too.
  const reg = circuit({ VCC: 9, GND: 0 }, ['U1 ic LM7805CT', 'C1 capacitor 100n'], { OUT: 'U1.OUT C1.1', GND: 'U1.GND C1.2' });
  assert.match(found(reg, 'CHIP_UNPOWERED')[0].message, /^U1 pin 1 \(IN\) has no wire\. The supply goes there/);
});

test('a supply rail named the European way is asked for its voltage', () => {
  // cw1-04: the 555 is on a wire marked Ucc.
  const c = astable('U1.VCC U1.RESET R1.1', { terminals: [{ name: 'Ucc', pin: 'R1.1' }] });
  assert.deepEqual(bareSupplies(askVolts({ circuit: c, notes: [], unclear: 0 }, catalog).notes).map((d) => d.name), ['Ucc']);
});

test('only the gates drawn are checked for open inputs, and they are named as drawn', () => {
  // cghd-d10-c116: an AND gate drawn with its inputs going nowhere, built with a 74LS08. Its second
  // gate wasn't drawn; a wire on its output doesn't make it one.
  const c = circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74LS08N', 'U2 ic SN74LS32N'], { N1: 'U1.1Y U2.1A', N2: 'U1.2Y U2.1B', VCC: 'U1.VCC U2.VCC', GND: 'U1.GND U2.GND' }, {
    layout: { parts: { U1: { x: 100, y: 100 }, U2: { x: 200, y: 100 } }, units: { U1: [{ unit: 1, gate: 'and', x: 100, y: 100 }], U2: [{ unit: 1, gate: 'or', x: 200, y: 100 }] } },
  });
  assert.deepEqual(
    found(c, 'INPUT_FLOATING').map((r) => r.message),
    ['1 (1A)', '2 (1B)'].map((pin) => `U1A, an AND gate, has an input that goes nowhere: pin ${pin}. On the breadboard, join it to a switch with a resistor, or to the supply or ground. Left open, the gate may give the wrong output.`),
  );
  // Drawn as a chip, every gate in use counts.
  assert.equal(found({ ...c, layout: undefined }, 'INPUT_FLOATING').length, 4);
});

test('a relay or buzzer on the wrong voltage is named with the part it is built with, and says what to get', () => {
  // cw2-10: a relay with no part number on 12 V is built with the 5 V G5V-2; still a danger to build so.
  const relay = circuit({ VCC: 12, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'R1 resistor 1k'], { VCC: 'K1.COIL1 D1.K', C: 'K1.COIL2 D1.A Q1.C', B: 'Q1.B R1.2', GND: 'Q1.E' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  const coil = found(relay, 'RELAY_COIL_VOLTAGE');
  assert.deepEqual(coil.map((r) => `${r.severity}: ${r.message}`), ['danger: The coil of K1 (G5V-2 DC5) takes at most 6 V, and this circuit gives it 12 V when Q1 turns on. Use a relay with a 12 V coil.']);
  const buzzer = circuit({ VCC: 9, GND: 0 }, ['BZ1 ic AI-1223-TWT-5V-2-R'], { VCC: 'BZ1.+', GND: 'BZ1.-' });
  assert.deepEqual(found(buzzer, 'BUZZER_VOLTAGE').map((r) => r.message), ['BZ1 (AI-1223-TWT-5V-2-R) takes 3 to 7 V, and this circuit gives it 9 V. Use a buzzer made for 9 V.']);
});

test('a relay driven by a ULN2003 with COM on the coil supply needs no diode of its own', () => {
  // cw1-13: the diodes inside the ULN2003 go to its COM pin.
  const driven = (com: boolean) =>
    circuit({ '+12V': 12, GND: 0 }, ['U1 ic ULN2003AN', 'K1 ic G5V-2', 'R1 resistor 2k'], { '+12V': `K1.COIL2${com ? ' U1.COM' : ''}`, C: 'U1.1C K1.COIL1', B: 'U1.1B R1.2', GND: 'U1.E' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  assert.deepEqual(found(driven(true), 'RELAY_NO_DIODE'), []);
  assert.match(found(driven(false), 'RELAY_NO_DIODE')[0].message, /U1 has that diode inside: wire its pin 9 \(COM\) to the supply of the coil\.$/);
  // Driven by a plain transistor, the diode is still asked for.
  const plain = circuit({ VCC: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'R1 resistor 1k'], { VCC: 'K1.COIL1', C: 'K1.COIL2 Q1.C', B: 'Q1.B R1.2', GND: 'Q1.E' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  assert.match(found(plain, 'RELAY_NO_DIODE')[0].message, /Put a diode such as a 1N4148 across the coil/);
});

test('an LED a closed button shorts is not said to stay dark', () => {
  // cw2-12: pressed, the button shorts the LED and its resistor; let go, the LED lights through the
  // igniter on J1. Its value says "light", which is no colour.
  const c = circuit({}, ['S1 ic B3F-1000', 'D1 led light', 'R1 resistor 300', 'BT1 battery 9V'], { N1: 'S1.1 D1.A BT1.+', N2: 'D1.K R1.1', J1: 'S1.3 R1.2', N3: 'BT1.-' }, { terminals: [{ name: 'J1 pin 1', pin: 'S1.3' }] });
  assert.deepEqual(found(c, 'LED_TOO_LITTLE_VOLTAGE'), []);
});

test('an LED that gets too little with every switch as it may be still does, and only a colour is said as one', () => {
  const low = circuit({ VCC: 1.5, GND: 0 }, ['R1 resistor 100', 'D1 led light'], { VCC: 'R1.1', X: 'R1.2 D1.A', GND: 'D1.K' });
  assert.deepEqual(found(low, 'LED_TOO_LITTLE_VOLTAGE').map((r) => r.message), ['D1 needs about 1.6 V before it lights at all, and this circuit gives it 1.5 V at most. It will stay dark, or glow only very faintly.']);
  // A button that shorts it when pressed, while it still gets too little when the button is up.
  const shorted = circuit({ VCC: 1.5, GND: 0 }, ['R1 resistor 100', 'D1 led red', 'S1 ic B3F-1000'], { VCC: 'R1.1', X: 'R1.2 D1.A S1.1', GND: 'D1.K S1.3' });
  assert.equal(found(shorted, 'LED_TOO_LITTLE_VOLTAGE').length, 1);
});

test('a chip supply the wrong way round is a danger of its own', () => {
  // A 555 with its VCC and GND pins swapped.
  const c = circuit({ VCC: 9, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 10k', 'C1 capacitor 10n'], { VCC: 'U1.GND R1.1', T: 'R1.2 U1.TRIG U1.THRES U1.DISCH C1.1', GND: 'U1.VCC U1.RESET C1.2' });
  const said = electricalChecks(c, catalog).filter((r) => r.code === 'CHIP_SUPPLY_REVERSED' || r.code === 'CHIP_UNDERVOLTAGE');
  assert.deepEqual(said.map((r) => `${r.severity} ${r.code}: ${r.message}`), [
    'danger CHIP_SUPPLY_REVERSED: U1 (NE555P) gets its supply the wrong way round: pin 8 (VCC) is on 0 V and pin 1 (GND) on +9 V. Swap them, or the chip can be destroyed.',
  ]);
  // The right way round, nothing is said about its supply.
  const right = circuit({ VCC: 9, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 10k', 'C1 capacitor 10n'], { VCC: 'U1.VCC U1.RESET R1.1', T: 'R1.2 U1.TRIG U1.THRES U1.DISCH C1.1', GND: 'U1.GND C1.2' });
  assert.deepEqual(electricalChecks(right, catalog).filter((r) => r.code.startsWith('CHIP_')), []);
});

test('below the recommended supply is said as what the datasheet recommends', () => {
  // cw2-11: a 741 on one 9 V battery.
  const c = circuit({ VCC: 9, GND: 0 }, ['U1 ic LM741CN', 'R1 resistor 10k', 'R2 resistor 10k'], { VCC: 'U1.V+ R1.1', IN: 'R1.2 U1.IN+ R2.1', GND: 'U1.V- R2.2 U1.IN-' });
  const under = found(c, 'CHIP_UNDERVOLTAGE');
  assert.equal(under.length, 1);
  assert.match(under[0].message, /^The datasheet of U1 \(LM741CN\) recommends at least \d+ V, and this circuit gives it 9 V\. It may work less well below that\.$/);
  // A 555 on 3 V is still told.
  assert.equal(found(astable('U1.VCC U1.RESET R1.1', {}, { VCC: 3, GND: 0 }), 'CHIP_UNDERVOLTAGE').length, 1);
});

test('an LED fed by a transistor with no part number, whose collector has a resistor, needs none of its own', () => {
  // cw1-06: a two-transistor flasher. The LED gets the capacitor's charge through Q2, whose
  // collector side has R2 and R3.
  const c = circuit(
    { '+9V': 9, GND: 0 },
    ['R1 resistor 220k', 'R2 resistor 3k9', 'R3 resistor 3k9', 'C1 capacitor 150n', 'Q1 ic transistor', 'Q2 ic transistor', 'D1 led'],
    { '+9V': 'R1.1 R2.1', N1: 'R1.2 C1.1 Q1.E', N2: 'R2.2 R3.1 Q1.B Q2.C', N3: 'Q1.C Q2.B', N4: 'Q2.E D1.A', GND: 'C1.2 R3.2 D1.K' },
  );
  assert.deepEqual(found(c, 'LED_NO_RESISTOR'), []);
  // Its collector straight on the supply, nothing limits the LED.
  const bare = circuit({ VCC: 9, GND: 0 }, ['Q1 ic transistor', 'R1 resistor 10k', 'D1 led red'], { VCC: 'Q1.C R1.1', B: 'R1.2 Q1.B', E: 'Q1.E D1.A', GND: 'D1.K' });
  assert.equal(found(bare, 'LED_NO_RESISTOR').length, 1);
});

test('an open input and a hot resistor say what to do', () => {
  const reset = found(astable('U1.VCC R1.1', {}, { VCC: 9, GND: 0 }), 'INPUT_FLOATING');
  assert.deepEqual(reset.map((r) => r.message), ['U1 pin 4 (RESET) has no wire. Join it to the supply, as pin 8 is: the NE555P only runs while it is high.']);
  const gate = circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74LS00N', 'R1 resistor 10k'], { VCC: 'U1.VCC R1.1', IN: 'R1.2 U1.1A', GND: 'U1.GND' });
  assert.deepEqual(found(gate, 'INPUT_FLOATING').map((r) => r.message), [
    "U1 pin 2 (1B) is an input with no wire. Join it to where it goes on your schematic, or to the supply or ground if it isn't used. Left open, the chip may not do what you expect.",
  ]);
  const hot = (ohms: string, volts: number) => found(circuit({ VCC: volts, GND: 0 }, [`R1 resistor ${ohms}`], { VCC: 'R1.1', GND: 'R1.2' }), 'RESISTOR_HOT').map((r) => r.message);
  assert.deepEqual(hot('100', 9), ['R1 goes straight across 9 V and would turn 0.81 W into heat. A usual lab resistor takes 0.25 W. Use a higher value, or a bigger resistor made for 1 W or more.']);
  assert.deepEqual(hot('1', 12), ['R1 goes straight across 12 V and would turn 144 W into heat. A usual lab resistor takes 0.25 W. That is far too much for any resistor on a breadboard: check its value and where its legs go.']);
  assert.deepEqual(hot('1k', 9), []);
});
