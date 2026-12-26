// What the card on the Check and Draw screens says about what the checks found.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import { electricalChecks } from '../../core/src/checks.ts';
import { CIRCUIT_FORMAT } from '../../core/src/circuit.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { splitNet } from '../../core/src/edit.ts';
import { notChecked } from '../../core/src/findings.ts';
import { fromShareCode, toShareCode } from '../../core/src/share.ts';
import { supplyIssues, validateCircuit } from '../../core/src/validate.ts';
import { loadCatalogEntries } from '../../core/test/helpers.ts';
import { questionsOf, readQuestions } from '../src/check/asks.ts';
import { CALLED, cardSays, flaggedBy, saidNow, settled, shortly, toCompare, wholeSays } from '../src/check/says.ts';

const LED = 'D1 has no resistor. Add one in series.';
const MAINS = 'Mains can kill ("230V AC"). Keep it off the breadboard.';

test('only a circuit with nothing found, and nothing left unchecked, is said to have no mistakes', () => {
  assert.deepEqual(cardSays({ dangers: [], warnings: 0, issues: 0 }), { tone: 'clear', line: 'No mistakes found.' });
  assert.deepEqual(cardSays({ dangers: [], warnings: 0, issues: 0, unchecked: 0 }), { tone: 'clear', line: 'No mistakes found.' });
  assert.deepEqual(cardSays({ dangers: [], warnings: 0, issues: 0, unchecked: 1 }), { tone: 'unchecked', line: 'Not all of it was checked.' });
  for (const dangers of [[], [LED], [LED, MAINS]]) {
    for (const warnings of [0, 1, 3]) {
      for (const issues of [0, 1, 2]) {
        for (const armed of [false, true]) {
          if (!dangers.length && !warnings && !issues) continue;
          const says = cardSays({ dangers, warnings, issues, armed });
          assert.notEqual(says.tone, 'clear');
          assert.doesNotMatch(says.line, /ready|no mistakes/i);
          // What was found is said before what was not checked.
          assert.deepEqual(cardSays({ dangers, warnings, issues, armed, unchecked: 2 }), says);
          // A danger is always called one, whatever else there is.
          if (dangers.length) assert.match(says.line, /danger/i);
        }
      }
    }
  }
});

test('it says how many things there are, in a few words', () => {
  const line = (dangers: number, warnings: number, issues = 0) => cardSays({ dangers: Array(dangers).fill(LED), warnings, issues }).line;
  assert.equal(line(0, 1), '1 thing to check');
  assert.equal(line(0, 3), '3 things to check');
  assert.equal(line(1, 0), '1 danger');
  assert.equal(line(2, 1), '2 dangers, 1 thing to check');
  assert.equal(line(0, 2, 1), 'Fix 1 problem, then build it.');
  assert.equal(line(1, 0, 2), '1 danger, 2 problems to fix');
});

test('once the button asks to build it anyway, the card fixed at the bottom says the danger, the one in the panel goes on counting', () => {
  const armed = (dangers: string[], warnings = 0) => cardSays({ dangers, warnings, issues: 0, armed: true });
  assert.deepEqual(armed([LED]), { tone: 'danger', line: '1 danger', full: 'Danger: D1 has no resistor. Add one in series.' });
  assert.deepEqual(armed([MAINS, LED], 4), { tone: 'danger', line: '2 dangers, 4 things to check', full: `Danger: ${MAINS} And 1 more danger.` });
  assert.match(armed([LED, LED, LED]).full ?? '', / And 2 more dangers\.$/);
  // Not asked yet, nothing dangerous left, or something to fix first: only the count, in both.
  assert.equal(cardSays({ dangers: [LED], warnings: 0, issues: 0 }).full, undefined);
  assert.deepEqual(armed([], 1), { tone: 'warning', line: '1 thing to check' });
  assert.equal(cardSays({ dangers: [LED], warnings: 0, issues: 1, armed: true }).full, undefined);
});

test('a danger is said whole; one longer than any the checks say would be cut after its first sentence', () => {
  assert.equal(shortly(MAINS), MAINS);
  assert.equal(shortly(LED), LED);
  assert.equal(shortly('D1 goes straight from +5 V to 0 V, with no resistor in series. It needs about 1.8 V, so far too much flows.'), 'D1 goes straight from +5 V to 0 V, with no resistor in series.');
  // A decimal point ends no sentence.
  const dot = 'R1 has to turn 4.5 W into heat and a usual resistor takes 0.25 W of it before it burns, so use another.';
  assert.equal(shortly(dot), dot);
});

