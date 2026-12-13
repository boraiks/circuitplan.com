import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import { closest, find, libraryFindable, meansWire, supplyFindable } from '../src/parts/find.ts';
import type { Findable } from '../src/parts/find.ts';
import { libraryOf } from '../src/parts/library.ts';
import { MOST_USED, mostUsed } from '../src/check/mostUsed.ts';

const root = new URL('../../', import.meta.url);
const chips = createCatalog(
  readdirSync(new URL('catalog/parts/', root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(`catalog/parts/${f}`, root), 'utf8'))),
  { minReviews: 0 },
).entries();
const library = libraryOf(JSON.parse(readFileSync(new URL('catalog/basics.json', root), 'utf8')), chips);
const search = (text: string) => find(library, text, libraryFindable).map((i) => i.id);

test('a family number finds that part first, then those with the number at the start of a word', () => {
  const found = search('555');
  assert.equal(found[0], 'NE555P');
  assert.equal(found[1], 'TLC555CP');
  // A transistor that only starts with the digits comes after the timers with the number in a word.
  assert.ok(found.indexOf('NE556N') < found.indexOf('2N5551'));
  // Digits in the middle of a number come last.
  assert.ok(found.indexOf('2N5551') < found.indexOf('CD4555BE'));
});

test('the start of a name still comes first, and a whole word before a part of one', () => {
  assert.equal(search('resis')[0], 'resistor');
  const gates = search('or');
  const nor = gates.findIndex((id) => library.find((i) => i.id === id)!.short.includes('NOR'));
  const or = gates.findIndex((id) => /\bOR\b/.test(library.find((i) => i.id === id)!.short));
  assert.ok(or >= 0 && or < nor);
});

test('a common part comes before a rare one that matches as well', () => {
  const found = search('npn');
  const usual = chips.filter((e) => e.usual && e.polarity === 'npn').map((e) => e.id);
  assert.ok(usual.length > 0);
  const lastUsual = Math.max(...usual.map((id) => found.indexOf(id)));
  const firstRare = found.findIndex((id) => chips.some((e) => e.id === id && !e.usual));
  assert.ok(lastUsual < firstRare, found.slice(0, 8).join(' '));
});

test('a name printed on schematics finds the part', () => {
  assert.equal(search('7400')[0], 'SN74LS00N');
  assert.equal(search('lm358')[0], 'LM358P');
});

// As in the list to add a part from: the supplies are found too.
const supplies = [supplyFindable(9, '+9 V'), supplyFindable(5, '+5 V'), supplyFindable(0, 'Ground'), supplyFindable(undefined, 'Other voltage')];
const all: Findable[] = [...supplies, ...library.map(libraryFindable)];
const first = (text: string, n = 1) => find(all, text, (i) => i).slice(0, n).map((i) => i.id);
const kindOf = (id: string) => library.find((i) => i.id === id)?.chip?.family ?? library.find((i) => i.id === id)?.basic?.kind;

test('the words a beginner types find the part they mean first', () => {
  assert.equal(kindOf(first('led')[0]), 'led');
  assert.equal(kindOf(first('light')[0]), 'led');
  assert.equal(kindOf(first('button')[0]), 'button');
  assert.ok(first('switch', 2).some((id) => kindOf(id) === 'button'));
  for (const word of ['pot', 'knob', 'trimmer']) assert.equal(kindOf(first(word)[0]), 'potentiometer', word);
  for (const word of ['timer', 'blink', 'blinker', '555 timer']) assert.equal(first(word)[0], 'NE555P', word);
  for (const word of ['opamp', 'op amp', 'op-amps']) assert.ok(first(word, 2).includes('LM358P'), word);
  assert.equal(kindOf(first('npn')[0]), 'transistor');
  // A phototransistor is a transistor too, but not the one meant.
  assert.equal(kindOf(first('transistor')[0]), 'transistor');
  assert.deepEqual(first('cap', 2).map(kindOf).sort(), ['capacitor', 'capacitor-polarized']);
  assert.equal(kindOf(first('capacitor')[0]), 'capacitor');
  for (const word of ['buzzer', 'piezo', 'beeper']) assert.equal(kindOf(first(word)[0]), 'buzzer', word);
  assert.equal(library.find((i) => i.id === first('arduino')[0])?.chip?.family, 'controller');
  assert.equal(kindOf(first('relay')[0]), 'relay');
  for (const word of ['7 segment', 'seven segment', 'display', '7seg']) assert.equal(kindOf(first(word)[0]), 'display', word);
  assert.ok(first('temperature', 2).includes('LM35DZ'));
  assert.equal(kindOf(first('mic')[0]), 'microphone');
  assert.equal(kindOf(first('battery')[0]), undefined);
});

test('ground and plus are found as supplies', () => {
  for (const word of ['ground', 'gnd', '0v', 'earth']) assert.equal(first(word)[0], 'ground', word);
  assert.equal(first('9v')[0], 'v9');
  assert.equal(first('9 V')[0], 'v9');
  assert.ok(first('vcc', 2).every((id) => id === 'v9' || id === 'v5'));
  assert.ok(first('plus', 2).every((id) => id === 'v9' || id === 'v5'));
});

test('plurals find the part, and no word is found across two others', () => {
  assert.equal(kindOf(first('resistors')[0]), 'resistor');
  assert.equal(kindOf(first('diodes')[0]), 'diode');
  assert.equal(kindOf(first('leds')[0]), 'led');
  // "operational amplifier" has "lamp" in it only across its two words.
  assert.ok(!find(all, 'lamp', (i) => i).some((i) => /amplifier/i.test(i.words) && !/lamp/i.test(i.words)));
});

test('when nothing is found, the closest are offered, and a wire is not a part', () => {
  assert.equal(find(all, 'capacitr', (i) => i).length, 0);
  assert.equal(kindOf(closest(all, 'capacitr', (i) => i)[0].id), 'capacitor');
  assert.equal(kindOf(closest(all, 'transistr', (i) => i)[0].id), 'transistor');
  assert.deepEqual(closest(all, 'servo', (i) => i), []);
  for (const word of ['wire', 'Wires', 'jumper wire', 'cable']) assert.ok(meansWire(word), word);
  for (const word of ['led', 'wirewound']) assert.ok(!meansWire(word), word);
});

test('the parts used most are all in the list, in their order', () => {
  const items = library.map((i) => ({ id: i.id, label: i.name }));
  const most = mostUsed(items);
  assert.deepEqual(
    most.map((i) => i.id),
    MOST_USED.map((m) => m.id),
  );
  assert.deepEqual(
    most.map((i) => i.label),
    MOST_USED.map((m) => m.label),
  );
  // What the three first circuits need is there: a resistor, an LED, capacitors, a button, a transistor and a 555.
  assert.deepEqual(most.map((i) => kindOf(i.id) ?? i.id), ['resistor', 'led', 'capacitor', 'capacitor-polarized', 'button', 'potentiometer', 'transistor', 'NE555P']);
});
