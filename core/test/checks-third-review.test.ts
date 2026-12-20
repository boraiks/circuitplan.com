// The third independent review of the design checks, and the datasheet check of their numbers:
// each wrong result it found, as a minimal circuit, with the mistake next to it that must still be
// caught.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { CheckResult } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// A circuit from short lines: parts as "R1 resistor 1k" or "Q1 ic BC547", nets as "R1.2 Q1.B"; a
// pin whose name has a space in it is written with ~.
function circuit(supplies: Record<string, number>, parts: string[], nets: Record<string, string>, more: Partial<Circuit> = {}): Circuit {
  return {
    format: 'circuitplan/circuit@0',
    title: 'Test',
    supplies: Object.entries(supplies).map(([net, volts]) => ({ net, volts })),
    parts: parts.map((line) => {
      const [ref, kind, ...rest] = line.split(' ');
      const value = rest.join(' ').replace(/~/g, ' ');
      return kind === 'ic' ? { ref, kind, part: value } : { ref, kind: kind as Circuit['parts'][number]['kind'], ...(value ? { value } : {}) };
    }),
    nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(' ').filter(Boolean).map((p) => p.replace(/~/g, ' ')) })),
    ...more,
  };
}
const checks = (c: Circuit) => electricalChecks(c, catalog);
const found = (c: Circuit, code: CheckResult['code']) => checks(c).filter((r) => r.code === code);
const said = (c: Circuit, code: CheckResult['code']) => found(c, code).map((r) => `${r.severity}: ${r.message}`);
const dangers = (c: Circuit) => checks(c).filter((r) => r.severity === 'danger');

// A logic chip with its first gate used (inputs at named ends, output to an LED) and the spare
// gates' pins on the wires given.
const spare = (chip: string, tie: Record<string, string>, used = { a: '1A', b: '1B', y: '1Y' }, volts = 5, power = { vcc: 'VCC', gnd: 'GND' }) => {
  const nets: Record<string, string> = { VCC: `U1.${power.vcc}`, GND: `U1.${power.gnd} D1.K`, IN1: `U1.${used.a}`, Y: `U1.${used.y} R1.1`, L: 'R1.2 D1.A' };
  if (used.b) nets.IN2 = `U1.${used.b}`;
  for (const [net, pins] of Object.entries(tie)) nets[net] = `${nets[net] ?? ''} ${pins}`.trim();
  const terminals = [{ name: 'A', pin: `U1.${used.a}` }, ...(used.b ? [{ name: 'B', pin: `U1.${used.b}` }] : [])];
  return circuit({ VCC: volts, GND: 0 }, [`U1 ic ${chip}`, 'R1 resistor 330', 'D1 led red'], nets, { terminals });
};

test('A1: a spare gate tied off on the rail its output stays at is no short', () => {
  // AND and OR with both inputs on 0 V give 0 V: every pin of the spare gates on ground is fine.
  const allLow = 'U1.2A U1.2B U1.2Y U1.3A U1.3B U1.3Y U1.4A U1.4B U1.4Y';
  assert.deepEqual(found(spare('SN74HC08N', { GND: allLow }), 'OUTPUT_ON_SUPPLY'), []);
  assert.deepEqual(found(spare('SN74HC32N', { GND: allLow }), 'OUTPUT_ON_SUPPLY'), []);
  // An AND with both inputs on the supply gives the supply.
  assert.deepEqual(found(spare('SN74HC08N', { VCC: 'U1.2A U1.2B U1.2Y', GND: 'U1.3A U1.3B U1.4A U1.4B' }), 'OUTPUT_ON_SUPPLY'), []);
  // An inverter with its input on the supply gives 0 V.
  assert.deepEqual(found(spare('SN74HC04N', { VCC: 'U1.2A U1.3A', GND: 'U1.2Y U1.3Y U1.4A U1.5A U1.6A' }, { a: '1A', b: '', y: '1Y' }), 'OUTPUT_ON_SUPPLY'), []);
  // A 4000-series AND the same way.
  const cmos = spare('CD4081BE', { GND: 'U1.C U1.D U1.K U1.E U1.F U1.L U1.G U1.H U1.M' }, { a: 'A', b: 'B', y: 'J' }, 9, { vcc: 'VDD', gnd: 'VSS' });
  assert.deepEqual(found(cmos, 'OUTPUT_ON_SUPPLY'), []);
  // An XOR with both inputs on one rail gives 0 V.
  assert.deepEqual(found(spare('SN74HC86N', { GND: allLow }), 'OUTPUT_ON_SUPPLY'), []);
});

