// The examples on the static page of Connect (static-pages.ts, web/build-pages.ts). Only the parts are written here:
// every wire comes from connect(), as on the Connect screen, when the site is built. The app itself does not use this.

import type { Catalog } from '../../core/src/catalog.ts';
import { connect } from '../../core/src/connect.ts';
import type { ConnectAnswer, ConnectResult } from '../../core/src/connect.ts';
import { formatOhms, parseValue } from '../../core/src/values.ts';
import { benchOf } from './connect/bench.ts';
import { jumpersSaid } from './connect/texts.ts';

export const CONNECT_EXAMPLES: { name: string; board: string; modules: string[] }[] = [
  { name: 'Arduino Uno and HC-SR04 distance sensor', board: 'ARDUINO-UNO', modules: ['HC-SR04'] },
  { name: 'ESP32-DevKitC and HC-SR04 distance sensor', board: 'ESP32-DEVKITC', modules: ['HC-SR04'] },
  { name: 'Arduino Uno and servo', board: 'ARDUINO-UNO', modules: ['SG90'] },
  { name: 'Arduino Uno, L298N and DC motor', board: 'ARDUINO-UNO', modules: ['L298N', 'TT-MOTOR'] },
];

export interface ConnectRow {
  label: string;
  at: string;
  // The resistors on the way, in words.
  through?: string;
  why: string[];
}
export interface ConnectExample {
  name: string;
  // The ids of its parts, the board first, as a link gives them.
  have: string[];
  // A module or a battery, and its wires.
  groups: { name: string; rows: ConnectRow[] }[];
  // What Connect asks about first, and the answer these wires are for: the labels or the colours printed here.
  asked: { name: string; labels: string; colours: boolean }[];
  jumpers?: string;
}

// Connect asks which labels a module has where that matters. Here it is told the first ones it offers.
function answered(board: string, modules: string[], catalog: Catalog): { result: ConnectResult; asked: ConnectExample['asked'] } {
  const answers: Record<string, ConnectAnswer> = {};
  const asked: ConnectExample['asked'] = [];
  for (;;) {
    const result = connect({ board, parts: modules, answers }, catalog);
    const ask = result.questions.find((q) => 'sets' in q && !answers[q.ref]);
    if (!ask || !('sets' in ask)) return { result, asked };
    answers[ask.ref] = { labels: ask.sets[0].id };
    asked.push({ name: ask.name, labels: ask.sets[0].labels, colours: !!ask.colours });
  }
}

export function connectExample({ name, board, modules }: (typeof CONNECT_EXAMPLES)[number], catalog: Catalog): ConnectExample {
  const { result, asked } = answered(board, modules, catalog);
  if (result.problems.length || result.wires.length !== modules.length || result.wires.some((g) => !g.rows.length)) {
    throw new Error(`Connect can't wire the example "${name}": ${result.problems.map((p) => p.message).join(' ') || 'a module has no wires'}`);
  }
  const ohms = (ref: string): string => `${formatOhms(parseValue(result.added.find((p) => p.ref === ref)?.value ?? '') ?? NaN)} resistor`;
  const bench = benchOf(result, new Map());
  const groups = result.wires.map((g) => ({
    name: g.name,
    rows: g.rows.map((r): ConnectRow => {
      const key = `${g.ref}.${r.pin}`;
      // Of two resistors the second goes to ground, from the end at the board or from the one at the module.
      const split = bench.cables.find((c) => c.from === key)?.split;
      const through = r.by && [`${ohms(r.by[0])} in this wire`, ...(r.by[1] ? [`${ohms(r.by[1])} from ${split === 'chip' ? r.label : r.at} to GND`] : [])].join(', ');
      return { label: r.label, at: r.at, ...(through ? { through } : {}), why: result.reasons.filter((x) => x.pin === key).map((x) => x.text) };
    }),
  }));
  const extras = bench.extras.map((x) => ({ name: x.name, rows: x.rows.map((r): ConnectRow => ({ label: r.label, at: r.at, why: [] })) }));
  return { name, have: [board, ...modules], groups: [...groups, ...extras], asked, ...(result.femaleWires ? { jumpers: jumpersSaid(result.femaleWires) } : {}) };
}
