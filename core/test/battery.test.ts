import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batteryPower, batteryVolts, GROUND_NOTE, groundToMinus } from '../src/battery.ts';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { electricalChecks } from '../src/checks.ts';
import { emptyCircuit, stillToDo } from '../src/draw.ts';
import { addPart, connectPins, connectSupply, disconnectPin, nameWire, splitNet } from '../src/edit.ts';
import { placeCircuit } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import type { Reading } from '../src/reading.ts';
import { buildSteps } from '../src/steps.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const value = (c: Circuit, ref: string, v: string | undefined): Circuit => ({ ...c, parts: c.parts.map((p) => (p.ref === ref ? { ...p, value: v } : p)) });

// A battery, a switch and a lamp in a ring, with no ground drawn: a school drawing.
function torch(): Circuit {
  let c = emptyCircuit('Torch');
  c = addPart(c, 'battery', '9V').circuit;
  c = addPart(c, 'ic', undefined, 'EG1218', 'switch').circuit;
  c = addPart(c, 'lamp', '9V').circuit;
  c = connectPins(c, 'BT1.+', 'SW1.COM');
  c = connectPins(c, 'SW1.1', 'LA1.1');
  return connectPins(c, 'LA1.2', 'BT1.-');
}

test('a battery is drawn as a part and becomes the supplies it gives: its minus is ground when none is drawn', () => {
  const { circuit, leads, joins } = batteryPower(torch());
  assert.deepEqual(circuit.parts.map((p) => p.ref), ['SW1', 'LA1']);
  const on = (pin: string) => circuit.nets.find((n) => n.pins.includes(pin))!.name;
  assert.deepEqual(circuit.supplies.toSorted((a, b) => b.volts - a.volts), [
    { net: on('SW1.COM'), volts: 9 },
    { net: on('LA1.2'), volts: 0 },
  ]);
  assert.deepEqual(leads.get(on('SW1.COM')), ['BT1 plus']);
  assert.deepEqual(leads.get(on('LA1.2')), ['BT1 minus']);
  assert.deepEqual(joins, []);
});

test('a circuit with a battery and no ground is built, with the battery clipped onto the rails', () => {
  const c = torch();
  assert.deepEqual(validateCircuit(c, catalog), []);
  assert.deepEqual(stillToDo(c, catalog), []);
  assert.deepEqual(electricalChecks(c, catalog), []);
  const placement = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, placement), []);
  const steps = buildSteps(c, catalog, placement);
  const kit = steps[0].kit!.map((k) => k.label);
  assert.ok(kit.includes('9 V battery') && kit.includes('9V lamp'), kit.join(', '));
  assert.ok(!kit.some((k) => k.startsWith('Bench supply')), kit.join(', '));
  const power = steps.find((s) => s.title === 'Power on')!;
  assert.equal(power.detail, 'Battery');
  assert.deepEqual(power.at, ['BT1 plus to top red rail', 'BT1 minus to top blue rail']);
  assert.ok(steps.find((s) => s.title === 'Before you power on')!.checklist!.includes('The battery is not clipped on yet.'));
});

test('a battery without its voltage asks for it in words a student knows', () => {
  const c = value(torch(), 'BT1', undefined);
  assert.deepEqual(
    stillToDo(c, catalog).map((t) => t.words),
    ['BT1 value'],
  );
  assert.throws(() => placeCircuit(c, catalog), /BT1 has no voltage\. Give it the voltage written on your battery, such as 9V\./);
});

test('two cells in a row give their sum, and the wire between them needs no rail', () => {
  let c = emptyCircuit('Two cells');
  c = addPart(c, 'battery', '1.5V').circuit;
  c = addPart(c, 'battery', '1.5V').circuit;
  c = addPart(c, 'lamp').circuit;
  c = connectPins(c, 'BT1.-', 'BT2.+');
  c = connectPins(c, 'BT1.+', 'LA1.1');
  c = connectPins(c, 'LA1.2', 'BT2.-');
  const { circuit, joins } = batteryPower(c);
  assert.deepEqual(circuit.supplies.map((s) => s.volts).sort(), [0, 3]);
  assert.deepEqual(joins, [['BT1 minus', 'BT2 plus']]);
  const steps = buildSteps(c, catalog, placeCircuit(c, catalog));
  assert.equal(steps[0].kit!.find((k) => k.kind === 'battery')!.count, 2);
  assert.ok(steps.find((s) => s.title === 'Power on')!.notes[0].startsWith('Join BT1 minus and BT2 plus'));
});

test('a battery joins the ground and the supplies drawn, and says so when they disagree', () => {
  let c = emptyCircuit('Drawn ground');
  c = addPart(c, 'battery', '9V').circuit;
  c = addPart(c, 'resistor', '1k').circuit;
  c = addPart(c, 'led', 'red').circuit;
  c = connectPins(c, 'BT1.+', 'R1.1');
  c = connectPins(c, 'R1.2', 'D1.A');
  c = connectSupply(c, 'D1.K', 0);
  c = connectPins(c, 'BT1.-', 'D1.K');
  const { circuit } = batteryPower(c);
  assert.deepEqual(circuit.supplies.map((s) => s.volts).sort(), [0, 9]);
  assert.equal(circuit.nets.find((n) => n.pins.includes('D1.K'))!.name, c.supplies[0].net);

  const clash = connectSupply(c, 'R1.1', 5);
  assert.match(validateCircuit(clash, catalog).map((i) => i.message).join(' '), /BT1 is 9 V, but its plus and minus are on wires at \+5 V and 0 V/);
});

