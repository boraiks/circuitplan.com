// The electrical checks run in the page each time the circuit changes, so they must take a moment
// on any circuit a student or a misread photo can make: one where every wire is joined to every
// other by LEDs (a charlieplexed display), or where a wire read wrongly joins both legs of many
// LEDs, as much as a plain large one.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// Well under 100 ms on a laptop; the bound leaves room for a slow test machine.
const MOST_MS = 500;

const circuit = (supplies: Circuit['supplies'], parts: Circuit['parts'], nets: Circuit['nets']): Circuit => ({ format: 'circuitplan/circuit@0', title: 'Test', supplies, parts, nets });

// An Uno driving `n` pins through 220 Ω each, and an LED each way between every two of them.
function charlieplex(n: number): Circuit {
  const parts: Circuit['parts'] = [{ ref: 'U1', kind: 'ic', part: 'ARDUINO-UNO' }];
  const nets: Circuit['nets'] = [{ name: 'GND', pins: ['U1.GND'] }];
  const ends: string[][] = [];
  for (let i = 0; i < n; i++) {
    parts.push({ ref: `R${i + 1}`, kind: 'resistor', value: '220' });
    nets.push({ name: `P${i}`, pins: [`U1.D${i + 2}`, `R${i + 1}.1`] });
    ends.push([`R${i + 1}.2`]);
  }
  let k = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (i !== j) {
        k++;
        parts.push({ ref: `D${k}`, kind: 'led', value: 'red' });
        ends[i].push(`D${k}.A`);
        ends[j].push(`D${k}.K`);
      }
  ends.forEach((pins, i) => nets.push({ name: `X${i}`, pins }));
  return circuit([], parts, nets);
}

// `rows` by `cols` LEDs: anodes on row wires from board pins, cathodes on column wires through
// 220 Ω to other board pins.
function matrix(rows: number, cols: number): Circuit {
  const pins = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
  const parts: Circuit['parts'] = [{ ref: 'U1', kind: 'ic', part: 'ARDUINO-UNO' }];
  const nets: Circuit['nets'] = [{ name: 'GND', pins: ['U1.GND'] }];
  const rowPins = Array.from({ length: rows }, (_, i) => [`U1.${pins[i]}`]);
  const colPins: string[][] = [];
  for (let j = 0; j < cols; j++) {
    parts.push({ ref: `R${j + 1}`, kind: 'resistor', value: '220' });
    nets.push({ name: `CP${j}`, pins: [`U1.${pins[rows + j]}`, `R${j + 1}.1`] });
    colPins.push([`R${j + 1}.2`]);
  }
  let k = 0;
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      k++;
      parts.push({ ref: `D${k}`, kind: 'led', value: 'red' });
      rowPins[i].push(`D${k}.A`);
      colPins[j].push(`D${k}.K`);
    }
  rowPins.forEach((p, i) => nets.push({ name: `ROW${i}`, pins: p }));
  colPins.forEach((p, j) => nets.push({ name: `COL${j}`, pins: p }));
  return circuit([], parts, nets);
}

// `n` LEDs with both legs on one wire, fed from 5 V through 330 Ω.
function oneWire(n: number): Circuit {
  const leds: Circuit['parts'] = Array.from({ length: n }, (_, i) => ({ ref: `D${i + 1}`, kind: 'led', value: 'red' }));
  return circuit([{ net: 'V', volts: 5 }, { net: 'GND', volts: 0 }], [...leds, { ref: 'R1', kind: 'resistor', value: '330' }], [
    { name: 'V', pins: ['R1.1'] },
    { name: 'X', pins: ['R1.2', ...leds.flatMap((p) => [`${p.ref}.A`, `${p.ref}.K`])] },
  ]);
}

// `n` buttons in a row from 5 V to an LED and its resistor, an inverter's input on the first wires.
function buttons(n: number): Circuit {
  const parts: Circuit['parts'] = [{ ref: 'U1', kind: 'ic', part: 'SN74HC04N' }, { ref: 'R1', kind: 'resistor', value: '330' }, { ref: 'D1', kind: 'led', value: 'red' }];
  const nets: Circuit['nets'] = [{ name: 'GND', pins: ['U1.GND', 'D1.K'] }, { name: 'V', pins: ['U1.VCC', 'S1.1'] }, { name: 'L', pins: ['R1.2', 'D1.A'] }];
  for (let i = 1; i <= n; i++) {
    parts.push({ ref: `S${i}`, kind: 'ic', part: 'B3F-1000' });
    nets.push({ name: `N${i}`, pins: [`S${i}.3`, i < n ? `S${i + 1}.1` : 'R1.1', ...(i <= 6 ? [`U1.${i}A`] : [])] });
  }
  return circuit([{ net: 'V', volts: 5 }, { net: 'GND', volts: 0 }], parts, nets);
}

// An R-2R ladder of `n` resistors between 5 V and ground, an LED at its end.
function ladder(n: number): Circuit {
  const pins = new Map<string, string[]>();
  const add = (net: string, pin: string) => pins.set(net, [...(pins.get(net) ?? []), pin]);
  const parts: Circuit['parts'] = [];
  for (let i = 0; i < n / 2; i++) {
    parts.push({ ref: `R${2 * i + 1}`, kind: 'resistor', value: '10k' }, { ref: `R${2 * i + 2}`, kind: 'resistor', value: '20k' });
    add(i === 0 ? 'V' : `L${i}`, `R${2 * i + 1}.1`);
    add(`L${i + 1}`, `R${2 * i + 1}.2`);
    add(`L${i + 1}`, `R${2 * i + 2}.1`);
    add('GND', `R${2 * i + 2}.2`);
  }
  parts.push({ ref: 'D1', kind: 'led', value: 'red' });
  add(`L${n / 2}`, 'D1.A');
  add('GND', 'D1.K');
  return circuit([{ net: 'V', volts: 5 }, { net: 'GND', volts: 0 }], parts, [...pins].map(([name, p]) => ({ name, pins: p })));
}

