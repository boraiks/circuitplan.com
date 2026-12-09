// The verified catalog, the example circuit behind "Try the example", and the step from a
// checked circuit to a placement and build steps.

import type { BoardProfile, Point } from '../../core/src/board.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { checkedBy, createCatalog } from '../../core/src/catalog.ts';
import { placeCircuit } from '../../core/src/place.ts';
import type { Placement, WireStyle } from '../../core/src/place.ts';
import { buildSteps } from '../../core/src/steps.ts';
import { verifyPlacement } from '../../core/src/verify.ts';
import { EXAMPLES } from './examples.ts';
import type { PartKind } from '../../core/src/circuit.ts';
import basicsFile from '../../catalog/basics.json';
import plannedFile from '../../catalog/planned.json';
import arduinoBlink from '../../fixtures/circuits/arduino-blink.json';
import blinker from '../../fixtures/circuits/ne555-blinker.json';
import firstLight from '../../fixtures/circuits/first-light.json';
import flasher from '../../fixtures/circuits/two-led-flasher.json';

const catalogFiles = import.meta.glob('../../catalog/parts/*.json', { eager: true, import: 'default' });

export const catalog = createCatalog(Object.values(catalogFiles), { minReviews: 2 });

// Every part there is a page for, and those only AI has compared with the datasheet so far
// (the review page is where a person does).
export const everyChip = createCatalog(Object.values(catalogFiles), { minReviews: 0 }).entries();
export const awaitingPerson = everyChip.filter((e) => checkedBy(e) === 'ai');

// JSON imports widen tuples to arrays; the fixture itself is checked by the core tests.
export const sampleCircuit = blinker as unknown as Circuit;

// Ready circuits on the start page, easiest first, and last one on a board beside the breadboard:
// an Arduino Uno, the board most labs start with, with the LED of its Blink sketch.
export interface Example {
  name: string;
  circuit: Circuit;
}
const exampleCircuits: Record<string, unknown> = { 'first-light': firstLight, 'ne555-blinker': blinker, 'two-led-flasher': flasher, 'arduino-blink': arduinoBlink };
export const examples: Example[] = EXAMPLES.map((e) => ({ name: e.name, circuit: exampleCircuits[e.file] as Circuit }));

// Parts without a catalog file of their own: any maker's resistor, LED and so on.
export interface Basic {
  id: string;
  kind: PartKind;
  name: string;
  about: string;
  value: string;
  span: number;
  legs: { pin: string; name: string; tell: string }[];
  source?: { maker: string; part: string; document: string; revision: string; url: string; page: number; reference: string };
}
export const basics = basicsFile as Basic[];
export const planned: { id: string; name: string; why: string; needs: string }[] = plannedFile;

export type Prepared = ReturnType<typeof prepare>;

// Whether flat wires fit a circuit, and its board laid out for them if they do. Working it out can
// take a second on a crowded board, so the build screen does it in a worker (flatFit.worker.ts).
export type FlatFit = { kind: 'checking' } | { kind: 'fits'; prepared: Prepared } | { kind: 'no'; reason: string };
export function flatFit(circuit: Circuit): FlatFit {
  try {
    const prepared = prepare(circuit, undefined, 'flat');
    return prepared.placement.noFlat ? { kind: 'no', reason: prepared.placement.noFlat } : { kind: 'fits', prepared };
  } catch (e) {
    return { kind: 'no', reason: e instanceof Error ? e.message : String(e) };
  }
}

export function prepare(circuit: Circuit, shown?: { board: BoardProfile; centred: boolean }, wires: WireStyle = 'jumper') {
  const laid = placeCircuit(circuit, catalog, shown?.board, { wires });
  const placement = shown?.centred ? centred(laid) : laid;
  // The separate check: a board it finds anything wrong with is never shown.
  const wrong = verifyPlacement(circuit, catalog, placement);
  if (wrong.length) throw new Error(`The layout did not pass its second check: ${wrong[0].message}`);
  const steps = buildSteps(circuit, catalog, placement);
  return { circuit, placement, steps };
}

// The same layout moved to the middle of its board, for a picture of it. It moves in steps
// of six columns, because the rails have a gap after every fifth hole.
function centred(p: Placement): Placement {
  // A board beside the breadboard keeps the circuit at the breadboard's left end, next to it.
  if (p.beside.length) return p;
  const cols = [...p.ics.flatMap((i) => i.pins.map((x) => x.hole.col)), ...p.parts.flatMap((x) => x.legs.map((l) => l.hole.col))];
  const free = p.board.columns + 1 - Math.max(...cols) - Math.min(...cols);
  const by = Math.max(0, Math.round(free / 2 / 6) * 6);
  const move = <T extends Point>(at: T): T => ({ ...at, col: at.col + by });
  return {
    ...p,
    ics: p.ics.map((i) => ({ ...i, startCol: i.startCol + by, pins: i.pins.map((x) => ({ ...x, hole: move(x.hole) })) })),
    parts: p.parts.map((x) => ({ ...x, legs: x.legs.map((l) => ({ ...l, hole: move(l.hole) })) })),
    jumpers: p.jumpers.map((j) => ({ ...j, from: move(j.from), to: move(j.to), ...(j.path ? { path: j.path.map((c) => ({ ...c, col: c.col + by })) } : {}) })),
  };
}
