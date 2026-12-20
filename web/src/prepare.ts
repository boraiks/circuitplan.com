// The step from a checked circuit to a placement and build steps. The catalog comes from the
// caller (data.ts gives the app's), so that a test can run it in node as the worker does.

import type { BoardProfile, Point } from '../../core/src/board.ts';
import type { Catalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { placeCircuit } from '../../core/src/place.ts';
import type { Placement, WireStyle } from '../../core/src/place.ts';
import { buildSteps } from '../../core/src/steps.ts';
import { verifyPlacement } from '../../core/src/verify.ts';

export type Prepared = ReturnType<typeof prepareWith>;

export function prepareWith(catalog: Catalog, circuit: Circuit, shown?: { board: BoardProfile; centred: boolean }, wires: WireStyle = 'jumper') {
  const laid = placeCircuit(circuit, catalog, shown?.board, { wires });
  const placement = shown?.centred ? centred(laid) : laid;
  // The separate check: a board it finds anything wrong with is never shown.
  const wrong = verifyPlacement(circuit, catalog, placement);
  if (wrong.length) throw new Error(`The layout did not pass its second check: ${wrong[0].message}`);
  const steps = buildSteps(circuit, catalog, placement);
  return { circuit, placement, steps };
}

// A circuit laid out for the wires the student has, or why it can't be: the layout's own message,
// or for flat wires, why they don't fit. Working it out can take many seconds on a crowded board,
// so the build screen has it done in a worker (aside.ts).
export type Laid = { kind: 'fits'; prepared: Prepared } | { kind: 'no'; reason: string };
export function layOutWith(catalog: Catalog, circuit: Circuit, wires: WireStyle): Laid {
  try {
    const prepared = prepareWith(catalog, circuit, undefined, wires);
    return wires === 'flat' && prepared.placement.noFlat ? { kind: 'no', reason: prepared.placement.noFlat } : { kind: 'fits', prepared };
  } catch (e) {
    return { kind: 'no', reason: e instanceof Error ? e.message : String(e) };
  }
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
