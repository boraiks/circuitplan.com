// Opening a schematic file instead of a photo: LTspice (.asc, with any .asy symbol files
// next to it), KiCad (.kicad_sch) or a SPICE netlist (.cir, .net, .sp, with any model files it
// needs). The file is read here, in the browser, without AI. What it gives goes through
// checkReading() like a photo's reading, so the same catalog decides which parts can be built
// and the same Check screen shows what is unsure.

import type { Catalog } from './catalog.ts';
import { readKicad } from './kicad.ts';
import { readLtspice } from './ltspice.ts';
import { checkReading, ReadingError } from './reading.ts';
import type { ReadingResult } from './reading.ts';
import { isModelFile, isNetlistFile, readSpice } from './spice.ts';
import { ImportError } from './wires.ts';
import type { FileReading } from './wires.ts';

export { ImportError };

export interface OpenedFile {
  name: string;
  text: string;
}

export { decodeText, isSchematicFile, LARGEST_FILE, SCHEMATIC_FILES } from './files.ts';

const stem = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');

export type FileKind = 'LTspice' | 'KiCad' | 'SPICE';

// Left: parts of the file that were left out because their legs aren't known. The circuit can't be
// built as drawn until the student adds them.
export function importSchematic(files: OpenedFile[], catalog: Catalog): ReadingResult & { from: FileKind; left: string[] } {
  const main = files.filter((f) => /\.(asc|kicad_sch)$/i.test(f.name));
  // A netlist only when the schematic it came from isn't there too: that says more.
  const spice = main.length ? [] : files.filter((f) => isNetlistFile(f.name) || isModelFile(f.name));
  if (main.length === 0 && spice.length === 0) {
    throw new ImportError(files.some((f) => /\.asy$/i.test(f.name)) ? 'An .asy file is only a symbol. Open it together with the .asc schematic that uses it.' : 'Open an LTspice .asc, a KiCad .kicad_sch or a SPICE netlist (.cir, .net or .sp).');
  }
  if (main.length > 1) throw new ImportError('Open one schematic at a time.');
  const [file] = main;
  const from: FileKind = spice.length ? 'SPICE' : /\.kicad_sch$/i.test(file.name) ? 'KiCad' : 'LTspice';
  let read: FileReading;
  if (from === 'SPICE') read = readSpice(spice, stem((spice.find((f) => isNetlistFile(f.name)) ?? spice[0]).name));
  else if (from === 'KiCad') read = readKicad(file.text, stem(file.name), catalog);
  else read = readLtspice(file.text, stem(file.name), Object.fromEntries(files.filter((f) => /\.asy$/i.test(f.name)).map((f) => [f.name, f.text])));

  const left = read.left ?? [];
  let result: ReadingResult;
  try {
    result = checkReading(read.reading, catalog, read.size);
  } catch (e) {
    if (e instanceof ReadingError) throw new ImportError([...read.flags, ...left, e.message].join(' '));
    throw e;
  }
  // Ground that only the file's sources touched, such as the middle of a plus and minus supply, is
  // still the board's ground: the supply's ground lead and a signal's ground go to it.
  if (read.grounded && !result.circuit.supplies.some((s) => s.volts === 0)) {
    const name = result.circuit.nets.some((n) => n.name === 'GND') ? 'GND0' : 'GND';
    result = { ...result, circuit: { ...result.circuit, nets: [...result.circuit.nets, { name, pins: [] }], supplies: [...result.circuit.supplies, { net: name, volts: 0 }] } };
  }
  // A file is no photo: its parts are drawn as any circuit's are, not after where they sat in it.
  if (result.circuit.layout?.scale) {
    const { scale: _, ...layout } = result.circuit.layout;
    result = { ...result, circuit: { ...result.circuit, layout } };
  }
  return {
    ...result,
    notes: [...read.flags, ...read.notes, ...result.notes],
    unclear: result.unclear + read.flags.length + left.length,
    from,
    left,
  };
}
