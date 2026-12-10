// Which files open as a schematic, read without AI, and how their text is decoded: apart from the
// readers themselves (import.ts), so that a page can offer these files without loading the readers.

// The files a netlist comes in, and those that hold only models (.subckt and .model).
export const NETLIST_FILES = ['.cir', '.net', '.sp', '.spi', '.spice', '.ckt'];
export const MODEL_FILES = ['.lib', '.sub', '.mod', '.inc'];

// File names the start screen takes besides pictures.
export const SCHEMATIC_FILES = ['.asc', '.asy', '.kicad_sch', ...NETLIST_FILES, ...MODEL_FILES];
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
