import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { electricalChecks, wouldShortSupplies } from '../src/checks.ts';
import { connectPins, disconnectPin, splitNet } from '../src/edit.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const codes = (c: ReturnType<typeof loadFixture>) => electricalChecks(c, catalog).map((r) => `${r.severity}:${r.code}`);

test('the NE555 blinker passes every check', () => {
  assert.deepEqual(codes(loadFixture('ne555-blinker')), []);
});

test('an LED wired straight across the supply is a danger', () => {
  let c = loadFixture('ne555-blinker');
  c = disconnectPin(c, 'D1.A');
  c = connectPins(c, 'D1.A', 'U1.VCC');
  assert.ok(codes(c).includes('danger:LED_ACROSS_SUPPLY'));
});

test('an LED with no resistor beside it is a warning', () => {
  let c = loadFixture('ne555-blinker');
  // Drive the LED from the 555 output directly, leaving R3 hanging on its own net.
  c = disconnectPin(c, 'D1.A');
  c = connectPins(c, 'D1.A', 'U1.OUT');
  c = splitNet(c, c.nets.find((n) => n.pins.includes('U1.OUT'))!.name, ['R3.1']);
  assert.ok(codes(c).includes('warning:LED_NO_RESISTOR'));
});

test('an LED whose anode leads to ground and cathode to the supply is a warning', () => {
  // Through a switch to ground on one side and a resistor to +9 V on the other.
  const c: Circuit = {
    format: 'circuitplan/circuit@0',
    title: 'Bypass LED',
    supplies: [{ net: '+9V', volts: 9 }, { net: 'GND', volts: 0 }],
    parts: [{ ref: 'D1', kind: 'led', value: 'red' }, { ref: 'R1', kind: 'resistor', value: '2.2k' }, { ref: 'SW1', kind: 'ic', part: 'EG1218' }],
    nets: [
      { name: '+9V', pins: ['R1.1'] },
      { name: 'GND', pins: ['SW1.COM'] },
      { name: 'N1', pins: ['SW1.1', 'D1.A'] },
      { name: 'N2', pins: ['D1.K', 'R1.2'] },
    ],
  };
  const found = electricalChecks(c, catalog).filter((r) => r.code === 'LED_REVERSED');
  assert.deepEqual(found.map((r) => r.message), ["D1 looks the wrong way round: its anode (the longer leg) leads to 0 V and its cathode to +9 V. Built like this it won't light."]);
  // The right way round, it passes.
  const right = { ...c, nets: [c.nets[0], c.nets[1], { name: 'N1', pins: ['SW1.1', 'D1.K'] }, { name: 'N2', pins: ['D1.A', 'R1.2'] }] };
  assert.deepEqual(codes(right), []);
  // Driven by a chip, nobody can tell.
  assert.ok(!codes(loadFixture('ne555-blinker')).includes('warning:LED_REVERSED'));
});

test('an electrolytic with its plus leg on ground and minus on the supply is a danger', () => {
  let c = loadFixture('ne555-blinker');
  c = disconnectPin(disconnectPin(c, 'C1.+'), 'C1.-');
  c = connectPins(connectPins(c, 'C1.+', 'U1.GND'), 'C1.-', 'U1.VCC');
  assert.ok(codes(c).includes('danger:CAP_REVERSED'));
});

test('a chip with its supply pin loose, or a floating input, is a warning', () => {
  const c = disconnectPin(disconnectPin(loadFixture('ne555-blinker'), 'U1.VCC'), 'U1.TRIG');
  const found = codes(c);
  assert.ok(found.includes('warning:CHIP_UNPOWERED'));
  assert.ok(found.includes('warning:INPUT_FLOATING'));
});

