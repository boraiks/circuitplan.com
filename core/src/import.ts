// Opening a schematic file instead of a photo: LTspice (.asc, with any .asy symbol files
// next to it), KiCad (.kicad_sch) or a SPICE netlist (.cir, .net, .sp, with any model files it
// needs). The file is read here, in the browser, without AI. What it gives goes through
// checkReading() like a photo's reading, so the same catalog decides which parts can be built
// and the same Check screen shows what is unsure.

import type { Catalog } from './catalog.ts';
import { KICAD5, readKicad } from './kicad.ts';
import { readLtspice } from './ltspice.ts';
import { checkReading, fileLayout, ReadingError } from './reading.ts';
import type { ReadingResult } from './reading.ts';
import { isModelFile, isNetlistFile, readSpice } from './spice.ts';
import { mainsNote } from './files.ts';
import { mainsAmong } from './mains.ts';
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

// Schematic units to one of a sheet's own. A KiCad resistor is 7.62 mm from leg to leg, as ours is 60:
// its 1.27 mm grid is our 10. LTspice draws op-amps and transistors closer together than ours need,
// so its 16-step grid is two of our steps, 20.
const SHEET_UNIT = { KiCad: 10 / 1.27, LTspice: 1.25 };

// Left: parts of the file that were left out because their legs aren't known. The circuit can't be
// built as drawn until the student adds them.
export function importSchematic(files: OpenedFile[], catalog: Catalog): ReadingResult & { from: FileKind; left: string[] } {
  const main = files.filter((f) => /\.(asc|kicad_sch)$/i.test(f.name));
  // A netlist only when the schematic it came from isn't there too: that says more.
  const spice = main.length ? [] : files.filter((f) => isNetlistFile(f.name) || isModelFile(f.name));
  // KiCad 5 and older saved .sch files, which a newer KiCad turns into .kicad_sch.
  if (main.length === 0 && files.some((f) => /\.sch$/i.test(f.name) && /^\uFEFF?\s*EESchema/.test(f.text))) throw new ImportError(KICAD5);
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

  read = withoutIdleParts(read);
  const runsOn = mainsAmong(from === 'SPICE' ? spice.filter((f) => isNetlistFile(f.name)).flatMap((f) => commentsOf(f.text)) : from === 'KiCad' ? sheetTexts(file.text) : sheetLines(file.text)) ?? read.runsOn;
  if (runsOn?.is === 'mains') read = { ...read, flags: [mainsNote(runsOn.words), ...read.flags] };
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
  // A schematic keeps its own layout: its parts where they are on its sheet, as big as there
  // (fileLayout). A netlist has none: its parts are drawn as any circuit's are.
  if (from !== 'SPICE' && result.circuit.layout) {
    result = { ...result, circuit: { ...result.circuit, layout: fileLayout(result.circuit.layout, result.circuit.parts, catalog, read.size, SHEET_UNIT[from]) } };
  } else if (result.circuit.layout?.scale) {
    const { scale: _, ...layout } = result.circuit.layout;
    result = { ...result, circuit: { ...result.circuit, layout } };
  }
  // Kept with the circuit, so that a link to it and its build steps warn too.
  if (runsOn) result = { ...result, circuit: { ...result.circuit, runsOn } };
  return {
    ...result,
    notes: [...read.flags, ...read.notes, ...result.notes],
    unclear: result.unclear + read.flags.length + left.length,
    from,
    left,
  };
}

// Mains: a schematic that says it runs from the wall socket, or switches a load on it. The app can't
// tell which part of it carries mains, so it says so plainly, and the build waits for a second press.
// Looked for in what each kind of file shows on its sheet.

// KiCad: its texts, labels and values, not those of the symbol libraries it carries a copy of, nor the
// description of a part, where a relay's says what it can switch.
const ABOUT_A_PART = /\(property\s+"(?:Description|Datasheet|Footprint|ki_\w+)"\s+"(?:[^"\\]|\\.)*"/g;
function sheetTexts(text: string): string[] {
  let shown = text;
  const lib = text.indexOf('(lib_symbols');
  if (lib >= 0) {
    let depth = 0;
    let end = lib;
    for (; end < text.length; end++) {
      if (text[end] === '(') depth++;
      else if (text[end] === ')' && --depth === 0) break;
    }
    shown = text.slice(0, lib) + text.slice(end + 1);
  }
  return [...shown.replace(ABOUT_A_PART, '').matchAll(/"((?:[^"\\]|\\.)*)"/g)].flatMap((m) => m[1].split('\\n'));
}

// LTspice: its lines without what is before the words themselves ("FLAG 304 240 VDD", "TEXT 0 96 Left 2 ;").
const BEFORE = /^(?:SYMATTR\s+\w+\s+|\w+(?:\s+-?\d+)+\s+(?:V?(?:Left|Right|Center|Top|Bottom)\s+\d+\s+[;!]?)?)/;
const sheetLines = (text: string): string[] => text.split(/\r?\n/).flatMap((line) => line.replace(BEFORE, '').split('\\n'));

// A netlist: its title, its comments and its commands. The lines of its parts are numbers of nodes, and
// its sources are read as such.
const commentsOf = (text: string): string[] => text.split(/\r?\n/).flatMap((line, i) => (i === 0 || /^\s*[*.]/.test(line) ? [line.replace(/^[\s*]+/, '')] : (/(?<=;).*/.exec(line) ?? [])));

// Two-legged parts that do nothing when both legs are on one wire, as a capacitor drawn from
// ground to ground. A photo's reading that gives one leg twice has misread it, and checkReading()
// keeps one; a file means it, so the part is left out and the student is told. A battery or a
// source that way is a short, and stays for the checks to find.
const IDLE_WHEN_SHORTED = new Set(['resistor', 'capacitor', 'capacitor-polarized', 'inductor', 'led', 'diode', 'zener', 'photodiode', 'photoresistor', 'thermistor', 'diac', 'lamp', 'speaker', 'microphone']);

function withoutIdleParts(read: FileReading): FileReading {
  const { parts, nets } = read.reading;
  const idle = new Set(
    parts
      .filter((p) => {
        if (!IDLE_WHEN_SHORTED.has(p.kind)) return false;
        const on = nets.flatMap((n, i) => n.pins.filter((x) => x.ref === p.ref).map(() => i));
        return on.length === 2 && on[0] === on[1];
      })
      .map((p) => p.ref),
  );
  if (idle.size === 0) return read;
  const refs = [...idle];
  const list = refs.length === 1 ? refs[0] : `${refs.slice(0, -1).join(', ')} and ${refs.at(-1)}`;
  const one = refs.length === 1;
  return {
    ...read,
    reading: { ...read.reading, parts: parts.filter((p) => !idle.has(p.ref)), nets: nets.map((n) => ({ ...n, pins: n.pins.filter((x) => !idle.has(x.ref)) })).filter((n) => n.pins.length > 0 || n.label || n.marks?.length) },
    flags: [...read.flags, `Both legs of ${list} are on the same wire, so ${one ? 'it does' : 'they do'} nothing. ${one ? 'It was' : 'They were'} left out.`],
  };
}
