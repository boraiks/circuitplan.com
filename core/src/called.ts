// What a part is called in everything a student reads. On a schematic it is called what is drawn beside it: R1,
// U2. A student who came through Connect has no schematic, and there "U2" says nothing: a part is called what
// it is, "the HC-SR04", and of two alike "DC motor 1" and "DC motor 2", in the order they were picked.
//
// Which of the two a circuit gets is read from the circuit itself, so that it holds for a link and for work kept
// from before as well: Connect draws its own schematic, and gives its parts places and its wires names that no
// drawing of a student's has (fromConnect). Any other circuit is called by its refs, everywhere.
//
// The app writes its sentences with refs, and here they become names, once a sentence is whole (Names.in).

import { batteryVolts } from './battery.ts';
import { isController } from './boards.ts';
import type { Catalog, CatalogEntry } from './catalog.ts';
import type { Circuit, Part, PartKind, SchematicLayout } from './circuit.ts';
import { few, refRanges } from './naming.ts';
import { capacitance, formatFarads, formatHenries, formatOhms, parseValue } from './values.ts';

export interface Names {
  // Whether parts have names of their own here. If not, every text stays as it is.
  on: boolean;
  // What a part is called where it stands by itself, on a tag or a tile: "Uno", "Micro servo 1".
  of: (ref: string) => string;
  // The whole name of it, for the title of the step that puts it down: "Arduino Uno", "flame sensor".
  whole: (ref: string) => string;
  // A sentence or a title written with refs, with names. The same text again where it has none.
  in: (text: string) => string;
  // The first of these that is short enough once it has its names, or the last.
  fit: (most: number, ...texts: string[]) => string;
  // Several parts: "U1 to U5" on a schematic, "U2 and M1" here, for there is no row of names.
  ranges: (refs: string[]) => string;
}

export const BY_REF: Names = {
  on: false,
  of: (ref) => ref,
  whole: (ref) => ref,
  in: (text) => text,
  fit: (most, ...texts) => texts.find((t) => t.length <= most) ?? texts.at(-1)!,
  ranges: refRanges,
};

// --- whose circuit it is ---

// Where Connect draws a part: the board at the left, the others in columns of three beside it.
export const BOARD_AT = { x: 200, y: 340 };
export const partAt = (i: number): { x: number; y: number } => ({ x: 640 + 300 * Math.floor(i / 3), y: 120 + 240 * (i % 3) });
const isPlace = ({ x, y, rot }: SchematicLayout['parts'][string]): boolean => !rot && x >= 640 && (x - 640) % 300 === 0 && [120, 360, 600].includes(y);
// And what it calls the wire of a signal: "U2_Trig".
export const wireOf = (ref: string, pin: string): string => `${ref}_${pin}`;

// The wires it has no part's name for: supplies, ground, and the two all I2C modules share. N1 is one made on Check.
const SHARED = /^(?:GND|SDA|SCL|3V3|\d+(?:\.\d)?V|VM\d*|N\d+)$/;

// Connect made it: a wire of a module has the name Connect gives it, with the module's ref in it. A circuit of I2C
// modules alone has no such wire: there the board and most of the modules are right where Connect draws them, and no
// wire has a name Connect wouldn't give. All of it is in a link, and most of it stays where the student changes the
// circuit on the Check screen.
export function fromConnect(c: Circuit, catalog: Pick<Catalog, 'entry'>): boolean {
  const entry = (p: Part) => (p.kind === 'ic' && p.part ? catalog.entry(p.part) : undefined);
  const board = c.parts.find((p) => p.ref === 'U1');
  const modules = c.parts.filter((p) => entry(p)?.module);
  if (!board || !isController(entry(board)) || !modules.length) return false;
  if (modules.some((p) => entry(p)!.pins.some((x) => c.nets.some((n) => n.name === wireOf(p.ref, x.name) && n.pins.includes(`${p.ref}.${x.name}`))))) return true;
  const at = c.layout?.parts ?? {};
  const placed = modules.filter((p) => at[p.ref] && isPlace(at[p.ref]));
  return at.U1?.x === BOARD_AT.x && at.U1.y === BOARD_AT.y && placed.length * 2 > modules.length && c.nets.every((n) => SHARED.test(n.name));
}