test('supply voltage outside the datasheet range is flagged; above the absolute maximum is a danger', () => {
  const c = loadFixture('ne555-blinker');
  const at = (v: number) => codes({ ...c, supplies: c.supplies.map((s) => (s.net === 'VCC' ? { ...s, volts: v } : s)) });
  assert.ok(at(17).includes('warning:CHIP_OVERVOLTAGE'));
  assert.ok(at(24).includes('danger:CHIP_OVERVOLTAGE'));
  assert.ok(at(3).includes('warning:CHIP_UNDERVOLTAGE'));
  assert.deepEqual(at(12), []);
});

test('joining two supply nets with a wire is recognised as a short', () => {
  const c = loadFixture('ne555-blinker');
  assert.equal(wouldShortSupplies(c, 'U1.VCC', 'U1.GND'), true);
  assert.equal(wouldShortSupplies(c, 'U1.VCC', 'U1.OUT'), false);
  assert.equal(wouldShortSupplies(c, 'R1.1', 'U1.RESET'), false);
});

// A circuit from short lines: parts as "R1 resistor 1k" or "Q1 ic BC547", nets as "R1.2 Q1.B".
function circuit(supplies: Record<string, number>, parts: string[], nets: Record<string, string>, terminals?: Circuit['terminals']): Circuit {
  return {
    format: 'circuitplan/circuit@0',
    title: 'Test',
    supplies: Object.entries(supplies).map(([net, volts]) => ({ net, volts })),
    parts: parts.map((line) => {
      const [ref, kind, value] = line.split(' ');
      return kind === 'ic' ? { ref, kind, part: value } : { ref, kind: kind as Circuit['parts'][number]['kind'], ...(value ? { value } : {}) };
    }),
    nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(' ') })),
    ...(terminals ? { terminals } : {}),
  };
}
const NINE = { VCC: 9, GND: 0 };

test('a transistor or MOSFET straight across the supply, with nothing to switch, is a danger', () => {
  const npn = circuit(NINE, ['Q1 ic 2N3904', 'R1 resistor 10k'], { VCC: 'Q1.C R1.1', B: 'R1.2 Q1.B', GND: 'Q1.E' });
  assert.deepEqual(codes(npn), ['danger:TRANSISTOR_ACROSS_SUPPLY']);
  const fet = circuit(NINE, ['Q1 ic IRFZ44N', 'R1 resistor 10k'], { VCC: 'Q1.D R1.1', G: 'R1.2 Q1.G', GND: 'Q1.S' });
  assert.deepEqual(codes(fet), ['danger:TRANSISTOR_ACROSS_SUPPLY']);
  // With an LED and its resistor to switch, it passes; with its base held at its emitter it stays off.
  const load = circuit(NINE, ['Q1 ic 2N3904', 'R1 resistor 10k', 'R2 resistor 470', 'D1 led red'], { VCC: 'R1.1 R2.1', B: 'R1.2 Q1.B', A: 'R2.2 D1.A', K: 'D1.K Q1.C', GND: 'Q1.E' });
  assert.deepEqual(codes(load), []);
  const off = circuit(NINE, ['Q1 ic 2N3904'], { VCC: 'Q1.C', GND: 'Q1.E Q1.B' });
  assert.deepEqual(codes(off), []);
});

