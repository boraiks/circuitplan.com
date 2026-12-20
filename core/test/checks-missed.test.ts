// Classic mistakes the electrical checks catch only where they are certain, each beside the correct
// circuits that look like it and must be left alone.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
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
const said = (c: Circuit, code: string) => found(c, code).map((r) => `${r.severity}: ${r.message}`);
const silent = (c: Circuit, ...codes: string[]) => assert.deepEqual(electricalChecks(c, catalog).filter((r) => codes.includes(r.code)), []);

// An LED with its resistor from a supply to ground.
const lamp = (volts: number, ohms: string, colour = '') => circuit({ VCC: volts, GND: 0 }, [`R1 resistor ${ohms}`, `D1 led ${colour}`.trim()], { VCC: 'R1.1', L: 'R1.2 D1.A', GND: 'D1.K' });
// A 555 that runs by itself, and what is on its output.
const astable = (parts: string[], nets: Record<string, string>, supplies: Record<string, number> = { VCC: 9, GND: 0 }) =>
  circuit(supplies, ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', ...parts], {
    VCC: 'U1.VCC U1.RESET R1.1',
    DISCH: 'R1.2 R2.1 U1.DISCH',
    TIMING: 'R2.2 U1.THRES U1.TRIG C1.+',
    GND: 'U1.GND C1.-',
    ...nets,
  });
const joined = (base: Record<string, string>, more: Record<string, string>) => {
  const out = { ...base };
  for (const [net, pins] of Object.entries(more)) out[net] = out[net] ? `${out[net]} ${pins}` : pins;
  return out;
};

test('an LED with far too small a resistor between two supplies burns out', () => {
  assert.deepEqual(said(lamp(9, '33'), 'LED_TOO_MUCH_CURRENT'), [
    'danger: D1 gets well over 100 mA: 9 V, less about 2 V for the LED, across R1 (33 Ω). An LED takes about 20 mA, 30 mA at most, so it can burn out, and will not last. Use a resistor of 390 Ω or more.',
  ]);
  // Over what an LED is made for, but not for certain over its most: a warning.
  assert.deepEqual(said(lamp(9, '220', 'red'), 'LED_TOO_MUCH_CURRENT'), [
    'warning: D1 gets about 32 mA: 9 V, less about 1.8 V for the LED, across R1 (220 Ω). An LED is made for about 20 mA, and more wears it out fast. A resistor of 390 Ω or more is safer.',
  ]);
  // A usual one, and one where the colour isn't known and 150 Ω on 5 V may be right. The limits
  // themselves are tried just below and just above in checks-advice.test.ts.
  silent(lamp(5, '330', 'green'), 'LED_TOO_MUCH_CURRENT', 'LED_TOO_LITTLE_CURRENT');
  silent(lamp(9, '470', 'red'), 'LED_TOO_MUCH_CURRENT', 'LED_TOO_LITTLE_CURRENT');
  silent(lamp(5, '150'), 'LED_TOO_MUCH_CURRENT');
  // An infrared LED is made for more current.
  silent(lamp(5, '47', 'IR'), 'LED_TOO_MUCH_CURRENT', 'LED_TOO_LITTLE_CURRENT');
});

