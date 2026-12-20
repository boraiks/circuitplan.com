// What the electrical checks say must be true for the circuit in front of them: a correct circuit
// that looks like a mistake is left alone, and next to each one the mistake it looks like is
// still caught.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks, zenerVolts } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// A circuit from short lines: parts as "R1 resistor 1k" or "Q1 ic BC547", nets as "R1.2 Q1.B"; a
// pin whose name has a space in it is written with ~ (U1.A~GND).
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
const named = (pins: Record<string, string>): Partial<Circuit> => ({ terminals: Object.entries(pins).map(([name, pin]) => ({ name, pin })) });
const found = (c: Circuit, code: string) => electricalChecks(c, catalog).filter((r) => r.code === code);
const said = (c: Circuit, code: string) => found(c, code).map((r) => `${r.severity}: ${r.message}`);
const silent = (c: Circuit, ...codes: string[]) => assert.deepEqual(electricalChecks(c, catalog).filter((r) => codes.includes(r.code)), []);

test('a zener whose voltage is not known is not said to break down', () => {
  const clamp = (value: string, volts = 9) => circuit({ V: volts, GND: 0 }, [`Z1 zener ${value}`.trim()], { V: 'Z1.K', GND: 'Z1.A' });
  silent(clamp('', 12), 'ZENER_NO_RESISTOR');
  // A 1N4742A is a 12 V zener: across 9 V it takes nothing.
  silent(clamp('1N4742A'), 'ZENER_NO_RESISTOR');
  assert.equal(zenerVolts('1N4742A'), 12);
  assert.equal(zenerVolts('1N4728A'), 3.3);
  assert.equal(zenerVolts('1N4764A'), 100);
  assert.equal(zenerVolts('1N5231B'), 5.1);
  assert.equal(zenerVolts('BZX79C12'), 12);
  assert.equal(zenerVolts('BZX79-C5V1'), 5.1);
  assert.equal(zenerVolts('1N4765A'), undefined);
  // A 1N4733A is 5.1 V: across 9 V it does.
  assert.equal(found(clamp('1N4733A'), 'ZENER_NO_RESISTOR')[0]?.severity, 'danger');
  // Forward across the supply any zener conducts.
  const forward = circuit({ V: 9, GND: 0 }, ['Z1 zener'], { V: 'Z1.A', GND: 'Z1.K' });
  assert.deepEqual(said(forward, 'DIODE_ACROSS_SUPPLY'), [
    'danger: Z1 goes straight across the supply the way it conducts, its anode on +9 V and its cathode (the stripe) on 0 V. That shorts the supply, and Z1 can burn out. A zener goes the other way round, its stripe towards plus, with a resistor in series.',
  ]);
});

test('a plain diode forward across the supply is said to short it, not to need a resistor', () => {
  const c = circuit({ V: 9, GND: 0 }, ['D1 diode 1N4007'], { V: 'D1.A', GND: 'D1.K' });
  assert.deepEqual(said(c, 'DIODE_ACROSS_SUPPLY'), [
    'danger: D1 goes straight across the supply the way it conducts, its anode on +9 V and its cathode (the stripe) on 0 V. That shorts the supply, and D1 can burn out. Check it on your schematic: it is the wrong way round, or in the wrong place.',
  ]);
  silent(c, 'ZENER_NO_RESISTOR');
  // The other way round it takes nothing.
  silent(circuit({ V: 9, GND: 0 }, ['D1 diode 1N4007'], { V: 'D1.K', GND: 'D1.A' }), 'DIODE_ACROSS_SUPPLY', 'ZENER_NO_RESISTOR');
});