// --- names ---

const KINDS: Partial<Record<PartKind, string>> = { 'capacitor-polarized': 'electrolytic capacitor', led: 'LED' };
const FAMILIES: Record<string, string> = { button: 'push button', switch: 'slide switch', dipswitch: 'DIP switch' };
const upper = (s: string): string => `${s.slice(0, 1).toUpperCase()}${s.slice(1)}`;

function valueOf({ kind, value }: Part): string | undefined {
  if (!value) return undefined;
  const v = parseValue(value);
  if (kind === 'resistor' && v !== undefined) return formatOhms(v);
  if (kind === 'inductor' && v !== undefined) return formatHenries(v);
  if (kind === 'battery') return batteryVolts(value) === undefined ? undefined : `${batteryVolts(value)} V`;
  if (kind.startsWith('capacitor')) return capacitance(value) === undefined ? value : formatFarads(capacitance(value)!);
  return value;
}

// The one rule that makes a name short. A board goes by the word that tells it from the others, as there is only one:
// the word with a number in it, or else the last, "ESP32" and "Uno". Any other part goes by its name in the
// catalog, up to what comes with it: "LCD 1602" of "LCD 1602 with I2C".
const shortName = (e: CatalogEntry): string =>
  isController(e) ? (e.partNumber.split(/[ -]/).find((w) => /\d/.test(w)) ?? e.partNumber.split(' ').at(-1)!) : e.partNumber.split(' with ')[0];

// The boards whose signals are no more than that, as a sentence says it: "an ESP32 or a Pico". Nothing where there is none.
export const signalVolts = (e: CatalogEntry): number => Math.max(...e.pins.flatMap((p) => (p.volts !== undefined && p.volts <= (e.limits?.pinMaxVolts ?? Infinity) ? [p.volts] : [])));
export function boardsUpTo(volts: number, catalog: Pick<Catalog, 'entries'>): string {
  const names = [...new Set(catalog.entries().filter((e) => isController(e) && e.connect && signalVolts(e) <= volts).map(shortName))].sort();
  return few(names.map((n) => `${/^[AEIOU]/.test(n) ? 'an' : 'a'} ${n}`)).replace(/ and (?=[^,]*$)/, ' or ');
}
// A module whose inputs take less than the board sends, and what to do. The same on Connect and on Check.
export function signalsTooHigh(ref: string, takes: number, board: string, sends: number, catalog: Pick<Catalog, 'entries'>): string {
  const others = boardsUpTo(takes, catalog);
  return `${ref} takes ${takes} V signals and ${board} sends ${sends} V.${others ? ` Use ${others}.` : ''}`;
}

function nameOf(p: Part, entry: CatalogEntry | undefined): { short: string; whole: string; proper?: true } {
  if (entry && isController(entry)) return { short: shortName(entry), whole: entry.partNumber, proper: true };
  if (entry && (entry.module || !entry.family || !FAMILIES[entry.family])) return { short: shortName(entry), whole: entry.partNumber };
  const word = entry ? FAMILIES[entry.family!] : p.kind === 'ic' ? (p.part ?? 'part') : (KINDS[p.kind] ?? p.kind);
  const name = upper([valueOf(p), word].filter(Boolean).join(' '));
  return { short: name, whole: name };
}

// What comes after a part when a sentence is about one of its pins, not about the part: "HC-SR04 VCC", "DC motor pin
// 1", "micro servo red". A label starts with a capital, a digit or a sign, or is one its entry has.
const AT_IT = new Set(['pin', 'pins', 'terminal', 'terminals', 'number', 'socket', 'plug', 'row', 'wire']);

