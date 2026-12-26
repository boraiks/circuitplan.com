// What a student reads of a finding is short: what is wrong, then what to do. Every circuit here is
// one of ours with something done to it, so that most kinds of finding come up, with their longest
// names and lists.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { notChecked } from '../src/findings.ts';
import { powerReminder, powerWarning } from '../src/mains.ts';
import { few } from '../src/naming.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const MOST = 90;

const short = (message: string) => {
  assert.ok(message.length <= MOST, `${message.length}: ${message}`);
  // A pin's name in brackets may have a stop of its own: (EXT. RESET).
  assert.ok((message.replace(/\([^)]*\)/g, '').match(/[.!?](?=\s+[A-Z]|$)/g) ?? []).length <= 2, message);
  assert.doesNotMatch(message, /undefined|NaN|\d\.\d{4,}|\s\s/, message);
  // Two sentences are two, not one with a colon or a semicolon in the middle.
  assert.doesNotMatch(message.replace(/\(.*?\)/g, ''), /;|: [a-z]/, message);
};
const said = (c: Circuit): string[] => {
  const issues = [...validateCircuit(c, catalog), ...supplyIssues(c, catalog)];
  return [...issues, ...electricalChecks(c, catalog), ...notChecked(c, catalog, issues)].map((x) => x.message);
};

const root = new URL('../../fixtures/', import.meta.url);
const ours = ['circuits', 'mistakes', 'stress'].flatMap((dir) =>
  readdirSync(new URL(`${dir}/`, root)).map((file) => {
    const read = JSON.parse(readFileSync(new URL(`${dir}/${file}`, root), 'utf8'));
    return (read.circuit ?? read) as Circuit;
  }),
);

test('no finding is longer than 90 characters or two sentences, whatever is wrong with a circuit', () => {
  const kinds = new Set<string>();
  const look = (c: Circuit) => {
    for (const message of said(c)) short(message);
    for (const x of electricalChecks(c, catalog)) kinds.add(x.code);
  };
  for (const c of ours) {
    look(c);
    // Other voltages, and the other way round.
    for (const volts of [0.3, 2, 12, 30, 100, -9]) look({ ...c, supplies: c.supplies.map((s) => (s.volts ? { ...s, volts } : s)) });
    // Every pin off its wire, one at a time, and every wire joined to each supply: on the small ones,
    // which is enough of them.
    for (const net of c.parts.length > 12 ? [] : c.nets) {
      for (const pin of net.pins) look({ ...c, nets: c.nets.map((n) => (n === net ? { ...n, pins: n.pins.filter((p) => p !== pin) } : n)) });
      for (const s of c.supplies) if (s.net !== net.name) look({ ...c, nets: c.nets.filter((n) => n !== net).map((n) => (n.name === s.net ? { ...n, pins: [...n.pins, ...net.pins] } : n)) });
    }
    // Very small and very large resistors, and none.
    for (const value of ['1', '33', '1M', undefined]) look({ ...c, parts: c.parts.map((p) => (p.kind === 'resistor' ? { ...p, value } : p)) });
  }
  assert.ok(kinds.size > 15, [...kinds].join(' '));
});

test('every chip we have, with no wire but one, is said in short', () => {
  for (const entry of catalog.entries()) {
    const pin = entry.pins.find((p) => p.type !== 'nc')!;
    for (const m of said({ format: 'circuitplan/circuit@0', title: 'x', supplies: [{ net: 'GND', volts: 0 }], parts: [{ ref: 'U10', kind: 'ic', part: entry.id }], nets: [{ name: 'GND', pins: [`U10.${pin.name}`] }] })) short(m);
    for (const m of said({ format: 'circuitplan/circuit@0', title: 'x', supplies: [{ net: 'V', volts: 48 }, { net: 'GND', volts: 0 }], parts: [{ ref: 'U10', kind: 'ic', part: entry.id }], nets: [{ name: 'V', pins: entry.pins.filter((p) => p.type !== 'nc').map((p) => `U10.${p.name}`) }] })) short(m);
    // A pin it does not have names those it has, as far as they fit.
    for (const m of said({ format: 'circuitplan/circuit@0', title: 'x', supplies: [], parts: [{ ref: 'U10', kind: 'ic', part: entry.id }], nets: [{ name: 'A', pins: ['U10.NOT A PIN', `U10.${pin.name}`] }] })) assert.ok(m.length <= MOST, m);
  }
});

test('the warnings about mains and high voltages are short too, with the longest words they quote', () => {
  const words = 'x'.repeat(40);
  for (const is of ['mains', 'high'] as const) for (const w of [words, '', '300 V', '48V AC', '70 V (-35 V to +35 V)']) {
    if (is === 'high' && !w) continue;
    short(powerWarning({ is, words: w }));
    short(powerReminder({ is, words: w }));
  }
  assert.equal(powerWarning({ is: 'high', words: '48V AC' }), '48V AC can hurt you. Stay under 30 V AC on a breadboard.');
});

test('a long list of parts is said as its first and how many more', () => {
  const refs = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8'];
  assert.equal(few(refs), 'D1, D2 and 6 more');
  assert.equal(few(refs.slice(0, 3)), 'D1, D2 and D3');
  assert.equal(few(refs, 1), 'D1 and 7 more');
  assert.equal(few(['D1']), 'D1');
});