test('A1: a spare gate whose output stays at the other rail shorts the supply all the time', () => {
  const allLow = 'U1.2A U1.2B U1.2Y U1.3A U1.3B U1.3Y U1.4A U1.4B U1.4Y';
  // NAND and NOR with their inputs on 0 V give the supply, on ground.
  const nand = said(spare('SN74HC00N', { GND: allLow }), 'OUTPUT_ON_SUPPLY');
  assert.equal(nand.length, 3);
  assert.equal(
    nand[0],
    'danger: U1 pin 6 (2Y) is an output, and it goes straight to ground. Its inputs are all on the supply or ground, so it stays high and shorts the supply through U1 all the time the power is on, which can burn it out. Leave the output of a spare gate with no wire.',
  );
  assert.equal(found(spare('SN74HC02N', { GND: 'U1.2A U1.2B U1.2Y' }, { a: '1A', b: '1B', y: '1Y' }), 'OUTPUT_ON_SUPPLY').filter((r) => r.severity === 'danger').length, 1);
  // An inverter with its input on 0 V gives the supply.
  assert.equal(found(spare('SN74HC04N', { GND: 'U1.2A U1.2Y' }, { a: '1A', b: '', y: '1Y' }), 'OUTPUT_ON_SUPPLY').length, 1);
  // An AND with its inputs on the supply, its output on ground.
  assert.match(said(spare('SN74HC08N', { VCC: 'U1.2A U1.2B', GND: 'U1.2Y' }), 'OUTPUT_ON_SUPPLY')[0], /^danger: .*stays high and shorts the supply/);
  // An XOR with one input on each rail gives the supply.
  assert.equal(found(spare('SN74HC86N', { VCC: 'U1.2A', GND: 'U1.2B U1.2Y' }), 'OUTPUT_ON_SUPPLY').length, 1);
  // A gate driven from elsewhere still shorts each time it goes the other way.
  const driven = circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC08N', 'R1 resistor 10k'], { VCC: 'U1.VCC R1.1', GND: 'U1.GND U1.1Y', A: 'R1.2 U1.1A U1.1B' });
  assert.match(said(driven, 'OUTPUT_ON_SUPPLY')[0], /Each time it goes high it shorts the supply/);
});