test('an emitter follower that makes a rail is not said to short the supply', () => {
  // A rail splitter: BD139 and BD140 with their emitters on the ground they make.
  const splitter = circuit({ VP: 6, VN: -6, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k', 'Q1 ic BD139', 'Q2 ic BD140'], {
    VP: 'U1.V+ R1.1 Q1.C',
    VN: 'U1.V- R2.2 Q2.C',
    MID: 'R1.2 R2.1 U1.IN1+',
    O: 'U1.OUT1 Q1.B Q2.B',
    GND: 'Q1.E Q2.E U1.IN1-',
  });
  silent(splitter, 'TRANSISTOR_ACROSS_SUPPLY');
  // A zener and a pass transistor making +5 V from 12 V.
  const regulator = circuit({ VIN: 12, V5: 5, GND: 0 }, ['Q1 ic BD139', 'R1 resistor 1k', 'Z1 zener 5V6', 'R2 resistor 220'], { VIN: 'Q1.C R1.1', B: 'R1.2 Z1.K Q1.B', GND: 'Z1.A R2.2', V5: 'Q1.E R2.1' });
  silent(regulator, 'TRANSISTOR_ACROSS_SUPPLY');
  // Its collector straight on +9 V and its emitter on ground: that one shorts the supply.
  const short = circuit({ V: 9, GND: 0 }, ['Q1 ic BC547', 'R2 resistor 10k'], { V: 'Q1.C', GND: 'Q1.E', B: 'Q1.B R2.2', IN: 'R2.1' }, named({ IN: 'R2.1' }));
  assert.equal(found(short, 'TRANSISTOR_ACROSS_SUPPLY')[0]?.severity, 'danger');
  const pnp = circuit({ V: 9, GND: 0 }, ['Q1 ic BC557', 'R2 resistor 10k'], { V: 'Q1.E', GND: 'Q1.C', B: 'Q1.B R2.2', IN: 'R2.1' }, named({ IN: 'R2.1' }));
  assert.equal(found(pnp, 'TRANSISTOR_ACROSS_SUPPLY')[0]?.severity, 'danger');
});

