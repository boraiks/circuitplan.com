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
