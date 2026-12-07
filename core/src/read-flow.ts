// One photo, read until it is clear. Each read is checked against the catalog.
//
// With a twin, two cheap reads are made at once. A wire that is read wrong is rarely read wrong
// the same way twice, so if the two agree and leave nothing unclear, that's the result. With no
// twin, one read that leaves nothing unclear is the result.
//
// Otherwise a second look is taken by a stronger model, and compared with the cheap read it
// agrees with most. It is the main read: where the two agree the wires stand, where they
// disagree the student decides.
//
// The readers are plain functions here, so any provider (or the demo) fits.

import { compareReadings, needsSecondRead } from './compare.ts';
import type { Catalog } from './catalog.ts';
import { checkReading, NotSchematicError, ReadingError } from './reading.ts';
import type { ReadingResult } from './reading.ts';

export type ReadStep = 'reading' | 'checking' | 'rereading' | 'comparing';

export interface Readers {
  first: () => Promise<unknown>;
  // Another read like the first, made at the same time.
  twin?: () => Promise<unknown>;
  second?: () => Promise<unknown>;
  // The size of the picture that is read.
  photo?: { width: number; height: number };
}

export interface ReadOutcome extends ReadingResult {
  // How many reads the result rests on.
  reads: 1 | 2 | 3;
}

export const SECOND_READ_NOTE = 'The first read was unclear in places, so the schematic was read a second time and the two reads were compared.';
export const THIRD_READ_NOTE = 'The first two reads differed or were unclear in places, so the schematic was read once more, by a stronger AI.';

const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';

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
  return [a, b].find((r) => !needsSecondRead(r, catalog)) ?? both;
}

export async function readSchematic(readers: Readers, catalog: Catalog, onStep: (step: ReadStep) => void = () => {}): Promise<ReadOutcome> {
  onStep('reading');
  const looks = await Promise.allSettled([readers.first(), ...(readers.twin ? [readers.twin()] : [])]);
  const failed = looks.flatMap((l) => (l.status === 'rejected' ? [l.reason as unknown] : []));
  const aborted = failed.find(isAbort);
  if (aborted) throw aborted;
  // One look is enough to go on with.
  if (failed.length === looks.length) throw failed[0];
  onStep('checking');
  const tried = looks.flatMap((l) => (l.status === 'fulfilled' ? [attempt(l.value, catalog, readers.photo)] : []));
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
  const second = attempt(raw, catalog, readers.photo);
  if (!usable(second)) {
    if (cheap.length) return without();
    throw second;
  }
  if (!cheap.length) return { ...second, reads: 2 };

  onStep('comparing');
  const [best] = cheap.map((r) => compareReadings(second, r, catalog)).sort((x, y) => open(x) - open(y));
  return { ...best, notes: [readers.twin ? THIRD_READ_NOTE : SECOND_READ_NOTE, ...best.notes], reads: twice ? 3 : 2 };
}
