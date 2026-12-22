import assert from 'node:assert/strict';
import { test } from 'node:test';
import { meantValue, parsePower, parseVolts, valueProblem } from '../src/check/value.ts';

test('a value that reads as something else is asked about, with the one most likely meant', () => {
  assert.equal(valueProblem('resistor', '1m'), '1m means milliohms, far too small for a resistor. Did you mean 1M?');
  assert.equal(meantValue('resistor', '1m'), '1M');
  assert.equal(meantValue('resistor', '4m7'), '4M7');
  assert.equal(valueProblem('capacitor', '10M'), '10M means megafarads, far too big for a capacitor. Did you mean 10u?');
  assert.equal(meantValue('capacitor-polarized', '470MF'), '470u');
  assert.equal(meantValue('inductor', '10M'), '10m');
  assert.equal(valueProblem('thermistor', '5m'), '5m means milliohms, far too small for a resistor. Did you mean 5M?');
  // Nothing likely to mean instead: an example.
  assert.equal(valueProblem('resistor', '0.001'), '0.001 ohms is far too small for a resistor. Try a value like 470, 4k7 or 1M.');
  assert.equal(meantValue('resistor', '0.001'), undefined);
});

test('values that can be right are taken as typed', () => {
  for (const [kind, value] of [['resistor', '1M'], ['resistor', '4k7'], ['resistor', '0R1'], ['capacitor', '100n'], ['capacitor-polarized', '10u'], ['inductor', '10m']] as const) {
    assert.equal(valueProblem(kind, value), undefined, `${kind} ${value}`);
  }
  // A capacitor's number without a unit is pF on one schematic and uF on another: it stays as written.
  assert.equal(valueProblem('capacitor', '0.1'), undefined);
  assert.equal(valueProblem('capacitor', '100'), undefined);
  assert.equal(valueProblem('resistor', 'abc'), 'Try a value like 470, 4k7 or 1M.');
  assert.equal(valueProblem('led', 'blue'), undefined);
});

test('a voltage is read the way it is written', () => {
  assert.equal(parseVolts('+5 V'), 5);
  assert.equal(parseVolts('3,3'), 3.3);
  assert.equal(parseVolts('\u221212v'), -12);
  assert.equal(parseVolts('100'), undefined);
});

test('what a chip runs from can be typed as one voltage, or as plus and minus', () => {
  assert.deepEqual(parsePower('15'), { volts: 15, both: false });
  for (const both of ['\u00b115', '+-15 V', '+/-15', '+ \u221215v']) assert.deepEqual(parsePower(both), { volts: 15, both: true }, both);
  assert.deepEqual(parsePower('-12'), { volts: 12, both: false });
  for (const no of ['', '0', 'nine', '\u00b1', '400']) assert.equal(parsePower(no), undefined, no);
});
