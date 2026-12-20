import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandsValue } from '../src/bands.ts';
import { capacitance, capacitorValue, onSeries, parseValue, plausibleValue, resistorValue, sameValueFor, sensibleValue, spiceValue, usualCapacitance, voltsOf, withoutUnit } from '../src/values.ts';

const close = (actual: number | undefined, expected: number) => {
  assert.ok(actual !== undefined, `expected ${expected}, got undefined`);
  assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * 1e-9, `expected ${expected}, got ${actual}`);
};

test('reads resistor values', () => {
  close(parseValue('470'), 470);
  close(parseValue('1k'), 1000);
  close(parseValue('47k'), 47000);
  close(parseValue('4k7'), 4700);
  close(parseValue('4.7k'), 4700);
  close(parseValue('2R2'), 2.2);
  close(parseValue('1M'), 1e6);
  close(parseValue('470Ω'), 470);
  close(parseValue('10 kohm'), 10000);
});

test('reads a comma for the decimal point, but not a thousands comma', () => {
  close(parseValue('4,7k'), 4700);
  close(parseValue('4,7 kΩ'), 4700);
  close(parseValue('0,47µF'), 0.47e-6);
  close(parseValue('2,2'), 2.2);
  assert.equal(parseValue('1,000'), undefined);
});

test('reads capacitor values', () => {
  close(parseValue('10u'), 10e-6);
  close(parseValue('10uF'), 10e-6);
  close(parseValue('10µF'), 10e-6);
  close(parseValue('100n'), 100e-9);
  close(parseValue('22pF'), 22e-12);
  close(parseValue('4n7'), 4.7e-9);
  close(parseValue('.01uF'), 10e-9);
  close(parseValue('.1µF'), 100e-9);
});

test('keeps mega and milli apart', () => {
  close(parseValue('1M'), 1e6);
  close(parseValue('1m'), 1e-3);
});

test('reads U and P in capitals as their small forms; a capital N, M and part numbers stay as they are', () => {
  // cw1-13 prints "22U".
  close(parseValue('22U'), 22e-6);
  close(parseValue('22UF'), 22e-6);
  close(parseValue('20P'), 20e-12);
  close(parseValue('.1U'), 0.1e-6);
  close(parseValue('2U2'), 2.2e-6);
  close(parseValue('4P7'), 4.7e-12);
  close(parseValue('22M'), 22e6);
  close(parseValue('4K7'), 4700);
  // A capital N was a µ read wrong where it was seen ("100NF" for 100µF), and 1N4148 is a diode.
  for (const text of ['100NF', '100N', '4N7', '1N4148', '2N2222', '4N25', '22UU', '2U22']) assert.equal(parseValue(text), undefined, text);
});

test('rejects what it cannot read', () => {
  assert.equal(parseValue(''), undefined);
  assert.equal(parseValue('red'), undefined);
  assert.equal(parseValue('1kk'), undefined);
  assert.equal(parseValue('k1'), undefined);
  assert.equal(parseValue('.'), undefined);
  assert.equal(parseValue('1.'), undefined);
  for (const junk of ['2.2k2', 'E', 'RE', '1e-6', 'meg', '1megk', '100K-', '-Ω', '10k log']) assert.equal(parseValue(junk), undefined, junk);
});

test('reads values written with a space, a unit or another mark for ohms', () => {
  close(parseValue('4.7K Ω'), 4700);
  close(parseValue('10 kΩ'), 10000);
  close(parseValue('1k5Ω'), 1500);
  close(parseValue('10Ω'), 10);
  close(parseValue('2.2 µF'), 2.2e-6);
  close(parseValue('0,1µF'), 0.1e-6);
  // E for ohms, as R: 10E, 4E7. Mega as SPICE writes it: 1meg.
  close(parseValue('10E'), 10);
  close(parseValue('4E7'), 4.7);
  close(parseValue('1meg'), 1e6);
  close(parseValue('2.2MEG'), 2.2e6);
});

test("a resistor's power rating is no part of its value", () => {
  assert.deepEqual(['100R 1W', '100Ω 1W', '470 1/4W', '1k/0.5W', '4k7 0,25W', '10k', '2W'].map(resistorValue), ['100R', '100Ω', '470', '1k', '4k7', '10k', '2W']);
});

test('resistors come in the values of the E24 and E96 series', () => {
  assert.deepEqual(['470', '4k7', '3.3K', '2R2', '4.75k', '1M', '100', '10'].map((v) => onSeries('resistor', v)), [true, true, true, true, true, true, true, true]);
  assert.deepEqual(['420', '4k2', '345', '1.23k'].map((v) => onSeries('resistor', v)), [false, false, false, false]);
  // Anything else, or what can't be read, is not held against it.
  assert.deepEqual([onSeries('capacitor', '420n'), onSeries('resistor', 'Rf'), onSeries('resistor', '')], [true, true, true]);
});

