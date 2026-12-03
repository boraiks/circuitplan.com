// One photo, read once or twice. The first read (a cheap model) is checked against the
// catalog. If it left nothing unclear, that's the result. Otherwise a second read (a
// stronger model) is made and the two are compared, with the second as the main read:
// where they agree the wires stand, where they disagree the student decides.
//
// The readers are plain functions here, so any provider (or the demo) fits.

import { compareReadings, needsSecondRead } from './compare.ts';
import type { Catalog } from './catalog.ts';
import { checkReading, ReadingError } from './reading.ts';
import type { ReadingResult } from './reading.ts';

export type ReadStep = 'reading' | 'checking' | 'rereading' | 'comparing';

export interface Readers {
  first: () => Promise<unknown>;
  second?: () => Promise<unknown>;
  // The size of the picture that is read.
  photo?: { width: number; height: number };
}

export interface ReadOutcome extends ReadingResult {
  reads: 1 | 2;
}

export const SECOND_READ_NOTE = 'The first read was unclear in places, so the schematic was read a second time and the two reads were compared.';

const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';

function attempt(raw: unknown, catalog: Catalog, photo: Readers['photo']): ReadingResult | ReadingError {
  try {
    return checkReading(raw, catalog, photo);
  } catch (e) {
    if (e instanceof ReadingError) return e;
    throw e;
  }
}

export async function readSchematic(readers: Readers, catalog: Catalog, onStep: (step: ReadStep) => void = () => {}): Promise<ReadOutcome> {
  onStep('reading');
  const raw = await readers.first();
  onStep('checking');
  const first = attempt(raw, catalog, readers.photo);
  const usable = first instanceof ReadingError ? undefined : first;
  if (usable && !needsSecondRead(usable, catalog)) return { ...usable, reads: 1 };
  if (!readers.second) {
    if (usable) return { ...usable, reads: 1 };
    throw first;
  }

  // A second read that fails leaves the first one standing, if there is one.
  onStep('rereading');
  let raw2: unknown;
  try {
    raw2 = await readers.second();
  } catch (e) {
    if (isAbort(e) || !usable) throw e;
    return { ...usable, reads: 1 };
  }
  const second = attempt(raw2, catalog, readers.photo);
  if (second instanceof ReadingError) {
    if (usable) return { ...usable, reads: 1 };
    throw second;
  }
  if (!usable) return { ...second, reads: 2 };

  onStep('comparing');
  const merged = compareReadings(second, usable, catalog);
  return { ...merged, notes: [SECOND_READ_NOTE, ...merged.notes], reads: 2 };
}
