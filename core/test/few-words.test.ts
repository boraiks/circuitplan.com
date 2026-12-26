// Few words, everywhere: a step is a glance, not a read. Every card of every circuit we have, with both kinds of
// wire, and of every board with every module, says two short sentences at most, what holds for a kind of part
// only once in a build, and still all that keeps a student from a mistake.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit } from '../src/place.ts';
import { buildSteps } from '../src/steps.ts';
import type { BuildStep } from '../src/steps.ts';
import { loadCatalogEntries } from './helpers.ts';
import { asked, BOARDS, briefly, catalog, connect, MODULES, sentences, setsOf } from './connected.ts';

const LONGEST = 80;
const FILES = new URL('../../fixtures/', import.meta.url);
const ours = ['circuits', 'mistakes', 'stress'].flatMap((dir) =>
  readdirSync(new URL(`${dir}/`, FILES))
    .filter((file) => file !== 'shorted-part.json') // It is never placed.
    .map((file) => ({ name: file, circuit: JSON.parse(readFileSync(new URL(`${dir}/${file}`, FILES), 'utf8')) as Circuit })),
);

function fewWords(c: Circuit, steps: BuildStep[], what: string): void {
  const kindOf = (s: BuildStep) => c.parts.find((p) => p.ref === s.item?.id)?.part ?? s.title;
  const told = new Map<string, string>();
  for (const s of steps) {
    briefly(s, what);
    for (const n of s.notes) {
      assert.ok(n.length <= LONGEST, `${what}: ${n.length}: ${n}`);
      // The title and the holes are on the card already.
      for (const at of s.at) assert.ok(!n.includes(` goes into ${at}`), `${what}: ${n}`);
      // One about a rail, a strip or the other wire of a pair is about that alone. Of two parts of one kind, each has
      // what it needs said.
      if (/ rail | strip |^Use the other|^Its .* wire goes|^(?:Turn on|Leave|Keep|Take) (?!all)/.test(n)) continue;
      const before = told.get(n);
      assert.ok(before === undefined || before === kindOf(s) || catalog.entry(kindOf(s))?.module?.tell?.includes(n), `${what}: said twice: ${n}`);
      told.set(n, kindOf(s));
    }
    for (const l of s.checklist ?? []) assert.ok(l.length <= LONGEST && (sentences(l).length === 1 || /^Mains|can hurt you/.test(l)), `${what}: ${l}`);
  }
  // Nothing that matters is lost for it: what a module's catalog entry tells is on a card, and so is the rule that the
  // labels decide, before its first wire.
  const said = steps.flatMap((s) => s.notes);
  const modules = c.parts.filter((p) => p.part && catalog.entry(p.part)?.module);
  for (const p of modules) for (const t of catalog.entry(p.part!, p.labels)!.module!.tell ?? []) assert.ok(said.includes(t), `${what}: not said: ${t}`);
  if (steps.some((s) => /^Push the female end|^Its wires go on from below/.test(s.notes.join(' '))) && steps.some((s) => s.at[0]?.endsWith('the breadboard') && modules.some((m) => m.ref === s.item?.id))) {
    assert.ok(steps.some((s) => s.checklist?.includes('Each wire is at the label its step says.')), what);
  }
  const rule = steps.findIndex((s) => s.notes.includes('Go by the labels, not by the order of the pins.'));
  const first = steps.findIndex((s) => modules.some((m) => s.item?.type === 'jumper' && s.targets[0]?.kind === 'socket' && s.targets[0].ref === m.ref) && s.need?.label === 'Female-to-male jumper wire');
  if (first >= 0) assert.ok(rule >= 0 && rule <= first, `${what}: the labels are said at ${rule}, the first wire is ${first}`);
}

test('no card of our own circuits has more than two short sentences, with jumper wires and flat ones', () => {
  for (const { name, circuit } of ours) {
    for (const wires of ['jumper', 'flat'] as const) fewWords(circuit, buildSteps(circuit, catalog, placeCircuit(circuit, catalog, undefined, { wires })), `${name}, ${wires}`);
  }
});

test('nor has one of a build from Connect: every board with every module, and with several', () => {
  const sets = [...MODULES.map((m) => [m]), ['L298N', 'HC-SR04', 'SG90', 'IR-RECEIVER'], ['HC-06', 'RC522', 'DHT11', 'DHT11'], ['PCA9685', 'OLED-SSD1306', 'KY-040', 'WS2812-STRIP']];
  let built = 0;
  for (const board of BOARDS) {
    for (const parts of sets) {
      const r = connect(asked(board, parts, parts.map((p) => setsOf(p).at(-1))), catalog);
      if (!r.circuit.nets.length || r.problems.some((p) => p.code === 'NO_ROOM')) continue;
      fewWords(r.circuit, buildSteps(r.circuit, catalog, placeCircuit(r.circuit, catalog)), `${board}: ${parts.join(' + ')}`);
      built++;
    }
  }
  assert.ok(built > 150, `only ${built}`);
});

test('a note about a part is two short sentences at most, and the first fits on its step', () => {
  for (const e of loadCatalogEntries() as { id: string; note?: string; family?: string; module?: { tell?: string[]; sets: { tell?: string[] }[] } }[]) {
    const note = e.note ? sentences(e.note) : [];
    assert.ok(note.length <= 2, `${e.id}: ${e.note}`);
    for (const n of note) assert.ok(n.length <= 90 && !/[;:]/.test(n), `${e.id}: ${n.length}: ${n}`);
    if (note.length && e.family) assert.ok(note[0].length <= LONGEST, `${e.id}: ${note[0]}`);
    for (const t of [...(e.module?.tell ?? []), ...(e.module?.sets.flatMap((s) => s.tell ?? []) ?? [])]) assert.ok(t.length <= LONGEST && sentences(t).length === 1 && !/[;:]/.test(t), `${e.id}: ${t}`);
  }
});