test('an electrolytic read in nanofarads or picofarads, or any capacitor in millifarads, more likely is microfarads', () => {
  assert.deepEqual(['470n', '4n7', '100p', '470m', '0.47n'].map((v) => usualCapacitance('capacitor-polarized', v)), ['470u', '4u7', '100u', '470u', '0.47u']);
  assert.deepEqual(['470m', '4m7'].map((v) => usualCapacitance('capacitor', v)), ['470u', '4u7']);
  // Usual values, a value without its unit, and what isn't a value ask nothing.
  for (const [kind, value] of [['capacitor', '470n'], ['capacitor', '22p'], ['capacitor-polarized', '470u'], ['capacitor-polarized', '470'], ['capacitor-polarized', '1.037'], ['capacitor-polarized', 'big'], ['resistor', '470m'], ['inductor', '1m']]) {
    assert.equal(usualCapacitance(kind, value), undefined, `${kind} ${value}`);
  }
});

test('a capacitor written the old way: MF and MFD are microfarads, MMF picofarads, and M alone is MF', () => {
  assert.deepEqual(['22M', '10MFD', '.01 mfd', '4,7MF', '100MMF', '22m', '22uF', '470'].map(capacitorValue), ['22u', '10u', '.01u', '4,7u', '100p', '22m', '22uF', '470']);
  // PF in capitals is picofarads, and KPF a thousand of them.
  assert.deepEqual(['20PF', '470 PF', '1KPF', '22pF'].map(capacitorValue), ['20p', '470p', '1n', '22p']);
  // A voltage rating after the value is no part of it.
  assert.deepEqual(['10uF 16V', '100u/25V', '470µF,35V', '10uF16V', '22MFD 50 VDC', '16V', '4V7'].map(capacitorValue), ['10uF', '100u', '470µF', '10uF', '22u', '16V', '4V7']);
  assert.equal(plausibleValue('capacitor-polarized', '22M'), false);
  assert.equal(plausibleValue('capacitor-polarized', '22u'), true);
  assert.equal(plausibleValue('resistor', '22M'), true);
  assert.equal(plausibleValue('led', 'red'), true);
});

test('a capacitor value without its unit is not taken for farads', () => {
  assert.deepEqual(['0.1', '.01', '100', '4,7'].map(withoutUnit), [true, true, true, true]);
  assert.deepEqual(['100n', '0.1u', '10uF', '1F', '4k7', ''].map(withoutUnit), [false, false, false, false, false, false]);
  assert.deepEqual(['0.1', '.01', '100', '', undefined].map(capacitance), [undefined, undefined, undefined, undefined, undefined]);
  close(capacitance('100n'), 100e-9);
  close(capacitance('0.1uF'), 0.1e-6);
  close(capacitance('1F'), 1);
  // Nor is it too big for a capacitor, as 470 F is.
  assert.equal(plausibleValue('capacitor-polarized', '470'), true);
  assert.equal(plausibleValue('capacitor-polarized', '470F'), false);
});

test('a value from a simulator file: M is milli, MEG is mega, and a part number is no value', () => {
  const read = ['10M', '10m', '1Meg', '1U', '2.2K', '4k7', '100nF', '10µ', '1e-6', '10mH', '1kohm', '0.1', '100', '1N4148', 'BC547', '{R}'].map(spiceValue);
  // Written as CircuitPlan reads it where that differs, and as in the file where it doesn't.
  assert.deepEqual(read, ['10m', '10m', '1M', '1u', '2.2K', '4k7', '100nF', '10µ', '1u', '10mH', '1kohm', '0.1', '100', undefined, undefined, undefined]);
});

test("a resistor's colour bands spell its value: two digits and a multiplier, a tolerance band, or three digits", () => {
  assert.equal(bandsValue('Brown, Black, Orange'), '10k');
  assert.equal(bandsValue('yellow violet red gold'), '4.7k');
  assert.equal(bandsValue('brown-black-black-red-brown'), '10k');
  assert.equal(bandsValue('red red gold'), '2.2');
  assert.equal(bandsValue('Grey, Red, Green'), '8.2M');
  assert.deepEqual(['10k', 'red', 'red LED', 'gold black red', 'brown black'].map(bandsValue), [undefined, undefined, undefined, undefined, undefined]);
});