test('a battery read from a photo is a part, and asks for its voltage when none is printed', () => {
  const reading: Reading = {
    parts: [
      { ref: 'B1', kind: 'battery', x: 200, y: 500, rotation: 90 },
      { ref: 'L1', kind: 'lamp', x: 600, y: 500, rotation: 90 },
    ],
    nets: [
      { pins: [{ ref: 'B1', label: '+' }, { ref: 'L1' }] },
      { pins: [{ ref: 'B1', label: '-' }, { ref: 'L1' }] },
    ],
    supplies: [],
  };
  const { circuit } = checkReading(reading, catalog);
  assert.deepEqual(circuit.parts, [{ ref: 'B1', kind: 'battery' }, { ref: 'L1', kind: 'lamp' }]);
  assert.deepEqual(circuit.supplies, []);
  assert.deepEqual(stillToDo(circuit, catalog).map((t) => t.words), ['B1 value']);
  const nine = value(circuit, 'B1', '9V');
  assert.deepEqual(stillToDo(nine, catalog), []);
  assert.deepEqual(verifyPlacement(nine, catalog, placeCircuit(nine, catalog)), []);
});

test('a battery voltage is read however it is written: 9V, 9v, 9 V, 9VDC and 9 V DC', () => {
  assert.deepEqual(['9V', '9v', '9 V', '9', '9VDC', '9 V DC', '9V DC', '9vdc', '+9V', '1,5 V'].map(batteryVolts), [9, 9, 9, 9, 9, 9, 9, 9, 9, 1.5]);
  assert.deepEqual(['DC', 'nine volts', '9VAC', ''].map(batteryVolts), [undefined, undefined, undefined, undefined]);
  // The V where the point would be, as on many European drawings, and the word written out.
  assert.deepEqual(['1V5', '4V5', '3v3', '9 Volt', '1.5 volts', '9 Volts DC'].map(batteryVolts), [1.5, 4.5, 3.3, 9, 1.5, 9]);
  assert.deepEqual(['V5', '1V5V', '9 voltage'].map(batteryVolts), [undefined, undefined, undefined]);
  // Written so, it passes the check that every battery has its voltage.
  assert.deepEqual(validateCircuit(value(torch(), 'BT1', '9VDC'), catalog), []);
  assert.equal(validateCircuit(value(torch(), 'BT1', 'nine volts'), catalog)[0]?.code, 'BAD_VALUE');
});

test('a battery whose minus was read apart from the ground symbol is joined to it, and the Check screen asks', () => {
  // The ground symbol is drawn at R2, the battery minus rail has none: one wire on most drawings.
  let c = emptyCircuit('Apart');
  c = addPart(c, 'battery', '9V').circuit;
  c = addPart(c, 'resistor', '1k').circuit;
  c = addPart(c, 'led', 'red').circuit;
  c = addPart(c, 'resistor', '2k').circuit;
  c = connectPins(c, 'BT1.+', 'R1.1');
  c = connectPins(c, 'R1.2', 'D1.A');
  c = connectPins(c, 'D1.K', 'BT1.-');
  c = connectPins(c, 'BT1.+', 'R2.1');
  c = connectSupply(c, 'R2.2', 0);
  const wires = (x: Circuit) => x.nets.map((n) => [...n.pins].sort().join(' ')).sort();

  const joined = groundToMinus(c);
  const ground = joined.nets.find((n) => n.pins.includes('R2.2'))!;
  assert.deepEqual([...ground.pins].sort(), ['BT1.-', 'D1.K', 'R2.2']);
  assert.deepEqual(joined.doubts, [{ pins: ['BT1.-', 'R2.2'], note: GROUND_NOTE, away: ['D1.K', 'BT1.-'] }]);
  // Removing the join puts them apart again.
  assert.deepEqual(wires(splitNet(joined, ground.name, joined.doubts![0].away!)), wires(c));

  // Left as it is: the minus already on ground, two batteries, or a negative supply drawn.
  assert.equal(groundToMinus(joined), joined);
  const two = addPart(c, 'battery', '9V').circuit;
  assert.equal(groundToMinus(two), two);
  const split = connectSupply(c, 'R1.2', -9);
  assert.equal(groundToMinus(split), split);
});

test('a battery leg with only a name at it has no wire, and that is said before the build', () => {
  // An ammeter drawn in the battery's lead: the minus leg ends at its name and goes nowhere.
  let c = emptyCircuit('Ammeter');
  c = addPart(c, 'battery', '9V').circuit;
  c = addPart(c, 'lamp', '9V').circuit;
  c = addPart(c, 'resistor', '10').circuit;
  c = connectPins(c, 'BT1.+', 'LA1.1');
  c = connectPins(c, 'LA1.2', 'R1.1');
  c = nameWire(c, 'R1.2', 'A');
  assert.deepEqual(
    validateCircuit(c, catalog).map((i) => [i.code, i.ref, i.pin]),
    [['UNCONNECTED_PIN', 'BT1', '-']],
  );
  c = nameWire(c, 'BT1.-', 'ammeter');
  // Any other part's leg may end at a name, where a signal or a meter goes: R1's does. A
  // battery's can't.
  assert.deepEqual(
    validateCircuit(c, catalog).map((i) => [i.code, i.ref, i.pin, i.message]),
    [['UNCONNECTED_PIN', 'BT1', '-', 'BT1 minus has no wire, only the name "ammeter". Join it to the wire it goes on to.']],
  );
  assert.ok(stillToDo(c, catalog).some((t) => t.ref === 'BT1'), JSON.stringify(stillToDo(c, catalog)));
  // Joined to the wire the meter goes on to, it is built.
  const joined = connectPins(c, 'BT1.-', 'R1.2');
  assert.deepEqual(validateCircuit(joined, catalog), []);
  assert.deepEqual(verifyPlacement(joined, catalog, placeCircuit(joined, catalog)), []);
});
