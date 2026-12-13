import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/catalog.ts';
import { addPart, changeKind, changePart, connectPins, connectSupply, disconnectPin, duplicatePart, moveLeg, moveLegs, movePart, removePart, setSupplyVolts, splitNet, swapLegs, turnPart } from '../src/edit.ts';
import { validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const net = (c: ReturnType<typeof loadFixture>, pin: string) => c.nets.find((n) => n.pins.includes(pin))?.name;

test('splitting a net moves the far side of a removed wire to its own net', () => {
  const c = loadFixture('ne555-blinker');
  const out = splitNet(c, 'TIMING', ['R2.2', 'C1.+']);
  assert.equal(net(out, 'U1.THRES'), 'TIMING');
  assert.equal(net(out, 'U1.TRIG'), 'TIMING');
  assert.equal(net(out, 'R2.2'), net(out, 'C1.+'));
  assert.notEqual(net(out, 'R2.2'), 'TIMING');
  assert.deepEqual(validateCircuit(out, catalog), []);
});

test('a single pin split off a net is left unconnected', () => {
  const c = loadFixture('ne555-blinker');
  const out = splitNet(c, 'TIMING', ['U1.TRIG']);
  assert.equal(net(out, 'U1.TRIG'), undefined);
  assert.ok(out.nets.find((n) => n.name === 'TIMING')!.pins.length === 3);
});

test('connecting two pins merges their nets, and a supply keeps its name', () => {
  const c = loadFixture('ne555-blinker');
  const out = connectPins(c, 'R3.2', 'U1.GND');
  assert.equal(net(out, 'R3.2'), 'GND');
  assert.equal(net(out, 'D1.A'), 'GND');
  assert.equal(out.nets.length, c.nets.length - 1);
});

test('connecting a loose pin adds it to the other net; two loose pins get a new net', () => {
  const c = disconnectPin(disconnectPin(loadFixture('ne555-blinker'), 'U1.TRIG'), 'U1.CONT');
  assert.equal(net(c, 'U1.TRIG'), undefined);
  const joined = connectPins(c, 'U1.TRIG', 'U1.THRES');
  assert.equal(net(joined, 'U1.TRIG'), 'TIMING');
  const fresh = connectPins(c, 'U1.TRIG', 'U1.CONT');
  assert.equal(net(fresh, 'U1.TRIG'), net(fresh, 'U1.CONT'));
  assert.match(net(fresh, 'U1.TRIG')!, /^N\d+$/);
});

test('disconnecting a pin from the supply leaves the supply net in place', () => {
  const c = loadFixture('ne555-blinker');
  const out = disconnectPin(c, 'U1.RESET');
  assert.equal(net(out, 'U1.RESET'), undefined);
  assert.ok(out.nets.some((n) => n.name === 'VCC'));
});

test('a doubted wire whose two ends leave together keeps its doubt', () => {
  const c = {
    ...loadFixture('ne555-blinker'),
    doubts: [
      { pins: ['U1.GND', 'C1.-'] as [string, string], note: 'one', away: ['C1.-', 'C2.2'] },
      { pins: ['C1.-', 'C2.2'] as [string, string], note: 'two', away: ['C2.2'] },
    ],
  };
  const out = splitNet(c, 'GND', ['C1.-', 'C2.2']);
  assert.deepEqual(out.doubts?.map((d) => d.note), ['two']);
  assert.equal(net(out, 'C1.-'), net(out, 'C2.2'));
});

test('removing a part takes its connections and its doubts with it', () => {
  const c = loadFixture('ne555-blinker');
  const out = removePart(c, 'C2');
  assert.ok(!out.parts.some((p) => p.ref === 'C2'));
  assert.ok(!out.nets.some((n) => n.pins.some((p) => p.startsWith('C2.'))));
  assert.ok(!out.nets.some((n) => n.name === 'CONT'), 'a net left with one pin is dropped');
  assert.equal(out.layout?.parts.C2, undefined);
  const noChip = removePart(c, 'U1');
  assert.equal(noChip.doubts, undefined);
});

test('adding a part gives it the next free reference and a spot beside the rest', () => {
  const c = loadFixture('ne555-blinker');
  const { circuit, ref } = addPart(c, 'resistor', '10k');
  assert.equal(ref, 'R4');
  assert.deepEqual(circuit.parts.at(-1), { ref: 'R4', kind: 'resistor', value: '10k' });
  assert.ok(circuit.layout!.parts.R4.x > Math.max(...Object.values(c.layout!.parts).map((p) => p.x)));
  assert.equal(addPart(c, 'led', 'green').ref, 'D2');
  assert.equal(addPart(c, 'capacitor', '100n').ref, 'C3');
  // A new part is loose until it is wired, which the checks report.
  assert.ok(validateCircuit(circuit, catalog).some((i) => i.code === 'UNCONNECTED_PIN' && i.ref === 'R4'));
});

test('edits never change the circuit they were given', () => {
  const c = loadFixture('ne555-blinker');
  const before = JSON.stringify(c);
  connectPins(c, 'R3.2', 'U1.GND');
  splitNet(c, 'TIMING', ['U1.TRIG']);
  removePart(c, 'R1');
  assert.equal(JSON.stringify(c), before);
});

test('a pin joined to a supply the circuit does not have brings it along', () => {
  const c = disconnectPin(loadFixture('ne555-blinker'), 'U1.RESET');
  const out = connectSupply(c, 'U1.RESET', -12);
  assert.deepEqual(out.supplies.at(-1), { net: '-12V', volts: -12 });
  assert.equal(net(out, 'U1.RESET'), '-12V');
  assert.deepEqual(validateCircuit(out, catalog), []);
});

test('joining a pin to a supply takes the wires of the pin along, but moves it off another supply', () => {
  const c = loadFixture('ne555-blinker');
  // R3.2 and D1.A are one wire: both end up on ground.
  const wired = connectSupply(c, 'R3.2', 0);
  assert.equal(net(wired, 'D1.A'), 'GND');
  assert.equal(wired.nets.length, c.nets.length - 1);
  // RESET is on VCC: only RESET leaves it.
  const moved = connectSupply(c, 'U1.RESET', 0);
  assert.equal(net(moved, 'U1.RESET'), 'GND');
  assert.equal(net(moved, 'U1.VCC'), 'VCC');
  assert.equal(connectSupply(c, 'U1.VCC', c.supplies.find((s) => s.net === 'VCC')!.volts), c);
});

test('the voltage of a supply can be changed, and two that become the same are one', () => {
  const c = loadFixture('ne555-blinker');
  const nine = setSupplyVolts(c, 'VCC', 9);
  assert.equal(nine.supplies.find((s) => s.net === 'VCC')!.volts, 9);
  const two = connectSupply(c, 'U1.RESET', 12);
  assert.equal(net(two, 'U1.RESET'), '+12V');
  // A net named after its voltage gets the new one's name.
  const five = setSupplyVolts(two, '+12V', 15);
  assert.equal(net(five, 'U1.RESET'), '+15V');
  const one = setSupplyVolts(two, '+12V', c.supplies.find((s) => s.net === 'VCC')!.volts);
  assert.equal(one.supplies.length, c.supplies.length);
  assert.equal(net(one, 'U1.RESET'), 'VCC');
  assert.deepEqual(validateCircuit(one, catalog), []);
});

test('moving and turning a part changes where it is drawn, and nothing else', () => {
  const c = loadFixture('ne555-blinker');
  const moved = movePart(c, 'R1', { x: 500, y: 60 });
  assert.deepEqual({ ...moved.layout!.parts.R1, rot: 0 }, { x: 500, y: 60, rot: 0 });
  assert.equal(moved.layout!.parts.R1.rot, c.layout!.parts.R1.rot);
  assert.equal(moved.nets, c.nets);
  assert.equal(turnPart(c, 'R1', { x: 0, y: 0 }).layout!.parts.R1.rot, ((c.layout!.parts.R1.rot ?? 0) + 90) % 360);
  // A part the reader gave no place turns where it is drawn.
  const loose = { ...c, layout: { parts: {} } };
  assert.deepEqual(turnPart(loose, 'R1', { x: 190, y: 420 }).layout!.parts.R1, { x: 190, y: 420, rot: 90 });
});

test('a piece of a chip moves on its own, and so does the box with its power pins', () => {
  const unit = (n: number, x: number) => ({ unit: n, gate: 'nand' as const, x, y: 100 });
  const c = { ...loadFixture('ne555-blinker'), layout: { parts: { U2: { x: 0, y: 0 } }, units: { U2: [unit(1, 100), unit(2, 300)] } } };
  const moved = movePart(c, 'U2/2', { x: 400, y: 200 });
  assert.deepEqual(moved.layout!.units!.U2.map((u) => [u.x, u.y]), [[100, 100], [400, 200]]);
  assert.deepEqual(movePart(c, 'U2/power', { x: 10, y: 20 }).layout!.power, { U2: { x: 10, y: 20 } });
  assert.equal(turnPart(c, 'U2/1', { x: 0, y: 0 }).layout!.units!.U2[0].rot, 90);
});

test('parts from the catalog are named the way schematics name them', () => {
  const c = loadFixture('ne555-blinker');
  assert.equal(addPart(c, 'ic', undefined, 'NE555P').ref, 'U2');
  assert.equal(addPart(c, 'ic', undefined, '2N3904', 'transistor').ref, 'Q1');
  const { circuit, ref } = addPart(c, 'ic', '10k', 'any', 'potentiometer');
  assert.deepEqual(circuit.parts.at(-1), { ref: 'RV1', kind: 'ic', part: 'any', value: '10k' });
  assert.equal(ref, 'RV1');
});

test('removing a part forgets where it was in the photo', () => {
  const c = loadFixture('ne555-blinker');
  const read = { ...c, layout: { ...c.layout!, seen: { R1: [{ x: 1, y: 2 }], R2: [{ x: 3, y: 4 }] } } };
  assert.deepEqual(Object.keys(removePart(read, 'R1').layout!.seen!), ['R2']);
});

test('one leg moves to another wire, and nothing moves with it', () => {
  const c = loadFixture('ne555-blinker');
  const out = moveLeg(c, 'U1.TRIG', { net: 'GND' });
  assert.equal(net(out, 'U1.TRIG'), 'GND');
  assert.equal(net(out, 'U1.THRES'), 'TIMING');
  // Off a supply, onto another one it did not have.
  const five = moveLeg(c, 'U1.RESET', { volts: -5 });
  assert.equal(net(five, 'U1.RESET'), '-5V');
  assert.equal(net(five, 'U1.VCC'), 'VCC');
  // A wire to a pin that has none, and no wire at all.
  const free = moveLeg(c, 'U1.CONT', undefined);
  assert.equal(net(free, 'U1.CONT'), undefined);
  const again = moveLeg(free, 'U1.TRIG', { pin: 'U1.CONT' });
  assert.equal(net(again, 'U1.TRIG'), net(again, 'U1.CONT'));
  assert.deepEqual(validateCircuit(moveLeg(free, 'U1.CONT', { net: net(c, 'U1.CONT') ?? 'GND' }), catalog).filter((i) => i.code === 'PIN_IN_TWO_NETS'), []);
  // Where it is already: nothing changes.
  assert.equal(moveLeg(c, 'U1.TRIG', { net: 'TIMING' }), c);
  assert.equal(moveLeg(c, 'U1.GND', { volts: 0 }), c);
});

test('a name printed at a wire stays with the wire when the leg leaves it', () => {
  const c = { ...loadFixture('ne555-blinker'), terminals: [{ name: 'VOUT', pin: 'U1.OUT' }] };
  assert.deepEqual(moveLeg(c, 'U1.OUT', { volts: 0 }).terminals, [{ name: 'VOUT', pin: 'R3.1' }]);
});

test('a name printed at a leg stays with its wire when the part is removed', () => {
  const c = { ...loadFixture('ne555-blinker'), terminals: [{ name: 'T', pin: 'R2.2' }, { name: 'VOUT', pin: 'U1.OUT' }] };
  const after = removePart(c, 'R2');
  assert.deepEqual(after.terminals, [{ name: 'T', pin: c.nets.find((n) => n.name === 'TIMING')!.pins.find((p) => !p.startsWith('R2.')) }, { name: 'VOUT', pin: 'U1.OUT' }]);
  assert.ok(after.nets.find((n) => n.name === 'TIMING')!.pins.includes(after.terminals![0].pin));
  // One leg is no wire: the name goes with the part.
  assert.deepEqual(removePart(c, 'U1').terminals, [{ name: 'T', pin: 'R2.2' }]);
});

test('one more like a part has its kind, value and turn, the next free reference and no wires', () => {
  const c = loadFixture('ne555-blinker');
  const r1 = c.parts.find((p) => p.ref === 'R1')!;
  const { circuit, ref } = duplicatePart(turnPart(c, 'R1', { x: 0, y: 0 }), 'R1', { x: 500, y: 40 });
  assert.equal(ref, 'R4');
  assert.deepEqual(circuit.parts.at(-1), { ...r1, ref: 'R4' });
  assert.deepEqual(circuit.layout!.parts.R4, { x: 500, y: 40, rot: turnPart(c, 'R1', { x: 0, y: 0 }).layout!.parts.R1.rot });
  assert.ok(!circuit.nets.some((n) => n.pins.some((p) => p.startsWith('R4.'))));
  assert.equal(duplicatePart(circuit, 'U1', { x: 0, y: 0 }).ref, 'U2');
  assert.equal(duplicatePart(c, 'X9', { x: 0, y: 0 }).circuit, c);
});

test('a part read the wrong way round is turned round with its wires', () => {
  const c = loadFixture('ne555-blinker');
  const out = swapLegs(c, 'D1.A', 'D1.K');
  assert.equal(net(out, 'D1.K'), net(c, 'D1.A'));
  assert.equal(net(out, 'D1.A'), 'GND');
  assert.deepEqual(validateCircuit(out, catalog), []);
  // Legs moved as named: two swapped, as swapLegs does, or all three round.
  assert.deepEqual(moveLegs(c, 'D1', { A: 'K', K: 'A' }), out);
  const t = { ...c, nets: [{ name: 'X', pins: ['Q1.C'] }, { name: 'Y', pins: ['Q1.B'] }, { name: 'Z', pins: ['Q1.E', 'Q2.C'] }] };
  assert.deepEqual(moveLegs(t, 'Q1', { C: 'B', B: 'E', E: 'C' }).nets.map((n) => n.pins), [['Q1.B'], ['Q1.E'], ['Q1.C', 'Q2.C']]);
});

test('a part read as the wrong kind keeps its wires', () => {
  const c = loadFixture('ne555-blinker');
  const out = changeKind(c, 'C1', 'capacitor');
  assert.equal(net(out, 'C1.1'), net(c, 'C1.+'));
  assert.equal(out.parts.find((p) => p.ref === 'C1')!.value, c.parts.find((p) => p.ref === 'C1')!.value);
  const led = changeKind(c, 'R1', 'led');
  assert.deepEqual(led.parts.find((p) => p.ref === 'R1'), { ref: 'R1', kind: 'led', value: 'red' });
  assert.equal(net(led, 'R1.K'), net(c, 'R1.2'));
  assert.equal(changeKind(c, 'R1', 'diode').parts.find((p) => p.ref === 'R1')!.value, undefined);
  assert.equal(changeKind(c, 'U1', 'led'), c);
});

test('another transistor in its place is drawn as that one', () => {
  const { circuit, ref } = addPart(loadFixture('ne555-blinker'), 'ic', undefined, '2N3904', 'transistor');
  const drawn = { ...circuit, layout: { ...circuit.layout!, symbols: { [ref]: 'npn' as const } } };
  const out = changePart(drawn, ref, '2N3906');
  assert.equal(out.parts.find((p) => p.ref === ref)!.part, '2N3906');
  assert.deepEqual(out.layout!.symbols, {});
});
