// The two questions a robotics part can bring, and where their answers go. The parts are test dummies
// (core/test/robot-parts.ts), which the app never loads.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { askJumpers, giveJumper } from '../../core/src/ask-jumpers.ts';
import { askLabels, giveLabels } from '../../core/src/ask-labels.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { fromShareCode, toShareCode } from '../../core/src/share.ts';
import { loadCatalogEntries } from '../../core/test/helpers.ts';
import { DUMMIES, robot, stepper, withFive } from '../../core/test/robot-parts.ts';
import { questionsOf, refOf } from '../src/check/asks.ts';
import { settled } from '../src/check/says.ts';
import { drawSchematic } from '../src/check/schematic.ts';
import { answerTo, askWith } from '../src/build/prepare.ts';
import { libraryOf } from '../src/parts/library.ts';
import { keptWork } from '../src/reopen.ts';
import { partPage } from '../src/static-pages.ts';
import { keepWork } from '../src/work.ts';
import { handleLink, openLink } from '../../server/links.ts';
import type { LinkAnswer } from '../../server/protocol.ts';
import { d1On } from '../../server/sqlite.ts';

const stored = new Map<string, string>();
Object.assign(globalThis, { sessionStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) } });

const catalog = createCatalog([...loadCatalogEntries(), ...DUMMIES], { minReviews: 2 });

test('the colours and the jumper are asked last, the module ringed, and a circuit is not shared before', () => {
  const c = giveLabels({ ...withFive(), parts: [...withFive().parts, { ref: 'M3', kind: 'ic', part: 'TEST-SERVO' }] }, 'M3');
  const asked = questionsOf([], { volts: [], nears: [], bare: [{ note: 'n', name: 'VCC' }] }, [], { labels: askLabels(c, catalog), jumpers: askJumpers(c, catalog) });
  assert.deepEqual(asked.map((q) => [q.kind, refOf(q)]), [['bare', undefined], ['labels', 'M3'], ['jumper', 'U2']]);
  assert.equal(settled({ questions: asked.length, leftOut: 0 }), false);
  assert.equal(new Set(asked.map((q) => q.key)).size, 3);
});

test('where the jumper is comes back with the work, and without it the board is not built', () => {
  const kept = (place?: string) => {
    stored.clear();
    keepWork({ circuit: giveJumper(withFive(), 'U2', '5v-en', place), passed: true, reading: null, same: {} });
    const work = keptWork(catalog)!;
    return [work.circuit.parts.find((p) => p.ref === 'U2')!.jumpers, work.passed];
  };
  assert.deepEqual([kept('on'), kept('off'), kept()], [[{ '5v-en': 'on' }, true], [{ '5v-en': 'off' }, true], [undefined, false]]);
});

test('such a board is laid out in the worker from the entries the page sends it', () => {
  for (const c of [robot(), stepper()]) {
    const laid = answerTo(structuredClone(askWith(catalog, c, 'jumper')));
    assert.equal(laid.kind, 'fits', c.title);
  }
});

test('they are drawn as boxes, their wires by name until the colours are said', () => {
  const names = (c: Circuit, ref: string) => drawSchematic(c, catalog).parts.find((g) => g.part.ref === ref)!.pins.map((p) => p.name).sort();
  assert.deepEqual(names(robot(), 'M1'), ['1', '2']);
  assert.deepEqual(names(giveLabels(robot(), 'M3'), 'M3'), ['GND', 'PWM', 'VCC']);
  assert.deepEqual(names(robot(), 'M3'), ['brown', 'orange', 'red']);
});

