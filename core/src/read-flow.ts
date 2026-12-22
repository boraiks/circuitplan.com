// One photo, read until it is clear. Each read is checked against the catalog.
//
// With a twin, two cheap reads are made at once. A wire that is read wrong is rarely read wrong
// the same way twice, so if the two agree and leave nothing unclear, that's the result. With no
// twin, one read that leaves nothing unclear is the result.
//
// Otherwise a second look is taken by a stronger model, and compared with the cheap read it
// agrees with most. It is the main read: its wires stand, and the student decides only where both
// cheap reads agree with each other against it. A part only the cheap read saw is left out, with
// a note. Where the two disagree on a part's value, or on whether it is a diode, an LED or a
// zener, the other cheap read settles which is shown.
//
// A page that lies sideways or upside down in the photo is turned upright before it is read: a
// quick look says which way it lies. Should the cheap looks still all find it turned the same
// way, it is turned and read again. Read upside down, a transistor's legs come out shifted, and
// every look shifts them alike, so no comparison can catch it. The quick look is wrong now and
// then: where the cheap looks at the page it turned all find it still turned, the looks disagree
// on which way it lies, and it is read as it lay, as most photos are taken.
//
// A battery whose minus was read apart from the ground symbol is joined to it at the end, with
// a question (battery.ts). A capacitor written in a unit unusual for it takes the value it more
// likely has at the end too; an electrolytic that looks the wrong way round between two
// transistors, the middle leg of a switch the read didn't mark, and the voltage of a supply the
// drawing gives none are asked about (compare.ts).
//
// The readers are plain functions here, so any provider (or the demo) fits.

import { groundToMinus } from './battery.ts';
import { askCommon, askReversed, askVolts, compareReadings, needsSecondRead, takeUsual } from './compare.ts';
import type { Catalog } from './catalog.ts';
import { powerOf } from './mains.ts';
import { checkReading, NotSchematicError, ReadingError } from './reading.ts';
import type { ReadingResult, Turn } from './reading.ts';

export type ReadStep = 'reading' | 'checking' | 'turning' | 'rereading' | 'comparing';
export type { Turn };

export interface Readers {
  first: () => Promise<unknown>;
  // Another read like the first, made at the same time.
  twin?: () => Promise<unknown>;
  second?: () => Promise<unknown>;
  // The size of the picture that is read.
  photo?: { width: number; height: number };
  // The same readers for the picture turned clockwise this far, where it can be turned.
  turned?: (turn: Turn) => Readers | Promise<Readers>;
  // A quick look at which way the page lies, before the reading. Used only where it can be turned.
  orient?: () => Promise<unknown>;
}

export interface ReadOutcome extends ReadingResult {
  // How many reads the result rests on.
  reads: 1 | 2 | 3;
  // How far the picture was turned to be read upright. Positions in the circuit are in the
  // turned picture.
  turn?: Turn;
}

export const SECOND_READ_NOTE = 'The first read was unclear in places, so the schematic was read a second time and the two reads were compared.';
export const THIRD_READ_NOTE = 'The first two reads differed or were unclear in places, so the schematic was read once more, by a stronger AI.';
export const TURNED_NOTE = 'The page lay turned in the photo, so it was turned upright and read again.';

const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';

const TURNS: unknown[] = [90, 180, 270];

// The turn every look that answered agrees on. One that sees the page upright, or turned
// another way, leaves the picture as it is.
function pageTurn(looks: PromiseSettledResult<unknown>[]): Turn | undefined {
  const said = looks.flatMap((l) => (l.status === 'fulfilled' ? [(l.value as { turn?: unknown } | null | undefined)?.turn] : []));
  return said.length && TURNS.includes(said[0]) && said.every((t) => t === said[0]) ? (said[0] as Turn) : undefined;
}

// The first looks, made at once. One is enough to go on with.
async function lookAt(readers: Readers): Promise<PromiseSettledResult<unknown>[]> {
  const looks = await Promise.allSettled([readers.first(), ...(readers.twin ? [readers.twin()] : [])]);
  const failed = looks.flatMap((l) => (l.status === 'rejected' ? [l.reason as unknown] : []));
  const aborted = failed.find(isAbort);
  if (aborted) throw aborted;
  if (failed.length === looks.length) throw failed[0];
  return looks;
}

type Spot = { kind: string; x: number; y: number };

