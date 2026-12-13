import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capacitance, capacitorValue, parseValue, plausibleValue, spiceValue, withoutUnit } from '../src/values.ts';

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

test('rejects what it cannot read', () => {
  assert.equal(parseValue(''), undefined);
  assert.equal(parseValue('red'), undefined);
  assert.equal(parseValue('1kk'), undefined);
  assert.equal(parseValue('k1'), undefined);
  assert.equal(parseValue('.'), undefined);
  assert.equal(parseValue('1.'), undefined);
});

test('a capacitor written the old way: MF and MFD are microfarads, MMF picofarads, and M alone is MF', () => {
  assert.deepEqual(['22M', '10MFD', '.01 mfd', '4,7MF', '100MMF', '22m', '22uF', '470'].map(capacitorValue), ['22u', '10u', '.01u', '4,7u', '100p', '22m', '22uF', '470']);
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