test('a relay coil protected another way is not said to have no diode', () => {
  const low = (extra: string[], nets: Record<string, string>) =>
    circuit({ V: 5, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'R1 resistor 1k', ...extra], { GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1', ...nets }, named({ IN: 'R1.1' }));
  // A diode with a resistor, or with a zener, in a row across the coil lets the relay go sooner.
  silent(low(['D1 diode 1N4148', 'R2 resistor 47'], { V: 'K1.COIL1 R2.1', X: 'R2.2 D1.K', C: 'K1.COIL2 D1.A Q1.C' }), 'RELAY_NO_DIODE');
  silent(low(['D1 diode 1N4148', 'Z1 zener 12V'], { V: 'K1.COIL1 Z1.A', X: 'Z1.K D1.K', C: 'K1.COIL2 D1.A Q1.C' }), 'RELAY_NO_DIODE');
  // A diode from the collector to ground takes nothing of the spike, however the rest is wired.
  const wrong = low(['D1 diode 1N4148', 'R2 resistor 10k', 'R3 resistor 10k'], { V: 'K1.COIL1 R2.1', M: 'R2.2 R3.1', C: 'K1.COIL2 D1.K Q1.C', GND: 'Q1.E D1.A R3.2' });
  assert.equal(found(wrong, 'RELAY_NO_DIODE').length, 1);
  // One diode across two coils in a row.
  const two = circuit({ V: 10, GND: 0 }, ['K1 ic G5V-2', 'K2 ic G5V-2', 'Q1 ic BD139', 'D1 diode 1N4007', 'R1 resistor 1k'], { V: 'K1.COIL1 D1.K', M: 'K1.COIL2 K2.COIL1', C: 'K2.COIL2 D1.A Q1.C', GND: 'Q1.E', B: 'Q1.B R1.2', IN: 'R1.1' }, named({ IN: 'R1.1' }));
  silent(two, 'RELAY_NO_DIODE');
  // An H-bridge with a diode from each end of the coil to each rail.
  const bridge = circuit(
    { V: 5, GND: 0 },
    ['K1 ic G5V-2', 'Q1 ic BC557', 'Q2 ic BC557', 'Q3 ic BC547', 'Q4 ic BC547', 'D1 diode', 'D2 diode', 'D3 diode', 'D4 diode', 'R1 resistor 1k', 'R2 resistor 1k', 'R3 resistor 1k', 'R4 resistor 1k'],
    { V: 'Q1.E Q2.E D1.K D2.K', GND: 'Q3.E Q4.E D3.A D4.A', A: 'Q1.C Q3.C K1.COIL1 D1.A D3.K', B: 'Q2.C Q4.C K1.COIL2 D2.A D4.K', B1: 'Q1.B R1.2', B2: 'Q2.B R2.2', B3: 'Q3.B R3.2', B4: 'Q4.B R4.2', INA: 'R1.1 R4.1', INB: 'R2.1 R3.1' },
    named({ INA: 'R1.1', INB: 'R2.1' }),
  );
  silent(bridge, 'RELAY_NO_DIODE');
  // Drivers with the diodes inside: an L293D, and a TBD62083 with COMMON on the coil's supply.
  const l293d = circuit({ V: 5, GND: 0 }, ['U1 ic L293DNE', 'K1 ic G5V-2'], { V: 'U1.VCC1 U1.VCC2 U1.1,2EN U1.3,4EN', GND: 'U1.GND U1.GND2 U1.GND3 U1.GND4 K1.COIL2 U1.2A U1.3A U1.4A', Y: 'U1.1Y K1.COIL1', IN: 'U1.1A' }, named({ IN: 'U1.1A' }));
  silent(l293d, 'RELAY_NO_DIODE');
  const tbd = (common: string) => circuit({ V: 5, GND: 0 }, ['U1 ic TBD62083APG', 'K1 ic G5V-2'], { V: `K1.COIL1 ${common}`, C: 'K1.COIL2 U1.O1', GND: 'U1.GND', IN: 'U1.I1' }, named({ IN: 'U1.I1' }));
  silent(tbd('U1.COMMON'), 'RELAY_NO_DIODE');
  assert.match(said(tbd(''), 'RELAY_NO_DIODE')[0], /U1 has that diode inside: wire its pin 10 \(COMMON\) to the supply of the coil\.$/);
  // A plain transistor with nothing across the coil still needs one.
  assert.equal(found(low([], { V: 'K1.COIL1', C: 'K1.COIL2 Q1.C' }), 'RELAY_NO_DIODE').length, 1);
});

test('an op-amp that makes a rail with gain is not said to be shorted to it, but one on its own supply is', () => {
  const gain = circuit({ V: 9, VREF: 5, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R3 resistor 10k', 'R4 resistor 10k', 'Z1 zener 2V7'], {
    V: 'U1.V+ R1.1',
    GND: 'U1.V- Z1.A R4.2',
    REF: 'R1.2 Z1.K U1.IN1+',
    VREF: 'U1.OUT1 R3.1',
    M: 'R3.2 R4.1 U1.IN1-',
  });
  silent(gain, 'OUTPUT_ON_SUPPLY');
  // A follower whose output and inverting input are on its own +5 V.
  const own = circuit({ V: 5, GND: 0 }, ['U1 ic LM358P', 'R1 resistor 10k', 'R2 resistor 10k'], { V: 'U1.V+ R1.1 U1.OUT1 U1.IN1-', GND: 'U1.V- R2.2', MID: 'R1.2 R2.1 U1.IN1+' });
  // An inverting amplifier with its output shorted to the ground its non-inverting input is on.
  const shorted = circuit({ VP: 12, VN: -12, GND: 0 }, ['U1 ic TL072CP', 'R1 resistor 10k', 'R2 resistor 100k'], { VP: 'U1.VCC+', VN: 'U1.VCC-', IN: 'R1.1', M: 'R1.2 R2.1 U1.1IN-', GND: 'U1.1IN+ R2.2 U1.1OUT U1.2IN+ U1.2IN- U1.2OUT' }, named({ IN: 'R1.1' }));
  assert.ok(found(shorted, 'OUTPUT_ON_SUPPLY').some((r) => r.message.startsWith('U1 pin 1 (1OUT)')));
  assert.deepEqual(said(own, 'OUTPUT_ON_SUPPLY'), [
    'warning: U1 pin 1 (OUT1) is an output, and the +5 V supply goes straight to it. It can\'t change like this, and it works against the supply each time it goes low. Give it a wire of its own.',
  ]);
});

test('a chip with two supply pins is measured on the one its limits are for', () => {
  silent(circuit({ V12: 12, V5: 5, GND: 0 }, ['U1 ic SG3525AN'], { V12: 'U1.VCC', V5: 'U1.VC', GND: 'U1.Ground' }), 'CHIP_UNDERVOLTAGE', 'CHIP_OVERVOLTAGE');
  silent(circuit({ V12: 12, V5: 5, GND: 0 }, ['U1 ic IR2110PBF'], { V12: 'U1.VCC', V5: 'U1.VDD', GND: 'U1.COM U1.VSS' }), 'CHIP_UNDERVOLTAGE', 'CHIP_OVERVOLTAGE');
  // Its VCC on 5 V is below what it is made for, whatever VDD gets.
  assert.deepEqual(said(circuit({ V5: 5, V12: 12, GND: 0 }, ['U1 ic SG3525AN'], { V5: 'U1.VCC', V12: 'U1.VC', GND: 'U1.Ground' }), 'CHIP_UNDERVOLTAGE'), [
    'warning: The datasheet of U1 (SG3525AN) recommends at least 8 V from VCC to Ground, and this circuit gives it 5 V. It may work less well below that.',
  ]);
  assert.equal(found(circuit({ V: 30, GND: 0 }, ['U1 ic IR2110PBF'], { V: 'U1.VCC U1.VDD', GND: 'U1.COM U1.VSS' }), 'CHIP_OVERVOLTAGE')[0]?.severity, 'danger');
});

test('batteries a little below a board power pin run the board, and are a warning', () => {
  const fed = (volts: string, board: string, pin: string) => circuit({}, [`B1 battery ${volts}`, `U1 ic ${board}`], { P: `B1.+ U1.${pin}`, N: 'B1.- U1.GND' });
  assert.deepEqual(said(fed('4.5V', 'ARDUINO-UNO', '5V'), 'BOARD_POWER_SHORT'), [
    "warning: U1 pin 5V gives 5 V itself, and here it is on +4.5 V. A supply there runs the board in place of USB, as long as nothing else powers it: unplug USB while this supply is on, or the board's own 5 V pushes current back into the supply, which can damage it or the board.",
  ]);
  assert.equal(found(fed('3V', 'ESP32-DEVKITC', '3V3'), 'BOARD_POWER_SHORT')[0]?.severity, 'warning');
  assert.match(said(fed('3.7V', 'ARDUINO-UNO', '5V'), 'BOARD_POWER_SHORT')[0], /may not run well on 3\.7 V\.$/);
  // More than its own voltage, or a supply on VIN as well, is a danger.
  assert.deepEqual(said(fed('6V', 'ARDUINO-UNO', '5V'), 'BOARD_POWER_SHORT'), [
    "danger: U1 pin 5V gives 5 V itself, and here it is on +6 V. That shorts the board's supply and can damage it. Power the board from one source only: take pin 5V off this wire.",
  ]);
  assert.match(said(fed('9V', 'ARDUINO-UNO', '5V'), 'BOARD_POWER_SHORT')[0], /feed the 9 V supply to pin VIN instead\.$/);
  const both = circuit({ VIN: 9, V: 4.5, GND: 0 }, ['U1 ic ARDUINO-UNO'], { VIN: 'U1.VIN', V: 'U1.5V', GND: 'U1.GND' });
  assert.equal(found(both, 'BOARD_POWER_SHORT')[0]?.severity, 'danger');
  // Two boards' own supplies on one wire.
  const crossed = circuit({ GND: 0 }, ['U1 ic ARDUINO-UNO', 'U2 ic ARDUINO-UNO'], { A: 'U1.5V U2.3V3', B: 'U1.3V3 U2.5V', GND: 'U1.GND U2.GND' });
  assert.ok(found(crossed, 'BOARD_POWER_SHORT').length > 0);
  assert.ok(found(crossed, 'BOARD_POWER_SHORT').every((r) => r.severity === 'danger'));
});

test('an LED fed through a JFET current source is not said to need a resistor', () => {
  silent(circuit({ V: 9, GND: 0 }, ['Q1 ic 2N3819', 'D1 led red'], { V: 'Q1.D', A: 'Q1.S Q1.G D1.A', GND: 'D1.K' }), 'LED_NO_RESISTOR');
  // Through a plain switch it still does.
  assert.equal(found(circuit({ V: 9, GND: 0 }, ['S1 ic B3F-1000', 'D1 led red'], { V: 'S1.1', A: 'S1.3 D1.A', GND: 'D1.K' }), 'LED_NO_RESISTOR').length, 1);
});

test('an open base is a hint, an open collector or emitter is not', () => {
  const open = (wired: Record<string, string>) => circuit({ V: 12, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 10k'], wired);
  assert.deepEqual(said(open({ V: 'R1.1', E: 'R1.2 Q1.E', GND: 'Q1.C' }), 'TRANSISTOR_LEG_OPEN'), [
    'warning: The base of Q1 has nothing connected. Most circuits need it wired: check this leg on your schematic.',
  ]);
  assert.deepEqual(said(open({ V: 'R1.1', B: 'R1.2 Q1.B', GND: 'Q1.E' }), 'TRANSISTOR_LEG_OPEN'), [
    "warning: The collector of Q1 has nothing connected, so Q1 can't work. Check this leg on your schematic.",
  ]);
});

test('a CD4511 output is not said to give only a little current', () => {
  const dim = (chip: string, nets: Record<string, string>) => circuit({ V: 9, GND: 0 }, [`U1 ic ${chip}`, 'R1 resistor 100k', 'D1 led red'], nets);
  const cd4511 = dim('CD4511BE', { V: "U1.VDD U1.LT' U1.BL'", GND: "U1.VSS U1.LE/STROBE' U1.A U1.B U1.C U1.D D1.K", a: 'U1.a R1.1', L: 'R1.2 D1.A' });
  assert.deepEqual(said(cd4511, 'LED_TOO_LITTLE_CURRENT'), [
    'warning: When U1 pin 13 (a) is high, D1 gets less than 0.1 mA: 9 V, less about 1.8 V for the LED, across R1 (100 kΩ). It will look off, or glow only very faintly. A smaller resistor makes it brighter.',
  ]);
  // A CD4011's output does.
  const cd4011 = dim('CD4011BE', { V: 'U1.VDD', GND: 'U1.VSS U1.E U1.F U1.G U1.H D1.K', A: 'U1.A U1.B', Y: 'U1.J R1.1', L: 'R1.2 D1.A' });
  assert.match(said(cd4011, 'LED_TOO_LITTLE_CURRENT')[0], /gives only a little current: to light an LED well, drive it through a transistor\.$/);
});

test('the other ground pins of a chip are one hint once one of them is wired', () => {
  const l293 = (grounds: string, supply = 'U1.VCC2 U1.VCC1') =>
    circuit({ V: 5, GND: 0 }, ['U1 ic L293DNE', 'L1 inductor'], { V: `${supply} U1.1,2EN`, GND: grounds, A: 'U1.1A', Y1: 'U1.1Y L1.1', Y2: 'U1.2Y L1.2', B: 'U1.2A' }, named({ A: 'U1.1A', B: 'U1.2A' }));
  const one = l293('U1.GND');
  silent(one, 'CHIP_UNPOWERED');
  assert.deepEqual(said(one, 'PIN_OPEN'), [
    "warning: U1 pins 5, 12 and 13 (GND2, GND3 and GND4) have no wire, though pin 4 (GND) has one. Wire them to ground too: each ground pin carries part of the chip's current, and some also take its heat away.",
  ]);
  // With none of them wired, the chip has no ground.
  assert.equal(found(l293(''), 'CHIP_UNPOWERED').length, 4);
  // Its logic supply is a supply of its own.
  assert.deepEqual(said(l293('U1.GND U1.GND2 U1.GND3 U1.GND4', 'U1.VCC2'), 'CHIP_UNPOWERED'), ["warning: U1 pin 16 (VCC1) has no wire. It goes to the supply; the chip won't work without it."]);
  // Grounds of different names are told one by one.
  assert.equal(found(circuit({ V: 5, GND: 0 }, ['U1 ic ADC0804LCN'], { V: 'U1.VCC', GND: 'U1.A~GND' }), 'CHIP_UNPOWERED').length, 1);
});

test('the segments of a display are listed as a reader says them, and a segment on a rail has no resistor', () => {
  const display = (nets: Record<string, string>) => circuit({ V: 5, GND: 0 }, ['U1 ic SC56-11EWA', 'R1 resistor 330', 'R2 resistor 330'], nets);
  assert.deepEqual(said(display({ V: 'U1.a U1.b U1.c R1.1', X: 'R1.2 R2.1', Y: 'R2.2 U1.d', GND: 'U1.COM' }), 'DISPLAY_NO_RESISTOR'), [
    'warning: U1 has no resistor on segments a, b and c. Every segment needs one to limit the current.',
  ]);
  // Segment c straight on +5 V, though the rail has resistors for a and b.
  assert.deepEqual(said(display({ V: 'R1.1 R2.1 U1.c', A: 'R1.2 U1.a', B: 'R2.2 U1.b', GND: 'U1.COM' }), 'DISPLAY_NO_RESISTOR'), [
    'warning: U1 has no resistor on segment c. Every segment needs one to limit the current.',
  ]);
  silent(display({ V: 'R1.1 R2.1', A: 'R1.2 U1.a', B: 'R2.2 U1.b', GND: 'U1.COM' }), 'DISPLAY_NO_RESISTOR');
});

test('an LED the wrong way round in a row between two supplies is caught', () => {
  const row = (second: string) => circuit({ V: 9, GND: 0 }, ['R1 resistor 330', 'D1 led red', 'D2 led red'], { V: 'R1.1', A: 'R1.2 D1.A', M: `D1.K D2.${second}`, GND: `D2.${second === 'A' ? 'K' : 'A'}` });
  assert.deepEqual(said(row('K'), 'LED_REVERSED'), [
    'warning: D2 looks the wrong way round: it is in a row from +9 V to 0 V with D1 and R1, and its anode (the longer leg) is on the side of 0 V. Built like this none of the LEDs in the row light.',
  ]);
  silent(row('A'), 'LED_REVERSED');
  // A row that branches can't be told.
  silent(circuit({ V: 9, GND: 0 }, ['R1 resistor 330', 'D1 led red', 'D2 led red', 'R2 resistor 1k'], { V: 'R1.1', A: 'R1.2 D1.A', M: 'D1.K D2.K R2.1', GND: 'D2.A R2.2' }), 'LED_REVERSED');
});

test("an LED on a board pin with too small a resistor takes more than the pin is made for", () => {
  const pin = (ohms: string) => circuit({}, ['U1 ic ARDUINO-UNO', `R1 resistor ${ohms}`, 'D1 led red'], { P: 'U1.D13 R1.1', L: 'R1.2 D1.A', GND: 'D1.K U1.GND' });
  assert.deepEqual(said(pin('47'), 'LED_TOO_MUCH_CURRENT'), [
    'warning: When U1 pin D13 is high, D1 gets more than 20 mA through R1 (47 Ω): more than the 20 mA the pins of U1 are made for, and more can damage U1. Use a resistor of 180 Ω or more.',
  ]);
  // With 100 Ω the pin itself may keep it below that.
  silent(pin('100'), 'LED_TOO_MUCH_CURRENT');
});

test('what to do is said with the mistake', () => {
  const buzzer = circuit({ V: 5, GND: 0 }, ['BZ1 ic AI-1223-TWT-5V-2-R'], { V: 'BZ1.-', GND: 'BZ1.+' });
  assert.match(said(buzzer, 'BUZZER_REVERSED')[0], /Turn it round, its plus leg to the higher voltage\.$/);
  const reversed = circuit({ V: 12, GND: 0 }, ['U1 ic LM7905CT', 'R1 resistor 1k'], { V: 'U1.IN', O: 'U1.OUT R1.1', GND: 'U1.GND R1.2' });
  assert.match(said(reversed, 'REGULATOR_REVERSED')[0], /for a positive voltage, use a positive regulator\.$/);
  const ground = circuit({ V: 12, GND: 0 }, ['U1 ic LM7805CT'], { V: 'U1.IN', GND: 'U1.GND U1.OUT' });
  assert.match(said(ground, 'SUPPLY_ON_OUTPUT')[0], /Pin 3 goes to what U1 powers, not to ground\.$/);
  const over = circuit({ V: 9, GND: 0 }, ['U1 ic SN74HC00N'], { V: 'U1.VCC', GND: 'U1.GND' });
  assert.match(said(over, 'CHIP_OVERVOLTAGE')[0], /Give it 2 to 6 V instead\.$/);
  // An open TTL input reads high; a CMOS one floats.
  const button = (chip: string) => circuit({ V: 5, GND: 0 }, [`U1 ic ${chip}`, 'S1 ic B3F-1000'], { V: 'U1.VCC U1.1B', GND: 'U1.GND S1.3', A: 'U1.1A S1.1', Y: 'U1.1Y' }, named({ Y: 'U1.1Y' }));
  assert.match(said(button('SN74LS00N'), 'SWITCH_INPUT_FLOATING')[0], /a TTL input left like that reads as high, but picks up noise and may change by itself\./);
  assert.match(said(button('SN74HC00N'), 'SWITCH_INPUT_FLOATING')[0], /a chip input left like that may read high or low\./);
});

test('dangers come first, then the parts in the order they are named', () => {
  const c = circuit({ V: 9, GND: 0 }, ['D10 led red', 'D2 led red', 'R1 resistor 1', 'Z1 zener 5V1', 'U1 ic NE555P'], { V: 'D10.A D2.A R1.1 Z1.K U1.VCC', GND: 'R1.2 Z1.A U1.GND', X: 'D10.K', Y: 'D2.K' });
  const all = electricalChecks(c, catalog);
  const turned = electricalChecks({ ...c, parts: [...c.parts].reverse(), nets: [...c.nets].reverse().map((n) => ({ ...n, pins: [...n.pins].reverse() })) }, catalog);
  assert.deepEqual(turned, all);
  const firstWarning = all.findIndex((r) => r.severity === 'warning');
  assert.ok(firstWarning < 0 || all.slice(firstWarning).every((r) => r.severity === 'warning'));
  const refs = all.filter((r) => r.severity === 'danger').map((r) => r.refs[0]);
  assert.deepEqual(refs, [...refs].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })));
});