// The parts of a look that have a position.
function spotsOf(raw: unknown): Spot[] {
  const parts = (raw as { parts?: unknown } | null | undefined)?.parts;
  if (!Array.isArray(parts)) return [];
  return parts.flatMap((p) => (typeof p?.x === 'number' && typeof p?.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y) ? [{ kind: String(p.kind).replace(/-polarized$/, ''), x: p.x, y: p.y }] : []));
}

// How far a look's parts are, on average, from the nearest part of the same kind in the other looks.
function offBy(spots: Spot[], others: Spot[]): number {
  const gaps = spots.flatMap((s) => {
    const d = Math.min(...others.filter((o) => o.kind === s.kind).map((o) => Math.hypot(s.x - o.x, s.y - o.y)));
    return Number.isFinite(d) ? [Math.min(d, 300)] : [];
  });
  return gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : Infinity;
}

// Positions are asked for from 0 to 1000 across and down, but now and then a look gives them, one
// way or both, in pixels of the picture it was sent. Its parts then can't be matched with another
// look's by where they are, so that way is put on the asked scale: where a position runs past
// 1000, or where its parts so sit at most half as far from the other looks' parts as they do now.
export function onScale(raw: unknown, others: unknown[], photo: Readers['photo']): unknown {
  const spots = spotsOf(raw);
  if (!photo || !spots.length) return raw;
  const scale = (list: Spot[], x: boolean, y: boolean) => list.map((s) => ({ ...s, x: x ? (s.x / photo.width) * 1000 : s.x, y: y ? (s.y / photo.height) * 1000 : s.y }));
  // Which ways run past 1000, and which could be pixels.
  const past = (list: Spot[]) => ({ x: list.some((s) => s.x > 1000) && list.every((s) => s.x <= photo.width), y: list.some((s) => s.y > 1000) && list.every((s) => s.y <= photo.height) });
  const must = past(spots);
  const can = { x: spots.every((s) => s.x <= photo.width), y: spots.every((s) => s.y <= photo.height) };
  if ((!must.x && spots.some((s) => s.x > 1000)) || (!must.y && spots.some((s) => s.y > 1000))) return raw;
  const theirs = others.flatMap((o) => {
    const list = spotsOf(o);
    const p = past(list);
    return scale(list, p.x, p.y);
  });
  let way = must;
  const off = offBy(scale(spots, must.x, must.y), theirs);
  let best = off;
  for (const x of can.x && !must.x ? [false, true] : [must.x]) {
    for (const y of can.y && !must.y ? [false, true] : [must.y]) {
      const d = offBy(scale(spots, x, y), theirs);
      if (d * 2 < off && d < best) [way, best] = [{ x, y }, d];
    }
  }
  if (!way.x && !way.y) return raw;
  const look = raw as { parts: unknown[] };
  return {
    ...look,
    parts: look.parts.map((p) => {
      const part = p as { x?: unknown; y?: unknown };
      if (typeof part?.x !== 'number' || typeof part?.y !== 'number') return p;
      return { ...part, x: way.x ? Math.round((part.x / photo.width) * 1000) : part.x, y: way.y ? Math.round((part.y / photo.height) * 1000) : part.y };
    }),
  };
}

function attempt(raw: unknown, catalog: Catalog, photo: Readers['photo']): ReadingResult | ReadingError {
  try {
    return checkReading(raw, catalog, photo);
  } catch (e) {
    if (e instanceof ReadingError) return e;
    throw e;
  }
}

const usable = (r: ReadingResult | ReadingError): r is ReadingResult => !(r instanceof ReadingError);
const open = (r: ReadingResult) => r.unclear + (r.circuit.doubts?.length ?? 0);

// What two cheap reads say together, if that is clear.
function agreed(a: ReadingResult, b: ReadingResult, catalog: Catalog): ReadingResult | undefined {
  const both = compareReadings(a, b, catalog);
  if (needsSecondRead(both, catalog) || (a.unclear > 0 && b.unclear > 0)) return undefined;
  // One read alone, if it is clear and has every supply the two saw between them, and no other.
  const alone = [a, b].find((r) => !needsSecondRead(r, catalog) && r.circuit.supplies.length === both.circuit.supplies.length);
  if (!alone) return both;
  const power = powerOf(alone.circuit) ? undefined : both.circuit.runsOn;
  return power ? { ...alone, circuit: { ...alone.circuit, runsOn: power } } : alone;
}

// Which way the quick look says the page lies. One that fails or says upright leaves it as it is.
async function lies(orient: () => Promise<unknown>): Promise<Turn | undefined> {
  try {
    const said = (await orient()) as { turn?: unknown } | null | undefined;
    return TURNS.includes(said?.turn) ? (said!.turn as Turn) : undefined;
  } catch (e) {
    if (isAbort(e)) throw e;
    return undefined;
  }
}

