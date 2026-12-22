// A leg the student says has no wire on the schematic either: it stops the build no more, and stays
// said as open everywhere, until it has a wire.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { pinsInWords } from '../src/describe.ts';
import { stillToDo } from '../src/draw.ts';
import { changeKind, connectPins, connectSupply, disconnectPin, leaveOpen, moveLeg, nameWire, removePart, swapLegs } from '../src/edit.ts';
import { placeCircuit } from '../src/place.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { buildSteps } from '../src/steps.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const codes = (c: Circuit) => validateCircuit(c, catalog).map((i) => `${i.code} ${i.ref}.${i.pin}`);

// An LED with its resistor, a 555 with a free RESET, and a second resistor with one free leg.
const base = (): Circuit => ({
  format: 'circuitplan/circuit@0',
  title: 'Test',
  supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  parts: [
    { ref: 'R1', kind: 'resistor', value: '330' },
    { ref: 'R2', kind: 'resistor', value: '10k' },
    { ref: 'D1', kind: 'led', value: 'red' },
    { ref: 'U1', kind: 'ic', part: 'NE555P' },
  ],
  nets: [
    { name: 'VCC', pins: ['R1.1', 'U1.VCC'] },
    { name: 'N1', pins: ['R1.2', 'D1.A', 'R2.1'] },
    { name: 'N2', pins: ['U1.TRIG', 'U1.THRES'] },
    { name: 'GND', pins: ['D1.K', 'U1.GND'] },
  ],
});

test('left open, it can be built, and the leg is in a strip of its own', () => {
  assert.deepEqual(codes(base()), ['UNCONNECTED_PIN R2.2']);
  const c = leaveOpen(base(), 'R2.2');
  assert.deepEqual(codes(c), []);
  const placement = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, placement), []);
  const step = buildSteps(c, catalog, placement).find((s) => s.title.startsWith('Place R2'))!;
  assert.match(step.notes.join(' '), /Its leg in \S+ joins nothing, as on your schematic\./);
  assert.ok(!buildSteps(c, catalog, placement).some((s) => s.title === 'Connect your signals'));
});

test('it is still said to be open, and what else is wrong is still found', () => {
  const c = leaveOpen(base(), 'R2.2');
  assert.deepEqual(pinsInWords(c, catalog, ['R2.1', 'R2.2']).map((p) => [p.to.length > 0, p.open]), [[true, undefined], [false, true]]);
  const found = electricalChecks(c, catalog);
  assert.deepEqual(found.filter((x) => x.code === 'LEG_OPEN').map((x) => [x.severity, x.message]), [['warning', 'R2 has an open leg. No current goes through it.']]);
  const before = electricalChecks(base(), catalog);
  assert.deepEqual(found.filter((x) => x.code !== 'LEG_OPEN'), before);
  assert.ok(before.some((x) => x.code === 'INPUT_FLOATING'));
  // A chip's input is no leg to leave open.
  assert.deepEqual(electricalChecks({ ...c, open: ['R2.2', 'U1.RESET'] }, catalog), found);
  assert.deepEqual(stillToDo(c, catalog).filter((t) => t.ref === 'R2'), []);
  assert.equal(stillToDo(base(), catalog).filter((t) => t.ref === 'R2').length, 1);
});

test('not a part joined to nothing, nor a battery', () => {
  const alone = disconnectPin(leaveOpen(base(), 'R2.2'), 'R2.1');
  assert.deepEqual(codes(alone), ['UNCONNECTED_PIN R2.1', 'UNCONNECTED_PIN R2.2']);
  assert.deepEqual(codes({ ...alone, open: ['R2.1', 'R2.2'] }), ['UNCONNECTED_PIN R2.1', 'UNCONNECTED_PIN R2.2']);
  const battery: Circuit = { ...base(), parts: [...base().parts.filter((p) => p.ref !== 'R2'), { ref: 'BT1', kind: 'battery', value: '9V' }], nets: base().nets.map((n) => ({ ...n, pins: n.pins.map((p) => (p === 'R2.1' ? 'BT1.+' : p)) })), open: ['BT1.-'] };
  assert.deepEqual(codes(battery), ['UNCONNECTED_PIN BT1.-']);
});

test('a leg that gets a wire is no longer left open, whichever way it gets it', () => {
  const c = leaveOpen(base(), 'R2.2');
  const wired: Circuit[] = [connectPins(c, 'U1.TRIG', 'R2.2'), connectPins(c, 'R2.2', 'U1.OUT'), connectSupply(c, 'R2.2', 0), moveLeg(c, 'R2.2', { net: 'N2' }), moveLeg(c, 'R2.2', { volts: 5 }), nameWire(c, 'R2.2', 'OUT'), removePart(c, 'R2'), leaveOpen(c, 'R2.2', false)];
  for (const [i, x] of wired.entries()) assert.equal(x.open, undefined, String(i));
  // Taken off again, it stops the build again.
  assert.deepEqual(codes(disconnectPin(wired[0], 'R2.2')), ['UNCONNECTED_PIN R2.2']);
  // The other edits keep it with its leg.
  assert.deepEqual(swapLegs(c, 'R2.1', 'R2.2').open, ['R2.1']);
  assert.deepEqual(changeKind(c, 'R2', 'led').open, ['R2.K']);
  assert.deepEqual(removePart(c, 'R1').open, ['R2.2']);
});

test('it is in a link, and a circuit without one gets the link it always got', async () => {
  const c = leaveOpen(base(), 'R2.2');
  assert.deepEqual((await fromShareCode(await toShareCode(c), catalog)).open, ['R2.2']);
  const plain = await toShareCode(base());
  assert.equal(plain[0], '2');
  assert.ok(!('open' in (await fromShareCode(plain, catalog))));
});
