// What the card on the Check and Draw screens says about what the checks found.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardSays, shortly } from '../src/check/says.ts';

const LED = 'D1 has no resistor. Add one in series.';
const MAINS = 'Mains can kill ("230V AC"). Keep it off the breadboard.';

test('only a circuit with nothing found is ready to build', () => {
  assert.deepEqual(cardSays({ dangers: [], warnings: 0, issues: 0 }), { tone: 'ready', line: 'Ready to build.' });
  for (const dangers of [[], [LED], [LED, MAINS]]) {
    for (const warnings of [0, 1, 3]) {
      for (const issues of [0, 1, 2]) {
        for (const armed of [false, true]) {
          if (!dangers.length && !warnings && !issues) continue;
          const says = cardSays({ dangers, warnings, issues, armed });
          assert.notEqual(says.tone, 'ready');
          assert.doesNotMatch(says.line, /ready/i);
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

test('once the button asks to build it anyway, the danger itself is said', () => {
  const armed = (dangers: string[], warnings = 0) => cardSays({ dangers, warnings, issues: 0, armed: true });
  assert.deepEqual(armed([LED]), { tone: 'danger', full: true, line: 'Danger: D1 has no resistor. Add one in series.' });
  assert.deepEqual(armed([MAINS, LED], 4), { tone: 'danger', full: true, line: `Danger: ${MAINS}`, more: 'And 1 more danger.' });
  assert.equal(armed([LED, LED, LED]).more, 'And 2 more dangers.');
  // Nothing dangerous left: the count again.
  assert.equal(armed([], 1).line, '1 thing to check');
});

test('a danger is said whole; one longer than any the checks say would be cut after its first sentence', () => {
  assert.equal(shortly(MAINS), MAINS);
  assert.equal(shortly(LED), LED);
  assert.equal(shortly('D1 goes straight from +5 V to 0 V, with no resistor in series. It needs about 1.8 V, so far too much flows.'), 'D1 goes straight from +5 V to 0 V, with no resistor in series.');
  // A decimal point ends no sentence.
  const dot = 'R1 has to turn 4.5 W into heat and a usual resistor takes 0.25 W of it before it burns, so use another.';
  assert.equal(shortly(dot), dot);
});