// The picture turned this far and read. Undefined where it couldn't be turned or every look failed,
// and where the quick look turned a page that lay upright.
async function readTurned(readers: Readers, turn: Turn, catalog: Catalog, onStep: (step: ReadStep) => void, quick = false): Promise<ReadOutcome | undefined> {
  onStep('turning');
  let upright: { readers: Readers; looks: PromiseSettledResult<unknown>[] } | undefined;
  try {
    const turned = await readers.turned!(turn);
    upright = { readers: turned, looks: await lookAt(turned) };
  } catch (e) {
    if (isAbort(e)) throw e;
    return undefined;
  }
  // The cheap looks all find the page the quick look turned still turned.
  if (quick && pageTurn(upright.looks)) return undefined;
  const outcome = await settle(upright.readers, upright.looks, catalog, onStep);
  return { ...outcome, notes: [TURNED_NOTE, ...outcome.notes], turn };
}

export async function readSchematic(readers: Readers, catalog: Catalog, onStep: (step: ReadStep) => void = () => {}): Promise<ReadOutcome> {
  const outcome = await readPage(readers, catalog, onStep);
  return askVolts(askCommon(askReversed(takeUsual({ ...outcome, circuit: groundToMinus(outcome.circuit) }), catalog), catalog), catalog);
}

async function readPage(readers: Readers, catalog: Catalog, onStep: (step: ReadStep) => void): Promise<ReadOutcome> {
  onStep('reading');
  const first = readers.orient && readers.turned ? await lies(readers.orient) : undefined;
  if (first) {
    const outcome = await readTurned(readers, first, catalog, onStep, true);
    if (outcome) return outcome;
  }
  const looks = await lookAt(readers);
  const turn = first ? undefined : pageTurn(looks);
  if (turn && readers.turned) {
    // Turned looks that fail leave the looks there are.
    const outcome = await readTurned(readers, turn, catalog, onStep);
    if (outcome) return outcome;
  }
  return settle(readers, looks, catalog, onStep);
}

async function settle(readers: Readers, looks: PromiseSettledResult<unknown>[], catalog: Catalog, onStep: (step: ReadStep) => void): Promise<ReadOutcome> {
  onStep('checking');
  const raws = looks.flatMap((l) => (l.status === 'fulfilled' ? [l.value] : []));
  const onePlace = raws.map((r, i) => onScale(r, raws.filter((_, j) => j !== i), readers.photo));
  const tried = onePlace.map((r) => attempt(r, catalog, readers.photo));
  const cheap = tried.filter(usable);
  // No schematic in the picture at all: a closer look would find none either.
  const none = tried.find((r) => r instanceof NotSchematicError);
  if (none && !cheap.length) throw none;
  const twice = cheap.length === 2;
  if (twice) {
    const result = agreed(cheap[0], cheap[1], catalog);
    if (result) return { ...result, reads: 2 };
  } else if (cheap.length === 1 && tried.length === 1 && !needsSecondRead(cheap[0], catalog)) {
    return { ...cheap[0], reads: 1 };
  }
  // Two looks and no schematic in either: a third would find none.
  if (tried.length === 2 && !cheap.length) throw tried[0];

  const without = (): ReadOutcome => {
    if (twice) return { ...compareReadings(cheap[0], cheap[1], catalog), reads: 2 };
    if (cheap.length) return { ...cheap[0], reads: 1 };
    throw tried[0];
  };
  if (!readers.second) return without();

  // A second look that fails leaves what there is, if there is anything.
  onStep('rereading');
  let raw: unknown;
  try {
    raw = await readers.second();
  } catch (e) {
    if (isAbort(e) || !cheap.length) throw e;
    return without();
  }
  const second = attempt(onScale(raw, onePlace, readers.photo), catalog, readers.photo);
  if (!usable(second)) {
    if (cheap.length) return without();
    throw second;
  }
  if (!cheap.length) return { ...second, reads: 2 };

  onStep('comparing');
  // The other cheap read, where there are two, is the third opinion on values.
  const [best] = cheap.map((r, i) => compareReadings(second, r, catalog, true, twice ? cheap[1 - i] : undefined)).sort((x, y) => open(x) - open(y));
  return { ...best, notes: [readers.twin ? THIRD_READ_NOTE : SECOND_READ_NOTE, ...best.notes], reads: twice ? 3 : 2 };
}