test('two ways of writing one value are the same value for the kind of part', () => {
  const same: [string, string, string][] = [
    ['battery', '5', '5V'],
    ['battery', '24', '24V'],
    ['battery', '12VDC', '12 V'],
    ['battery', '1V4', '1.4V'],
    ['battery', '9V..12V', '9V ... 12V'],
    ['resistor', '10k', '10K'],
    ['resistor', '10k', '10kΩ'],
    ['resistor', '4k7', '4.7k'],
    ['resistor', '330R', '330Ω'],
    ['resistor', '100k', '100k 1/4W'],
    ['capacitor', '100n', '0.1u'],
    ['capacitor', '100n', '100nF'],
    ['capacitor', '0.1µ', '0.1u'],
    ['capacitor', '1000p', '1n'],
    ['capacitor', '22MFD', '22u'],
    ['inductor', '1.2u', '1,2u'],
    ['inductor', '10µ', '10uH'],
    ['zener', '5.1V', '5V1'],
    ['led', 'red', 'RED'],
    ['led', 'IR', 'ir 20mA'],
    ['diode', '1N4148', '1n 4148'],
  ];
  for (const [kind, x, y] of same) assert.equal(sameValueFor(kind, x, y), true, `${kind} ${x} ${y}`);
  const different: [string, string, string][] = [
    ['capacitor', '1037', '1.037'],
    ['resistor', '10k', '10M'],
    ['resistor', '1m', '1M'],
    ['resistor', '47', '4.7'],
    ['resistor', '3.3K', '33K'],
    ['capacitor', '0.1', '0.1u'],
    ['capacitor', '3n', '3u'],
    ['battery', '9V', '12V'],
    ['battery', '-9', '9V'],
    ['led', 'red', 'green'],
    ['diode', '1N4148', '1N4007'],
  ];
  for (const [kind, x, y] of different) assert.equal(sameValueFor(kind, x, y), false, `${kind} ${x} ${y}`);
  assert.deepEqual(['5', '5V', '5 V', '12VDC', '2,5 V', '1V4', 'Vcc', '9V..12V'].map(voltsOf), [5, 5, 5, 12, 2.5, 1.4, undefined, undefined]);
});

test('a value a part of its kind can have, as it is written', () => {
  // A capacitor's number without its unit: below 1 in µF, otherwise pF or µF, where capacitors are made in it.
  for (const v of ['0.1', '.047', '100', '4700', '4.7', '22', '4,7']) assert.equal(sensibleValue('capacitor', v), true, v);
  for (const v of ['1037', '1.037', '1.03', '4.00']) assert.equal(sensibleValue('capacitor', v), false, v);
  // With its unit, the range of the kind, and not in a unit the kind isn't marked in.
  assert.equal(sensibleValue('capacitor', '100n'), true);
  assert.equal(sensibleValue('capacitor', '470m'), false);
  assert.equal(sensibleValue('capacitor-polarized', '470n'), false);
  assert.equal(sensibleValue('capacitor-polarized', '470u'), true);
  assert.equal(sensibleValue('capacitor-polarized', '470F'), false);
  // An amount that can't be read.
  assert.equal(sensibleValue('capacitor-polarized', '100NF'), false);
  assert.equal(sensibleValue('resistor', '?'), false);
  // A resistor of 1 mΩ is none a lab has; 47, 4.7, 10k and 10M all are.
  assert.equal(sensibleValue('resistor', '1m'), false);
  for (const v of ['47', '4.7', '10k', '10M', '1M', '420']) assert.equal(sensibleValue('resistor', v), true, v);
  // A battery's value is a voltage; an LED's names a colour.
  for (const [v, ok] of [['5', true], ['24V', true], ['Vcc', false], ['DC supply', false], ['0V', false]] as const) assert.equal(sensibleValue('battery', v), ok, v);
  for (const [v, ok] of [['red', true], ['IR 20mA', true], ['20mA', false], ['LED', false]] as const) assert.equal(sensibleValue('led', v), ok, v);
  // Nothing is said about a diode's type.
  assert.equal(sensibleValue('diode', '1N4148'), true);
});

test('a value in the unit of another kind of part is no value for this one', () => {
  for (const v of ['10ohm', '10 Ω', '10uF', '100nF']) assert.equal(sensibleValue('inductor', v), false, v);
  for (const v of ['10u', '10uH', '1.2 mH', '100n']) assert.equal(sensibleValue('inductor', v), true, v);
  for (const v of ['200ohm', '200Ω', '10uH']) assert.equal(sensibleValue('capacitor', v), false, v);
  for (const v of ['200n', '100nF', '10 uF']) assert.equal(sensibleValue('capacitor', v), true, v);
  for (const v of ['100nF', '10uH']) assert.equal(sensibleValue('resistor', v), false, v);
  for (const v of ['200', '200R', '4k7', '10kΩ', '1M', '330 ohm']) assert.equal(sensibleValue('resistor', v), true, v);
});