test('an LED needs a resistor in series with it, not just one on the same wire', () => {
  // Straight from a 555 output to ground, with a pull-up on the output wire.
  const pulled = circuit(NINE, ['U1 ic NE555P', 'R1 resistor 10k', 'D1 led red'], { VCC: 'U1.VCC U1.RESET R1.1', OUT: 'U1.OUT R1.2 D1.A', GND: 'U1.GND D1.K U1.TRIG U1.THRES' });
  assert.ok(codes(pulled).includes('warning:LED_NO_RESISTOR'));
  // Sinking into the output from the supply wire, which has resistors of its own.
  const sunk = circuit(NINE, ['U1 ic NE555P', 'R1 resistor 10k', 'D1 led red'], { VCC: 'U1.VCC U1.RESET R1.1 D1.A', T: 'R1.2 U1.TRIG U1.THRES', OUT: 'U1.OUT D1.K', GND: 'U1.GND' });
  assert.ok(codes(sunk).includes('warning:LED_NO_RESISTOR'));
  // Quiet: a resistor on either side, two LEDs sharing one, LEDs in a row with one, an LED lit
  // through a collector resistor, an LED with a current-setting emitter resistor, an
  // open-collector output with its pull-up, a resistor and then a button, a photoresistor, and an
  // LED on an open end.
  const quiet = [
    circuit(NINE, ['R1 resistor 470', 'D1 led red'], { VCC: 'D1.A', K: 'D1.K R1.1', GND: 'R1.2' }),
    circuit(NINE, ['U1 ic CD4017BE', 'D1 led red', 'D2 led red', 'R1 resistor 470'], { VCC: 'U1.VDD', A: 'U1.Q0 D1.A', B: 'U1.Q1 D2.A', K: 'D1.K D2.K R1.1', GND: 'R1.2 U1.VSS U1.CLOCK U1.RESET' }),
    circuit(NINE, ['D1 led red', 'D2 led red', 'R1 resistor 330'], { VCC: 'D1.A', X: 'D1.K D2.A', Y: 'D2.K R1.1', GND: 'R1.2' }),
    circuit(NINE, ['Q1 ic BC547', 'R1 resistor 1k', 'R2 resistor 10k', 'D1 led red'], { VCC: 'R1.1 R2.1', C: 'R1.2 Q1.C D1.A', B: 'Q1.B R2.2', GND: 'Q1.E D1.K' }),
    circuit(NINE, ['Q1 ic BC547', 'R1 resistor 100', 'R2 resistor 10k', 'D1 led red'], { VCC: 'D1.A R2.1', K: 'D1.K Q1.C', B: 'Q1.B R2.2', E: 'Q1.E R1.1', GND: 'R1.2' }),
    circuit({ VCC: 5, GND: 0 }, ['U1 ic LM393P', 'R1 resistor 1k', 'D1 led red'], { VCC: 'U1.VCC R1.1', O: 'U1.OUT1 R1.2 D1.A', GND: 'U1.GND D1.K U1.IN1+ U1.IN1-' }),
    circuit({ VCC: 5, GND: 0 }, ['SW1 ic B3F-1000', 'R1 resistor 330', 'D1 led red'], { VCC: 'R1.1', X: 'R1.2 SW1.1', Y: 'SW1.3 D1.A', GND: 'D1.K' }),
    circuit({ VCC: 5, GND: 0 }, ['R1 photoresistor', 'D1 led red'], { VCC: 'R1.1', X: 'R1.2 D1.A', GND: 'D1.K' }),
    circuit({ VCC: 5, GND: 0 }, ['D1 led red'], { A: 'D1.A', GND: 'D1.K' }, [{ name: 'IN', pin: 'D1.A' }]),
  ];
  for (const c of quiet) assert.ok(!codes(c).includes('warning:LED_NO_RESISTOR'), JSON.stringify(c.nets));
  // An LED behind a transistor with no resistor anywhere is warned.
  const bare = circuit(NINE, ['Q1 ic BC547', 'R2 resistor 10k', 'D1 led red'], { VCC: 'D1.A R2.1', K: 'D1.K Q1.C', B: 'Q1.B R2.2', GND: 'Q1.E' });
  assert.ok(codes(bare).includes('warning:LED_NO_RESISTOR'));
});

test('an inductor straight across the supply is a danger', () => {
  const c = circuit(NINE, ['L1 inductor 1m', 'R1 resistor 1k', 'D1 led red'], { VCC: 'L1.1 R1.1', X: 'R1.2 D1.A', GND: 'L1.2 D1.K' });
  assert.deepEqual(codes(c), ['danger:INDUCTOR_ACROSS_SUPPLY']);
});

