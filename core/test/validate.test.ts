import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Circuit } from '../src/circuit.ts';
import { createCatalog } from '../src/catalog.ts';
import { validateCircuit } from '../src/validate.ts';
import type { PinCatalog } from '../src/validate.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const emptyCatalog: PinCatalog = { pins: () => undefined };
const production = createCatalog(loadCatalogEntries(), { minReviews: 2 });

const codes = (circuit: Circuit, catalog: PinCatalog = emptyCatalog) =>
  validateCircuit(circuit, catalog).map((i) => `${i.code}${i.ref ? ':' + i.ref : ''}${i.pin ? '.' + i.pin : ''}`);

test('the NE555 blinker is clean against the production catalog', () => {
  assert.deepEqual(codes(loadFixture('ne555-blinker'), production), []);
});

test('without the catalog, U1 is refused', () => {
  assert.deepEqual(codes(loadFixture('ne555-blinker')), ['UNVERIFIED_PART:U1']);
});

test('an IC pin that the catalog does not list is rejected', () => {
  const circuit = loadFixture('ne555-blinker');
  const catalog: PinCatalog = { pins: (id) => (id === 'NE555P' ? ['A', 'B'] : undefined) };
  assert.ok(codes(circuit, catalog).includes('UNKNOWN_PIN:U1.VCC'));
});

test('catches duplicate refs and unknown parts', () => {
  const circuit = loadFixture('ne555-blinker');
  circuit.parts.push({ ref: 'R1', kind: 'resistor', value: '10k' });
  circuit.nets[0].pins.push('R9.1');
  const found = codes(circuit);
  assert.ok(found.includes('DUPLICATE_REF:R1'));
  assert.ok(found.includes('UNKNOWN_REF:R9'));
});

test('catches a pin that does not exist on a generic part', () => {
  const circuit = loadFixture('ne555-blinker');
  circuit.nets[0].pins.push('R1.3');
  assert.ok(codes(circuit).includes('UNKNOWN_PIN:R1.3'));
});

test('catches a pin wired into two nets', () => {
  const circuit = loadFixture('ne555-blinker');
  circuit.nets.find((n) => n.name === 'GND')!.pins.push('R1.1');
  assert.ok(codes(circuit).includes('PIN_IN_TWO_NETS:R1.1'));
});

test('catches a free leg and a one-pin net', () => {
  const circuit = loadFixture('ne555-blinker');
  const led = circuit.nets.find((n) => n.name === 'LED')!;
  led.pins = ['R3.2'];
  const found = codes(circuit);
  assert.ok(found.includes('NET_TOO_SMALL'));
  assert.ok(found.includes('UNCONNECTED_PIN:D1.A'));
});

test('catches missing and unreadable values, and a supply without a net', () => {
  const circuit = loadFixture('ne555-blinker');
  delete circuit.parts.find((p) => p.ref === 'R2')!.value;
  circuit.parts.find((p) => p.ref === 'C2')!.value = 'ten nano';
  circuit.supplies.push({ net: 'VEE', volts: -9 });
  const found = codes(circuit);
  assert.ok(found.includes('MISSING_VALUE:R2'));
  assert.ok(found.includes('BAD_VALUE:C2'));
  assert.ok(found.includes('UNKNOWN_SUPPLY_NET'));
});

test('a capacitor value without its unit is no issue: it stays as written', () => {
  const circuit = loadFixture('ne555-blinker');
  for (const value of ['0.1', '.01', '100']) {
    const c = { ...circuit, parts: circuit.parts.map((p) => (p.ref === 'C2' ? { ...p, value } : p)) };
    assert.deepEqual(codes(c, production), [], value);
  }
});
