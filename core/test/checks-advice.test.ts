// What the electrical checks say has to be right as said: no alarm on a circuit that works, the
// numbers worked out the way the parts behave, and advice a student can follow. Each case beside
// the mistake that must still be caught.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { GENERIC_PINS } from '../src/circuit.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// A circuit from short lines: parts as "R1 resistor 1k" or "Q1 ic BC547", nets as "R1.2 Q1.B"; a
// pin whose name has a space in it is written with ~ (U1.CLOCK~INHIBIT).
function circuit(supplies: Record<string, number>, parts: string[], nets: Record<string, string>, more: Partial<Circuit> = {}): Circuit {
  return {
    format: 'circuitplan/circuit@0',
    title: 'Test',
    supplies: Object.entries(supplies).map(([net, volts]) => ({ net, volts })),
    parts: parts.map((line) => {
      const [ref, kind, value] = line.split(' ');
      return kind === 'ic' ? { ref, kind, part: value } : { ref, kind: kind as Circuit['parts'][number]['kind'], ...(value ? { value } : {}) };
    }),
    nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(' ').map((p) => p.replace(/~/g, ' ')) })),
    ...more,
  };
}
const found = (c: Circuit, code: string) => electricalChecks(c, catalog).filter((r) => r.code === code);
const said = (c: Circuit, code: string) => found(c, code).map((r) => `${r.severity}: ${r.message}`);
const silent = (c: Circuit, ...codes: string[]) => assert.deepEqual(electricalChecks(c, catalog).filter((r) => codes.includes(r.code)), []);