test('the page of such a part names its wires, and says nothing of labels it does not have', () => {
  const items = libraryOf([], catalog.entries());
  const page = (id: string) => partPage(items.find((i) => i.id === id)!).html.replace(/<[^>]+>/g, '').replaceAll('&#39;', "'").replace(/\s+/g, ' ');
  assert.match(page('TEST-SERVO'), /Its wires go by their colours\. .*All 3 wires .*brown black ?Ground/);
  assert.match(page('TEST-MOTOR'), /Its two wires can go either way round\./);
  assert.match(page('TEST-DRIVER'), /Its pins are the labels on your board\./);
  for (const e of DUMMIES) assert.doesNotMatch(page(e.id), /undefined|Not on every board/, e.id);
});

test('the real ones are drawn without the pins that are never wired, and their pages say what each pin is', () => {
  const real = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const items = libraryOf([], real.entries());
  const page = (id: string) => partPage(items.find((i) => i.id === id)!).html.replace(/<[^>]+>/g, '').replaceAll('&#39;', "'").replace(/\s+/g, ' ');
  const names = (part: string) => drawSchematic({ format: 'circuitplan/circuit@0', title: '', supplies: [], parts: [{ ref: 'U1', kind: 'ic', part }], nets: [], layout: { parts: { U1: { x: 200, y: 200 } } } }, real).parts[0].pins.map((p) => p.name).sort();
  assert.deepEqual(names('L298N'), ['+12V', '+5V', 'GND', 'IN1', 'IN2', 'IN3', 'IN4', 'OUT1', 'OUT2', 'OUT3', 'OUT4']);
  assert.deepEqual(names('L9110S').filter((n) => n.startsWith('MOTOR')), ['MOTOR A', 'MOTOR A', 'MOTOR B', 'MOTOR B']);
  assert.equal(names('PCA9685').length, 23);
  assert.match(page('L298N'), /\+12V ?Power \(\+\), a screw terminal, 7 to 12 V/);
  assert.match(page('L298N'), /\+5V ?Power in or out, as the 5 V jumper says/);
  assert.match(page('L298N'), /ENA ?Its jumper stays on it/);
  assert.ok(page('L298N').includes('boards from Envistia Mall and QuartzComponents.'));
  assert.match(page('PCA9685'), /V\+ ?Stays empty, as the screw terminal is used/);
  assert.match(page('PCA9685'), /V\+ ?Power \(\+\), a screw terminal, 5 to 6 V/);
  assert.match(page('HC-05'), /RXD ?Input, 3\.3 V at most/);
  assert.match(page('SG90'), /All 3 wires .*What its wires do is from a seller's guide/);
  assert.doesNotMatch(page('SG90'), /7\.2 V supply/);
  assert.match(page('TT-MOTOR'), /3 to 6 V supply/);
  // The contacts of its socket have no names on the board.
  assert.match(page('ULN2003-BOARD'), /All 6 pins/);
  assert.match(page('28BYJ-48'), /All 5 wires/);
  for (const e of real.entries().filter((x) => x.module)) assert.doesNotMatch(page(e.id), /undefined|with the datasheet/, e.id);
});

test('both answers are in a community post, opened by its short link', async () => {
  const db = d1On(new DatabaseSync(':memory:'));
  const circuit = giveJumper({ ...withFive(), parts: [...withFive().parts, { ref: 'M3', kind: 'ic', part: 'TEST-SERVO', labels: 'black-red-white' }], nets: withFive().nets.map((n) => (n.name === 'GND' ? { ...n, pins: [...n.pins, 'M3.GND'] } : n)) }, 'U2', '5v-en', 'off');
  const code = await toShareCode(circuit);
  const request = new Request('https://circuitplan.com/api/links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, post: { title: circuit.title, topics: [] } }) });
  const answer = (await (await handleLink(request, { db, catalog: async () => catalog, take: async () => true })).json()) as LinkAnswer;
  assert.ok('name' in answer, JSON.stringify(answer));
  const long = (await openLink(answer.name, db)).headers.get('location')!;
  const back = await fromShareCode(/#\/c\/([^/]+)/.exec(long)![1], catalog);
  assert.deepEqual(back.parts, circuit.parts);
});