// These parts by their names: a circuit's, or all that a student has picked, also what has no wires yet.
export function namesFor(parts: readonly Part[], catalog: Pick<Catalog, 'entry'>): Names {
  const all = parts.map((p) => {
    const entry = p.kind === 'ic' && p.part ? catalog.entry(p.part) : undefined;
    return { ref: p.ref, ...nameOf(p, entry), labels: new Set(entry?.module?.sets.flatMap((s) => Object.values(s.labels)) ?? ['red', 'black']) };
  });
  const named = new Map(all.map((x) => {
    const alike = all.filter((y) => y.short === x.short);
    const n = alike.length > 1 ? alike.indexOf(x) + 1 : undefined;
    // "LCD 1602 1" would read as one number.
    const count = n && `${/\d$/.test(x.short) ? '#' : ''}${n}`;
    const add = count ? ` ${count}` : '';
    // Inside a sentence a plain word starts small: "the flame sensor". "DC motor" and "HC-SR04" stay.
    const small = (name: string) => (!x.proper && /^[A-Z][a-z]+(?= |$)/.test(name) ? name[0].toLowerCase() + name.slice(1) : name);
    return [x.ref, { base: x.short, small: small(x.short), n: count, of: x.short + add, whole: small(x.whole) + add, labels: x.labels }];
  }));
  if (!named.size) return BY_REF;
  // Longest first, so that U1 is not found in U12. A part of a longer word is none.
  const refs = [...named.keys()].sort((a, b) => b.length - a.length).map((r) => r.replace(/[^\w]/g, '\\$&'));
  const found = new RegExp(`(?<![\\w-])(?:${refs.join('|')})(?![\\w-])`, 'g');

  // A wire by its own name, "Net U2_Trig", is the wire at that pin.
  const net = new RegExp(`\\bNet (${refs.join('|')})_(\\S+?)(?:_LOW|_PIN)? (?=has|is)`, 'g');
  const write = (given: string): string => {
    const text = given.replace(net, 'The wire at $1 $2 ');
    let out = '';
    let at = 0;
    let before: string | undefined;
    // A title or a tag has no small words around its names.
    const sentence = /[.?!:]$/.test(text);
    for (const m of text.matchAll(found)) {
      const { base, small, n, labels } = named.get(m[0])!;
      const between = text.slice(at, m.index);
      const rest = text.slice(m.index + m[0].length);
      const starts = /(?:^|[.?!:] )$/.test(text.slice(0, m.index));
      out += between;
      at = m.index + m[0].length;
      // "DC motor 1 and 2", for "DC motor 1 and DC motor 2".
      if (n && before === base && /^(?:, | and | or )$/.test(between)) {
        out += n;
        continue;
      }
      before = base;
      const next = /^ ([^\s.,?!]+)/.exec(rest)?.[1];
      const itself = /^(?:[.,?!)]|'s|$)/.test(rest) || (next !== undefined && /^[a-z]/.test(next) && !AT_IT.has(next) && !labels.has(next));
      const article = !n && sentence && itself && !/\b(?:the|a|each|your) $/i.test(out) ? (starts ? 'The ' : 'the ') : '';
      const name = starts && !article ? base : small;
      out += `${article}${name}${n ? ` ${n}` : ''}`;
    }
    return out + text.slice(at);
  };
  const of = (ref: string) => named.get(ref)?.of ?? ref;
  return {
    on: true,
    of,
    whole: (ref) => named.get(ref)?.whole ?? ref,
    in: write,
    fit: (most, ...texts) => texts.find((t) => write(t).length <= most) ?? texts.at(-1)!,
    ranges: (list) => few(list, 8),
  };
}

export const namesOf = (c: Circuit, catalog: Pick<Catalog, 'entry'>): Names => (fromConnect(c, catalog) ? namesFor(c.parts, catalog) : BY_REF);