test('an LED on a 555 output is worked out with what the output can lose', () => {
  // cghd-d28-c332: an LED from +9 V through 33 Ω into the 555's output.
  const sinking = astable(['R3 resistor 33', 'D1 led'], { VCC: 'U1.VCC U1.RESET R1.1 R3.1', L: 'R3.2 D1.A', OUT: 'U1.OUT D1.K' });
  assert.deepEqual(said(sinking, 'LED_TOO_MUCH_CURRENT'), [
    'danger: When U1 pin 3 (OUT) is low, D1 can get well over 100 mA: 9 V, less about 2 V for the LED, across R3 (33 Ω). An LED takes about 20 mA, 30 mA at most, so it can burn out, and will not last. Use a resistor of 390 Ω or more.',
  ]);
  const usual = astable(['R3 resistor 470', 'D1 led red'], { OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A', GND: 'U1.GND C1.- D1.K' });
  silent(usual, 'LED_TOO_MUCH_CURRENT', 'LED_TOO_LITTLE_CURRENT', 'LED_REVERSED');
});

test('an LED on a logic output or a board pin is not said to burn out: the output gives less', () => {
  // A 4017's outputs give a few milliamps whatever their resistor lets through (cw2-09).
  const chaser = circuit({ VCC: 9, GND: 0 }, ['U1 ic CD4017BE', 'R1 resistor 150', 'D1 led red'], { VCC: 'U1.VDD', GND: 'U1.VSS U1.RESET D1.K', Q: 'U1.Q0 R1.1', L: 'R1.2 D1.A' });
  silent(chaser, 'LED_TOO_MUCH_CURRENT');
  // A board's pin gives way too, but even through as much as any board's pin does, 33 Ω lets
  // more through than the board's pins are made for: that much is said, and no number for the LED.
  const blink = circuit({}, ['U1 ic ARDUINO-UNO', 'R1 resistor 33', 'D1 led red'], { D13: 'U1.D13 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND' });
  assert.deepEqual(said(blink, 'LED_TOO_MUCH_CURRENT'), [
    'warning: When U1 pin D13 is high, D1 gets more than 20 mA through R1 (33 Ω): more than the 20 mA the pins of U1 are made for, and more can damage U1. Use a resistor of 180 Ω or more.',
  ]);
});

test('an LED with far too big a resistor stays dark', () => {
  assert.deepEqual(said(lamp(5, '330k', 'green'), 'LED_TOO_LITTLE_CURRENT'), [
    'warning: D1 gets less than 0.1 mA: 5 V, less about 2.1 V for the LED, across R1 (330 kΩ). It will look off, or glow only very faintly. A resistor of 270 Ω gives about 10 mA.',
  ]);
  silent(lamp(5, '10k', 'green'), 'LED_TOO_LITTLE_CURRENT');
});

test('the current is left alone where it goes through anything but resistors', () => {
  // Through a transistor or a pot. LEDs side by side on one resistor are in checks-advice.test.ts.
  const switched = circuit({ VCC: 9, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 10', 'R2 resistor 10k', 'D1 led'], { VCC: 'R1.1 R2.1', L: 'R1.2 D1.A', C: 'D1.K Q1.C', B: 'R2.2 Q1.B', GND: 'Q1.E' });
  silent(switched, 'LED_TOO_MUCH_CURRENT');
  const pot = circuit({ VCC: 9, GND: 0 }, ['RV1 ic 3296W', 'R1 resistor 10', 'D1 led'], { VCC: 'RV1.1', W: 'RV1.W R1.1', L: 'R1.2 D1.A', GND: 'D1.K RV1.3' });
  silent(pot, 'LED_TOO_MUCH_CURRENT');
});

test('LEDs in a row straight across the supply, with the resistor only on the wire between them', () => {
  // cw1-03: two LEDs from +9 V to ground, and the 555's resistor on the wire between them.
  const row = astable(['R3 resistor 330', 'D1 led', 'D2 led'], { VCC: 'U1.VCC U1.RESET R1.1 D1.A', OUT: 'U1.OUT R3.1', MID: 'R3.2 D1.K D2.A', GND: 'U1.GND C1.- D2.K' });
  // LEDs of no colour may each be a true green one, which takes up to 4.1 V (Kingbright WP7113ZGC):
  // 9 V is then too little over the most they can need to be sure, so it is a warning.
  assert.deepEqual(said(row, 'LED_ACROSS_SUPPLY'), [
    'warning: D1 and D2 go in a row straight from +9 V to 0 V, with no resistor in the row. Together they need about 4 V, so the current can be far too big. R3, on a wire between them, doesn\'t limit it. Put a resistor in the row.',
  ]);
  assert.deepEqual(found(row, 'LED_NO_RESISTOR'), []);
  // The two LEDs on either side of the output, each with its own resistor, take turns.
  const turns = astable(['R3 resistor 470', 'R4 resistor 470', 'D1 led red', 'D2 led red'], {
    VCC: 'U1.VCC U1.RESET R1.1 D1.A',
    K1: 'D1.K R3.1',
    OUT: 'U1.OUT R3.2 R4.1',
    A2: 'R4.2 D2.A',
    GND: 'U1.GND C1.- D2.K',
  });
  silent(turns, 'LED_ACROSS_SUPPLY', 'LED_NO_RESISTOR', 'LED_TOO_MUCH_CURRENT', 'LED_REVERSED');
  // Two LEDs in a row with their resistor in the row, and two red ones straight on 3 V.
  silent(circuit({ VCC: 9, GND: 0 }, ['R1 resistor 330', 'D1 led red', 'D2 led red'], { VCC: 'R1.1', A: 'R1.2 D1.A', M: 'D1.K D2.A', GND: 'D2.K' }), 'LED_ACROSS_SUPPLY', 'LED_TOO_MUCH_CURRENT');
  silent(circuit({ VCC: 3, GND: 0 }, ['D1 led red', 'D2 led red'], { VCC: 'D1.A', M: 'D1.K D2.A', GND: 'D2.K' }), 'LED_ACROSS_SUPPLY');
  // Fed from an output, the row isn't across the supply.
  const fed = astable(['D1 led red', 'D2 led red'], { OUT: 'U1.OUT D1.A', M: 'D1.K D2.A', GND: 'U1.GND C1.- D2.K' });
  silent(fed, 'LED_ACROSS_SUPPLY');
});

test('an LED that can never light on an output or a transistor is said to be the wrong way round', () => {
  const pin = (nets: Record<string, string>) => circuit({}, ['U1 ic ARDUINO-UNO', 'R1 resistor 330', 'D1 led red'], { ...nets });
  // From D13 through the resistor into the cathode, the anode on ground.
  assert.deepEqual(said(pin({ D13: 'U1.D13 R1.1', L: 'R1.2 D1.K', GND: 'D1.A U1.GND' }), 'LED_REVERSED'), [
    "warning: D1 looks the wrong way round: its anode (the longer leg) leads to 0 V, and its cathode to U1 pin D13, which never goes below 0 V. Built like this it won't light.",
  ]);
  // Sinking from 5 V into the pin is right; with the LED turned round it never lights.
  silent(pin({ V: 'U1.5V R1.1', L: 'R1.2 D1.A', D13: 'D1.K U1.D13', GND: 'U1.GND' }), 'LED_REVERSED');
  assert.equal(found(pin({ V: 'U1.5V R1.1', L: 'R1.2 D1.K', D13: 'D1.A U1.D13', GND: 'U1.GND' }), 'LED_REVERSED').length, 1);
  // In a transistor's collector.
  const collector = (a: string, k: string) =>
    circuit({ VCC: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 330', 'R2 resistor 10k', 'D1 led red'], { VCC: 'R1.1', L: `R1.2 D1.${a}`, C: `D1.${k} Q1.C`, B: 'R2.2 Q1.B', GND: 'Q1.E' }, { terminals: [{ name: 'IN', pin: 'R2.1' }] });
  silent(collector('A', 'K'), 'LED_REVERSED');
  assert.deepEqual(said(collector('K', 'A'), 'LED_REVERSED'), [
    "warning: D1 looks the wrong way round: its anode (the longer leg) leads to the collector of Q1, which never goes above +5 V, and its cathode to +5 V. Built like this it won't light.",
  ]);
  // An op-amp on two supplies drives its output below ground too, so either way round lights.
  const amp = circuit({ VP: 12, VM: -12, GND: 0 }, ['U1 ic UA741CP', 'R1 resistor 1k', 'D1 led red'], { VP: 'U1.VCC+', VM: 'U1.VCC-', GND: 'U1.IN+ D1.A', O: 'U1.OUT U1.IN- R1.1', L: 'R1.2 D1.K' });
  silent(amp, 'LED_REVERSED');
});

test('an electrolytic the wrong way round on a 555 timing pin', () => {
  const base = { VCC: 'U1.VCC U1.RESET R1.1', DISCH: 'R1.2 R2.1 U1.DISCH' };
  const turned = circuit({ VCC: 9, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u'], { ...base, TIMING: 'R2.2 U1.THRES U1.TRIG C1.-', GND: 'U1.GND C1.+' });
  assert.deepEqual(said(turned, 'CAP_REVERSED'), [
    'warning: C1 looks the wrong way round: its plus leg is on ground, and its minus leg on U1 pin 2 (TRIG), which goes above ground while the NE555P runs. A reversed electrolytic can burst.',
  ]);
  silent(astable([], {}), 'CAP_REVERSED');
  // On the control pin, plus at the pin, and one across the supply.
  silent(astable(['C2 capacitor-polarized 1u', 'C3 capacitor-polarized 100u'], { CONT: 'U1.CONT C2.+', VCC: 'U1.VCC U1.RESET R1.1 C3.+', GND: 'U1.GND C1.- C2.- C3.-' }), 'CAP_REVERSED');
});

test('an output straight on a supply, and two outputs on one wire', () => {
  const out = said(astable([], { VCC: 'U1.VCC U1.RESET R1.1 U1.OUT' }), 'OUTPUT_ON_SUPPLY');
  assert.deepEqual(out, ['danger: U1 pin 3 (OUT) is an output, and the +9 V supply goes straight to it. Each time it goes low it shorts the supply through U1, which can burn out. Give it a wire of its own.']);
  const gates = (more: Record<string, string>, part = 'SN74HC00N') =>
    circuit({ VCC: 5, GND: 0 }, [`U1 ic ${part}`, 'R1 resistor 10k', 'R2 resistor 10k'], joined({ VCC: 'U1.VCC R1.1', GND: 'U1.GND R2.2', A: 'R1.2 U1.1A U1.1B', B: 'R2.1 U1.2A U1.2B' }, more));
  assert.deepEqual(said(gates({ GND: 'U1.1Y' }), 'OUTPUT_ON_SUPPLY'), [
    'danger: U1 pin 3 (1Y) is an output, and it goes straight to ground. Each time it goes high it shorts the supply through U1, which can burn out. Give it a wire of its own.',
  ]);
  assert.deepEqual(said(gates({ Y: 'U1.1Y U1.2Y' }), 'OUTPUTS_JOINED'), [
    'danger: U1 pin 3 (1Y) and U1 pin 6 (2Y) are outputs, on one wire. When one goes high and another low, they short the supply through U1, which can burn out. Give each output a wire of its own.',
  ]);
  // Gates side by side with their inputs on the same wires always agree.
  const side = circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC00N', 'R1 resistor 10k'], { VCC: 'U1.VCC R1.1', GND: 'U1.GND', A: 'R1.2 U1.1A U1.1B U1.2A U1.2B', Y: 'U1.1Y U1.2Y' });
  silent(side, 'OUTPUTS_JOINED');
  // 4000-series outputs give little current: a warning.
  const cmos = circuit({ VDD: 9, GND: 0 }, ['U1 ic CD4011BE', 'R1 resistor 10k'], { VDD: 'U1.VDD U1.B R1.1', GND: 'U1.VSS U1.A U1.J' });
  assert.deepEqual(found(cmos, 'OUTPUT_ON_SUPPLY').map((r) => r.severity), ['warning']);
  // Open collectors joined are a wired OR; 3-state outputs on one wire are a bus.
  const wiredOr = circuit({ VCC: 5, GND: 0 }, ['U1 ic LM393P', 'R1 resistor 10k'], { VCC: 'U1.VCC R1.1 U1.1IN+ U1.2IN+', GND: 'U1.GND U1.1IN- U1.2IN-', O: 'U1.1OUT U1.2OUT R1.2' });
  silent(wiredOr, 'OUTPUTS_JOINED', 'OUTPUT_ON_SUPPLY');
  const bus = circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC125N', 'R1 resistor 10k'], { VCC: 'U1.VCC U1.1A', GND: 'U1.GND U1.2A', E: "U1.1OE' U1.2OE' R1.1", O: 'U1.1Y U1.2Y' });
  silent(bus, 'OUTPUTS_JOINED');
  // A board's pins may be inputs.
  silent(circuit({}, ['U1 ic ARDUINO-UNO'], { GND: 'U1.GND U1.D7' }), 'OUTPUT_ON_SUPPLY');
});

test('a relay diode the wrong way round shorts the supply when the coil turns on', () => {
  const relay = (a: string, k: string) =>
    circuit({ VCC: 5, GND: 0 }, ['K1 ic G5V-2', 'D1 diode 1N4148', 'Q1 ic BC547', 'R1 resistor 1k'], { VCC: `K1.COIL1 D1.${k}`, C: `K1.COIL2 Q1.C D1.${a}`, GND: 'Q1.E', B: 'Q1.B R1.2' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  silent(relay('A', 'K'), 'RELAY_DIODE_REVERSED', 'RELAY_NO_DIODE');
  assert.deepEqual(said(relay('K', 'A'), 'RELAY_DIODE_REVERSED'), [
    'danger: D1 across the coil of K1 is the wrong way round. When Q1 turns on, current goes straight through D1 instead of the coil, which shorts the supply and can burn out Q1 and D1. Turn D1 round: its stripe goes on the side towards plus (+5 V).',
  ]);
  // A 555 drives a relay straight from its output.
  const timer = (a: string, k: string) => astable(['K1 ic G5V-2', 'D1 diode 1N4148'], { OUT: `U1.OUT K1.COIL1 D1.${k}`, GND: `U1.GND C1.- K1.COIL2 D1.${a}` });
  silent(timer('A', 'K'), 'RELAY_DIODE_REVERSED');
  assert.equal(found(timer('K', 'A'), 'RELAY_DIODE_REVERSED')[0]?.message.startsWith('D1 across the coil of K1 is the wrong way round. When U1 pin 3 (OUT) goes high,'), true);
});

test('a 555 held in reset, and its discharge pin on the supply', () => {
  const held = astable([], { VCC: 'U1.VCC R1.1', GND: 'U1.GND C1.- U1.RESET' });
  assert.deepEqual(said(held, 'TIMER_RESET_LOW'), ['warning: U1 pin 4 (RESET) is on ground, so the NE555P is held in reset and never runs. Join pin 4 to the supply, as pin 8 is.']);
  silent(astable([], {}), 'TIMER_RESET_LOW', 'DISCHARGE_ON_SUPPLY');
  // A 556 whose second timer isn't used, stopped with its RESET on ground.
  const half = circuit({ VCC: 9, GND: 0 }, ['U1 ic NE556N', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor 10n'], {
    VCC: 'U1.VCC U1.1RESET R1.1',
    D: 'R1.2 R2.1 U1.1DISCH',
    T: 'R2.2 U1.1THRES U1.1TRIG C1.1',
    GND: 'U1.GND C1.2 U1.2RESET',
  });
  silent(half, 'TIMER_RESET_LOW');
  const short = circuit({ VCC: 9, GND: 0 }, ['U1 ic NE555P', 'R2 resistor 47k', 'C1 capacitor 10u'], { VCC: 'U1.VCC U1.RESET U1.DISCH R2.1', T: 'R2.2 U1.TRIG U1.THRES C1.1', GND: 'U1.GND C1.2' });
  assert.deepEqual(said(short, 'DISCHARGE_ON_SUPPLY'), [
    'danger: U1 pin 7 (DISCH) goes straight to the +9 V supply. Each time the NE555P discharges, it joins this pin to ground inside, which shorts the supply and can burn it out. A resistor goes between pin 7 and the supply.',
  ]);
  // A discharge pin not used, on ground.
  silent(circuit({ VCC: 9, GND: 0 }, ['U1 ic NE555P', 'R2 resistor 47k', 'C1 capacitor 10u'], { VCC: 'U1.VCC U1.RESET R2.1', T: 'R2.2 U1.TRIG U1.THRES C1.1', GND: 'U1.GND C1.2 U1.DISCH' }), 'DISCHARGE_ON_SUPPLY');
});

test('a logic input on a switch with no resistor to hold it while the switch is open', () => {
  const gate = (more: string[], nets: Record<string, string>) =>
    circuit({ VDD: 9, GND: 0 }, ['U1 ic CD4011BE', 'S1 ic B3F-1000', 'R2 resistor 1k', 'D1 led red', ...more], { VDD: 'U1.VDD U1.B S1.1', GND: 'U1.VSS D1.K', IN: 'U1.A S1.3', OUT: 'U1.J R2.1', L: 'R2.2 D1.A', ...nets });
  assert.deepEqual(said(gate([], {}), 'SWITCH_INPUT_FLOATING'), [
    'warning: With S1 open, U1 pin 1 (A) is joined to nothing, and a chip input left like that may read high or low. Add a resistor of about 10 kΩ from it to ground.',
  ]);
  silent(gate(['R1 resistor 10k'], { IN: 'U1.A S1.3 R1.1', GND: 'U1.VSS D1.K R1.2' }), 'SWITCH_INPUT_FLOATING');
  // A changeover switch that joins the input to one supply or the other never leaves it open; with
  // only one of its sides wired, switched the other way it does.
  const changeover = (other: Record<string, string>) => circuit({ VDD: 9, GND: 0 }, ['U1 ic CD4011BE', 'S2 ic EG1218'], { VDD: 'U1.VDD U1.B S2.1', GND: 'U1.VSS', IN: 'U1.A S2.COM', ...other });
  silent(changeover({ GND: 'U1.VSS S2.3' }), 'SWITCH_INPUT_FLOATING');
  assert.deepEqual(said(changeover({}), 'SWITCH_INPUT_FLOATING'), [
    'warning: With S2 switched the other way, U1 pin 1 (A) is joined to nothing, and a chip input left like that may read high or low. Add a resistor of about 10 kΩ from it to ground.',
  ]);
  // A board's pin has a pull-up resistor inside.
  silent(circuit({}, ['U1 ic ARDUINO-UNO', 'S1 ic B3F-1000'], { D2: 'U1.D2 S1.1', GND: 'U1.GND S1.3' }), 'SWITCH_INPUT_FLOATING');
});

test('a transistor whose collector is on the lowest supply is upside down', () => {
  // transistor-switch with collector and emitter swapped.
  const swapped = circuit({ VCC: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 10k', 'R2 resistor 330', 'D1 led red'], { VCC: 'R2.1', L: 'R2.2 D1.A', E: 'D1.K Q1.E', B: 'Q1.B R1.1', GND: 'Q1.C' }, { terminals: [{ name: 'IN', pin: 'R1.2' }] });
  assert.deepEqual(said(swapped, 'TRANSISTOR_UPSIDE_DOWN'), [
    'warning: Q1 looks upside down, or it is a PNP drawn as an NPN: the collector of an NPN goes to the higher voltage side, and here it is on 0 V, the lowest voltage in the circuit. Check which leg has the arrow, and which way it points. Built like this it works badly, if at all.',
  ]);
  // A transistor used as a diode or a zener, with its base on its collector, is meant so.
  silent(circuit({ VCC: 9, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k'], { VCC: 'R1.1', E: 'R1.2 Q1.E', GND: 'Q1.C Q1.B' }), 'TRANSISTOR_UPSIDE_DOWN');
  // A PNP with its collector on ground is right; so is an NPN's on ground below a negative supply.
  silent(circuit({ VCC: 5, GND: 0 }, ['Q1 ic BC557', 'R1 resistor 10k', 'R2 resistor 330'], { VCC: 'Q1.E', B: 'Q1.B R1.1', C: 'Q1.C R2.1', GND: 'R2.2 R1.2' }), 'TRANSISTOR_UPSIDE_DOWN');
  silent(circuit({ VCC: 5, VM: -5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 10k', 'R2 resistor 1k'], { GND: 'Q1.C R1.1', B: 'Q1.B R1.2', E: 'Q1.E R2.1', VM: 'R2.2' }), 'TRANSISTOR_UPSIDE_DOWN');
});
