// Which files open as a schematic, read without AI, how their text is decoded, and the error for one
// that can't be opened: apart from the readers themselves (import.ts), so that a page can offer these
// files without loading the readers.

// The files a netlist comes in, and those that hold only models (.subckt and .model).
export const NETLIST_FILES = ['.cir', '.net', '.sp', '.spi', '.spice', '.ckt'];
export const MODEL_FILES = ['.lib', '.sub', '.mod', '.inc'];

// File names the start screen takes besides pictures. A .sch is taken so that one from KiCad 5 or
// older, or from another program, is told what to do instead of being read as a picture.
export const SCHEMATIC_FILES = ['.asc', '.asy', '.kicad_sch', '.sch', ...NETLIST_FILES, ...MODEL_FILES];
export const isSchematicFile = (name: string): boolean => SCHEMATIC_FILES.some((ext) => name.toLowerCase().endsWith(ext));

// Why a file can't be opened. The message is written for the student to read.
export class ImportError extends Error {}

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

// What the student is told about a circuit that runs from mains (mains.ts), kept here so that the
// Check screen can find it among a file's notes without loading the readers.
const MAINS_NOTE = 'Mains can kill';
export const mainsNote = (word: string): string => `${MAINS_NOTE} ("${word}"). Keep it off the breadboard.`;
export const isMainsNote = (note: string): boolean => note.includes(MAINS_NOTE);