test('an electrolytic whose legs lead to the supply the wrong way round through resistors is a warning', () => {
  const backwards = circuit(NINE, ['C1 capacitor-polarized 100u', 'R1 resistor 1k'], { VCC: 'C1.-', X: 'C1.+ R1.1', GND: 'R1.2' });
  assert.deepEqual(electricalChecks(backwards, catalog).map((r) => r.message), ['C1 looks the wrong way round: its plus leg leads to 0 V and its minus leg to +9 V. A reversed electrolytic can burst.']);
  const right = circuit(NINE, ['C1 capacitor-polarized 10u', 'R1 resistor 1k', 'R2 resistor 1k'], { VCC: 'R1.1', P: 'R1.2 C1.+', M: 'C1.- R2.1', GND: 'R2.2' });
  assert.deepEqual(codes(right), []);
});

test('a relay coil switched by a transistor gets the voltage of the supply it is switched across', () => {
  const relay = (volts: number) =>
    circuit({ VCC: volts, GND: 0 }, ['K1 ic G5V-2', 'Q1 ic BC547', 'D1 diode 1N4148', 'R1 resistor 1k'], { VCC: 'K1.COIL1 D1.K', C: 'K1.COIL2 D1.A Q1.C', B: 'Q1.B R1.2', GND: 'Q1.E' }, [{ name: 'IN', pin: 'R1.1' }]);
  assert.deepEqual(electricalChecks(relay(12), catalog).map((r) => `${r.severity}:${r.message}`), ['danger:The coil of K1 (G5V-2 DC5) takes at most 6 V, and this circuit gives it 12 V when Q1 turns on. Use a relay with a 12 V coil.']);
  assert.deepEqual(codes(relay(5)), []);
});

test('an LED whose supply is below what its colour needs will not light', () => {
  const led = (volts: number, colour: string) => circuit({ VCC: volts, GND: 0 }, ['R1 resistor 100', `D1 led ${colour}`], { VCC: 'R1.1', X: 'R1.2 D1.A', GND: 'D1.K' });
  assert.deepEqual(electricalChecks(led(2.4, 'blue'), catalog).map((r) => r.message), ['D1, a blue LED, needs about 2.5 V before it lights at all, and this circuit gives it 2.4 V at most. It will stay dark, or glow only very faintly.']);
  // A blue LED lights at 3 V.
  assert.deepEqual(codes(led(3, 'blue')), []);
  assert.deepEqual(codes(led(1.5, 'red')), ['warning:LED_TOO_LITTLE_VOLTAGE']);
  assert.deepEqual(codes(led(3.3, 'blue')), []);
  assert.deepEqual(codes(led(3, 'red')), []);
});

test('a zener across the supply is a danger only when the supply is above its voltage', () => {
  const clamp = (value?: string) => circuit(NINE, [`D1 zener${value ? ` ${value}` : ''}`, 'R1 resistor 1k', 'D2 led red'], { VCC: 'D1.K R1.1', X: 'R1.2 D2.A', GND: 'D1.A D2.K' });
  assert.deepEqual(codes(clamp('12V')), []);
  // Within the 5 % a zener's voltage may be off by (8.65 to 9.56 V for a 9V1), it may conduct.
  assert.deepEqual(codes(clamp('9V1')), ['warning:ZENER_NO_RESISTOR']);
  assert.deepEqual(codes(clamp('5V1')), ['danger:ZENER_NO_RESISTOR']);
  // A part number of a known series is its voltage: a 1N4742A is a 12 V zener, a 1N4733A 5.1 V.
  assert.deepEqual(codes(clamp('1N4742A')), []);
  assert.deepEqual(codes(clamp('BZX79C12')), []);
  assert.deepEqual(codes(clamp('1N4733A')), ['danger:ZENER_NO_RESISTOR']);
  assert.deepEqual(codes(clamp('1N5231B')), ['danger:ZENER_NO_RESISTOR']);
  assert.deepEqual(codes(clamp('BZX55C5V1')), ['danger:ZENER_NO_RESISTOR']);
  // One whose voltage can't be told may be a clamp made for more than the supply.
  assert.deepEqual(codes(clamp()), []);
  assert.deepEqual(codes(clamp('ZPD')), []);
});