// A real lab circuit as a reading that ran its wires together might give it: 14 LEDs on one wire.
const merged: Circuit = {
    format: 'circuitplan/circuit@0',
    title: 'Robo II, nets merged',
    supplies: [],
    parts: [
      { ref: 'U1', kind: 'ic', part: 'NE555P' },
      { ref: 'D3', kind: 'diode', value: '1N4148' },
      { ref: 'C1', kind: 'capacitor-polarized', value: '220u' },
      { ref: 'P1', kind: 'ic', part: '3296W', value: '10k' },
      { ref: 'R3', kind: 'resistor', value: '560k' },
      { ref: 'R4', kind: 'resistor', value: '390k' },
      { ref: 'T1', kind: 'ic', part: 'transistor' },
      { ref: 'T2', kind: 'ic', part: 'transistor' },
      { ref: 'D1', kind: 'led' },
      { ref: 'D2', kind: 'led' },
      { ref: 'U2', kind: 'ic', part: 'BAT_HLD_SMD' },
      { ref: 'S1', kind: 'ic', part: 'Micro_Schalter' },
      { ref: 'R6', kind: 'resistor', value: '10R' },
      { ref: 'R5', kind: 'resistor', value: '4k7' },
      { ref: 'P2', kind: 'ic', part: '3296W', value: '10K' },
      { ref: 'D4', kind: 'led' },
      { ref: 'D5', kind: 'led' },
      { ref: 'D6', kind: 'led' },
      { ref: 'D7', kind: 'led' },
      { ref: 'D8', kind: 'led' },
      { ref: 'D9', kind: 'led' },
      { ref: 'D10', kind: 'led' },
      { ref: 'D11', kind: 'led' },
      { ref: 'D12', kind: 'led' },
      { ref: 'D13', kind: 'led' },
      { ref: 'D14', kind: 'led' },
      { ref: 'D15', kind: 'led' },
    ],
    nets: [
      { name: 'N2', pins: ['U1.VCC', 'U1.RESET', 'P1.1', 'S1.E', 'R6.1', 'R5.1'] },
      { name: 'N3', pins: ['U1.TRIG', 'U1.THRES', 'D3.K', 'C1.-', 'R3.1', 'P2.W'] },
      { name: 'N6', pins: ['U1.DISCH', 'D3.A', 'P1.W', 'P2.1'] },
      { name: 'N8', pins: ['R3.2', 'R4.2', 'T1.B'] },
      { name: 'N9', pins: ['T1.C', 'T2.B', 'R5.2'] },
      { name: 'N10', pins: ['T2.E', 'D1.A', 'D2.A', 'D4.A', 'D5.A', 'D6.A', 'D7.A', 'D8.A', 'D9.A', 'D10.A', 'D11.A', 'D12.A', 'D13.A', 'D14.A', 'D15.A', 'U1.GND', 'C1.+', 'R4.1', 'T1.E', 'D1.K', 'D2.K', 'U2.2', 'D4.K', 'D5.K', 'D6.K', 'D7.K', 'D8.K', 'D9.K', 'D10.K', 'D11.K', 'D12.K', 'D13.K', 'D14.K', 'D15.K'] },
      { name: 'N11', pins: ['T2.C', 'R6.2'] },
      { name: 'N12', pins: ['U2.1', 'S1.A'] },
    ],
  };

const timed = (c: Circuit) => {
  const start = performance.now();
  const results = electricalChecks(c, catalog);
  return { ms: performance.now() - start, results };
};

test('the checks take a moment on any circuit, however its LEDs are joined', (t) => {
  const cases: [string, Circuit][] = [
    ['charlieplexed, 7 pins and 42 LEDs', charlieplex(7)],
    ['14 LEDs on one wire read wrongly', merged],
    ['a 6 by 10 LED matrix', matrix(6, 10)],
    ['40 LEDs with both legs on one wire', oneWire(40)],
    ['30 buttons in a row', buttons(30)],
    ['a ladder of 200 resistors', ladder(200)],
  ];
  for (const [name, c] of cases) {
    const { ms } = timed(c);
    t.diagnostic(`${name}: ${ms.toFixed(1)} ms`);
    assert.ok(ms < MOST_MS, `${name} took ${Math.round(ms)} ms`);
  }
});

test('LEDs straight across a supply are still found among many', () => {
  // The charlieplexed display with its first pin's wire on +5 V and its last on ground: the LEDs
  // from one to the other, alone or in a row of two, are across the supply.
  const c = charlieplex(7);
  const first = c.nets.find((n) => n.name === 'X0')!;
  const last = c.nets.find((n) => n.name === 'X6')!;
  last.pins.push('U1.GND');
  c.nets = c.nets.filter((n) => n.name !== 'GND');
  c.supplies = [{ net: 'X0', volts: 5 }, { net: 'X6', volts: 0 }];
  assert.ok(first.pins.length > 0);
  const { ms, results } = timed(c);
  assert.ok(ms < MOST_MS);
  const across = results.filter((r) => r.code === 'LED_ACROSS_SUPPLY');
  // D6 goes from X0 to X6 by itself; through any other wire it is two LEDs in a row.
  assert.ok(across.some((r) => r.refs.length === 1 && r.refs[0] === 'D6' && r.severity === 'danger'));
  assert.ok(across.every((r) => r.refs.length <= 2));
});