test('which of the two is shown goes by the same styles that fix the card', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  // The @media blocks, each from its line to the closing bracket at the start of a line.
  const blocks = [...css.matchAll(/^@media[^\n]*\{\n[\s\S]*?^\}/gm)].map((m) => m[0]);
  const fixes = blocks.filter((b) => /^ {2}\.ask, \.ask-done[^{]*\{ position: fixed;/m.test(b));
  const says = blocks.filter((b) => b.includes('.says-full { display: inline; }'));
  assert.equal(fixes.length, 1);
  assert.deepEqual(says, fixes);
  // Everywhere else the card only counts.
  assert.match(css, /^\.says-full \{ display: none; \}$/m);
});

const some = { checks: ['danger', 'warning'], issues: [{ ref: 'R1' }], unchecked: [{ ref: 'R1' }, { ref: 'D2' }, {}] };
const nothing = { checks: [], issues: [], unchecked: [] };

test('from the first part on everything found is said; what stops the build and what was not checked come at the end', () => {
  assert.deepEqual(saidNow({ ...some, questions: 0, leftOut: 0, end: false }), { ...nothing, checks: some.checks });
  // R1 stops the build: it is not said to be unchecked as well, nor is the whole circuit yet.
  assert.deepEqual(saidNow({ ...some, questions: 0, leftOut: 0, end: true }), { checks: some.checks, issues: some.issues, unchecked: [{ ref: 'D2' }] });
  assert.deepEqual(saidNow({ ...some, issues: [], questions: 0, leftOut: 0, end: true }).unchecked, some.unchecked);
});

test('a photo or a file has its parts compared; a link and an example open at the end, with all there is to say', () => {
  assert.equal(toCompare({ example: false }), true);
  assert.equal(toCompare({ example: false, shared: false }), true);
  assert.equal(toCompare({ example: false, shared: true }), false);
  assert.equal(toCompare({ example: true }), false);
  // As the screen opens: no part checked, nothing skipped.
  const opened = (from: { example?: boolean; shared?: boolean }) => saidNow({ ...some, issues: [], questions: 0, leftOut: 0, end: !toCompare(from) });
  assert.deepEqual(opened({ shared: true }), { checks: some.checks, issues: [], unchecked: some.unchecked });
  assert.deepEqual(opened({ example: true }), opened({ shared: true }));
  assert.deepEqual(opened({}), { ...nothing, checks: some.checks });
});

test('nothing is said of the design while the reading is still asked about, or a part of the file is missing', () => {
  for (const end of [false, true]) {
    assert.deepEqual(saidNow({ ...some, questions: 1, leftOut: 0, end }), nothing);
    assert.deepEqual(saidNow({ ...some, questions: 0, leftOut: 1, end }), nothing);
  }
});

test('a circuit is shared only once nothing about its reading is open, as a link does not keep that', async () => {
  assert.equal(settled({ questions: 0, leftOut: 0 }), true);
  assert.equal(settled({ questions: 1, leftOut: 0 }), false);
  assert.equal(settled({ questions: 0, leftOut: 1 }), false);
  // What a link keeps of a circuit with a wire in doubt: the wire, and not that it is in doubt.
  const opened = await fromShareCode(await toShareCode(charger), createCatalog(loadCatalogEntries(), { minReviews: 2 }));
  assert.equal(opened.doubts, undefined);
  assert.deepEqual(opened.nets.map((n) => n.pins.length), charger.nets.map((n) => n.pins.length));
});

// A battery charger as read from a photo: one read alone saw a wire from the battery's plus to the low
// end of the divider. With it R3, 1 ohm, is straight across 12 V; without it R3 only measures the current.
const charger: Circuit = {
  format: CIRCUIT_FORMAT,
  title: 'Battery charger',
  supplies: [],
  parts: [
    { ref: 'BT1', kind: 'battery', value: '12V' },
    { ref: 'R1', kind: 'resistor', value: '1M' },
    { ref: 'R2', kind: 'resistor', value: '2.2k' },
    { ref: 'R3', kind: 'resistor', value: '1' },
  ],
  nets: [
    { name: 'V+', pins: ['BT1.+', 'R1.1', 'R2.2', 'R3.1'] },
    { name: 'N1', pins: ['R1.2', 'R2.1'] },
    { name: 'V-', pins: ['BT1.-', 'R3.2'] },
  ],
  doubts: [{ pins: ['BT1.+', 'R2.2'], note: 'Only one of the three reads saw this wire.', away: ['R2.2', 'R3.1'] }],
};

test('a danger that rests on a wire the student is still asked about is not said until it is answered', () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const now = (c: Circuit) => {
    const issues = [...validateCircuit(c, catalog), ...supplyIssues(c, catalog)];
    const questions = questionsOf(c.doubts ?? [], readQuestions(c, []), []);
    return { questions, said: saidNow({ checks: electricalChecks(c, catalog), issues, unchecked: notChecked(c, catalog, issues), questions: questions.length, leftOut: 0, end: false }) };
  };
  // The checks do see one, and the screen asks about the wire first.
  assert.deepEqual(electricalChecks(charger, catalog).map((x) => [x.severity, x.code, x.refs]), [['danger', 'RESISTOR_HOT', ['R3']]]);
  const asked = now(charger);
  assert.deepEqual(asked.questions.map((q) => q.kind), ['wire']);
  assert.deepEqual(asked.said, nothing);
  // No: the wire goes, and the danger with it.
  const { doubts: _, ...settled } = charger;
  const no = now(splitNet(settled, 'V+', charger.doubts![0].away!));
  assert.deepEqual([no.questions, no.said], [[], nothing]);
  // Yes: it is said from the first part on.
  const yes = now(settled);
  assert.deepEqual([yes.questions.length, yes.said.checks.map((x) => x.code)], [0, ['RESISTOR_HOT']]);
});

