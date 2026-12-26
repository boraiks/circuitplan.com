import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { emptyCircuit } from '../src/circuit.ts';
import { stillToDo, supplyNamed, withoutIdleSupplies } from '../src/draw.ts';
import { addPart, connectPins, connectSupply, disconnectPin, nameWire, setSupplyVolts } from '../src/edit.ts';
import { placeCircuit } from '../src/place.ts';
import { buildSteps } from '../src/steps.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const words = (c: ReturnType<typeof emptyCircuit>) => stillToDo(c, catalog).map((t) => t.words);
const value = (c: ReturnType<typeof emptyCircuit>, ref: string, v: string) => ({ ...c, parts: c.parts.map((p) => (p.ref === ref ? { ...p, value: v } : p)) });

// R1 and D1 between +9 V and ground.
function led() {
  let c = emptyCircuit('Mine');
  c = addPart(c, 'resistor', '330').circuit;
  c = addPart(c, 'led', 'red').circuit;
  c = connectPins(c, 'R1.2', 'D1.A');
  c = connectSupply(c, 'R1.1', 9);
  return connectSupply(c, 'D1.K', 0);
}

test('an empty sheet has nothing to do', () => {
  assert.deepEqual(stillToDo(emptyCircuit('Mine'), catalog), []);
});

test('says what is left, part by part, until it can be built', () => {
  let c = addPart(emptyCircuit('Mine'), 'resistor').circuit;
  assert.deepEqual(words(c), ['R1 value', 'R1 legs', 'Ground', 'Plus']);
  c = value(c, 'R1', '330');
  c = addPart(c, 'led', 'red').circuit;
  c = connectPins(c, 'R1.2', 'D1.A');
  assert.deepEqual(words(c), ['R1 leg', 'D1 leg', 'Ground', 'Plus']);
  c = connectSupply(c, 'R1.1', 9);
  assert.deepEqual(words(c), ['D1 leg', 'Ground']);
  assert.deepEqual(words(connectSupply(c, 'D1.K', 0)), []);
});

test('a circuit drawn from nothing is built like any other', () => {
  const c = led();
  assert.deepEqual(stillToDo(c, catalog), []);
  assert.deepEqual(electricalChecks(c, catalog), []);
  const placement = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, placement), []);
  assert.ok(buildSteps(c, catalog, placement).length > 5);
});

test('every leg of a transistor is needed, but not every pin of a chip', () => {
  const q = addPart(led(), 'ic', undefined, '2N3904', 'transistor').circuit;
  const two = connectSupply(connectPins(q, 'Q1.C', 'D1.A'), 'Q1.E', 0);
  assert.deepEqual(stillToDo(two, catalog).map((t) => t.text), ['Q1 has a leg without a wire.']);
  const u = addPart(led(), 'ic', undefined, 'NE555P').circuit;
  assert.deepEqual(words(u), ['U1 legs']);
  assert.deepEqual(words(connectSupply(connectSupply(u, 'U1.VCC', 9), 'U1.GND', 0)), []);
});

test("a chip's supply and ground pins are named until they have wires", () => {
  const u = addPart(led(), 'ic', undefined, 'NE555P').circuit;
  assert.deepEqual(words(connectSupply(u, 'U1.VCC', 9)), ['U1 GND']);
  // Two legs with wires are not enough when one of the power pins has none.
  const signal = connectPins(connectSupply(u, 'U1.VCC', 9), 'U1.OUT', 'R1.1');
  assert.deepEqual(stillToDo(signal, catalog).map((t) => t.text), ['U1 GND (pin 1) has no wire: it goes to ground.']);
  assert.deepEqual(words(connectSupply(u, 'U1.GND', 0)), ['U1 VCC']);
  // A board gives power from its pins, so they may stay free.
  const board = addPart(led(), 'ic', undefined, 'ARDUINO-UNO', 'controller').circuit;
  assert.ok(!words(connectPins(board, 'U1.D13', 'R1.1')).some((w) => /U1 (5V|GND|3V3|VIN)/.test(w)));
});

