// More circuits that work as drawn, each built by hand from a textbook or datasheet circuit, that
// the electrical checks must leave alone: no danger at all, and no warning but a hint listed with
// the circuit, each one right for it.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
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
      const value = rest.join(' ');
      return kind === 'ic' ? { ref, kind, part: value } : { ref, kind: kind as Circuit['parts'][number]['kind'], ...(value ? { value } : {}) };
    }),
    nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(' ').filter(Boolean).map((p) => p.replace(/~/g, ' ')) })),
    ...more,
  };
}
// Names printed at open ends, for an input or output that goes on elsewhere.
const T = (pins: Record<string, string>): Partial<Circuit> => ({ terminals: Object.entries(pins).map(([name, pin]) => ({ name, pin })) });
const IN = (pin: string): Partial<Circuit> => T({ IN: pin });
// A 555 that runs by itself, with more parts on it.
const ast = (chip: string, v: number, parts: string[], nets: Record<string, string>) => {
  const vcc = chip === 'NE555P' ? 'VCC' : 'VDD';
  const base: Record<string, string> = { V: `U1.${vcc} U1.RESET R1.1`, DI: 'R1.2 R2.1 U1.DISCH', T: 'R2.2 U1.THRES U1.TRIG C1.+', GND: 'U1.GND C1.-' };
  for (const [n, p] of Object.entries(nets)) base[n] = base[n] ? `${base[n]} ${p}` : p;
  return circuit({ V: v, GND: 0 }, [`U1 ic ${chip}`, 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', ...parts], base);
};
// LEDs side by side on one resistor.
const par = (v: number, r: string, cols: string[]) => {
  const parts = [`R1 resistor ${r}`, ...cols.map((c, i) => `D${i + 1} led ${c}`)];
  return circuit({ V: v, GND: 0 }, parts, { V: 'R1.1', A: ['R1.2', ...cols.map((_, i) => `D${i + 1}.A`)].join(' '), GND: cols.map((_, i) => `D${i + 1}.K`).join(' ') });
};

// A name, the circuit, and the codes of the warnings that are right for it.
type Case = [string, Circuit, string[]?];
function family(title: string, cases: Case[]): void {
  test(`correct circuits stay quiet: ${title}`, () => {
    for (const [name, c, allowed = []] of cases) {
      const said = electricalChecks(c, catalog).filter((r) => r.severity === 'danger' || !allowed.includes(r.code));
      assert.deepEqual(said.map((r) => `${r.severity} ${r.code}: ${r.message}`), [], name);
    }
  });
}

family('relays', [
  ['R3 2N7000 low side 5V relay + diode', circuit({ V: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic 2N7000', 'D1 diode 1N4148', 'R1 resistor 100k'], { V: 'K1.COIL1 D1.K', D: 'K1.COIL2 D1.A Q1.D', GND: 'Q1.S R1.2', G: 'Q1.G R1.1' }, { terminals: [{ name: 'G', pin: 'Q1.G' }] })],
  ['R5 coil between PNP and NPN (both switched) 5V + diode', circuit({ V: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC557', 'Q2 ic BC547', 'D1 diode 1N4148', 'R1 resistor 1k', 'R2 resistor 1k'], { V: 'Q1.E', A: 'Q1.C K1.COIL1 D1.K', B: 'K1.COIL2 D1.A Q2.C', GND: 'Q2.E', B1: 'Q1.B R1.2', B2: 'Q2.B R2.2', IN: 'R1.1 R2.1' }, IN('R1.1'))],
  ['R6 latching-style H-bridge coil, 4 transistors, 2 diodes to rails, 5V', circuit({ V: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC557', 'Q2 ic BC557', 'Q3 ic BC547', 'Q4 ic BC547', 'D1 diode', 'D2 diode', 'D3 diode', 'D4 diode', 'R1 resistor 1k', 'R2 resistor 1k', 'R3 resistor 1k', 'R4 resistor 1k'], { V: 'Q1.E Q2.E D1.K D2.K', GND: 'Q3.E Q4.E D3.A D4.A', A: 'Q1.C Q3.C K1.COIL1 D1.A D3.K', B: 'Q2.C Q4.C K1.COIL2 D2.A D4.K', B1: 'Q1.B R1.2', B2: 'Q2.B R2.2', B3: 'Q3.B R3.2', B4: 'Q4.B R4.2', INA: 'R1.1 R4.1', INB: 'R2.1 R3.1' }, { terminals: [{ name: 'INA', pin: 'R1.1' }, { name: 'INB', pin: 'R2.1' }] })],
  ['R8 coil on 7805 output, NPN low side, diode', circuit({ VIN: 9, GND: 0 }, ['U1 ic LM7805CT', 'K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'R1 resistor 1k'], { VIN: 'U1.IN', GND: 'U1.GND Q1.E', V5: 'U1.OUT K1.COIL1 D1.K', C: 'K1.COIL2 D1.A Q1.C', B: 'Q1.B R1.2', IN: 'R1.1' }, IN('R1.1'))],
  ['R10 coil on Uno 5V pin, 2N7000 from D8', circuit({}, ['U1 ic ARDUINO-UNO', 'K1 ic G5V-2', 'Q1 ic 2N7000', 'D1 diode 1N4148', 'R1 resistor 100'], { V5: 'U1.5V K1.COIL1 D1.K', D: 'K1.COIL2 D1.A Q1.D', GND: 'Q1.S U1.GND', G: 'Q1.G R1.2', P: 'R1.1 U1.D8' })],
  ['R12 TIP120 darlington, 5V relay on 5V', circuit({ V: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic TIP120', 'D1 diode 1N4007', 'R1 resistor 4.7k'], { V: 'K1.COIL1 D1.K', C: 'K1.COIL2 D1.A Q1.C', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, IN('R1.1'))],
  ['R14 two 5V coils in series on 10V, NPN', circuit({ V: 10, GND: 0 }, ['K1 ic G5V-2', 'K2 ic G5V-2', 'Q1 ic BD139', 'D1 diode 1N4007', 'R1 resistor 1k'], { V: 'K1.COIL1 D1.K', M: 'K1.COIL2 K2.COIL1', C: 'K2.COIL2 D1.A Q1.C', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, IN('R1.1'))],
  ['R15 two 5V coils in series straight across 10V, switch', circuit({ V: 10, GND: 0 }, ['K1 ic G5V-2', 'K2 ic G5V-2', 'S1 ic EG1218'], { V: 'S1.COM', S: 'S1.1 K1.COIL1', M: 'K1.COIL2 K2.COIL1', GND: 'K2.COIL2' })],
  ['R18 relay, diode + resistor in series across coil', circuit({ V: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'R2 resistor 47', 'R1 resistor 1k'], { V: 'K1.COIL1 R2.1', X: 'R2.2 D1.K', C: 'K1.COIL2 D1.A Q1.C', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, IN('R1.1'))],
  ['R19 relay, diode + zener in series across coil', circuit({ V: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'Z1 zener 12V', 'R1 resistor 1k'], { V: 'K1.COIL1 Z1.A', X: 'Z1.K D1.K', C: 'K1.COIL2 D1.A Q1.C', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, IN('R1.1'))],
  ['R20 relay from L293D output', circuit({ V: 5, GND: 0 }, ['U1 ic L293DNE', 'K1 ic G5V-2'], { V: 'U1.VCC1 U1.VCC2 U1.1,2EN U1.3,4EN', GND: 'U1.GND U1.GND2 U1.GND3 U1.GND4 K1.COIL2 U1.2A U1.3A U1.4A', Y: 'U1.1Y K1.COIL1', IN: 'U1.1A' }, IN('U1.1A'))],
  ['R21 relay from TBD62083 with COMMON to coil supply', circuit({ V: 5, GND: 0 }, ['U1 ic TBD62083APG', 'K1 ic G5V-2'], { V: 'K1.COIL1 U1.COMMON', C: 'K1.COIL2 U1.O1', GND: 'U1.GND', IN: 'U1.I1' }, IN('U1.I1'))],
  ['R22 relay from ULN2803 COMMON to supply', circuit({ V: 5, GND: 0 }, ['U1 ic ULN2803A', 'K1 ic G5V-2'], { V: 'K1.COIL1 U1.COMMON', C: 'K1.COIL2 U1.OUT1', GND: 'U1.GND', IN: 'U1.IN1' }, IN('U1.IN1'))],
  ['R25 relay via MIC2981 source driver output, coil to GND, diode', circuit({ V: 5, GND: 0 }, ['U1 ic MIC2981YN', 'K1 ic G5V-2', 'D1 diode 1N4148'], { V: 'U1.VS', GND: 'U1.GND K1.COIL2 D1.A', O: 'U1.OUT1 K1.COIL1 D1.K', IN: 'U1.IN1' }, IN('U1.IN1'))],
  ['R30 relay coil directly 5V-GND no switch', circuit({ V: 5, GND: 0 }, ['K1 ic G5V-2'], { V: 'K1.COIL1', GND: 'K1.COIL2' })],
]);

family('555 timers', [
  ['T17 555 drives BC547 which drives LED', ast('NE555P', 9, ['R3 resistor 1k', 'Q1 ic BC547', 'R4 resistor 47', 'D1 led red'], { OUT: 'U1.OUT R3.1', B: 'R3.2 Q1.B', V: 'R4.1', L: 'R4.2 D1.A', C: 'D1.K Q1.C', GND: 'Q1.E' })],
  ['T21 555 CONT left open', ast('NE555P', 9, ['R3 resistor 470', 'D1 led red'], { OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A', GND: 'D1.K' })],
  ['T22 555 negative voltage generator: cap + on OUT side, diode pump', ast('NE555P', 9, ['C3 capacitor-polarized 10u', 'D2 diode 1N4148', 'D3 diode 1N4148', 'C4 capacitor-polarized 100u'], { OUT: 'U1.OUT C3.+', X: 'C3.- D2.K D3.A', GND: 'D2.A C4.+', VN: 'D3.K C4.-' })],
  ['T27 555 on split ±5, timing cap minus on -5', circuit({ VP: 5, VN: -5, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u'], { VP: 'U1.VCC U1.RESET R1.1', DI: 'R1.2 R2.1 U1.DISCH', T: 'R2.2 U1.THRES U1.TRIG C1.+', VN: 'U1.GND C1.-', OUT: 'U1.OUT' }, T({ OUT: 'U1.OUT' }))],
  ['T28 555 split ±5, timing cap minus on 0V GND', circuit({ VP: 5, VN: -5, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u'], { VP: 'U1.VCC U1.RESET R1.1', DI: 'R1.2 R2.1 U1.DISCH', T: 'R2.2 U1.THRES U1.TRIG C1.+', VN: 'U1.GND', GND: 'C1.-', OUT: 'U1.OUT' }, T({ OUT: 'U1.OUT' }))],
  ['T29 555 button on TRIG to GND, TRIG pull-up', circuit({ V: 9, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 100k', 'C1 capacitor-polarized 10u', 'R2 resistor 10k', 'S1 ic B3F-1000'], { V: 'U1.VCC U1.RESET R1.1 R2.1', T: 'R1.2 U1.THRES U1.DISCH C1.+', TR: 'U1.TRIG R2.2 S1.1', GND: 'U1.GND C1.- S1.3', OUT: 'U1.OUT' }, T({ OUT: 'U1.OUT' }))],
]);

family('op-amps and comparators', [
  ['O3 gain-2 reference buffer making VREF drawn as supply 5V from 2.5', circuit({ V: 9, VREF: 5, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k', 'R3 resistor 10k', 'R4 resistor 10k', 'Z1 zener 2V7'], { V: 'U1.V+ R1.1', GND: 'U1.V- Z1.A R4.2', REF: 'R1.2 Z1.K U1.IN1+', VREF: 'U1.OUT1 R3.1', M: 'R3.2 R4.1 U1.IN1-' })],
  ['O5 LM393 comparator, open collector output, pull-up, LED', circuit({ V: 5, GND: 0 }, ['U1 ic LM393P', 'R1 resistor 1k', 'D1 led red', 'R2 resistor 10k', 'R3 resistor 10k', 'R4 photoresistor'], { V: 'U1.VCC R1.1 R2.1', L: 'R1.2 D1.A', O: 'D1.K U1.1OUT', GND: 'U1.GND R3.2 U1.2IN+ U1.2IN-', A: 'R2.2 R4.1 U1.1IN+', B: 'U1.1IN-', X: 'R4.2 R3.1' }, T({ B: 'U1.1IN-' }))],
  ['O6 op-amp integrator ±12 TL072', circuit({ VP: 12, VN: -12, GND: 0 }, ['U1 ic TL072CP', 'R1 resistor 10k', 'C1 capacitor 100n', 'R2 resistor 1M'], { VP: 'U1.VCC+', VN: 'U1.VCC-', GND: 'U1.1IN+ U1.2IN+ U1.2IN-', IN: 'R1.1', M: 'R1.2 C1.1 R2.1 U1.1IN-', OUT: 'U1.1OUT C1.2 R2.2' }, T({ IN: 'R1.1' }))],
  ['O7 op-amp Schmitt relaxation oscillator single 9V LM358', circuit({ V: 9, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k', 'R3 resistor 10k', 'R4 resistor 100k', 'C1 capacitor 100n'], { V: 'U1.V+ R1.1', GND: 'U1.V- R2.2 C1.2 U1.IN2+ U1.IN2-', P: 'R1.2 R2.1 R3.1 U1.IN1+', OUT: 'U1.OUT1 R3.2 R4.1', N: 'R4.2 C1.1 U1.IN1-' })],
  ['O8 rail splitter with BD139/BD140 buffer', circuit({ VP: 6, VN: -6, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k', 'Q1 ic BD139', 'Q2 ic BD140'], { VP: 'U1.V+ R1.1 Q1.C', VN: 'U1.V- R2.2 Q2.C', MID: 'R1.2 R2.1 U1.IN1+', O: 'U1.OUT1 Q1.B Q2.B', GND: 'Q1.E Q2.E U1.IN1-' })],
  ['O9 TLE-style virtual ground: LM358 follower out = GND with single 9V battery', circuit({}, ['B1 battery 9V', 'U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k'], { P: 'B1.+ U1.V+ R1.1', N: 'B1.- U1.V- R2.2', MID: 'R1.2 R2.1 U1.IN1+', GND: 'U1.OUT1 U1.IN1-' })],
  ['O10 op-amp unused half left open', circuit({ V: 9, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k'], { V: 'U1.V+ R1.1', GND: 'U1.V- R2.2', MID: 'R1.2 R2.1 U1.IN1+', OUT: 'U1.OUT1 U1.IN1-' }, T({ OUT: 'U1.OUT1' }))],
  ['O12 LM386 standard amp 9V with speaker cap', circuit({ V: 9, GND: 0 }, ['U1 ic LM386N-1', 'C1 capacitor-polarized 220u', 'C2 capacitor 47n', 'R1 resistor 10', 'LS1 ic AST-01508MR-R', 'C3 capacitor-polarized 10u', 'P1 ic 3296W'], { V: 'U1.VS', GND: 'U1.GND U1.IN- LS1.2 C2.2 P1.3', IN: 'P1.1', W: 'P1.W U1.IN+', OUT: 'U1.VOUT C1.+ R1.1', Z: 'R1.2 C2.1', S: 'C1.- LS1.1', BP: 'U1.BYPASS C3.+', BPG: 'C3.-' }, T({ IN: 'P1.1' }))],
  ['O13 LM386 bridge-tied load: two LM386 outputs across speaker', circuit({ V: 9, GND: 0 }, ['U1 ic LM386N-1', 'U2 ic LM386N-1', 'LS1 ic AST-01508MR-R'], { V: 'U1.VS U2.VS', GND: 'U1.GND U2.GND U1.IN- U2.IN+', IN: 'U1.IN+ U2.IN-', O1: 'U1.VOUT LS1.1', O2: 'U2.VOUT LS1.2' }, T({ IN: 'U1.IN+' }))],
]);

family('LEDs', [
  ['L1 3 red parallel 5V 100R', par(5, '100', ['red', 'red', 'red'])],
  ['X1 LED with shunt resistor and series R 5V', circuit({ V: 5, GND: 0 }, ['R1 resistor 330', 'R2 resistor 10k', 'D1 led red'], { V: 'R1.1', A: 'R1.2 D1.A R2.1', GND: 'D1.K R2.2' })],
  ['X3 LM317 constant current 20mA into LED from 12V', circuit({ V: 12, GND: 0 }, ['U1 ic LM317KCS', 'R1 resistor 62', 'D1 led red'], { V: 'U1.INPUT', O: 'U1.OUTPUT R1.1', A: 'R1.2 U1.ADJUST D1.A', GND: 'D1.K' })],
  ['X4 JFET 2N3819 current source into LED 9V', circuit({ V: 9, GND: 0 }, ['Q1 ic 2N3819', 'D1 led red'], { V: 'Q1.D', A: 'Q1.S Q1.G D1.A', GND: 'D1.K' })],
  ['X5 NPN constant current sink LED', circuit({ V: 9, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 10k', 'D2 diode', 'D3 diode', 'R2 resistor 68', 'D1 led red'], { V: 'D1.A R1.1', C: 'D1.K Q1.C', B: 'Q1.B R1.2 D2.A', M: 'D2.K D3.A', GND: 'D3.K R2.2', E: 'Q1.E R2.1' })],
  ['X7 LED on pot wiper with 470 series', circuit({ V: 9, GND: 0 }, ['P1 ic 3296W', 'R1 resistor 470', 'D1 led red'], { V: 'P1.1', GND: 'P1.3 D1.K', W: 'P1.W R1.1', A: 'R1.2 D1.A' })],
  ['X8 fading LED: 1k into cap+LED, button charges', circuit({ V: 9, GND: 0 }, ['S1 ic B3F-1000', 'R1 resistor 1k', 'C1 capacitor-polarized 1000u', 'R2 resistor 470', 'D1 led red'], { V: 'S1.1', S: 'S1.3 R1.1', C: 'R1.2 C1.+ R2.1', A: 'R2.2 D1.A', GND: 'C1.- D1.K' })],
  ['X9 Charlieplex 6 LEDs on Uno D2-D4 with 3 resistors', circuit({}, ['U1 ic ARDUINO-UNO', 'R1 resistor 220', 'R2 resistor 220', 'R3 resistor 220', 'D1 led red', 'D2 led red', 'D3 led red', 'D4 led red', 'D5 led red', 'D6 led red'], { P2: 'U1.D2 R1.1', P3: 'U1.D3 R2.1', P4: 'U1.D4 R3.1', A: 'R1.2 D1.A D2.K D5.A D6.K', B: 'R2.2 D1.K D2.A D3.A D4.K', C: 'R3.2 D3.K D4.A D5.K D6.A', GND: 'U1.GND' })],
  ['X10 common-anode 7seg, one resistor on COM, CD4511? no: driven by 74HC04s', circuit({ V: 5, GND: 0 }, ['U1 ic SA56-11EWA', 'R1 resistor 220', 'U2 ic SN74HC04N'], { V: 'R1.1 U2.VCC', C: 'R1.2 U1.COM', GND: 'U2.GND U2.2A U2.3A U2.4A U2.5A U2.6A', Y: 'U2.1Y U1.a', IN: 'U2.1A' }, T({ IN: 'U2.1A' }))],
  ['X12 LED with 220 between two 74HC04 outputs', circuit({ V: 5, GND: 0 }, ['U1 ic SN74HC04N', 'R1 resistor 220', 'D1 led red'], { V: 'U1.VCC', GND: 'U1.GND U1.3A U1.4A U1.5A U1.6A', IN: 'U1.1A', Y1: 'U1.1Y U1.2A R1.1', L: 'R1.2 D1.A', Y2: 'U1.2Y D1.K' }, T({ IN: 'U1.1A' }))],
  ['X13 LED from CD4017 output, 1k to GND', circuit({ V: 9, GND: 0 }, ['U1 ic CD4017BE', 'R1 resistor 1k', 'D1 led red'], { V: 'U1.VDD', GND: 'U1.VSS U1.RESET U1.CLOCK~INHIBIT R1.2', CLK: 'U1.CLOCK', Q0: 'U1.Q0 D1.A', K: 'D1.K R1.1' }, T({ CLK: 'U1.CLOCK' }))],
  ['X15 LED from 74HC595 output 330', circuit({ V: 5, GND: 0 }, ['U1 ic SN74HC595N', 'R1 resistor 330', 'D1 led red'], { V: 'U1.VCC U1.SRCLR\'', GND: 'U1.GND U1.OE\' D1.K', Q: 'U1.QA R1.1', L: 'R1.2 D1.A', D: 'U1.SER', C: 'U1.SRCLK', R: 'U1.RCLK' }, T({ D: 'U1.SER', C: 'U1.SRCLK', R: 'U1.RCLK' }))],
]);

family('resistors, supplies, regulators and boards', [
  ['H5 divider 10k/10k across 12V', circuit({ V: 12, GND: 0 }, ['R1 resistor 10k', 'R2 resistor 10k'], { V: 'R1.1', M: 'R1.2 R2.1', GND: 'R2.2' }, T({ M: 'R1.2' }))],
  ['H12 1k pull-up 12V to 555 DISCH open collector', circuit({ V: 12, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 10k', 'C1 capacitor 100n', 'R4 resistor 1k'], { V: 'U1.VCC U1.RESET R1.1 R4.1', T: 'R1.2 U1.THRES U1.TRIG C1.1', GND: 'U1.GND C1.2', D: 'U1.DISCH R4.2', OUT: 'U1.OUT' }, T({ OUT: 'U1.OUT', D: 'U1.DISCH' }))],
  ['B6 7805 output to Pico VSYS', circuit({ VIN: 9, GND: 0 }, ['U1 ic RPI-PICO', 'U2 ic LM7805CT'], { VIN: 'U2.IN', V: 'U2.OUT U1.VSYS', GND: 'U2.GND U1.GND' })],
  ['B8 Uno powered by USB only, LED on D13', circuit({}, ['U1 ic ARDUINO-UNO', 'R1 resistor 330', 'D1 led red'], { P: 'U1.D13 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND' })],
  ['B10 Uno 9V battery into VIN, LED on D13', circuit({}, ['B1 battery 9V', 'U1 ic ARDUINO-UNO', 'R1 resistor 330', 'D1 led red'], { P: 'B1.+ U1.VIN', GND: 'B1.- U1.GND D1.K', D: 'U1.D13 R1.1', L: 'R1.2 D1.A' })],
  ['D1 zener + BD139 series regulator, output drawn as +5V supply', circuit({ VIN: 12, V5: 5, GND: 0 }, ['Q1 ic BD139', 'R1 resistor 1k', 'Z1 zener 5V6', 'R2 resistor 220'], { VIN: 'Q1.C R1.1', B: 'R1.2 Z1.K Q1.B', GND: 'Z1.A R2.2', V5: 'Q1.E R2.1' })],
  ['D2 same, output not drawn as supply', circuit({ VIN: 12, GND: 0 }, ['Q1 ic BD139', 'R1 resistor 1k', 'Z1 zener 5V6', 'R2 resistor 220'], { VIN: 'Q1.C R1.1', B: 'R1.2 Z1.K Q1.B', GND: 'Z1.A R2.2', V5: 'Q1.E R2.1' }, T({ V5: 'Q1.E' }))],
  ['Y1 9V+9V for ±9 with centre ground, TL072 follower', circuit({}, ['B1 battery 9V', 'B2 battery 9V', 'U1 ic TL072CP', 'R1 resistor 10k'], { P: 'B1.+ U1.VCC+', GND: 'B1.- B2.+ R1.2 U1.1IN+', N: 'B2.- U1.VCC-', O: 'U1.1OUT U1.1IN- R1.1' })],
  ['Y2 4x1.5V cells in series for 555 LED', circuit({}, ['B1 battery 1.5V', 'B2 battery 1.5V', 'B3 battery 1.5V', 'B4 battery 1.5V', 'U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', 'R3 resistor 220', 'D1 led red'], { P: 'B1.+ U1.VCC U1.RESET R1.1', J1: 'B1.- B2.+', J2: 'B2.- B3.+', J3: 'B3.- B4.+', GND: 'B4.- U1.GND C1.- D1.K', DI: 'R1.2 R2.1 U1.DISCH', T: 'R2.2 U1.THRES U1.TRIG C1.+', OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A' })],
  ['Y3 battery with switch in lead, LED 330', circuit({}, ['B1 battery 9V', 'S1 ic EG1218', 'R1 resistor 330', 'D1 led red'], { P: 'B1.+ S1.COM', SW: 'S1.1 R1.1', L: 'R1.2 D1.A', N: 'B1.- D1.K' })],
  ['Y5 battery 9V + bench supply 9V on same rail', circuit({ V: 9, GND: 0 }, ['B1 battery 9V', 'R1 resistor 1k', 'D1 led red'], { V: 'B1.+ R1.1', GND: 'B1.- D1.K', L: 'R1.2 D1.A' })],
  ['Y6 two 9V batteries in parallel', circuit({}, ['B1 battery 9V', 'B2 battery 9V', 'R1 resistor 1k', 'D1 led red'], { P: 'B1.+ B2.+ R1.1', N: 'B1.- B2.- D1.K', L: 'R1.2 D1.A' })],
  ['Y10 two 9V batteries: 18V series, LED 1k', circuit({}, ['B1 battery 9V', 'B2 battery 9V', 'R1 resistor 1k', 'D1 led red'], { P: 'B1.+ R1.1', J: 'B1.- B2.+', N: 'B2.- D1.K', L: 'R1.2 D1.A' })],
  // ESP2: the hint not to plug in USB at the same time.
  ['ESP2 ESP32 3V3 pin fed by 2xAA', circuit({}, ['B1 battery 3V', 'U1 ic ESP32-DEVKITC'], { P: 'B1.+ U1.3V3', N: 'B1.- U1.GND' }), ['BOARD_POWER_SHORT']],
  // ESP3: the hint not to plug in USB at the same time.
  ['ESP3 Uno 5V pin fed by 3xAA', circuit({}, ['B1 battery 4.5V', 'U1 ic ARDUINO-UNO'], { P: 'B1.+ U1.5V', N: 'B1.- U1.GND' }), ['BOARD_POWER_SHORT']],
  ['P3 Uno 3 GNDs, only one wired', circuit({}, ['U1 ic ARDUINO-UNO', 'R1 resistor 330', 'D1 led red'], { P: 'U1.D13 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND2' })],
]);

family('chips', [
  ['C1 CD4066 on ±5', circuit({ VP: 5, VN: -5, GND: 0 }, ['U1 ic CD4066BE'], { VP: 'U1.VDD U1.CONTROL~A', VN: 'U1.VSS', IN: 'U1.SIG~A~IN/OUT', OUT: 'U1.SIG~A~OUT/IN' }, T({ IN: 'U1.SIG~A~IN/OUT', OUT: 'U1.SIG~A~OUT/IN' }))],
  ['C3 CD4051 VEE=VSS=GND, VDD 5', circuit({ V: 5, GND: 0 }, ['U1 ic CD4051BE'], { V: 'U1.VDD', GND: 'U1.VSS U1.VEE U1.INH U1.A U1.B U1.C' })],
  ['C13 TLC272 on ±5', circuit({ VP: 5, VN: -5, GND: 0 }, ['U1 ic TLC272CP'], { VP: 'U1.VDD', VN: 'U1.GND', GND: 'U1.1IN+ U1.2IN+', O1: 'U1.1OUT U1.1IN-', O2: 'U1.2OUT U1.2IN-' })],
  ['C16 LM386 on 12V', circuit({ V: 12, GND: 0 }, ['U1 ic LM386N-1'], { V: 'U1.VS', GND: 'U1.GND U1.IN-', I: 'U1.IN+', O: 'U1.VOUT' }, T({ I: 'U1.IN+', O: 'U1.VOUT' }))],
  ['P5 LM741 offset null pins left open', circuit({ VP: 15, VN: -15, GND: 0 }, ['U1 ic LM741CN', 'R1 resistor 10k', 'R2 resistor 100k'], { VP: 'U1.V+', VN: 'U1.V-', GND: 'U1.IN+', I: 'R1.1', M: 'R1.2 R2.1 U1.IN-', O: 'U1.OUT R2.2' }, T({ I: 'R1.1' }))],
  ['I1 74HC14 one gate used, unused inputs open', circuit({ V: 5, GND: 0 }, ['U1 ic SN74HC14N', 'R1 resistor 10k', 'C1 capacitor 100n'], { V: 'U1.VCC', GND: 'U1.GND C1.2', A: 'U1.1A R1.1 C1.1', Y: 'U1.1Y R1.2' })],
  ["I3 74HC125 OE' tied low, buffer", circuit({ V: 5, GND: 0 }, ['U1 ic SN74HC125N'], { V: 'U1.VCC', GND: "U1.GND U1.1OE'", A: 'U1.1A', Y: 'U1.1Y' }, T({ A: 'U1.1A', Y: 'U1.1Y' }))],
  ['I4 DIP switch to GND with pull-ups into 74HC04', circuit({ V: 5, GND: 0 }, ['U1 ic SN74HC04N', 'S1 ic 206-4', 'R1 resistor 10k', 'R2 resistor 10k'], { V: 'U1.VCC R1.1 R2.1', GND: 'U1.GND S1.1 S1.2 U1.3A U1.4A U1.5A U1.6A', A: 'S1.8 R1.2 U1.1A', B: 'S1.7 R2.2 U1.2A' })],
  ['I7 button to VCC into CD4017 CLOCK with pull-down 10k', circuit({ V: 9, GND: 0 }, ['U1 ic CD4017BE', 'S1 ic B3F-1000', 'R1 resistor 10k'], { V: 'U1.VDD S1.1', GND: 'U1.VSS U1.RESET U1.CLOCK~INHIBIT R1.2', C: 'S1.3 R1.1 U1.CLOCK', Q: 'U1.Q0' }, T({ Q: 'U1.Q0' }))],
]);

family('transistors', [
  ['Q1 PNP emitter follower, collector GND, emitter via R to VCC, base from divider', circuit({ V: 9, GND: 0 }, ['Q1 ic BC557', 'R1 resistor 1k', 'R2 resistor 10k', 'R3 resistor 10k'], { V: 'R1.1 R2.1', E: 'R1.2 Q1.E', B: 'R2.2 R3.1 Q1.B', GND: 'Q1.C R3.2' }, T({ E: 'Q1.E' }))],
  // Q2: an open base is told as a hint.
  ['Q2 NPN reverse-avalanche noise source: E to +12 via R, C to GND?', circuit({ V: 12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 10k', 'C1 capacitor 100n'], { V: 'R1.1', E: 'R1.2 Q1.E C1.1', GND: 'Q1.C', OUT: 'C1.2' }, T({ OUT: 'C1.2' })), ['TRANSISTOR_LEG_OPEN']],
  ['Q3 NPN reverse-avalanche noise: base-emitter junction only', circuit({ V: 12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 10k', 'C1 capacitor 100n'], { V: 'R1.1', E: 'R1.2 Q1.E C1.1', GND: 'Q1.B', OUT: 'C1.2' }, T({ OUT: 'C1.2', C: 'Q1.C' }))],
  ['Q4 negative-resistance flasher: NPN E to +9 via R + cap + LED, C to GND?', circuit({ V: 9, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k', 'C1 capacitor-polarized 470u', 'D1 led red'], { V: 'R1.1', E: 'R1.2 Q1.E C1.+ D1.A', GND: 'Q1.C C1.- D1.K' }, T({ B: 'Q1.B' }))],
  ['Q5 complementary pair class B single supply, PNP collector GND', circuit({ V: 12, GND: 0 }, ['Q1 ic BD139', 'Q2 ic BD140', 'R1 resistor 1k', 'R2 resistor 1k', 'R3 resistor 8.2', 'C1 capacitor-polarized 470u'], { V: 'Q1.C R1.1', B1: 'R1.2 Q1.B', B2: 'Q2.B R2.1', GND: 'Q2.C R2.2 R3.2', E: 'Q1.E Q2.E C1.+', O: 'C1.- R3.1', IN: 'R1.2' }, T({}))],
  ['Q6 phase splitter split supply, collector R to +12, emitter R to -12', circuit({ VP: 12, VN: -12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 4.7k', 'R2 resistor 4.7k', 'R3 resistor 10k'], { VP: 'R1.1', C: 'R1.2 Q1.C', E: 'Q1.E R2.1', VN: 'R2.2', GND: 'R3.2', B: 'Q1.B R3.1' }, T({ C: 'Q1.C', E: 'Q1.E' }))],
  ['Q7 PNP common collector on negative supply: C on -12, E via R to GND', circuit({ GND: 0, VN: -12 }, ['Q1 ic BC557', 'R1 resistor 1k', 'R2 resistor 10k'], { GND: 'R1.1', E: 'R1.2 Q1.E', VN: 'Q1.C', B: 'Q1.B R2.2', IN: 'R2.1' }, T({ IN: 'R2.1', E: 'Q1.E' }))],
  ['Q8 NPN common collector on +V, emitter on -12 via R', circuit({ VP: 12, VN: -12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 4.7k'], { VP: 'Q1.C', E: 'Q1.E R1.1', VN: 'R1.2', GND: 'Q1.B' }, T({ E: 'Q1.E' }))],
  ['Q9 bootstrap emitter follower with C from E to bias node', circuit({ V: 12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 47k', 'R2 resistor 47k', 'R3 resistor 47k', 'R4 resistor 4.7k', 'C1 capacitor-polarized 10u'], { V: 'Q1.C R1.1', M: 'R1.2 R2.1 R3.1 C1.-', B: 'R3.2 Q1.B', GND: 'R2.2 R4.2', E: 'Q1.E R4.1 C1.+' }, T({ B: 'Q1.B', E: 'Q1.E' }))],
  ['Q14 NPN emitter follower base on 5V, emitter R', circuit({ V5: 5, V12: 12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k'], { V12: 'Q1.C', V5: 'Q1.B', E: 'Q1.E R1.1', GND: 'R1.2' }, T({ E: 'Q1.E' }))],
  ['Q17 N-ch MOSFET high-side source follower', circuit({ V: 12, GND: 0 }, ['Q1 ic IRFZ44N', 'L1 lamp', 'R1 resistor 10k'], { V: 'Q1.D', S: 'Q1.S L1.1', GND: 'L1.2', G: 'Q1.G R1.2', IN: 'R1.1' }, T({ IN: 'R1.1' }))],
  ['Q19 PNP Sziklai/Darlington output stage with PNP C on GND, E on output net with load', circuit({ V: 12, GND: 0 }, ['Q1 ic BC557', 'Q2 ic BD140', 'R1 resistor 1k'], { V: 'R1.1', E: 'R1.2 Q2.E', M: 'Q2.B Q1.E', GND: 'Q1.C Q2.C', IN: 'Q1.B' }, T({ IN: 'Q1.B', E: 'Q2.E' }))],
  ['Q20 transistor astable with PNP pair on negative supply', circuit({ GND: 0, VN: -9 }, ['Q1 ic BC557', 'Q2 ic BC557', 'R1 resistor 470', 'R2 resistor 47k', 'R3 resistor 47k', 'R4 resistor 470', 'C1 capacitor-polarized 10u', 'C2 capacitor-polarized 10u', 'D1 led red', 'D2 led red'], { VN: 'R1.2 R2.2 R3.2 R4.2', L1: 'R1.1 D1.K', C1: 'D1.A Q1.C C1.-', B2: 'C1.+ R3.1 Q2.B', L2: 'R4.1 D2.K', C2: 'D2.A Q2.C C2.-', B1: 'C2.+ R2.1 Q1.B', GND: 'Q1.E Q2.E' })],
]);

family('capacitors, outputs, zeners and the rest', [
  ['K1 electrolytic coupling cap between two bias points', circuit({ V: 12, GND: 0 }, ['R1 resistor 10k', 'R2 resistor 10k', 'R3 resistor 10k', 'R4 resistor 47k', 'C1 capacitor-polarized 10u'], { V: 'R1.1 R3.1', A: 'R1.2 R2.1 C1.+', B: 'C1.- R3.2 R4.1', GND: 'R2.2 R4.2' })],
  ['K3 cap across zener', circuit({ V: 12, GND: 0 }, ['R1 resistor 470', 'Z1 zener 5V1', 'C1 capacitor-polarized 100u'], { V: 'R1.1', O: 'R1.2 Z1.K C1.+', GND: 'Z1.A C1.-' })],
  ['K5 bipolar supplies: cap from GND to -12 with + on GND', circuit({ GND: 0, VN: -12 }, ['C1 capacitor-polarized 100u'], { GND: 'C1.+', VN: 'C1.-' })],
  ['K7 non-polarised cap any way round across supply', circuit({ V: 5, GND: 0 }, ['C1 capacitor 100n'], { V: 'C1.2', GND: 'C1.1' })],
  ['K8 555 CONT cap + to CONT, - to GND', circuit({ V: 9, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', 'C2 capacitor-polarized 1u'], { V: 'U1.VCC U1.RESET R1.1', DI: 'R1.2 R2.1 U1.DISCH', T: 'R2.2 U1.THRES U1.TRIG C1.+', GND: 'U1.GND C1.- C2.-', CV: 'U1.CONT C2.+', OUT: 'U1.OUT' }, T({ OUT: 'U1.OUT' }))],
  ['K10 timing cap via resistor to GND (+ on TRIG side), fine', circuit({ V: 9, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', 'R5 resistor 10'], { V: 'U1.VCC U1.RESET R1.1', DI: 'R1.2 R2.1 U1.DISCH', T: 'R2.2 U1.THRES U1.TRIG C1.+', X: 'C1.- R5.1', GND: 'U1.GND R5.2', OUT: 'U1.OUT' }, T({ OUT: 'U1.OUT' }))],
  ['K11 emitter bypass electrolytic in CE amp', circuit({ V: 12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 47k', 'R2 resistor 10k', 'R3 resistor 4.7k', 'R4 resistor 1k', 'C1 capacitor-polarized 100u'], { V: 'R1.1 R3.1', B: 'R1.2 R2.1 Q1.B', C: 'R3.2 Q1.C', E: 'Q1.E R4.1 C1.+', GND: 'R2.2 R4.2 C1.-' }, T({ B: 'Q1.B', C: 'Q1.C' }))],
  ['J1 74LS06 outputs paralleled', circuit({ V: 5, GND: 0 }, ['U1 ic SN74LS06N', 'R1 resistor 1k'], { V: 'U1.VCC R1.1', GND: 'U1.GND U1.3A U1.4A U1.5A U1.6A', A: 'U1.1A', B: 'U1.2A', O: 'U1.1Y U1.2Y R1.2' }, T({ A: 'U1.1A', B: 'U1.2A' }))],
  ['J4 CD4066 two switch outputs joined', circuit({ V: 9, GND: 0 }, ['U1 ic CD4066BE'], { V: 'U1.VDD', GND: 'U1.VSS', A: 'U1.SIG~A~IN/OUT', B: 'U1.SIG~B~IN/OUT', O: 'U1.SIG~A~OUT/IN U1.SIG~B~OUT/IN', CA: 'U1.CONTROL~A', CB: 'U1.CONTROL~B' }, T({ A: 'U1.SIG~A~IN/OUT', B: 'U1.SIG~B~IN/OUT', CA: 'U1.CONTROL~A', CB: 'U1.CONTROL~B' }))],
  ['J5 4017 Q0 and Q5 through diodes OR into LED', circuit({ V: 9, GND: 0 }, ['U1 ic CD4017BE', 'D1 diode 1N4148', 'D2 diode 1N4148', 'R1 resistor 1k', 'D3 led red'], { V: 'U1.VDD', GND: 'U1.VSS U1.RESET U1.CLOCK~INHIBIT D3.K', C: 'U1.CLOCK', Q0: 'U1.Q0 D1.A', Q5: 'U1.Q5 D2.A', O: 'D1.K D2.K R1.1', L: 'R1.2 D3.A' }, T({ C: 'U1.CLOCK' }))],
  ['J6 two 555 OUTs mixed through resistors', circuit({ V: 9, GND: 0 }, ['U1 ic NE556N', 'R1 resistor 1k', 'R2 resistor 1k'], { V: 'U1.VCC U1.1RESET U1.2RESET', GND: 'U1.GND', T1: 'U1.1TRIG U1.1THRES', T2: 'U1.2TRIG U1.2THRES', O1: 'U1.1OUT R1.1', O2: 'U1.2OUT R2.1', M: 'R1.2 R2.2' }, T({ M: 'R1.2' }))],
  ['J9 output on net NAMED VCC that is not a supply', circuit({ V5: 5, GND: 0 }, ['U1 ic SN74HC04N', 'R1 resistor 10k'], { V5: 'U1.VCC', GND: 'U1.GND U1.2A U1.3A U1.4A U1.5A U1.6A R1.2', A: 'U1.1A', VCC: 'U1.1Y R1.1' }, T({ A: 'U1.1A' }))],
  ['J10 ULN2003 outputs paralleled', circuit({ V: 12, GND: 0 }, ['U1 ic ULN2003AN', 'L1 lamp'], { V: 'L1.1 U1.COM', O: 'L1.2 U1.1C U1.2C', GND: 'U1.E', IN: 'U1.1B U1.2B' }, T({ IN: 'U1.1B' }))],
  ['J13 CD4050 buffers paralleled, same input', circuit({ V: 9, GND: 0 }, ['U1 ic CD4050BE'], { V: 'U1.VCC', GND: 'U1.VSS U1.C U1.D U1.E U1.F', IN: 'U1.A U1.B', O: 'U1.G U1.H' }, T({ IN: 'U1.A' }))],
  ['Z1 zener with no value reverse across 12V rail', circuit({ V: 12, GND: 0 }, ['Z1 zener'], { V: 'Z1.K', GND: 'Z1.A' })],
  ['Z2 zener 1N4742A (12 V part number) reverse across 9V', circuit({ V: 9, GND: 0 }, ['Z1 zener 1N4742A'], { V: 'Z1.K', GND: 'Z1.A' })],
  ['Z3 zener 15V reverse across 12V', circuit({ V: 12, GND: 0 }, ['Z1 zener 15V'], { V: 'Z1.K', GND: 'Z1.A' })],
  ['Z6 TVS-like diode reverse across rail', circuit({ V: 12, GND: 0 }, ['D1 diode 1N4007'], { V: 'D1.K', GND: 'D1.A' })],
  ['Z7 7805 protection diode OUT->IN', circuit({ VIN: 9, GND: 0 }, ['U1 ic LM7805CT', 'D1 diode 1N4007'], { VIN: 'U1.IN D1.K', O: 'U1.OUT D1.A', GND: 'U1.GND' }, T({ O: 'U1.OUT' }))],
  ['BZ4 buzzer low side NPN on 9V', circuit({ V: 9, GND: 0 }, ['BZ1 ic AI-1223-TWT-5V-2-R', 'Q1 ic BC547', 'R1 resistor 1k'], { V: 'BZ1.+', C: 'BZ1.- Q1.C', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, T({ IN: 'R1.1' }))],
  ['PU2 DRV5023 hall output to Uno D2', circuit({}, ['U1 ic DRV5023AJQLPG', 'U2 ic ARDUINO-UNO'], { V: 'U1.VCC U2.5V', GND: 'U1.GND U2.GND', O: 'U1.OUT U2.D2' })],
]);
