// The step from a checked circuit to a placement and build steps. The catalog comes from the
// caller (data.ts gives the app's), so that a test can run it in node as the worker does.

import type { BoardProfile, Point } from '../../../core/src/board.ts';
import { createCatalog } from '../../../core/src/catalog.ts';
import type { Catalog, CatalogEntry } from '../../../core/src/catalog.ts';
import type { Circuit } from '../../../core/src/circuit.ts';
import { PlacementError, placeCircuit } from '../../../core/src/place.ts';
import type { Placement, PlacementErrorCode, WireStyle } from '../../../core/src/place.ts';
import { buildSteps } from '../../../core/src/steps.ts';
import { verifyPlacement } from '../../../core/src/verify.ts';

export type Prepared = ReturnType<typeof prepareWith>;
// The second check of a layout: verifyPlacement, unless a test stands in for it.
type Check = typeof verifyPlacement;

export function prepareWith(catalog: Catalog, circuit: Circuit, shown?: { board: BoardProfile; centred: boolean }, wires: WireStyle = 'jumper', check: Check = verifyPlacement) {
  const laid = placeCircuit(circuit, catalog, shown?.board, { wires });
  const placement = shown?.centred ? centred(laid) : laid;
  // The separate check: a board it finds anything wrong with is never shown.
  const wrong = check(circuit, catalog, placement);
  if (wrong.length) throw new Error(`The layout did not pass its second check: ${wrong[0].message}`);
  const steps = buildSteps(circuit, catalog, placement);
  return { circuit, placement, steps };
}

// A circuit laid out for the wires the student has, or why it can't be. Working it out can take
// many seconds on a crowded board, so the build screen has it done in a worker (aside.ts); the
// answer is plain data, so that it crosses from the worker as it is.
// A 'no' says whose it is, so that the screen never has to read the message to tell:
// - 'circuit': the circuit does not go on the board. A PlacementError, or flat wires that don't
//   fit. reason is the layout's message to the student, code which kind it is.
// - 'ours': a fault in CircuitPlan. The board failed its second check, or something else broke.
//   reason is the technical detail, never the student's to fix.
export type Laid = { kind: 'fits'; prepared: Prepared } | { kind: 'no'; whose: 'circuit'; code: PlacementErrorCode; reason: string } | { kind: 'no'; whose: 'ours'; reason: string };
export function layOutWith(catalog: Catalog, circuit: Circuit, wires: WireStyle, check: Check = verifyPlacement): Laid {
  try {
    const prepared = prepareWith(catalog, circuit, undefined, wires, check);
    return wires === 'flat' && prepared.placement.noFlat ? { kind: 'no', whose: 'circuit', code: 'NO_FLAT', reason: prepared.placement.noFlat } : { kind: 'fits', prepared };
  } catch (e) {
    if (e instanceof PlacementError) return { kind: 'no', whose: 'circuit', code: e.code, reason: e.message };
    return { kind: 'no', whose: 'ours', reason: e instanceof Error ? e.message : String(e) };
  }
}

// A circuit to lay out, with the catalog's entry for each of its parts: all a layout asks the catalog
// for, so the worker that does it needs no catalog of its own.
export interface Ask {
  circuit: Circuit;
  wires: WireStyle;
  parts: CatalogEntry[];
}
export const askWith = (catalog: Catalog, circuit: Circuit, wires: WireStyle): Ask => ({ circuit, wires, parts: [...new Set(circuit.parts.flatMap((p) => (p.part ? (catalog.entry(p.part) ?? []) : [])))] });
// The page has a part's entry only once it was read often enough to be used, so that isn't asked again.
export const answerTo = ({ circuit, wires, parts }: Ask): Laid => layOutWith(createCatalog(parts, { minReviews: 0 }), circuit, wires);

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
