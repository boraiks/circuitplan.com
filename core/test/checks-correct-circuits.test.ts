// Circuits that work as drawn, from textbooks and lab sheets, that the electrical checks must leave
// alone: no danger at all, and no warning but a hint listed with the circuit, each one right for it.
// Where these checks are the feature first-year students rely on, a word wrong here is worse than
// a word missing.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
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
      const [ref, kind, ...rest] = line.split(' ');
      const value = rest.join(' ');
      return kind === 'ic' ? { ref, kind, part: value } : { ref, kind: kind as Circuit['parts'][number]['kind'], ...(value ? { value } : {}) };
    }),
    nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(' ').filter(Boolean).map((p) => p.replace(/~/g, ' ')) })),
    ...more,
  };
}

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

const lamp = (v: number, ohms: string, colour = '') => circuit({ VCC: v, GND: 0 }, [`R1 resistor ${ohms}`, `D1 led ${colour}`.trim()], { VCC: 'R1.1', L: 'R1.2 D1.A', GND: 'D1.K' });
// A 555 that runs by itself, and what is on its output.
const astable = (parts: string[], nets: Record<string, string>, supplies: Record<string, number> = { VCC: 9, GND: 0 }, chip = 'NE555P') => {
  const base: Record<string, string> = { VCC: `U1.${chip === 'TLC555CP' ? 'VDD' : 'VCC'} U1.RESET R1.1`, DISCH: 'R1.2 R2.1 U1.DISCH', TIMING: 'R2.2 U1.THRES U1.TRIG C1.+', GND: 'U1.GND C1.- C2.2', CV: 'U1.CONT C2.1' };
  for (const [n, p] of Object.entries(nets)) base[n] = base[n] ? `${base[n]} ${p}` : p;
  return circuit(supplies, [`U1 ic ${chip}`, 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', 'C2 capacitor 10n', ...parts], base);
};
const out555 = (ohms: string, v = 9, chip = 'NE555P', colour = 'red') => astable([`R3 resistor ${ohms}`, `D1 led ${colour}`], { OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A', GND: 'D1.K' }, { VCC: v, GND: 0 }, chip);
const sink555 = (ohms: string, v = 9, chip = 'NE555P', colour = 'red') => astable([`R3 resistor ${ohms}`, `D1 led ${colour}`], { VCC: 'R3.1', L: 'R3.2 D1.A', OUT: 'U1.OUT D1.K' }, { VCC: v, GND: 0 }, chip);
const relayIn = { terminals: [{ name: 'IN', pin: 'R1.1' }] };
// The nets of a circuit, to change one by name.
const net = (c: Circuit, name: string) => c.nets.find((n) => n.name === name)!;

// LEDs between two supplies: volts, resistor, colour, and a hint that is right for it.
// 47 kΩ and 100 kΩ leave a red LED at a few tens of microamps, where it looks off; 56 Ω on 5 V
// gives a blue LED about 32 mA, more than it is made for.
const lamps: [number, string, string, string[]?][] = [
  [5, '330', 'red'],
  [5, '220', ''],
  [9, '470', 'red'],
  [12, '1k', 'white'],
  [3.3, '100', 'red'],
  [3.3, '47', 'white'],
  [3.3, '33', 'blue'],
  [3, '22', 'white'],
  [3, '10', 'blue'],
  [3, '47', 'green'],
  [5, '4.7k', 'red'],
  [5, '4k7', 'green'],
  [5, '10k', 'red'],
  [12, '47k', 'red'],
  [24, '1.5k', 'red'],
  [5, '100', 'red'],
  [5, '68', 'white'],
  [5, '150', 'green'],
  [9, '1k', 'yellow'],
  [5, '47k', 'red', ['LED_TOO_LITTLE_CURRENT']],
  [9, '100k', 'red', ['LED_TOO_LITTLE_CURRENT']],
  [5, '22k', 'red'],
  [3.3, '10k', 'red'],
  [2, '10', 'red'],
  [5, '', 'red'],
  [5, '10k?', 'red'],
  [5, '330', 'light'],
  [5, '330', 'RGB'],
  [5, '330', 'IR'],
  [5, '82', 'white'],
  [5, '56', 'blue', ['LED_TOO_MUCH_CURRENT']],
  [5, '120', 'green'],
];
family('LEDs between two supplies', lamps.map(([v, r, colour, allowed]) => [`lamp ${v} V ${r || '(no value)'} ${colour || '(no colour)'}`, lamp(v, r, colour), allowed]));

const leds: Case[] = [
  ['LED, resistor on cathode side 5V 330', circuit({ VCC: 5, GND: 0 }, ['R1 resistor 330', 'D1 led red'], { VCC: 'D1.A', K: 'D1.K R1.1', GND: 'R1.2' })],
  ['LED via slide switch then 470 at 9V', circuit({ VCC: 9, GND: 0 }, ['S1 ic EG1218', 'R1 resistor 470', 'D1 led red'], { VCC: 'S1.COM', A: 'S1.1 R1.1', L: 'R1.2 D1.A', GND: 'D1.K' })],
  ['LED via pot (rheostat) + 330 at 9V', circuit({ VCC: 9, GND: 0 }, ['P1 ic 3296W', 'R1 resistor 330', 'D1 led red'], { VCC: 'P1.1', W: 'P1.W R1.1', L: 'R1.2 D1.A', GND: 'D1.K' })],
  ['LED via button then 330 at 5V', circuit({ VCC: 5, GND: 0 }, ['S1 ic B3F-1000', 'R1 resistor 330', 'D1 led red'], { VCC: 'S1.1', B: 'S1.3 R1.1', L: 'R1.2 D1.A', GND: 'D1.K' })],
  ['2 red LEDs series 12V 470', circuit({ VCC: 12, GND: 0 }, ['R1 resistor 470', 'D1 led red', 'D2 led red'], { VCC: 'R1.1', L: 'R1.2 D1.A', M: 'D1.K D2.A', GND: 'D2.K' })],
  ['3 white LEDs series 12V 100', circuit({ VCC: 12, GND: 0 }, ['R1 resistor 100', 'D1 led white', 'D2 led white', 'D3 led white'], { VCC: 'R1.1', L: 'R1.2 D1.A', M: 'D1.K D2.A', N: 'D2.K D3.A', GND: 'D3.K' })],
  ['4 red LEDs series 12V 220', circuit({ VCC: 12, GND: 0 }, ['R1 resistor 220', 'D1 led red', 'D2 led red', 'D3 led red', 'D4 led red'], { VCC: 'R1.1', L: 'R1.2 D1.A', M: 'D1.K D2.A', N: 'D2.K D3.A', O: 'D3.K D4.A', GND: 'D4.K' })],
  // Three white LEDs take about 9 V together, as much as the battery gives: most LEDs need a resistor, and the hint says so once.
  ['3 white LEDs series 9V no resistor (battery light)', circuit({ VCC: 9, GND: 0 }, ['D1 led white', 'D2 led white', 'D3 led white'], { VCC: 'D1.A', M: 'D1.K D2.A', N: 'D2.K D3.A', GND: 'D3.K' }), ['LED_NO_RESISTOR']],
  ['2 LEDs parallel each own R 5V', circuit({ VCC: 5, GND: 0 }, ['R1 resistor 330', 'R2 resistor 330', 'D1 led red', 'D2 led green'], { VCC: 'R1.1 R2.1', L: 'R1.2 D1.A', M: 'R2.2 D2.A', GND: 'D1.K D2.K' })],
  ['LED +12 to -12 via 1k', circuit({ VP: 12, VN: -12, GND: 0 }, ['R1 resistor 1k', 'D1 led red'], { VP: 'R1.1', L: 'R1.2 D1.A', VN: 'D1.K' })],
  ['LED GND to -9 via 680', circuit({ GND: 0, VN: -9 }, ['R1 resistor 680', 'D1 led red'], { GND: 'R1.1', L: 'R1.2 D1.A', VN: 'D1.K' })],
  ['LED on 3.3 V rail with red 2mA indicator 1k', lamp(3.3, '1k', 'red')],
  ['white LED on CR2032-like 3V supply, no resistor', circuit({ VCC: 3, GND: 0 }, ['D1 led white'], { VCC: 'D1.A', GND: 'D1.K' })],
  ['red LED between +5 and +3.3 rails, no resistor', circuit({ V5: 5, V3: 3.3, GND: 0 }, ['D1 led red'], { V5: 'D1.A', V3: 'D1.K' })],
  ['red LED 9V battery 470', circuit({}, ['B1 battery 9V', 'R1 resistor 470', 'D1 led red'], { P: 'B1.+ R1.1', L: 'R1.2 D1.A', N: 'B1.- D1.K' })],
  ['red LED battery no voltage 470', circuit({}, ['B1 battery', 'R1 resistor 470', 'D1 led red'], { P: 'B1.+ R1.1', L: 'R1.2 D1.A', N: 'B1.- D1.K' })],
  ['LED via LDR (night light no fixed R)', circuit({ VCC: 9, GND: 0 }, ['R1 photoresistor', 'D1 led red'], { VCC: 'R1.1', L: 'R1.2 D1.A', GND: 'D1.K' })],
  ['Opto PC817 LED with 330', circuit({ VCC: 5, GND: 0 }, ['R1 resistor 330', 'U1 ic PC817XNNSZ1B', 'R2 resistor 10k'], { VCC: 'R1.1 R2.1', L: 'R1.2 U1.A', GND: 'U1.K U1.E', OUT: 'R2.2 U1.C' })],
  ['7805 then LED 330', circuit({ VIN: 9, GND: 0 }, ['U1 ic LM7805CT', 'C1 capacitor-polarized 100u', 'C2 capacitor 100n', 'R1 resistor 330', 'D1 led red'], { VIN: 'U1.IN C1.+', GND: 'U1.GND C1.- C2.2 D1.K', V5: 'U1.OUT C2.1 R1.1', L: 'R1.2 D1.A' })],
  ['bicolour antiparallel LEDs between two 74HC04 outputs', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC04N', 'R1 resistor 330', 'D1 led red', 'D2 led green'], { VCC: 'U1.VCC', GND: 'U1.GND U1.3A U1.4A U1.5A U1.6A', IN: 'U1.1A', Y1: 'U1.1Y R1.1 U1.2A', X: 'R1.2 D1.A D2.K', Y2: 'U1.2Y D1.K D2.A' }, { terminals: [{ name: 'IN', pin: 'U1.1A' }] })],
  ['bicolour antiparallel between +5 and GND with R (polarity show)', circuit({ VCC: 5, GND: 0 }, ['R1 resistor 330', 'D1 led red', 'D2 led green'], { VCC: 'R1.1', X: 'R1.2 D1.A D2.K', GND: 'D1.K D2.A' })],
];
family('LEDs with their resistors', leds);

const timers: Case[] = [
  ['555 astable LED sourcing 470 red 9V', out555('470')],
  ['555 astable LED sinking 470 red 9V', sink555('470')],
  ['555 two LEDs one to each rail 9V', astable(['R3 resistor 470', 'D1 led red', 'R4 resistor 470', 'D2 led green'], { VCC: 'R3.1', L: 'R3.2 D1.A', OUT: 'U1.OUT D1.K R4.1', M: 'R4.2 D2.A', GND: 'D2.K' })],
  ['555 at 5V, 100R red LED sourcing', out555('100', 5)],
  ['555 at 5V, 120R red LED sourcing', out555('120', 5)],
  ['555 at 5V, 150R red LED sourcing', out555('150', 5)],
  ['555 at 5V, 150R red LED sinking', sink555('150', 5)],
  ['555 at 9V, 220R red LED sourcing', out555('220')],
  ['555 at 9V, 330R red LED sourcing', out555('330')],
  ['555 at 12V, 330R red LED sourcing', out555('330', 12)],
  ['555 at 12V, 470R red LED sourcing', out555('470', 12)],
  ['TLC555 at 5V, 100R LED', out555('100', 5, 'TLC555CP')],
  ['555 at 9V, 47k LED sourcing (indicator)', out555('47k')],
  ['555 electrolytic on CONT', circuit({ VCC: 9, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', 'C2 capacitor-polarized 1u'], { VCC: 'U1.VCC U1.RESET R1.1', DISCH: 'R1.2 R2.1 U1.DISCH', TIMING: 'R2.2 U1.THRES U1.TRIG C1.+', GND: 'U1.GND C1.- C2.-', CV: 'U1.CONT C2.+' })],
  ['555 monostable, button on TRIG with pull-up', circuit({ VCC: 9, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 100k', 'C1 capacitor-polarized 100u', 'R2 resistor 10k', 'S1 ic B3F-1000', 'C2 capacitor 10n', 'R3 resistor 470', 'D1 led red'], { VCC: 'U1.VCC U1.RESET R1.1 R2.1', T: 'R1.2 U1.THRES U1.DISCH C1.+', TR: 'U1.TRIG R2.2 S1.1', GND: 'U1.GND C1.- S1.3 C2.2 D1.K', CV: 'U1.CONT C2.1', OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A' })],
  ['555 RESET with pull-up + button to GND', (() => { const c = astable(['R5 resistor 10k', 'S1 ic B3F-1000'], { VCC: 'R5.1', RST: 'S1.1 R5.2 U1.RESET', GND: 'S1.3' }); net(c, 'VCC').pins = net(c, 'VCC').pins.filter((p: string) => p !== 'U1.RESET'); return c; })()],
  ['555 RESET driven by 74HC04 output, both on 5 V', (() => { const c = astable(['U2 ic SN74HC04N'], { GND: 'U2.GND U2.2A U2.3A U2.4A U2.5A U2.6A' }, { VCC: 5, GND: 0 }); net(c, 'VCC').pins = ['U1.VCC', 'R1.1', 'U2.VCC']; c.nets.push({ name: 'RST', pins: ['U2.1Y', 'U1.RESET'] }, { name: 'IN', pins: ['U2.1A'] }); c.terminals = [{ name: 'IN', pin: 'U2.1A' }]; return c; })()],
  ['555 at 5V, DISCH as open collector with 1k pull-up to 12V', circuit({ VCC: 5, V12: 12, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 10k', 'C1 capacitor 100n', 'R4 resistor 1k', 'R2 resistor 10k'], { VCC: 'U1.VCC U1.RESET R1.1', T: 'R1.2 U1.THRES U1.TRIG C1.1', OUT: 'U1.OUT', GND: 'U1.GND C1.2', V12: 'R4.1', D: 'U1.DISCH R4.2' })],
  ['555 power-on delay cap from VCC to TRIG/THRES', circuit({ VCC: 9, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 100k', 'C1 capacitor-polarized 47u'], { VCC: 'U1.VCC U1.RESET C1.+', T: 'C1.- U1.TRIG U1.THRES R1.1', GND: 'U1.GND R1.2', OUT: 'U1.OUT' })],
  ['555 voltage doubler on OUT', astable(['D1 diode 1N4148', 'D2 diode 1N4148', 'C3 capacitor-polarized 10u', 'C4 capacitor-polarized 47u', 'R5 resistor 10k'], { OUT: 'U1.OUT C3.-', VCC: 'D1.A', X: 'D1.K C3.+ D2.A', VO: 'D2.K C4.+ R5.1', GND: 'C4.- R5.2' })],
  ['555 inverting charge pump on OUT', astable(['D1 diode', 'D2 diode', 'C3 capacitor-polarized 10u', 'C4 capacitor-polarized 47u', 'R5 resistor 10k'], { OUT: 'U1.OUT C3.+', X: 'C3.- D1.A D2.K', GND: 'D1.K C4.+ R5.1', VN: 'D2.A C4.- R5.2' })],
  ['555 relay sourcing with diode 5V', astable(['K1 ic G5V-2', 'D1 diode 1N4148'], { OUT: 'U1.OUT K1.COIL1 D1.K', GND: 'K1.COIL2 D1.A' }, { VCC: 5, GND: 0 })],
  ['555 relay sinking with diode 5V', astable(['K1 ic G5V-2', 'D1 diode 1N4148'], { VCC: 'K1.COIL1 D1.K', OUT: 'U1.OUT K1.COIL2 D1.A' }, { VCC: 5, GND: 0 })],
  ['555 speaker via electrolytic', astable(['C3 capacitor-polarized 100u', 'LS1 ic AST-01508MR-R'], { OUT: 'U1.OUT C3.+', SP: 'C3.- LS1.1', GND: 'LS1.2' })],
  ['556 both timers astable', circuit({ VCC: 9, GND: 0 }, ['U1 ic NE556N', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', 'R3 resistor 1k', 'R4 resistor 47k', 'C2 capacitor-polarized 1u'], { VCC: 'U1.VCC U1.1RESET U1.2RESET R1.1 R3.1', D1: 'R1.2 R2.1 U1.1DISCH', T1: 'R2.2 U1.1THRES U1.1TRIG C1.+', D2: 'R3.2 R4.1 U1.2DISCH', T2: 'R4.2 U1.2THRES U1.2TRIG C2.+', GND: 'U1.GND C1.- C2.-', O1: 'U1.1OUT', O2: 'U1.2OUT' })],
  ['556 one timer used, other RESET to GND', circuit({ VCC: 9, GND: 0 }, ['U1 ic NE556N', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u'], { VCC: 'U1.VCC U1.1RESET R1.1', D1: 'R1.2 R2.1 U1.1DISCH', T1: 'R2.2 U1.1THRES U1.1TRIG C1.+', GND: 'U1.GND C1.- U1.2RESET', O1: 'U1.1OUT' })],
  ['555 on a split supply ±6 (GND pin on -6)', circuit({ VP: 6, VN: -6, GND: 0 }, ['U1 ic NE555P', 'R1 resistor 1k', 'R2 resistor 47k', 'C1 capacitor-polarized 10u', 'R3 resistor 1k', 'D1 led red'], { VP: 'U1.VCC U1.RESET R1.1', DISCH: 'R1.2 R2.1 U1.DISCH', TIMING: 'R2.2 U1.THRES U1.TRIG C1.+', VN: 'U1.GND C1.-', OUT: 'U1.OUT R3.1', L: 'R3.2 D1.A', GND: 'D1.K' })],
  ['LED between two 555 OUTs (556) red', circuit({ VCC: 9, GND: 0 }, ['U1 ic NE556N', 'R1 resistor 470', 'D1 led red'], { VCC: 'U1.VCC U1.1RESET U1.2RESET', GND: 'U1.GND', O1: 'U1.1OUT R1.1', L: 'R1.2 D1.A', O2: 'U1.2OUT D1.K', T1: 'U1.1TRIG U1.1THRES', T2: 'U1.2TRIG U1.2THRES' })],
];
family('555 and 556 timers', timers);

const logic: Case[] = [
  ['CD4011 two-gate oscillator', circuit({ VDD: 9, GND: 0 }, ['U1 ic CD4011BE', 'R1 resistor 1M', 'R2 resistor 100k', 'C1 capacitor 100n'], { VDD: 'U1.VDD', GND: 'U1.VSS U1.E U1.F U1.G U1.H', IN1: 'U1.A U1.B R2.2', X: 'U1.J U1.C U1.D R1.1', Y: 'U1.K C1.2', Z: 'R1.2 C1.1 R2.1' })],
  ['74HC00 SR latch with pull-ups + buttons', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC00N', 'R1 resistor 10k', 'R2 resistor 10k', 'S1 ic B3F-1000', 'S2 ic B3F-1000'], { VCC: 'U1.VCC R1.1 R2.1', GND: 'U1.GND S1.3 S2.3 U1.3A U1.3B U1.4A U1.4B', S: 'U1.1A R1.2 S1.1', Rn: 'U1.2B R2.2 S2.1', Q: 'U1.1Y U1.2A', QN: 'U1.2Y U1.1B' })],
  ['74HC04 three inverters in parallel', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC04N', 'R1 resistor 100', 'D1 led red'], { VCC: 'U1.VCC', GND: 'U1.GND U1.4A U1.5A U1.6A D1.K', IN: 'U1.1A U1.2A U1.3A', OUT: 'U1.1Y U1.2Y U1.3Y R1.1', L: 'R1.2 D1.A' }, { terminals: [{ name: 'IN', pin: 'U1.1A' }] })],
  ['CD4049 inverters in parallel across 2 chips', circuit({ VDD: 9, GND: 0 }, ['U1 ic CD4049UBE', 'U2 ic CD4049UBE'], { VDD: 'U1.VCC U2.VCC', GND: 'U1.VSS U2.VSS U1.B U1.C U1.D U1.E U1.F U2.B U2.C U2.D U2.E U2.F', IN: 'U1.A U2.A', OUT: 'U1.G U2.G' }, { terminals: [{ name: 'IN', pin: 'U1.A' }, { name: 'OUT', pin: 'U1.G' }] })],
  ['74HC125 bus: two outputs on one wire', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC125N'], { VCC: 'U1.VCC', GND: "U1.GND U1.3A U1.4A U1.3OE' U1.4OE'", A: 'U1.1A', B: 'U1.2A', EN1: "U1.1OE'", EN2: "U1.2OE'", BUS: 'U1.1Y U1.2Y' }, { terminals: [{ name: 'A', pin: 'U1.1A' }, { name: 'B', pin: 'U1.2A' }, { name: 'EN1', pin: "U1.1OE'" }, { name: 'EN2', pin: "U1.2OE'" }, { name: 'BUS', pin: 'U1.1Y' }] })],
  ['LM339 wired-AND with one pull-up', circuit({ VCC: 5, GND: 0 }, ['U1 ic LM339N', 'R1 resistor 10k'], { VCC: 'U1.VCC R1.1', GND: 'U1.GND U1.3IN- U1.3IN+ U1.4IN- U1.4IN+', OUT: 'U1.1OUT U1.2OUT R1.2', A: 'U1.1IN+', B: 'U1.1IN- U1.2IN+', C: 'U1.2IN-' }, { terminals: [{ name: 'A', pin: 'U1.1IN+' }, { name: 'B', pin: 'U1.1IN-' }, { name: 'C', pin: 'U1.2IN-' }] })],
  ['74HC03 open-drain two outputs joined + pull-up', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC03N', 'R1 resistor 4.7k'], { VCC: 'U1.VCC R1.1', GND: 'U1.GND U1.3A U1.3B U1.4A U1.4B', A: 'U1.1A U1.1B', B: 'U1.2A U1.2B', OUT: 'U1.1Y U1.2Y R1.2' }, { terminals: [{ name: 'A', pin: 'U1.1A' }, { name: 'B', pin: 'U1.2A' }] })],
  ['logic output to nets named 5V_EN/VOUT via R', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC04N', 'R1 resistor 10k', 'R2 resistor 10k'], { VCC: 'U1.VCC', GND: 'U1.GND U1.2A U1.3A U1.4A U1.5A U1.6A R2.2', IN: 'U1.1A', '5V_EN': 'U1.1Y R1.1', VOUT: 'R1.2 R2.1' }, { terminals: [{ name: 'IN', pin: 'U1.1A' }] })],
  ['CD4017 chaser LEDs with common cathode R, CLOCK INHIBIT on ground', circuit({ VDD: 9, GND: 0 }, ['U1 ic CD4017BE', 'D1 led red', 'D2 led red', 'D3 led red', 'R1 resistor 470'], { VDD: 'U1.VDD', GND: 'U1.VSS U1.RESET U1.CLOCK~INHIBIT R1.2', CLK: 'U1.CLOCK', Q0: 'U1.Q0 D1.A', Q1: 'U1.Q1 D2.A', Q2: 'U1.Q2 D3.A', K: 'D1.K D2.K D3.K R1.1' }, { terminals: [{ name: 'CLK', pin: 'U1.CLOCK' }] })],
  ['CD4013 toggle flip-flop', circuit({ VDD: 9, GND: 0 }, ['U1 ic CD4013BE'], { VDD: 'U1.VDD', GND: 'U1.VSS U1.SET1 U1.RESET1 U1.SET2 U1.RESET2 U1.D2 U1.CLOCK2', CLK: 'U1.CLOCK1', FB: "U1.Q1' U1.D1", Q: 'U1.Q1' }, { terminals: [{ name: 'CLK', pin: 'U1.CLOCK1' }] })],
  ['switch to 74HC14 input with pull-down', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC14N', 'S1 ic B3F-1000', 'R1 resistor 10k'], { VCC: 'U1.VCC S1.1', GND: 'U1.GND R1.2 U1.2A U1.3A U1.4A U1.5A U1.6A', IN: 'S1.3 R1.1 U1.1A', OUT: 'U1.1Y' })],
  ['button to GND with pull-up to 74HC14', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC14N', 'S1 ic B3F-1000', 'R1 resistor 10k'], { VCC: 'U1.VCC R1.1', GND: 'U1.GND S1.3 U1.2A U1.3A U1.4A U1.5A U1.6A', IN: 'S1.1 R1.2 U1.1A', OUT: 'U1.1Y' })],
  ['SPDT changeover between rails to input', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC04N', 'S1 ic EG1218'], { VCC: 'U1.VCC S1.1', GND: 'U1.GND S1.3 U1.2A U1.3A U1.4A U1.5A U1.6A', IN: 'S1.COM U1.1A', OUT: 'U1.1Y' })],
  ['DIP switch bank with pull-downs', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC04N', 'S1 ic 206-4', 'R1 resistor 10k', 'R2 resistor 10k'], { VCC: 'U1.VCC S1.1 S1.2', GND: 'U1.GND R1.2 R2.2 U1.3A U1.4A U1.5A U1.6A', A: 'S1.8 R1.1 U1.1A', B: 'S1.7 R2.1 U1.2A' })],
  ['RC debounce button pull-up to 74HC14', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC14N', 'S1 ic B3F-1000', 'R1 resistor 10k', 'R2 resistor 1k', 'C1 capacitor 100n'], { VCC: 'U1.VCC R1.1', GND: 'U1.GND S1.3 C1.2 U1.2A U1.3A U1.4A U1.5A U1.6A', SW: 'S1.1 R1.2 R2.1', IN: 'R2.2 C1.1 U1.1A' })],
  ['button pin1 to input, pull-down on pin2 (same side)', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC04N', 'S1 ic B3F-1000', 'R1 resistor 10k'], { VCC: 'U1.VCC S1.3', GND: 'U1.GND R1.2 U1.2A U1.3A U1.4A U1.5A U1.6A', IN: 'S1.1 U1.1A', PD: 'S1.2 R1.1' })],
  ['switch on 555 TRIG with pull-up', circuit({ VCC: 9, GND: 0 }, ['U1 ic NE555P', 'S1 ic B3F-1000', 'R2 resistor 10k', 'R1 resistor 100k', 'C1 capacitor-polarized 10u'], { VCC: 'U1.VCC U1.RESET R1.1 R2.1', T: 'R1.2 U1.THRES U1.DISCH C1.+', TR: 'U1.TRIG R2.2 S1.1', GND: 'U1.GND C1.- S1.3', OUT: 'U1.OUT' })],
  ['CD4011 two gates paralleled, inputs swapped', circuit({ VDD: 9, GND: 0 }, ['U1 ic CD4011BE'], { VDD: 'U1.VDD', GND: 'U1.VSS U1.E U1.F U1.G U1.H', X: 'U1.A U1.D', Y: 'U1.B U1.C', O: 'U1.J U1.K' }, { terminals: [{ name: 'X', pin: 'U1.A' }, { name: 'Y', pin: 'U1.B' }] })],
  ['CD4011 NAND-as-inverter oscillator w/ cap output->input', circuit({ VDD: 9, GND: 0 }, ['U1 ic CD4011BE', 'R1 resistor 100k', 'C1 capacitor 1u'], { VDD: 'U1.VDD', GND: 'U1.VSS U1.E U1.F U1.G U1.H', A: 'U1.A U1.B R1.2 C1.1', X: 'U1.J U1.C U1.D R1.1', Y: 'U1.K C1.2' })],
];
family('logic chips, switches and buttons', logic);

const opamps: Case[] = [
  ['LM358 follower 5V', circuit({ VCC: 5, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k'], { VCC: 'U1.V+ R1.1', GND: 'U1.V- R2.2', MID: 'R1.2 R2.1 U1.IN1+', OUT: 'U1.OUT1 U1.IN1-' })],
  ['LM358 comparator with LED', circuit({ VCC: 9, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 photoresistor', 'R3 resistor 1k', 'D1 led red', 'P1 ic 3296W'], { VCC: 'U1.V+ R1.1 P1.1', GND: 'U1.V- R2.2 P1.3 D1.K', A: 'R1.2 R2.1 U1.IN1+', B: 'P1.W U1.IN1-', OUT: 'U1.OUT1 R3.1', L: 'R3.2 D1.A' })],
  ['op-amp output pull-up to rail via R', circuit({ VCC: 5, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k'], { VCC: 'U1.V+ R1.1', GND: 'U1.V-', A: 'U1.IN1+', B: 'U1.IN1-', OUT: 'U1.OUT1 R1.2' }, { terminals: [{ name: 'A', pin: 'U1.IN1+' }, { name: 'B', pin: 'U1.IN1-' }] })],
  ['TL072 inverting amp ±12', circuit({ VP: 12, VN: -12, GND: 0 }, ['U1 ic TL072CP', 'R1 resistor 10k', 'R2 resistor 100k'], { VP: 'U1.VCC+', VN: 'U1.VCC-', GND: 'U1.1IN+', IN: 'R1.1', M: 'R1.2 R2.1 U1.1IN-', OUT: 'U1.1OUT R2.2' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] })],
  ['rail splitter: LM358 follower output is the 0 V ground, ±4.5', circuit({ VP: 4.5, VN: -4.5, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k', 'C1 capacitor 100n'], { VP: 'U1.V+ R1.1', VN: 'U1.V- R2.2', MID: 'R1.2 R2.1 U1.IN1+ C1.1', GND: 'U1.OUT1 U1.IN1- C1.2' })],
  ['reference buffer: op-amp drives a 2.5 V net drawn as supply', circuit({ VCC: 5, GND: 0, VREF: 2.5 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k'], { VCC: 'U1.V+ R1.1', GND: 'U1.V- R2.2', MID: 'R1.2 R2.1 U1.IN1+', VREF: 'U1.OUT1 U1.IN1-' })],
  ['UA741 ±15 non-inverting', circuit({ VP: 15, VN: -15, GND: 0 }, ['U1 ic UA741CP', 'R1 resistor 10k', 'R2 resistor 10k'], { VP: 'U1.VCC+', VN: 'U1.VCC-', GND: 'R1.1', IN: 'U1.IN+', M: 'R1.2 R2.1 U1.IN-', OUT: 'U1.OUT R2.2' }, { terminals: [{ name: 'IN', pin: 'U1.IN+' }] })],
];
family('op-amps', opamps);

const transistors: Case[] = [
  ['NPN emitter follower', circuit({ VCC: 12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 10k', 'R2 resistor 10k', 'R3 resistor 1k'], { VCC: 'Q1.C R1.1', B: 'R1.2 R2.1 Q1.B', GND: 'R2.2 R3.2', E: 'Q1.E R3.1' })],
  ['PNP high-side switch with LED', circuit({ VCC: 12, GND: 0 }, ['Q1 ic BC557', 'R1 resistor 10k', 'R2 resistor 1k', 'D1 led red', 'R3 resistor 10k'], { VCC: 'Q1.E R3.1', B: 'Q1.B R1.1 R3.2', IN: 'R1.2', C: 'Q1.C R2.1', L: 'R2.2 D1.A', GND: 'D1.K' }, { terminals: [{ name: 'IN', pin: 'R1.2' }] })],
  ['NPN low-side LED switch from 555', astable(['Q1 ic BC547', 'R3 resistor 4.7k', 'R4 resistor 470', 'D1 led red'], { OUT: 'U1.OUT R3.1', B: 'R3.2 Q1.B', VCC: 'R4.1', L: 'R4.2 D1.A', C: 'D1.K Q1.C', GND: 'Q1.E' })],
  ['NPN low-side motor (inductor) + diode', circuit({ VCC: 12, GND: 0 }, ['Q1 ic TIP120', 'R1 resistor 1k', 'L1 inductor', 'D1 diode 1N4007'], { VCC: 'L1.1 D1.K', C: 'L1.2 D1.A Q1.C', B: 'Q1.B R1.2', IN: 'R1.1', GND: 'Q1.E' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] })],
  ['Darlington from BC547 + BD139', circuit({ VCC: 12, GND: 0 }, ['Q1 ic BC547', 'Q2 ic BD139', 'R1 resistor 10k', 'R2 resistor 100'], { VCC: 'R2.1', C: 'R2.2 Q1.C Q2.C', B: 'Q1.B R1.2', IN: 'R1.1', M: 'Q1.E Q2.B', GND: 'Q2.E' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] })],
  ['Sziklai pair (NPN driver, PNP output) as high side', circuit({ VCC: 12, GND: 0 }, ['Q1 ic BC547', 'Q2 ic BD140', 'R1 resistor 10k', 'R2 resistor 100'], { VCC: 'Q2.E', M: 'Q1.C Q2.B', B: 'Q1.B R1.2', IN: 'R1.1', OUT: 'Q1.E Q2.C R2.1', GND: 'R2.2' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] })],
  ['PNP current mirror', circuit({ VCC: 12, GND: 0 }, ['Q1 ic BC557', 'Q2 ic BC557', 'R1 resistor 10k', 'R2 resistor 1k'], { VCC: 'Q1.E Q2.E', B: 'Q1.B Q1.C Q2.B R1.1', GND: 'R1.2 R2.2', OUT: 'Q2.C R2.1' })],
  ['NPN current mirror', circuit({ VCC: 12, GND: 0 }, ['Q1 ic BC547', 'Q2 ic BC547', 'R1 resistor 10k', 'R2 resistor 1k'], { GND: 'Q1.E Q2.E', B: 'Q1.B Q1.C Q2.B R1.2', VCC: 'R1.1 R2.1', OUT: 'Q2.C R2.2' })],
  ['long-tailed pair ±12', circuit({ VP: 12, VN: -12, GND: 0 }, ['Q1 ic BC547', 'Q2 ic BC547', 'R1 resistor 10k', 'R2 resistor 10k', 'R3 resistor 10k'], { VP: 'R1.1 R2.1', C1: 'R1.2 Q1.C', C2: 'R2.2 Q2.C', E: 'Q1.E Q2.E R3.1', VN: 'R3.2', GND: 'Q2.B', IN: 'Q1.B' }, { terminals: [{ name: 'IN', pin: 'Q1.B' }, { name: 'C1', pin: 'Q1.C' }] })],
  ['common-base stage', circuit({ VCC: 12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 47k', 'R2 resistor 10k', 'C1 capacitor-polarized 10u', 'R3 resistor 4.7k', 'R4 resistor 1k'], { VCC: 'R1.1 R3.1', B: 'R1.2 R2.1 Q1.B C1.+', GND: 'R2.2 C1.- R4.2', C: 'Q1.C R3.2', E: 'Q1.E R4.1' }, { terminals: [{ name: 'E', pin: 'Q1.E' }, { name: 'C', pin: 'Q1.C' }] })],
  ['transistor as diode (B=C) with resistor', circuit({ VCC: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k'], { VCC: 'R1.1', B: 'R1.2 Q1.B Q1.C', GND: 'Q1.E' })],
  ['astable multivibrator 2 NPN + 2 LEDs', circuit({ VCC: 9, GND: 0 }, ['Q1 ic BC547', 'Q2 ic BC547', 'R1 resistor 470', 'R2 resistor 47k', 'R3 resistor 47k', 'R4 resistor 470', 'C1 capacitor-polarized 10u', 'C2 capacitor-polarized 10u', 'D1 led red', 'D2 led red'], { VCC: 'R1.1 R2.1 R3.1 R4.1', L1: 'R1.2 D1.A', C1: 'D1.K Q1.C C1.+', B2: 'C1.- R3.2 Q2.B', L2: 'R4.2 D2.A', C2: 'D2.K Q2.C C2.+', B1: 'C2.- R2.2 Q1.B', GND: 'Q1.E Q2.E' })],
  ['push-pull single supply (NPN C +12, PNP C GND)', circuit({ VCC: 12, GND: 0 }, ['Q1 ic BD139', 'Q2 ic BD140', 'D1 diode', 'D2 diode', 'R1 resistor 4.7k', 'R2 resistor 4.7k', 'C1 capacitor-polarized 470u', 'R3 resistor 8.2'], { VCC: 'Q1.C R1.1', B1: 'R1.2 D1.A Q1.B', IN: 'D1.K D2.A', B2: 'D2.K Q2.B R2.1', GND: 'Q2.C R2.2 R3.2', E: 'Q1.E Q2.E C1.+', OUT: 'C1.- R3.1' }, { terminals: [{ name: 'IN', pin: 'D1.K' }] })],
  ['push-pull split supply ±12', circuit({ VP: 12, VN: -12, GND: 0 }, ['Q1 ic BD139', 'Q2 ic BD140', 'R1 resistor 1k', 'R2 resistor 1k', 'R3 resistor 8.2'], { VP: 'Q1.C', VN: 'Q2.C', IN: 'R1.1 R2.1', B1: 'R1.2 Q1.B', B2: 'R2.2 Q2.B', E: 'Q1.E Q2.E R3.1', GND: 'R3.2' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] })],
  ['PNP emitter follower (collector to GND)', circuit({ VCC: 12, GND: 0 }, ['Q1 ic BC557', 'R1 resistor 1k'], { VCC: 'R1.1', E: 'R1.2 Q1.E', GND: 'Q1.C', IN: 'Q1.B' }, { terminals: [{ name: 'IN', pin: 'Q1.B' }, { name: 'E', pin: 'Q1.E' }] })],
  ['H-bridge 2 PNP + 2 NPN, motor', circuit({ VCC: 9, GND: 0 }, ['Q1 ic BC327', 'Q2 ic BC327', 'Q3 ic BC337', 'Q4 ic BC337', 'L1 inductor', 'R1 resistor 1k', 'R2 resistor 1k', 'R3 resistor 1k', 'R4 resistor 1k'], { VCC: 'Q1.E Q2.E', GND: 'Q3.E Q4.E', A: 'Q1.C Q3.C L1.1', B: 'Q2.C Q4.C L1.2', B1: 'Q1.B R1.2', B2: 'Q2.B R2.2', B3: 'Q3.B R3.2', B4: 'Q4.B R4.2', INA: 'R1.1 R4.1', INB: 'R2.1 R3.1' }, { terminals: [{ name: 'INA', pin: 'R1.1' }, { name: 'INB', pin: 'R2.1' }] })],
  ['reverse-protection diode in supply line', circuit({ VIN: 12, GND: 0 }, ['D1 diode 1N4007', 'R1 resistor 1k', 'D2 led red'], { VIN: 'D1.A', V: 'D1.K R1.1', L: 'R1.2 D2.A', GND: 'D2.K' })],
  ['NPN common-base level shifter 3.3->5', circuit({ V3: 3.3, V5: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 10k', 'U1 ic RPI-PICO'], { V3: 'Q1.B U1.3V3', SIG: 'Q1.E U1.GP2', V5: 'R1.1', OUT: 'Q1.C R1.2', GND: 'U1.GND' }, { terminals: [{ name: 'OUT', pin: 'Q1.C' }] })],
  ['2N7000 low-side from Arduino', circuit({ V12: 12 }, ['U1 ic ARDUINO-UNO', 'Q1 ic 2N7000', 'R1 resistor 220', 'R2 resistor 100k', 'L1 lamp'], { V12: 'L1.1', D: 'L1.2 Q1.D', GND: 'Q1.S U1.GND R2.2', G: 'Q1.G R1.2 R2.1', P: 'R1.1 U1.D9' })],
  ['IRF4905 high-side with NPN gate pull-down', circuit({ V12: 12, GND: 0 }, ['Q1 ic IRF4905', 'Q2 ic BC547', 'R1 resistor 10k', 'R2 resistor 1k', 'L1 lamp'], { V12: 'Q1.S R1.1', G: 'Q1.G R1.2 Q2.C', D: 'Q1.D L1.1', GND: 'L1.2 Q2.E', B: 'Q2.B R2.2', IN: 'R2.1' }, { terminals: [{ name: 'IN', pin: 'R2.1' }] })],
  ['2N7000 bidirectional level shifter', circuit({ V3: 3.3, V5: 5, GND: 0 }, ['Q1 ic 2N7000', 'R1 resistor 10k', 'R2 resistor 10k'], { V3: 'Q1.G R1.1', LV: 'Q1.S R1.2', V5: 'R2.1', HV: 'Q1.D R2.2' }, { terminals: [{ name: 'LV', pin: 'Q1.S' }, { name: 'HV', pin: 'Q1.D' }] })],
  ['two positive supplies 5 and 12, NPN emitter on 5', circuit({ V5: 5, V12: 12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k', 'R2 resistor 1k'], { V5: 'Q1.E', V12: 'R1.1', C: 'R1.2 Q1.C', B: 'Q1.B R2.2', IN: 'R2.1' }, { terminals: [{ name: 'IN', pin: 'R2.1' }] })],
  ['negative-only supplies GND 0 / -12: NPN low side, LED', circuit({ GND: 0, VN: -12 }, ['Q1 ic BC547', 'R1 resistor 1k', 'D1 led red', 'R2 resistor 10k'], { GND: 'R1.1', L: 'R1.2 D1.A', C: 'D1.K Q1.C', VN: 'Q1.E', B: 'Q1.B R2.2', IN: 'R2.1' }, { terminals: [{ name: 'IN', pin: 'R2.1' }] })],
];
family('transistors and MOSFETs', transistors);

const relays: Case[] = [
  ['NPN low-side relay + diode 5V', circuit({ VCC: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'R1 resistor 1k'], { VCC: 'K1.COIL1 D1.K', C: 'K1.COIL2 D1.A Q1.C', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, relayIn)],
  ['PNP high-side relay + diode 5V', circuit({ VCC: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC557', 'D1 diode 1N4148', 'R1 resistor 1k'], { VCC: 'Q1.E', C: 'Q1.C K1.COIL1 D1.K', GND: 'K1.COIL2 D1.A', B: 'Q1.B R1.2', IN: 'R1.1' }, relayIn)],
  ['relay on -5 V: NPN emitter on -5, coil from GND', circuit({ GND: 0, VN: -5 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'R1 resistor 1k'], { GND: 'K1.COIL1 D1.K', C: 'K1.COIL2 D1.A Q1.C', VN: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, relayIn)],
  ['ULN2003 relay, COM on coil supply', circuit({ VCC: 5, GND: 0 }, ['U1 ic ULN2003AN', 'K1 ic G5V-2'], { VCC: 'K1.COIL1 U1.COM', C: 'K1.COIL2 U1.1C', GND: 'U1.E', IN: 'U1.1B' }, { terminals: [{ name: 'IN', pin: 'U1.1B' }] })],
  ['two relays share one NPN driver + one diode', circuit({ VCC: 5, GND: 0 }, ['K1 ic G5V-2', 'K2 ic G5V-2', 'Q1 ic BD139', 'D1 diode 1N4148', 'R1 resistor 470'], { VCC: 'K1.COIL1 K2.COIL1 D1.K', C: 'K1.COIL2 K2.COIL2 D1.A Q1.C', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, relayIn)],
  ['relay with LED+R indicator across coil + diode', circuit({ VCC: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'R1 resistor 1k', 'R2 resistor 330', 'D2 led red'], { VCC: 'K1.COIL1 D1.K R2.1', L: 'R2.2 D2.A', C: 'K1.COIL2 D1.A Q1.C D2.K', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, relayIn)],
  ['relay on an emitter follower: 12V collector, 5V logic base, 5V coil', circuit({ V12: 12, V5: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BD139', 'D1 diode 1N4148', 'R1 resistor 1k', 'U1 ic SN74HC04N'], { V12: 'Q1.C', V5: 'U1.VCC', GND: 'U1.GND K1.COIL2 D1.A U1.2A U1.3A U1.4A U1.5A U1.6A', E: 'Q1.E K1.COIL1 D1.K', B: 'Q1.B R1.2', Y: 'R1.1 U1.1Y', IN: 'U1.1A' }, { terminals: [{ name: 'IN', pin: 'U1.1A' }] })],
  ['relay switched by a plain switch, no diode', circuit({ VCC: 5, GND: 0 }, ['K1 ic G5V-2', 'S1 ic EG1218'], { VCC: 'S1.COM', A: 'S1.1 K1.COIL1', GND: 'K1.COIL2' })],
  ['relay on Arduino via BC547 + diode', circuit({}, ['U1 ic ARDUINO-UNO', 'K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'R1 resistor 1k'], { V5: 'U1.5V K1.COIL1 D1.K', C: 'K1.COIL2 D1.A Q1.C', GND: 'Q1.E U1.GND', B: 'Q1.B R1.2', P: 'R1.1 U1.D7' })],
  ['relay 5V coil on 12V via BC547 + 68R series resistor', circuit({ VCC: 12, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'R1 resistor 1k', 'R2 resistor 68'], { VCC: 'R2.1', T: 'R2.2 K1.COIL1 D1.K', C: 'K1.COIL2 D1.A Q1.C', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, relayIn)],
  ['relay with MOSFET source follower (coil on source), 12V drain, 5V coil', circuit({ V12: 12, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic IRFZ44N', 'D1 diode', 'R1 resistor 1k'], { V12: 'Q1.D', S: 'Q1.S K1.COIL1 D1.K', GND: 'K1.COIL2 D1.A', G: 'Q1.G R1.2', IN: 'R1.1' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] })],
];
family('relays', relays);

const regulators: Case[] = [
  ['7805 from 9V with caps', circuit({ VIN: 9, GND: 0 }, ['U1 ic LM7805CT', 'C1 capacitor 330n', 'C2 capacitor 100n'], { VIN: 'U1.IN C1.1', GND: 'U1.GND C1.2 C2.2', VOUT: 'U1.OUT C2.1' })],
  ['LM317 12V in, 240/720 divider', circuit({ VIN: 12, GND: 0 }, ['U1 ic LM317KCS', 'R1 resistor 240', 'R2 resistor 720', 'C1 capacitor 100n', 'C2 capacitor-polarized 1u'], { VIN: 'U1.INPUT C1.1', OUT: 'U1.OUTPUT R1.1 C2.+', ADJ: 'U1.ADJUST R1.2 R2.1', GND: 'R2.2 C1.2 C2.-' })],
  ['7905 from -9V', circuit({ GND: 0, VIN: -9 }, ['U1 ic LM7905CT', 'C1 capacitor 2.2u', 'C2 capacitor-polarized 1u'], { VIN: 'U1.IN C1.2', GND: 'U1.GND C1.1 C2.+', OUT: 'U1.OUT C2.-' })],
  ['LM337 negative adjustable', circuit({ GND: 0, VIN: -12 }, ['U1 ic LM337KCSE3', 'R1 resistor 120', 'R2 resistor 1k'], { VIN: 'U1.IN', OUT: 'U1.OUT R1.1', ADJ: 'U1.ADJ R1.2 R2.1', GND: 'R2.2' })],
  ['±12 from ±15 with 7812/7912', circuit({ VP: 15, VN: -15, GND: 0 }, ['U1 ic LM7812CT', 'U2 ic LM7912CT', 'C1 capacitor-polarized 10u', 'C2 capacitor-polarized 10u'], { VP: 'U1.IN', VN: 'U2.IN', GND: 'U1.GND U2.GND C1.- C2.+', P12: 'U1.OUT C1.+', N12: 'U2.OUT C2.-' })],
  ['battery no voltage into 7805, 555 on output', (() => { const c = astable([], {}, {}); c.parts.push({ ref: 'B1', kind: 'battery' }, { ref: 'U2', kind: 'ic', part: 'LM7805CT' }); c.nets.push({ name: 'BP', pins: ['B1.+', 'U2.IN'] }); net(c, 'GND').pins.push('B1.-', 'U2.GND'); net(c, 'VCC').pins.push('U2.OUT'); return c; })()],
  ['chip on rail with no voltage given (VCC label only)', astable([], {}, { GND: 0 })],
  ['7805 makes 5V for 74HC04 and LED', circuit({ VIN: 9, GND: 0 }, ['U1 ic LM7805CT', 'U2 ic SN74HC04N', 'R1 resistor 330', 'D1 led red'], { VIN: 'U1.IN', GND: 'U1.GND U2.GND D1.K U2.2A U2.3A U2.4A U2.5A U2.6A', V5: 'U1.OUT U2.VCC', IN: 'U2.1A', Y: 'U2.1Y R1.1', L: 'R1.2 D1.A' }, { terminals: [{ name: 'IN', pin: 'U2.1A' }] })],
];
family('regulators', regulators);

const boards: Case[] = [
  ['Uno button D2 to GND (INPUT_PULLUP)', circuit({}, ['U1 ic ARDUINO-UNO', 'S1 ic B3F-1000'], { P: 'U1.D2 S1.1', GND: 'S1.3 U1.GND' })],
  ['Uno I2C with pull-ups to 5V', circuit({}, ['U1 ic ARDUINO-UNO', 'R1 resistor 4.7k', 'R2 resistor 4.7k'], { V5: 'U1.5V R1.1 R2.1', SDA: 'U1.SDA R1.2', SCL: 'U1.SCL R2.2', GND: 'U1.GND' })],
  ['Uno D13 LED 220', circuit({}, ['U1 ic ARDUINO-UNO', 'R1 resistor 220', 'D1 led red'], { P: 'U1.D13 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND' })],
  ['Uno D13 LED sinking from 5V', circuit({}, ['U1 ic ARDUINO-UNO', 'R1 resistor 220', 'D1 led red'], { V5: 'U1.5V R1.1', L: 'R1.2 D1.A', P: 'D1.K U1.D13', GND: 'U1.GND' })],
  ['Uno pin drives NPN via 1k, LED on 12V', circuit({ V12: 12 }, ['U1 ic ARDUINO-UNO', 'Q1 ic BC547', 'R1 resistor 1k', 'R2 resistor 1k', 'D1 led red'], { P: 'U1.D3 R1.1', B: 'R1.2 Q1.B', GND: 'Q1.E U1.GND', V12: 'R2.1', L: 'R2.2 D1.A', C: 'D1.K Q1.C' })],
  ['Pico LED GP15 330 + button GP14 to GND', circuit({}, ['U1 ic RPI-PICO', 'R1 resistor 330', 'D1 led red', 'S1 ic B3F-1000'], { P: 'U1.GP15 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND S1.3', B: 'U1.GP14 S1.1' })],
  ['Pico white LED GP15 47R', circuit({}, ['U1 ic RPI-PICO', 'R1 resistor 47', 'D1 led white'], { P: 'U1.GP15 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND' })],
  // At 100 kΩ from 3.3 V a red LED gets about 15 µA and looks off: the hint is right.
  ['Pico 100k LED (indicator)', circuit({}, ['U1 ic RPI-PICO', 'R1 resistor 100k', 'D1 led red'], { P: 'U1.GP15 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND' }), ['LED_TOO_LITTLE_CURRENT']],
  ['ESP32 LED sinking from 3V3', circuit({}, ['U1 ic ESP32-DEVKITC', 'R1 resistor 220', 'D1 led red'], { V3: 'U1.3V3 R1.1', L: 'R1.2 D1.A', P: 'D1.K U1.GPIO2', GND: 'U1.GND' })],
  ['Pico input with button to 3V3 (internal pull-down)', circuit({}, ['U1 ic RPI-PICO', 'S1 ic B3F-1000'], { V3: 'U1.3V3 S1.1', B: 'U1.GP14 S1.3', GND: 'U1.GND' })],
  ['Arduino + 74HC04 + 7805 -> board 5V on 7805 output', circuit({ VIN: 9, GND: 0 }, ['U1 ic ARDUINO-UNO', 'U2 ic LM7805CT'], { VIN: 'U2.IN', V5: 'U2.OUT U1.5V', GND: 'U2.GND U1.GND' })],
];
family('controller boards', boards);

const misc: Case[] = [
  ['CD74HC4051 at +5/-5 (VEE -5)', circuit({ VCC: 5, VEE: -5, GND: 0 }, ['U1 ic CD74HC4051E'], { VCC: 'U1.VCC', VEE: 'U1.VEE', GND: "U1.GND U1.E' U1.S0 U1.S1 U1.S2" })],
  ['CD4051 at +5/-5', circuit({ VCC: 5, VEE: -5, GND: 0 }, ['U1 ic CD4051BE'], { VCC: 'U1.VDD', VEE: 'U1.VEE', GND: 'U1.VSS U1.INH U1.A U1.B U1.C' })],
  ['zener regulator 12V 470 5V1', circuit({ VCC: 12, GND: 0 }, ['R1 resistor 470', 'Z1 zener 5V1'], { VCC: 'R1.1', OUT: 'R1.2 Z1.K', GND: 'Z1.A' })],
  ['zener 5V6 clamp across 5V rail', circuit({ VCC: 5, GND: 0 }, ['Z1 zener 5V6'], { VCC: 'Z1.K', GND: 'Z1.A' })],
  ['decoupling electrolytics ±12', circuit({ VP: 12, VN: -12, GND: 0 }, ['C1 capacitor-polarized 100u', 'C2 capacitor-polarized 100u'], { VP: 'C1.+', GND: 'C1.- C2.+', VN: 'C2.-' })],
  ['resistor 1k across 12V (bleeder)', circuit({ VCC: 12, GND: 0 }, ['R1 resistor 1k'], { VCC: 'R1.1', GND: 'R1.2' })],
  ['buzzer 5V part on 5V', circuit({ VCC: 5, GND: 0 }, ['BZ1 ic AI-1223-TWT-5V-2-R'], { VCC: 'BZ1.+', GND: 'BZ1.-' })],
  ['74HC00 drawn gate by gate, only gate A drawn', circuit({ VCC: 5, GND: 0 }, ['U1 ic SN74HC00N'], { VCC: 'U1.VCC', GND: 'U1.GND', A: 'U1.1A', B: 'U1.1B', Y: 'U1.1Y' }, { terminals: [{ name: 'A', pin: 'U1.1A' }, { name: 'B', pin: 'U1.1B' }], layout: { parts: {}, units: { U1: [{ unit: 1, gate: 'nand', x: 0, y: 0 }] } } })],
];
family('multiplexers, zeners, resistors and buzzers', misc);