test('a filter with no supply is said not to be checked all the way, and only at the end', () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const filter: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'RC filter',
    supplies: [{ net: 'GND', volts: 0 }],
    parts: [{ ref: 'R1', kind: 'resistor', value: '1k' }, { ref: 'C1', kind: 'capacitor', value: '100n' }],
    nets: [{ name: 'OUT', pins: ['R1.2', 'C1.1'] }, { name: 'GND', pins: ['C1.2'] }],
    terminals: [{ name: 'IN', pin: 'R1.1' }],
  };
  const issues = [...validateCircuit(filter, catalog), ...supplyIssues(filter, catalog)];
  assert.deepEqual(issues, []);
  const at = (end: boolean) => saidNow({ checks: electricalChecks(filter, catalog), issues, unchecked: notChecked(filter, catalog, issues), questions: 0, leftOut: 0, end });
  assert.deepEqual(at(false), nothing);
  assert.deepEqual(at(true), { ...nothing, unchecked: [{ message: 'The circuit has no supply voltage.' }] });
  // Every line is one short sentence.
  for (const line of ['No mistakes found.', 'Not all of it was checked.', ...at(true).unchecked.map((u) => `Not checked ${u.message}`)]) assert.ok(line.length <= 90 && !/[.!?] /.test(line), line);
});

test('a drawing with no supply is not said to have power', () => {
  assert.equal(wholeSays(true), 'Every part has its wires, and it has power.');
  assert.equal(wholeSays(false), 'Every part has its wires.');
});

test('the marks on the drawing go by what the list says, a danger over something to check', () => {
  const x = (severity: 'danger' | 'warning', refs: string[]) => ({ severity, refs });
  assert.deepEqual(flaggedBy([]), {});
  assert.deepEqual(flaggedBy([x('danger', ['D1', 'R1']), x('warning', ['R1', 'U1'])]), { D1: 'danger', R1: 'danger', U1: 'warning' });
  assert.deepEqual(flaggedBy([x('warning', ['U1']), x('danger', ['U1'])]), { U1: 'danger' });
});

test('a finding is called and coloured the same wherever it is listed: only one list is drawn, by its severity', () => {
  assert.deepEqual(CALLED, { danger: 'Danger', warning: 'Check', unchecked: 'Not checked' });
  const source = (file: string) => readFileSync(new URL(`../src/check/${file}`, import.meta.url), 'utf8');
  for (const screen of ['CheckScreen.tsx', 'DrawScreen.tsx']) {
    assert.match(source(screen), /<FindingList /, screen);
    assert.doesNotMatch(source(screen), /className="checks|'Danger'/, screen);
  }
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  for (const [tone, colour] of [['danger', 'error'], ['warning', 'warn']]) assert.match(css, new RegExp(`^\\.checks \\.${tone} :is\\(button, p\\) \\{ background: var\\(--${colour}-soft\\)`, 'm'));
});