test('a name that reads as a supply is not power; a signal coming in at a name may be', () => {
  for (const [name, is] of [['+5V', 5], ['5 V', 5], ['3V3', 3.3], ['-12V', -12], ['GND', 0], ['0V', 0], ['ground', 0], ['VCC', 'plus'], ['vdd', 'plus'], ['VEE', 'minus'], ['+Vcc', 'plus'], ['-Vcc', 'minus'], ['Ucc', 'plus'], ['U+', 'plus'], ['+UB', 'plus'], ['U-', 'minus'], ['IN', undefined], ['OUT', undefined], ['Vin', undefined], ['LED', undefined]] as const) {
    assert.equal(supplyNamed(name), is, name);
  }
  const loose = withoutIdleSupplies(disconnectPin(led(), 'R1.1'));
  assert.ok(words(nameWire(loose, 'R1.1', '+5V')).includes('Plus'));
  assert.ok(!words(nameWire(loose, 'R1.1', 'IN')).includes('Plus'));
});

test('a part with both legs on one wire is wrong, not unfinished', () => {
  const c = connectPins(connectSupply(led(), 'D1.K', 0), 'D1.K', 'R1.2');
  assert.ok(stillToDo(c, catalog).some((t) => t.ref === 'D1' && t.wrong));
});

test('the rails take two supplies besides ground, of which one may be minus', () => {
  let c = addPart(led(), 'resistor', '1k').circuit;
  c = connectSupply(connectSupply(c, 'R2.1', 5), 'R2.2', 0);
  assert.deepEqual(words(c), []);
  assert.deepEqual(words(setSupplyVolts(c, '+5V', -5)), []);
  // The bottom red rail carries the lower one.
  const placed = placeCircuit(c, catalog);
  assert.deepEqual([placed.rails['top+'], placed.rails['bottom+']], ['+9V', '+5V']);
  assert.deepEqual(verifyPlacement(c, catalog, placed), []);
  let three = addPart(c, 'resistor', '1k').circuit;
  three = connectSupply(connectSupply(three, 'R3.1', 12), 'R3.2', 0);
  assert.deepEqual(stillToDo(three, catalog).map((t) => [t.text, t.wrong]), [['The board has room for two supplies besides ground, not +12 V, +9 V and +5 V.', true]]);
  const minus = setSupplyVolts(setSupplyVolts(three, '+5V', -5), '+12V', -12);
  assert.deepEqual(stillToDo(minus, catalog).map((t) => [t.text, t.wrong]), [['The board has room for one minus supply, not -5 V and -12 V.', true]]);
});

test('a supply goes when nothing is joined to it', () => {
  const c = led();
  assert.equal(withoutIdleSupplies(c), c);
  const off = withoutIdleSupplies(disconnectPin(c, 'R1.1'));
  assert.deepEqual(off.supplies.map((s) => s.volts), [0]);
  assert.equal(off.nets.some((n) => n.name === '+9V'), false);
});

test('a wire has one name, and a leg with a name needs no wire', () => {
  let c = disconnectPin(led(), 'R1.1');
  c = nameWire(c, 'R1.1', 'IN');
  assert.deepEqual(words(c), []);
  c = nameWire(nameWire(c, 'R1.2', 'OUT'), 'D1.A', 'LED');
  assert.deepEqual(c.terminals, [{ name: 'IN', pin: 'R1.1' }, { name: 'LED', pin: 'D1.A' }]);
  // A name is at one place.
  assert.deepEqual(nameWire(c, 'D1.K', 'IN').terminals, [{ name: 'LED', pin: 'D1.A' }, { name: 'IN', pin: 'D1.K' }]);
  assert.deepEqual(nameWire(c, 'R1.2').terminals, [{ name: 'IN', pin: 'R1.1' }]);
});

test('two wires with the same name are one wire, as labels are on any schematic', () => {
  let c = nameWire(disconnectPin(led(), 'R1.1'), 'R1.1', 'IN');
  c = nameWire(c, 'D1.A', 'IN');
  assert.deepEqual(c.nets.find((n) => n.pins.includes('D1.A'))?.pins.toSorted(), ['D1.A', 'R1.1', 'R1.2']);
  assert.deepEqual(c.terminals, [{ name: 'IN', pin: 'D1.A' }]);
});

test('a part goes where it is put', () => {
  const { circuit, ref } = addPart(led(), 'capacitor', '100n', undefined, undefined, { x: -30, y: 70 });
  assert.deepEqual(circuit.layout?.parts[ref], { x: -30, y: 70, rot: 90 });
});
