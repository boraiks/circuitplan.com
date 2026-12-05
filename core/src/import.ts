// Opening a schematic file instead of a photo: LTspice (.asc, with any .asy symbol files
// next to it) or KiCad (.kicad_sch). The file is read here, in the browser, without AI. What it
// gives goes through checkReading() like a photo's reading, so the same catalog decides which
// parts can be built and the same Check screen shows what is unsure.

import type { Catalog } from './catalog.ts';
import { readKicad } from './kicad.ts';
import { readLtspice } from './ltspice.ts';
import { checkReading, ReadingError } from './reading.ts';
import type { ReadingResult } from './reading.ts';
import { ImportError } from './wires.ts';
import type { FileReading } from './wires.ts';

export { ImportError };

export interface OpenedFile {
  name: string;
  text: string;
}

// File names the start screen takes besides pictures.
export const SCHEMATIC_FILES = ['.asc', '.asy', '.kicad_sch'];
export const isSchematicFile = (name: string): boolean => SCHEMATIC_FILES.some((ext) => name.toLowerCase().endsWith(ext));

// Bigger than any schematic a student draws by hand.
export const LARGEST_FILE = 5_000_000;

// LTspice writes some files as UTF-16, and older ones in the Windows code page.
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  // UTF-16 without a mark at the start: in plain text every other byte is zero.
  const sample = bytes.subarray(0, 400);
  let odd = 0;
  let even = 0;
  sample.forEach((b, i) => {
    if (b === 0) i % 2 ? odd++ : even++;
  });
  if (odd > sample.length / 4) return new TextDecoder('utf-16le').decode(bytes);
  if (even > sample.length / 4) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const stem = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.(asc|kicad_sch)$/i, '');

export function importSchematic(files: OpenedFile[], catalog: Catalog): ReadingResult & { from: 'LTspice' | 'KiCad' } {
  const main = files.filter((f) => /\.(asc|kicad_sch)$/i.test(f.name));
  if (main.length === 0) {
    throw new ImportError(files.some((f) => /\.asy$/i.test(f.name)) ? 'An .asy file is only a symbol. Open it together with the .asc schematic that uses it.' : 'Open an LTspice .asc or a KiCad .kicad_sch file.');
  }
  if (main.length > 1) throw new ImportError('Open one schematic at a time.');
  const [file] = main;
  const kicad = /\.kicad_sch$/i.test(file.name);
  let read: FileReading;
  if (kicad) read = readKicad(file.text, stem(file.name), catalog);
  else read = readLtspice(file.text, stem(file.name), Object.fromEntries(files.filter((f) => /\.asy$/i.test(f.name)).map((f) => [f.name, f.text])));

  let result: ReadingResult;
  try {
    result = checkReading(read.reading, catalog, read.size);
  } catch (e) {
    if (e instanceof ReadingError) throw new ImportError([...read.flags, e.message].join(' '));
    throw e;
  }
  return {
    ...result,
    notes: [...read.flags, ...read.notes, ...result.notes],
    unclear: result.unclear + read.flags.length,
    from: kicad ? 'KiCad' : 'LTspice',
  };
}