const lamp = (volts: number, ohms: string, colour = '') => circuit({ VCC: volts, GND: 0 }, [`R1 resistor ${ohms}`, `D1 led ${colour}`.trim()], { VCC: 'R1.1', L: 'R1.2 D1.A', GND: 'D1.K' });
// A 555 that runs by itself, at `volts`, and what is on its output.
const astable = (parts: string[], nets: Record<string, string>, volts = 9, chip = 'NE555P') => {
  const base: Record<string, string> = { VCC: 'U1.VCC U1.RESET R1.1', DISCH: 'R1.2 R2.1 U1.DISCH', TIMING: 'R2.2 U1.THRES U1.TRIG C1.+', GND: 'U1.GND C1.-' };
  for (const [n, p] of Object.entries(nets)) base[n] = base[n] ? `${base[n]} ${p}` : p;
  return circuit({ VCC: volts, GND: 0 }, [`U1 ic ${chip}`, 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', ...parts], base);
};

test('an analog multiplexer on a split supply is measured from its own ground', () => {
  // VEE below ground is how a 74HC4051 passes signals below ground; its 2 to 6 V is from VCC to GND.
  const mux = (vcc: number, vee: number) =>
    circuit({ VCC: vcc, VEE: vee, GND: 0 }, ['U1 ic CD74HC4051E'], { VCC: 'U1.VCC', VEE: 'U1.VEE', GND: "U1.GND U1.E' U1.S0 U1.S1 U1.S2" });
  silent(mux(5, -5), 'CHIP_OVERVOLTAGE', 'CHIP_UNDERVOLTAGE', 'CHIP_SUPPLY_REVERSED', 'INPUT_FLOATING');
  assert.deepEqual(said(mux(9, 0), 'CHIP_OVERVOLTAGE'), ['danger: U1 (CD74HC4051E) is rated for 2 to 6 V from VCC to GND, and this circuit gives it 9 V. Give it 2 to 6 V instead.']);
  // A CD4051's 20 V is from VDD to VEE: on ±12 V it gets 24 V.
  const cmos = (volts: number) => circuit({ VDD: volts, VEE: -volts, GND: 0 }, ['U1 ic CD4051BE'], { VDD: 'U1.VDD', VEE: 'U1.VEE', GND: 'U1.VSS U1.INH U1.A U1.B U1.C' });
  silent(cmos(5), 'CHIP_OVERVOLTAGE');
  assert.deepEqual(said(cmos(12), 'CHIP_OVERVOLTAGE'), ['danger: U1 (CD4051BE) is rated for 3 to 20 V from VDD to VEE, and this circuit gives it 24 V. Give it 3 to 20 V instead.']);
  // An op-amp has no ground pin: from V+ to V- as before.
  const amp = circuit({ VP: 22, VN: -22, GND: 0 }, ['U1 ic TL072CP'], { VP: 'U1.VCC+', VN: 'U1.VCC-', GND: 'U1.1IN+ U1.1IN- U1.2IN+ U1.2IN-' });
  assert.equal(found(amp, 'CHIP_OVERVOLTAGE').length, 1);
});

test('a relay on an emitter or source follower is not said to get the whole supply', () => {
  const follower = circuit({ V12: 12, V5: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BD139', 'D1 diode 1N4148', 'R1 resistor 1k', 'U1 ic SN74HC04N'], {
    V12: 'Q1.C',
    V5: 'U1.VCC',
    GND: 'U1.GND K1.COIL2 D1.A U1.2A U1.3A U1.4A U1.5A U1.6A',
    E: 'Q1.E K1.COIL1 D1.K',
    B: 'Q1.B R1.2',
    Y: 'R1.1 U1.1Y',
    IN: 'U1.1A',
  }, { terminals: [{ name: 'IN', pin: 'U1.1A' }] });
  silent(follower, 'RELAY_COIL_VOLTAGE', 'RELAY_DIODE_REVERSED');
  const source = circuit({ V12: 12, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic IRFZ44N', 'D1 diode', 'R1 resistor 1k'], { V12: 'Q1.D', S: 'Q1.S K1.COIL1 D1.K', GND: 'K1.COIL2 D1.A', G: 'Q1.G R1.2', IN: 'R1.1' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  silent(source, 'RELAY_COIL_VOLTAGE', 'RELAY_DIODE_REVERSED');
  // A PNP switching the coil to the upper rail does give it the whole supply.
  const high = circuit({ V12: 12, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC557', 'D1 diode 1N4148', 'R1 resistor 1k'], { V12: 'Q1.E', C: 'Q1.C K1.COIL1 D1.K', GND: 'K1.COIL2 D1.A', B: 'Q1.B R1.2', IN: 'R1.1' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  assert.deepEqual(said(high, 'RELAY_COIL_VOLTAGE'), ['danger: The coil of K1 (G5V-2 DC5) takes at most 6 V, and this circuit gives it 12 V when Q1 turns on. Use a relay with a 12 V coil.']);
});

test('an LED on a bipolar 555 output is worked out with what the output loses when high', () => {
  // (5 - 1.5 - 1.8 + 0.4) V / (100 + 20) Ω = about 18 mA: the output gives about 3.5 V when high.
  silent(astable(['R3 resistor 100', 'D1 led red'], { OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A', GND: 'D1.K' }, 5), 'LED_TOO_MUCH_CURRENT');
  // (12 - 1.5 - 1.8 + 0.4) V / (330 + 20) Ω = about 26 mA; (9 - 1.5 - 1.8 + 0.4) V / (220 + 20) Ω = about 25 mA.
  silent(astable(['R3 resistor 330', 'D1 led red'], { OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A', GND: 'D1.K' }, 12), 'LED_TOO_MUCH_CURRENT');
  silent(astable(['R3 resistor 220', 'D1 led red'], { OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A', GND: 'D1.K' }, 9), 'LED_TOO_MUCH_CURRENT');
  // (9 - 1.5 - 3.2 + 0.4) V / (100 + 20) Ω = about 39 mA; 4.3 V / 20 mA = 215 Ω, so 220 Ω.
  assert.deepEqual(said(astable(['R3 resistor 100', 'D1 led white'], { OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A', GND: 'D1.K' }), 'LED_TOO_MUCH_CURRENT'), [
    'warning: When U1 pin 3 (OUT) is high, D1 can get about 39 mA: about 7.5 V from the output, less about 3.2 V for the LED, across R3 (100 Ω). An LED is made for about 20 mA, and more wears it out fast. A resistor of 220 Ω or more is safer.',
  ]);
  // Sinking, the low output loses next to nothing: (9 - 1.8 + 0.4) V / (150 + 20) Ω = about 45 mA.
  assert.equal(found(astable(['R3 resistor 150', 'D1 led red'], { VCC: 'R3.1', L: 'R3.2 D1.A', OUT: 'U1.OUT D1.K' }), 'LED_TOO_MUCH_CURRENT').length, 1);
});

test('an op-amp that makes a rail is not said to be shorted to it', () => {
  // A rail splitter: a follower whose output is the 0 V of a ±4.5 V supply.
  const splitter = circuit({ VP: 4.5, VN: -4.5, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k', 'C1 capacitor 100n'], { VP: 'U1.V+ R1.1', VN: 'U1.V- R2.2', MID: 'R1.2 R2.1 U1.IN1+ C1.1', GND: 'U1.OUT1 U1.IN1- C1.2' });
  silent(splitter, 'OUTPUT_ON_SUPPLY');
  // A reference buffer whose output is drawn as a 2.5 V supply.
  const buffer = circuit({ VCC: 5, GND: 0, VREF: 2.5 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k'], { VCC: 'U1.V+ R1.1', GND: 'U1.V- R2.2', MID: 'R1.2 R2.1 U1.IN1+', VREF: 'U1.OUT1 U1.IN1-' });
  silent(buffer, 'OUTPUT_ON_SUPPLY');
  // An output on ground with nothing fed back from it still is.
  const tied = circuit({ VCC: 5, GND: 0 }, ['U1 ic LM358P'], { VCC: 'U1.V+', GND: 'U1.V- U1.OUT1', A: 'U1.IN1+ U1.IN1-' });
  assert.equal(found(tied, 'OUTPUT_ON_SUPPLY').length, 1);
});

test('an LED is said to stay dark only below the least voltage of its colour', () => {
  // White and blue LEDs light at 3 V; below about 2.5 V they don't.
  silent(lamp(3, '22', 'white'), 'LED_TOO_LITTLE_VOLTAGE');
  silent(lamp(3, '10', 'blue'), 'LED_TOO_LITTLE_VOLTAGE');
  assert.deepEqual(said(lamp(2.4, '10', 'white'), 'LED_TOO_LITTLE_VOLTAGE'), [
    'warning: D1, a white LED, needs about 2.5 V before it lights at all, and this circuit gives it 2.4 V at most. It will stay dark, or glow only very faintly.',
  ]);
  // Red from about 1.6 V.
  silent(lamp(1.7, '10', 'red'), 'LED_TOO_LITTLE_VOLTAGE');
  assert.equal(found(lamp(1.5, '10', 'red'), 'LED_TOO_LITTLE_VOLTAGE').length, 1);
});

test('a ULN2803 COMMON pin needs no wire unless a coil is on its outputs', () => {
  const driver = (load: string[], nets: Record<string, string>) => circuit({ VCC: 5, GND: 0 }, ['U1 ic ULN2803A', ...load], { GND: 'U1.GND', IN: 'U1.IN1', ...nets }, { terminals: [{ name: 'IN', pin: 'U1.IN1' }] });
  silent(driver(['R1 resistor 330', 'D1 led red'], { VCC: 'R1.1', L: 'R1.2 D1.A', K: 'D1.K U1.OUT1' }), 'PIN_OPEN', 'RELAY_NO_DIODE');
  // A relay: said once, as the diode it needs.
  const relay = electricalChecks(driver(['K1 ic G5V-2'], { VCC: 'K1.COIL1', C: 'K1.COIL2 U1.OUT1' }), catalog).filter((r) => r.code === 'PIN_OPEN' || r.code === 'RELAY_NO_DIODE');
  assert.deepEqual(relay.map((r) => r.code), ['RELAY_NO_DIODE']);
  assert.match(relay[0].message, /U1 has that diode inside: wire its pin 10 \(COMMON\) to the supply of the coil\.$/);
  // A motor coil.
  assert.equal(found(driver(['L1 inductor'], { VCC: 'L1.1', C: 'L1.2 U1.OUT1' }), 'PIN_OPEN').length, 1);
});

test('a relay switched by a plain switch is not said to break a transistor', () => {
  const switched = circuit({ VCC: 5, GND: 0 }, ['K1 ic G5V-2', 'S1 ic EG1218'], { VCC: 'S1.COM', A: 'S1.1 K1.COIL1', GND: 'K1.COIL2' });
  silent(switched, 'RELAY_NO_DIODE');
  const transistor = circuit({ VCC: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'R1 resistor 1k'], { VCC: 'K1.COIL1', C: 'K1.COIL2 Q1.C', B: 'Q1.B R1.2', GND: 'Q1.E' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  assert.deepEqual(said(transistor, 'RELAY_NO_DIODE'), [
    'warning: K1 has no diode across its coil. When the coil turns off it gives a high voltage spike that can break Q1, the transistor that drives it. Put a diode such as a 1N4148 across the coil, its stripe on the side towards plus.',
  ]);
  const timer = astable(['K1 ic G5V-2'], { OUT: 'U1.OUT K1.COIL1', GND: 'K1.COIL2' }, 5);
  assert.match(said(timer, 'RELAY_NO_DIODE')[0], /that can break U1, the chip that drives it\./);
});

test('the inputs of a timer held in reset or not used at all need no wire', () => {
  const half = (reset2: string, more: Record<string, string> = {}) =>
    circuit({ VCC: 9, GND: 0 }, ['U1 ic NE556N', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', 'R3 resistor 470', 'D1 led red'], {
      VCC: `U1.VCC U1.1RESET R1.1${reset2 === 'VCC' ? ' U1.2RESET' : ''}`,
      D1: 'R1.2 R2.1 U1.1DISCH',
      T1: 'R2.2 U1.1THRES U1.1TRIG C1.+',
      GND: `U1.GND C1.- D1.K${reset2 === 'GND' ? ' U1.2RESET' : ''}`,
      O1: 'U1.1OUT',
      ...more,
    });
  silent(half('GND'), 'INPUT_FLOATING');
  silent(half('none'), 'INPUT_FLOATING');
  // Its output used, with RESET high: its open TRIG and THRES are told.
  const used = half('VCC', { O2: 'U1.2OUT R3.1', L: 'R3.2 D1.A' });
  assert.deepEqual(found(used, 'INPUT_FLOATING').map((r) => r.message.split(' is ')[0]), ['U1 pin 8 (2TRIG)', 'U1 pin 12 (2THRES)']);
});

test('no resistor value is given where it can not be worked out', () => {
  const two = (volts: number, ohms: string, a: string, b: string) => circuit({ VCC: volts, GND: 0 }, [`R1 resistor ${ohms}`, `D1 led ${a}`, `D2 led ${b}`], { VCC: 'R1.1', L: 'R1.2 D1.A', M: 'D1.K D2.A', GND: 'D2.K' });
  assert.deepEqual(said(two(3.3, '10k', 'red', 'red'), 'LED_TOO_LITTLE_CURRENT'), [
    'warning: D1 and D2 get less than 0.1 mA through R1 (10 kΩ): together they need about 3.6 V, more than the 3.3 V there is. They will look off, or glow only very faintly. Use fewer LEDs in the row, or a higher supply.',
  ]);
  assert.deepEqual(said(two(5, '47k', 'red', 'white'), 'LED_TOO_LITTLE_CURRENT'), [
    'warning: D1 and D2 get less than 0.1 mA through R1 (47 kΩ): together they need about 5 V, all of the 5 V there is. They will look off, or glow only very faintly. Use fewer LEDs in the row, or a higher supply.',
  ]);
  // With so little left over, how much flows depends on the LEDs: nothing is said about too much.
  silent(two(3.3, '100', 'red', 'red'), 'LED_TOO_MUCH_CURRENT', 'LED_TOO_LITTLE_CURRENT');
  const pico = circuit({}, ['U1 ic RPI-PICO', 'R1 resistor 100k', 'D1 led white'], { P: 'U1.GP15 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND' });
  assert.deepEqual(said(pico, 'LED_TOO_LITTLE_CURRENT'), [
    'warning: When U1 pin GP15 is high, D1 gets less than 0.1 mA through R1 (100 kΩ): it needs about 3.2 V of the 3.3 V there is, which leaves little for a resistor. It will look off, or glow only very faintly. To light it, drive it through a transistor from a higher supply.',
  ]);
  // With enough to spare, the value is given.
  assert.deepEqual(said(lamp(5, '47k', 'red'), 'LED_TOO_LITTLE_CURRENT'), [
    'warning: D1 gets less than 0.1 mA: 5 V, less about 1.8 V for the LED, across R1 (47 kΩ). It will look off, or glow only very faintly. A resistor of 330 Ω gives about 10 mA.',
  ]);
});

test('no current is promised from an output that can not give it', () => {
  const chaser = circuit({ VDD: 5, GND: 0 }, ['U1 ic CD4017BE', 'R1 resistor 47k', 'D1 led red'], { VDD: 'U1.VDD', GND: 'U1.VSS U1.RESET U1.CLOCK~INHIBIT D1.K', CLK: 'U1.CLOCK', Q0: 'U1.Q0 R1.1', L: 'R1.2 D1.A' }, { terminals: [{ name: 'CLK', pin: 'U1.CLOCK' }] });
  assert.deepEqual(said(chaser, 'LED_TOO_LITTLE_CURRENT'), [
    'warning: When U1 pin 3 (Q0) is high, D1 gets less than 0.1 mA: 5 V, less about 1.8 V for the LED, across R1 (47 kΩ). It will look off, or glow only very faintly. A smaller resistor makes it brighter, but U1 pin 3 (Q0) gives only a little current: to light an LED well, drive it through a transistor.',
  ]);
  // A board's pin gives 20 mA.
  const uno = circuit({}, ['U1 ic ARDUINO-UNO', 'R1 resistor 100k', 'D1 led red'], { P: 'U1.D13 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND' });
  assert.match(said(uno, 'LED_TOO_LITTLE_CURRENT')[0], /A resistor of 330 Ω gives about 10 mA\.$/);
});

test('every number said is rounded, and none is missing', () => {
  const bad = /\d\.\d{4,}|NaN|undefined|Infinity|null/;
  const look = (c: Circuit) => {
    for (const r of electricalChecks(c, catalog)) assert.doesNotMatch(r.message, bad, r.message);
  };
  // Supplies whose difference a computer can't hold exactly.
  const split = (top: number, bottom: number) => ({ VT: top, VB: bottom, GND: 0 });
  for (const [top, bottom] of [[5, 3.3], [3.3, 1.8], [3.3, 3], [12, 0.3]] as const) {
    look(circuit(split(top, bottom), ['R1 resistor 4.7', 'R2 resistor 10'], { VT: 'R1.1 R2.1', VB: 'R1.2 R2.2' }));
    look(circuit(split(top, bottom), ['K1 ic G5V-2', 'D1 diode'], { VT: 'K1.COIL1 D1.K', VB: 'K1.COIL2 D1.A' }));
    look(circuit(split(top, bottom), ['BZ1 ic AI-1223-TWT-5V-2-R'], { VT: 'BZ1.+', VB: 'BZ1.-' }));
    look(circuit(split(top, bottom), ['U1 ic SN74HC04N'], { VT: 'U1.VCC', VB: 'U1.GND U1.1A U1.2A U1.3A U1.4A U1.5A U1.6A' }));
    look(circuit(split(top, bottom), ['U1 ic TLC555CP', 'R1 resistor 10k', 'C1 capacitor 10n'], { VT: 'U1.VDD U1.RESET R1.1', T: 'R1.2 U1.TRIG U1.THRES U1.DISCH C1.1', VB: 'U1.GND C1.2' }));
    for (const colour of ['red', 'white', '']) {
      look(circuit(split(top, bottom), ['R1 resistor 1k', `D1 led ${colour}`.trim()], { VT: 'R1.1', L: 'R1.2 D1.A', VB: 'D1.K' }));
      look(circuit(split(top, bottom), [`D1 led ${colour}`.trim()], { VT: 'D1.A', VB: 'D1.K' }));
      look(circuit(split(top, bottom), ['R1 resistor 10', `D1 led ${colour}`.trim(), `D2 led ${colour}`.trim()], { VT: 'R1.1', L: 'R1.2 D1.A', M: 'D1.K D2.A', VB: 'D2.K' }));
    }
  }
  // And random circuits on the same supplies.
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0), seed / 2 ** 32);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
  const chips = ['NE555P', 'NE556N', 'TLC555CP', 'SN74HC04N', 'CD4017BE', 'LM358P', 'ULN2803A', 'G5V-2', 'BC547', 'BC557', '2N7000', 'LM7805CT', 'ARDUINO-UNO', 'RPI-PICO', 'AI-1223-TWT-5V-2-R', 'EG1218', 'CD74HC4051E'];
  const kinds = ['resistor', 'resistor', 'led', 'led', 'capacitor-polarized', 'diode', 'zener', 'inductor', 'lamp'] as const;
  const values: Record<string, string[]> = { resistor: ['1', '10', '100', '330', '1k', '47k', '1M'], led: ['red', 'white', 'blue', 'green', ''], 'capacitor-polarized': ['10u'], zener: ['5V1', ''] };
  for (const [top, bottom] of [[5, 3.3], [3.3, 1.8]] as const) {
    for (let i = 0; i < 300; i++) {
      const parts: Circuit['parts'] = [];
      const pins: string[] = [];
      for (let j = 0, n = Math.floor(rnd() * 3); j < n; j++) {
        const id = pick(chips);
        parts.push({ ref: `U${j + 1}`, kind: 'ic', part: id });
        for (const p of catalog.pins(id) ?? []) if (rnd() < 0.8) pins.push(`U${j + 1}.${p}`);
      }
      for (let j = 0, n = 1 + Math.floor(rnd() * 6); j < n; j++) {
        const kind = pick(kinds);
        const value = values[kind] ? pick(values[kind]) : undefined;
        parts.push({ ref: `X${j + 1}`, kind, ...(value ? { value } : {}) });
        for (const p of GENERIC_PINS[kind]!) pins.push(`X${j + 1}.${p}`);
      }
      const nets: Circuit['nets'] = ['VT', 'VB', 'GND', 'N1', 'N2', 'N3', 'N4'].map((name) => ({ name, pins: [] }));
      for (const pin of pins) pick(nets).pins.push(pin);
      look({ format: 'circuitplan/circuit@0', title: 'Test', supplies: [{ net: 'VT', volts: top }, { net: 'VB', volts: bottom }, { net: 'GND', volts: 0 }], parts, nets: nets.filter((n) => n.pins.length) });
    }
  }
});

test('a relay or buzzer that no usual part suits says so, not a voltage nobody sells', () => {
  const rails = { V5: 5, V3: 3.3, GND: 0 };
  assert.deepEqual(said(circuit(rails, ['K1 ic G5V-2', 'D1 diode'], { V5: 'K1.COIL1 D1.K', V3: 'K1.COIL2 D1.A' }), 'RELAY_COIL_VOLTAGE'), [
    'warning: The coil of K1 (G5V-2 DC5) needs at least 3.75 V to switch, and this circuit gives it 1.7 V. No usual relay is made for 1.7 V: check the supply, or the relay.',
  ]);
  assert.deepEqual(said(circuit(rails, ['BZ1 ic AI-1223-TWT-5V-2-R'], { V5: 'BZ1.+', V3: 'BZ1.-' }), 'BUZZER_VOLTAGE'), [
    'warning: BZ1 (AI-1223-TWT-5V-2-R) needs at least 3 V, and this circuit gives it 1.7 V. No usual buzzer is made for 1.7 V: check the supply, or the buzzer.',
  ]);
  assert.deepEqual(said(circuit({ VCC: 12, GND: 0 }, ['BZ1 ic AI-1223-TWT-5V-2-R'], { VCC: 'BZ1.+', GND: 'BZ1.-' }), 'BUZZER_VOLTAGE'), [
    'danger: BZ1 (AI-1223-TWT-5V-2-R) takes 3 to 7 V, and this circuit gives it 12 V. Use a buzzer made for 12 V.',
  ]);
});

test('one LED straight on a supply too low to hurt it is not said to burn out', () => {
  // Below what it needs it stays dark; a little above, too much current is likely, not certain.
  const straight = (supplies: Record<string, number>, colour: string, top = 'VCC', bottom = 'GND') => circuit(supplies, [`D1 led ${colour}`], { [top]: 'D1.A', [bottom]: 'D1.K' });
  assert.deepEqual(
    electricalChecks(straight({ VCC: 1.5, GND: 0 }, 'red'), catalog).map((r) => r.code),
    ['LED_TOO_LITTLE_VOLTAGE'],
  );
  assert.deepEqual(electricalChecks(straight({ V5: 5, V3: 3.3, GND: 0 }, 'red', 'V5', 'V3'), catalog), []);
  assert.deepEqual(electricalChecks(straight({ VCC: 3, GND: 0 }, 'white'), catalog), []);
  assert.deepEqual(said(straight({ VCC: 2.2, GND: 0 }, 'red'), 'LED_ACROSS_SUPPLY'), [
    'warning: D1 goes straight from +2.2 V to 0 V, with no resistor in series. It needs about 1.8 V, so the current can be far too big. Put a resistor in series with it.',
  ]);
  assert.deepEqual(said(straight({ VCC: 5, GND: 0 }, 'red'), 'LED_ACROSS_SUPPLY'), [
    'danger: D1 goes straight from +5 V to 0 V, with no resistor in series. It needs about 1.8 V, so a current far too big flows and it can burn out. Put a resistor in series with it.',
  ]);
});

test('LEDs in a row with no resistor are told once', () => {
  const row = circuit({ VCC: 9, GND: 0 }, ['D1 led white', 'D2 led white', 'D3 led white'], { VCC: 'D1.A', M: 'D1.K D2.A', N: 'D2.K D3.A', GND: 'D3.K' });
  assert.deepEqual(said(row, 'LED_NO_RESISTOR'), ['warning: D1, D2 and D3 are in a row with no resistor in series to limit their current. Most LEDs need one.']);
});

test('the current through LEDs takes in their own resistance', () => {
  // (9 - 6.4 + 2 × 20 Ω × 20 mA) V / (47 + 2 × 20) Ω = about 39 mA, where 55 mA ignores how an
  // LED's voltage grows with its current.
  const torch = circuit({ VCC: 9, GND: 0 }, ['R1 resistor 47', 'D1 led white', 'D2 led white'], { VCC: 'R1.1', L: 'R1.2 D1.A', M: 'D1.K D2.A', GND: 'D2.K' });
  assert.deepEqual(said(torch, 'LED_TOO_MUCH_CURRENT'), [
    'warning: D1 and D2 get about 39 mA: 9 V, less about 6.4 V for the LEDs, across R1 (47 Ω). An LED is made for about 20 mA, and more wears it out fast. A resistor of 150 Ω or more is safer.',
  ]);
});

test('a resistor a little over its watts is a warning; far over, a danger', () => {
  const hot = (ohms: string, top: number, bottom = 0) => said(circuit({ VT: top, VB: bottom, GND: 0 }, [`R1 resistor ${ohms}`], { VT: 'R1.1', VB: 'R1.2' }), 'RESISTOR_HOT');
  assert.deepEqual(hot('10', 5, 3.3), [
    'warning: R1 goes straight across 1.7 V and turns about 0.29 W into heat. A usual lab resistor takes 0.25 W, so it gets hot and can discolour. Use a higher value, or a resistor made for 0.5 W or more.',
  ]);
  // 0.5 W is twice what it takes: up to there a warning, above it a danger.
  assert.equal(hot('50', 5)[0]?.startsWith('warning'), true);
  assert.equal(hot('47', 5)[0]?.startsWith('danger'), true);
  assert.deepEqual(hot('100', 9), ['danger: R1 goes straight across 9 V and would turn 0.81 W into heat. A usual lab resistor takes 0.25 W. Use a higher value, or a bigger resistor made for 1 W or more.']);
});

test('a regulator that powers a board through its 5V pin is no conflict', () => {
  const board = (pin: string, more: Record<string, number> = {}) =>
    circuit({ VIN: 9, GND: 0, ...more }, ['U1 ic ARDUINO-UNO', 'U2 ic LM7805CT'], { VIN: 'U2.IN', V5: `U2.OUT U1.${pin}`, GND: 'U2.GND U1.GND' });
  silent(board('5V'), 'SUPPLY_ON_OUTPUT');
  assert.deepEqual(said(board('3V3'), 'SUPPLY_ON_OUTPUT'), [
    'danger: U2 pin 3 (OUT) is an output, and the +3.3 V supply goes straight to it. Both can be damaged. Pin 3 goes only to what U2 powers, on a wire no other supply feeds.',
  ]);
  // A supply drawn on that wire as well feeds it a second time.
  assert.equal(found(board('5V', { V5: 5 }), 'SUPPLY_ON_OUTPUT').length, 1);
});

test('dangers that may not happen at once are said as can, not will', () => {
  assert.deepEqual(said(lamp(9, '33'), 'LED_TOO_MUCH_CURRENT'), [
    'danger: D1 gets well over 100 mA: 9 V, less about 2 V for the LED, across R1 (33 Ω). An LED takes about 20 mA, 30 mA at most, so it can burn out, and will not last. Use a resistor of 390 Ω or more.',
  ]);
  // A base, a diode, a transistor, an LED and a regulator straight across the supply.
  const all = electricalChecks(
    circuit({ VCC: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k', 'D1 diode', 'U1 ic LM7805CT', 'Q2 ic 2N3904', 'R2 resistor 10k', 'D2 led red'], {
      VCC: 'Q1.B R1.1 D1.A U1.GND Q2.C R2.1 D2.A',
      C: 'R1.2 Q1.C',
      B2: 'R2.2 Q2.B',
      GND: 'Q1.E D1.K U1.IN Q2.E D2.K',
    }),
    catalog,
  ).filter((r) => r.severity === 'danger');
  assert.deepEqual(all.map((r) => r.code).sort(), ['BASE_NO_RESISTOR', 'DIODE_ACROSS_SUPPLY', 'LED_ACROSS_SUPPLY', 'REGULATOR_REVERSED', 'TRANSISTOR_ACROSS_SUPPLY']);
  for (const r of all) assert.doesNotMatch(r.message, /\bwill\b/, r.message);
});

test('outputs on one wire are named in the same order however the circuit is listed', () => {
  const c = circuit({ VCC: 5, GND: 0 }, ['U2 ic SN74HC04N', 'U1 ic SN74HC04N'], { VCC: 'U1.VCC U2.VCC', GND: 'U1.GND U2.GND U1.1A', IN: 'U2.1A', Y: 'U2.1Y U1.1Y' }, { terminals: [{ name: 'IN', pin: 'U2.1A' }] });
  const turned = { ...c, parts: [...c.parts].reverse(), nets: c.nets.map((n) => ({ ...n, pins: [...n.pins].reverse() })).reverse() };
  const message = said(c, 'OUTPUTS_JOINED');
  assert.deepEqual(message, ['danger: U1 pin 2 (1Y) and U2 pin 2 (1Y) are outputs, on one wire. When one goes high and another low, they short the supply through the chips, which can burn out. Give each output a wire of its own.']);
  assert.deepEqual(said(turned, 'OUTPUTS_JOINED'), message);
});

test('two boards whose power pins are crossed are told the same way whatever their order', () => {
  const c = circuit({ GND: 0 }, ['U1 ic ARDUINO-UNO', 'U2 ic ARDUINO-UNO'], { A: 'U1.5V U2.3V3', B: 'U1.3V3 U2.5V', GND: 'U1.GND U2.GND' });
  const turned = { ...c, parts: [...c.parts].reverse() };
  const message = said(c, 'BOARD_POWER_SHORT');
  assert.equal(message.length > 0, true);
  assert.deepEqual(said(turned, 'BOARD_POWER_SHORT'), message);
});

test('LEDs side by side on one resistor are a danger where one of them must get too much', () => {
  // (9 - 4.1) V / (1.05 × 33 Ω + 20 Ω / 2) = at least 109 mA between two LEDs, so one gets 54 mA or more.
  const shared = (ohms: string) => circuit({ VCC: 9, GND: 0 }, [`R1 resistor ${ohms}`, 'D1 led', 'D2 led'], { VCC: 'R1.1', L: 'R1.2 D1.A D2.A', GND: 'D1.K D2.K' });
  assert.deepEqual(said(shared('33'), 'LED_TOO_MUCH_CURRENT'), [
    "danger: D1 and D2 sit side by side on one resistor, R1 (33 Ω), and together get more than 100 mA. The current doesn't split evenly between them, and at least one gets more than 30 mA, so it can burn out. Give each LED a resistor of its own, of 390 Ω or more.",
  ]);
  silent(shared('470'), 'LED_TOO_MUCH_CURRENT', 'LED_NO_RESISTOR', 'LED_ACROSS_SUPPLY');
});

test('the LED current limits, just below and just above each', () => {
  // Too much, likely: (9 - 1.8 + 0.4) V / (R + 20 Ω) over 30 mA from R = 220 Ω (32 mA); 240 Ω gives 29 mA.
  silent(lamp(9, '240', 'red'), 'LED_TOO_MUCH_CURRENT');
  assert.deepEqual(found(lamp(9, '220', 'red'), 'LED_TOO_MUCH_CURRENT').map((r) => r.severity), ['warning']);
  // Too much for certain: (9 - 2.4) V / (1.05 R + 20 Ω) over 30 mA below R = 190 Ω.
  assert.deepEqual(found(lamp(9, '200', 'red'), 'LED_TOO_MUCH_CURRENT').map((r) => r.severity), ['warning']);
  assert.deepEqual(found(lamp(9, '180', 'red'), 'LED_TOO_MUCH_CURRENT').map((r) => r.severity), ['danger']);
  // Too little: (5 - 1.6) V / 0.95 R under 0.1 mA above R = 35.8 kΩ.
  silent(lamp(5, '33k', 'red'), 'LED_TOO_LITTLE_CURRENT');
  assert.equal(found(lamp(5, '39k', 'red'), 'LED_TOO_LITTLE_CURRENT').length, 1);
});