test('A4: a PNP pass transistor making a +5 V rail from +12 V is no short across the supply', () => {
  const ldo = circuit({ V12: 12, V5: 5, GND: 0 }, ['Q1 ic BD140', 'Q2 ic BC547', 'R1 resistor 1k', 'R2 resistor 10k', 'Z1 zener 5V6', 'R3 resistor 1k', 'R4 resistor 10k'], {
    V12: 'Q1.E R3.1',
    B1: 'Q1.B R3.2 R1.1',
    C2: 'R1.2 Q2.C',
    V5: 'Q1.C R4.1',
    B2: 'Q2.B R4.2 R2.1',
    E2: 'Q2.E Z1.K',
    GND: 'Z1.A R2.2',
  });
  assert.deepEqual(found(ldo, 'TRANSISTOR_ACROSS_SUPPLY'), []);
  assert.deepEqual(dangers(ldo), []);
  // An NPN from the +5 V rail straight to ground, with a +12 V rail beside it, still shorts +5 V.
  const npn = circuit({ V12: 12, V5: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k', 'R2 resistor 1k'], { V5: 'Q1.C', GND: 'Q1.E R2.2', V12: 'R1.1', B: 'R1.2 Q1.B R2.1' });
  assert.equal(found(npn, 'TRANSISTOR_ACROSS_SUPPLY').length, 1);
  // A PNP from +12 V straight to ground, with a -12 V rail beside it, still shorts +12 V.
  const pnp = circuit({ VP: 12, VN: -12, GND: 0 }, ['Q1 ic BC557', 'R1 resistor 10k'], { VP: 'Q1.E', GND: 'Q1.C', VN: 'R1.2', B: 'R1.1 Q1.B' });
  assert.equal(found(pnp, 'TRANSISTOR_ACROSS_SUPPLY').length, 1);
});

test('A5: display segments through a resistor network we do not know are not called bare', () => {
  const base = { VCC: "U1.VDD U1.LT' U1.BL'", GND: "U1.VSS U1.LE/STROBE' U1.A U1.B U1.C U1.D DS1.COM" };
  const network = circuit({ VCC: 9, GND: 0 }, ['U1 ic CD4511BE', 'DS1 ic SC56-11EWA', 'RN1 ic 4116R-1-471'], {
    ...base,
    A1: 'U1.a RN1.1',
    A2: 'RN1.16 DS1.a',
    B1: 'U1.b RN1.2',
    B2: 'RN1.15 DS1.b',
    C1: 'U1.c RN1.3',
    C2: 'RN1.14 DS1.c',
  });
  assert.deepEqual(found(network, 'DISPLAY_NO_RESISTOR'), []);
  // Straight from the decoder, the segments have nothing to limit them: certain, and to fix.
  const bare = circuit({ VCC: 9, GND: 0 }, ['U1 ic CD4511BE', 'DS1 ic SC56-11EWA'], { ...base, A: 'U1.a DS1.a', B: 'U1.b DS1.b', C: 'U1.c DS1.c' });
  const said = found(bare, 'DISPLAY_NO_RESISTOR');
  assert.deepEqual(
    said.map((r) => r.message),
    ['DS1 has no resistor on segments a, b and c. Every segment needs one to limit the current.'],
  );
  assert.equal(said[0].sure, undefined);
  // Through a transistor, which may be wired to set the current, it can't be sure.
  const driven = circuit({ VCC: 5, GND: 0 }, ['DS1 ic SC56-11EWA', 'Q1 ic BC547', 'R1 resistor 1k'], { VCC: 'DS1.a', GND: 'DS1.COM Q1.E', S: 'Q1.C DS1.b', IN: 'R1.1', B: 'R1.2 Q1.B' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  const unsure = found(driven, 'DISPLAY_NO_RESISTOR');
  assert.equal(unsure.length, 1);
  assert.equal(unsure[0].sure, false);
  assert.match(unsure[0].message, /^DS1 has no resistor on segments a and b, only Q1\. If it only switches the segments on, every segment needs a resistor/);
});

test('A6: an LED colour inside a longer value is the colour', () => {
  const lamp = (value: string, ohms = '82') => {
    const c = circuit({ V5: 5, GND: 0 }, [`R1 resistor ${ohms}`, 'D1 led'], { V5: 'R1.1', L: 'R1.2 D1.A', GND: 'D1.K' });
    c.parts[1].value = value;
    return c;
  };
  // A white or blue LED takes about 3.2 V: (5 - 3.2 + 0.4) V / (82 + 20) Ω is about 22 mA.
  for (const value of ['white', 'white led', 'blue led', 'led blue', '5mm white', 'Warm White LED', 'UV led']) {
    assert.deepEqual(found(lamp(value), 'LED_TOO_MUCH_CURRENT'), [], value);
  }
  // A red one about 1.8 V.
  assert.match(said(lamp('red led'), 'LED_TOO_MUCH_CURRENT')[0], /less about 1\.8 V for the LED/);
  assert.match(said(lamp('green (pure)'), 'LED_TOO_MUCH_CURRENT')[0], /less about 2\.1 V for the LED/);
  // An RGB LED, or a value with words of colours that need different voltages, may be any colour.
  for (const value of ['rgb', 'red/green', 'bicolour red green', 'light']) {
    assert.match(said(lamp(value), 'LED_TOO_MUCH_CURRENT')[0], /less about 2 V for the LED/, value);
  }
  // An infrared one in a longer value is not judged by sight.
  assert.deepEqual(found(lamp('IR LED 940nm', '10'), 'LED_TOO_MUCH_CURRENT'), []);
  assert.deepEqual(found(lamp('infra-red', '10'), 'LED_TOO_MUCH_CURRENT'), []);
  // A value that is a word JavaScript objects have is no colour.
  assert.match(said(lamp('constructor'), 'LED_TOO_MUCH_CURRENT')[0], /less about 2 V for the LED/);
});

test('A7: an LED fed by a current mirror needs no resistor; through a switching transistor it is a question', () => {
  const mirror = circuit({ V9: 9, GND: 0 }, ['Q1 ic BC557', 'Q2 ic BC557', 'R1 resistor 10k', 'D1 led red'], { V9: 'Q1.E Q2.E', BB: 'Q1.B Q2.B Q1.C R1.1', GND: 'R1.2 D1.K', O: 'Q2.C D1.A' });
  assert.deepEqual(checks(mirror), []);
  // An NPN mirror sinking the LED's current.
  const sink = circuit({ V9: 9, GND: 0 }, ['Q1 ic BC547', 'Q2 ic BC547', 'R1 resistor 10k', 'D1 led red'], { V9: 'R1.1 D1.A', BB: 'Q1.B Q2.B Q1.C R1.2', GND: 'Q1.E Q2.E', O: 'Q2.C D1.K' });
  assert.deepEqual(checks(sink), []);
  // An LED on the collector of a transistor that may only switch it: said, but not for sure.
  const switched = circuit({ V5: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k', 'D1 led red'], { V5: 'D1.A', K: 'D1.K Q1.C', GND: 'Q1.E', IN: 'R1.1', B: 'R1.2 Q1.B' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  const r = found(switched, 'LED_NO_RESISTOR');
  assert.equal(r.length, 1);
  assert.equal(r[0].sure, false);
  assert.equal(
    r[0].message,
    'D1 has no resistor in series to limit its current, only Q1. If Q1 only switches it on, it needs a resistor; if it is wired to set the current, as a current source is, it needs none.',
  );
  // Straight from an output, with nothing else in its path, it is certain.
  const output = circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC04N', 'D1 led red'], { VCC: 'U1.VCC D1.A', GND: 'U1.GND', K: 'D1.K U1.1Y', IN: 'U1.1A' }, { terminals: [{ name: 'IN', pin: 'U1.1A' }] });
  const sure = found(output, 'LED_NO_RESISTOR');
  assert.equal(sure.length, 1);
  assert.equal(sure[0].sure, undefined);
  assert.equal(sure[0].message, 'D1 has no resistor in series with it to limit its current. Most LEDs need one.');
});

test('B1: two regulators on one wire are said, the same whichever is listed first', () => {
  const parts = ['U1 ic LM7805CT', 'U2 ic LM7812CT', 'R1 resistor 220', 'D1 led red'];
  const make = (order: string[]) => circuit({ V15: 15, GND: 0 }, order, { V15: 'U1.IN U2.IN', GND: 'U1.GND U2.GND D1.K', OUT: 'U1.OUT U2.OUT R1.1', L: 'R1.2 D1.A' });
  const [one, two] = [checks(make(parts)), checks(make([...parts].reverse()))];
  assert.deepEqual(one, two);
  assert.deepEqual(
    one.map((r) => `${r.severity} ${r.code} ${r.refs}: ${r.message}`),
    [
      "warning REGULATORS_JOINED U1,U2: U1 (LM7805CT, +5 V) and U2 (LM7812CT, +12 V) have their outputs on one wire. Each tries to hold that wire at its own voltage, so they work against each other, and what the wire feeds doesn't get the voltage it is meant to. Give each regulator an output wire of its own, or use only one.",
    ],
  );
  // Two of the same voltage agree on it, and what they feed is worked out from it.
  const same = circuit({ V9: 9, GND: 0 }, ['U1 ic LM7805CT', 'U2 ic LM7805CT', 'R1 resistor 47', 'D1 led red'], { V9: 'U1.IN U2.IN', GND: 'U1.GND U2.GND D1.K', OUT: 'U1.OUT U2.OUT R1.1', L: 'R1.2 D1.A' });
  assert.deepEqual(found(same, 'REGULATORS_JOINED'), []);
  assert.match(said(same, 'LED_TOO_MUCH_CURRENT')[0], /: 5 V, less about 1\.8 V/);
});

test('B2: a buzzer the wrong way round has a code of its own', () => {
  const reversed = circuit({}, ['U1 ic ARDUINO-UNO', 'BZ1 ic AI-1223-TWT-5V-2-R'], { V5: 'U1.5V BZ1.-', GND: 'U1.GND BZ1.+' });
  assert.deepEqual(
    checks(reversed).map((r) => `${r.severity} ${r.code}`),
    ['danger BUZZER_REVERSED'],
  );
  // Too much voltage is still said as before.
  const high = circuit({ V12: 12, GND: 0 }, ['BZ1 ic AI-1223-TWT-5V-2-R'], { V12: 'BZ1.+', GND: 'BZ1.-' });
  assert.deepEqual(checks(high).map((r) => `${r.severity} ${r.code}`), ['danger BUZZER_VOLTAGE']);
});

test('B3: a diode in a row across a relay coil that faces the wrong way is said as it is', () => {
  const relay = (anode: string, cathode: string) =>
    circuit({ V5: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k', 'K1 ic G5V-2', 'D1 diode 1N4148', 'R2 resistor 100'], { V5: 'K1.COIL1 R2.1', X: `R2.2 D1.${anode}`, CL: `K1.COIL2 D1.${cathode} Q1.C`, IN: 'R1.1', B: 'R1.2 Q1.B', GND: 'Q1.E' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  assert.deepEqual(checks(relay('K', 'A')), []);
  assert.deepEqual(said(relay('A', 'K'), 'RELAY_NO_DIODE'), [
    'warning: D1, in a row across the coil of K1, faces the wrong way, so it doesn\'t take the spike. When the coil turns off it gives a high voltage spike that can break Q1, the transistor that drives it. Turn D1 round: its stripe goes on the side towards plus.',
  ]);
  // With no diode at all, that is what is said.
  const none = circuit({ V5: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k', 'K1 ic G5V-2'], { V5: 'K1.COIL1', CL: 'K1.COIL2 Q1.C', IN: 'R1.1', B: 'R1.2 Q1.B', GND: 'Q1.E' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  assert.match(said(none, 'RELAY_NO_DIODE')[0], /^warning: K1 has no diode across its coil\./);
});

test('a supply of no finite voltage is left out, never said as Infinity or NaN', () => {
  for (const volts of [Infinity, -Infinity, NaN]) {
    const c = circuit({ VCC: volts, GND: 0 }, ['R1 resistor 10', 'D1 led red', 'U1 ic NE555P'], { VCC: 'R1.1 U1.VCC U1.RESET U1.OUT', L: 'R1.2 D1.A', GND: 'D1.K U1.GND' });
    const text = checks(c).map((r) => r.message).join(' ');
    assert.doesNotMatch(text, /Infinity|NaN/, String(volts));
  }
});

test('datasheets: an LED is judged by the most voltage its datasheet allows', () => {
  const straight = (volts: number, colour: string) => circuit({ VCC: volts, GND: 0 }, [`D1 led ${colour}`], { VCC: 'D1.A', GND: 'D1.K' });
  const severity = (c: Circuit) => found(c, 'LED_ACROSS_SUPPLY').map((r) => r.severity);
  // A red LED takes up to 2.5 V (Kingbright WP7113SRD): on 3.1 V that is only 0.6 V over, not sure.
  assert.deepEqual(severity(straight(3.1, 'red')), ['warning']);
  assert.deepEqual(severity(straight(3.2, 'red')), ['danger']);
  // Blue and white up to 4.0 V, true green and one of no colour up to 4.1 V.
  assert.deepEqual(severity(straight(4.5, 'blue')), ['warning']);
  assert.deepEqual(severity(straight(4.5, 'white')), ['warning']);
  assert.deepEqual(severity(straight(4.5, 'green')), ['warning']);
  assert.deepEqual(severity(straight(4.5, '')), ['warning']);
  assert.deepEqual(severity(straight(5, 'blue')), ['danger']);
  assert.deepEqual(severity(straight(4.7, '')), ['warning']);
  assert.deepEqual(severity(straight(4.8, '')), ['danger']);
});

test('datasheets: a 4000-series output shorted at 10 V or more is a danger', () => {
  const shorted = (volts: number) => circuit({ VDD: volts, GND: 0 }, ['U1 ic CD4011BE', 'R1 resistor 10k', 'R2 resistor 10k'], { VDD: 'U1.VDD R1.1', GND: 'U1.VSS U1.J R2.2', A: 'R1.2 U1.A', B: 'R2.1 U1.B' });
  assert.deepEqual(found(shorted(9), 'OUTPUT_ON_SUPPLY').map((r) => r.severity), ['warning']);
  assert.deepEqual(found(shorted(10), 'OUTPUT_ON_SUPPLY').map((r) => r.severity), ['danger']);
  assert.deepEqual(found(shorted(15), 'OUTPUT_ON_SUPPLY').map((r) => r.severity), ['danger']);
  const joined = (volts: number) => circuit({ VDD: volts, GND: 0 }, ['U1 ic CD4011BE', 'R1 resistor 10k', 'R2 resistor 10k'], { VDD: 'U1.VDD R1.1', GND: 'U1.VSS R2.2', A: 'R1.2 U1.A U1.B', B: 'R2.1 U1.C U1.D', Y: 'U1.J U1.K' });
  assert.deepEqual(found(joined(5), 'OUTPUTS_JOINED').map((r) => r.severity), ['warning']);
  assert.deepEqual(found(joined(12), 'OUTPUTS_JOINED').map((r) => r.severity), ['danger']);
});

test("datasheets: a 74HC595's outputs drive both ways with OE' on ground, and QH' always", () => {
  const sr = (oe: 'GND' | 'VCC' | 'EN', more: Record<string, string>) => {
    const nets: Record<string, string> = { VCC: "U1.VCC U1.SRCLR'", GND: 'U1.GND', EN: '', CK: 'U1.SRCLK U1.RCLK', D: 'U1.SER' };
    nets[oe] = `${nets[oe]} U1.OE'`.trim();
    for (const [net, pins] of Object.entries(more)) nets[net] = `${nets[net]} ${pins}`.trim();
    return circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC595N'], nets, { terminals: [{ name: 'CK', pin: 'U1.SRCLK' }, { name: 'D', pin: 'U1.SER' }, ...(oe === 'EN' ? [{ name: 'EN', pin: "U1.OE'" }] : [])] });
  };
  assert.deepEqual(found(sr('GND', { GND: 'U1.QA' }), 'OUTPUT_ON_SUPPLY').map((r) => r.severity), ['danger']);
  assert.deepEqual(found(sr('VCC', { GND: 'U1.QA' }), 'OUTPUT_ON_SUPPLY'), []);
  assert.deepEqual(found(sr('EN', { GND: 'U1.QA' }), 'OUTPUT_ON_SUPPLY'), []);
  assert.deepEqual(found(sr('VCC', { GND: "U1.QH'" }), 'OUTPUT_ON_SUPPLY').map((r) => r.severity), ['danger']);
  // Outputs that can be switched off may share a wire.
  assert.deepEqual(found(sr('EN', { BUS: 'U1.QA U1.QB' }), 'OUTPUTS_JOINED'), []);
  assert.deepEqual(found(sr('GND', { BUS: 'U1.QA U1.QB' }), 'OUTPUTS_JOINED').map((r) => r.severity), ['danger']);
});

test('datasheets: a zener with no resistor is judged within its 5 % tolerance', () => {
  const across = (volts: number, value: string) => circuit({ VCC: volts, GND: 0 }, [`Z1 zener ${value}`], { VCC: 'Z1.K', GND: 'Z1.A' });
  const severity = (c: Circuit) => found(c, 'ZENER_NO_RESISTOR').map((r) => r.severity);
  // 4.7 V may be up to 4.94 V: on 5 V it conducts, but less than a volt past that is not sure.
  assert.deepEqual(severity(across(5, '4V7')), ['warning']);
  // 5.1 V may be as little as 4.85 V, below 5 V.
  assert.deepEqual(severity(across(5, '5V1')), ['warning']);
  assert.deepEqual(said(across(5, '5V1'), 'ZENER_NO_RESISTOR'), [
    'warning: Z1 goes straight across 5 V with no resistor in series. A 5.1 V zener may be anywhere from 4.85 to 5.36 V, so it may conduct here, and with nothing to limit it, take too much current. Put a resistor in series with it.',
  ]);
  // 5.6 V is at least 5.32 V: on 5 V it never conducts.
  assert.deepEqual(severity(across(5, '5V6')), []);
  // A volt or more past the most it can be is sure.
  assert.deepEqual(severity(across(9, '5V1')), ['danger']);
  assert.deepEqual(severity(across(5, '3V3')), ['danger']);
  // 1.05 × 3.8 V = 3.99 V: on 4.99 V that is exactly a volt over.
  assert.deepEqual(severity(across(4.99, '3.8')), ['danger']);
  assert.deepEqual(severity(across(4.98, '3.8')), ['warning']);
});
