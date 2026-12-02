// From what a vision model read off a schematic photo to a circuit for the Check screen.
//
// The model is only trusted to report what is printed: refs, values, part numbers, the pin
// numbers or labels next to chip leads, and which pins each wire joins. Which chip it is
// and which pin a number means are decided here, against the verified catalog. Anything
// that doesn't line up becomes a doubt (a wire the student keeps or removes) or a note,
// never a guess. Whatever comes out still goes through the normal validation and the
// Check screen before anything is built.

import { CIRCUIT_FORMAT } from './circuit.ts';
import type { Circuit, Doubt, Net, Part, PartKind, SchematicLayout, Supply } from './circuit.ts';
import type { Catalog, CatalogEntry, CatalogPin } from './catalog.ts';
import { parseValue } from './values.ts';

export const READING_FORMAT = 'circuitplan/reading@0';

export type Side = 'left' | 'right' | 'top' | 'bottom';

// One end of a wire as printed on the schematic.
export interface ReadPin {
  ref: string;
  // Chips: the pin number printed by the lead and/or the label inside the symbol.
  // Two-terminal parts: "+"/"-" or "A"/"K" where the schematic marks them.
  number?: number;
  label?: string;
  // The model could not make this connection out clearly.
  unsure?: boolean;
}

export interface ReadPart {
  ref: string;
  kind: PartKind;
  value?: string;
  partNumber?: string;
  // Centre of the symbol in the image, 0 to 1000 across and down.
  x: number;
  y: number;
  rotation?: 0 | 90 | 180 | 270;
  // Chips: which pins (number or label, as printed) are drawn on which side of the symbol.
  sides?: Partial<Record<Side, string[]>>;
  // The value or part number was hard to make out.
  unsure?: boolean;
}

export interface ReadNet {
  label?: string;
  pins: ReadPin[];
}

export interface ReadSupply {
  label: string;
  volts: number;
}

export interface Reading {
  title?: string;
  parts: ReadPart[];
  nets: ReadNet[];
  supplies: ReadSupply[];
}

export interface ReadingResult {
  circuit: Circuit;
  // Plain sentences for the student about what was changed or could not be used.
  notes: string[];
  // How many of those notes are about something the reader couldn't make out cleanly
  // (left out, hard to read, not in the catalog). A second read may do better there.
  unclear: number;
}

export class ReadingError extends Error {}

export const DOUBT_UNSURE = "The reading wasn't sure about this wire.";
export const DOUBT_TWO_WIRES = 'The reading put this pin on two different wires.';

const KINDS = new Set<PartKind>(['resistor', 'capacitor', 'capacitor-polarized', 'led', 'diode', 'ic']);
const TWO_TERMINAL: Partial<Record<PartKind, [string, string]>> = {
  resistor: ['1', '2'],
  capacitor: ['1', '2'],
  'capacitor-polarized': ['+', '-'],
  led: ['A', 'K'],
  diode: ['A', 'K'],
};
const POLARIZED = new Set<PartKind>(['capacitor-polarized', 'led', 'diode']);

// How marks on a polarized part's legs are written.
const POLARITY: Record<string, string> = {
  '+': '+', POS: '+', POSITIVE: '+',
  '-': '-', NEG: '-', NEGATIVE: '-',
  A: 'A', ANODE: 'A',
  K: 'K', C: 'K', CATHODE: 'K',
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const normRef = (v: unknown) => text(v).toUpperCase().replace(/\s+/g, '');
// "-" at the end is part of the name ("IN-", "V-"); anywhere else it only separates.
const normCode = (v: string) =>
  v
    .replace(/[µμ]/g, 'u')
    .replace(/[\u2212\u2013]/g, '-')
    .toUpperCase()
    .replace(/[\s_]|-(?!$)/g, '');
const normNet = (v: string) => v.toUpperCase().replace(/[^A-Z0-9_+-]/g, '');

// "10uF" -> "10u", "4.7 kΩ" -> "4.7k", "10µ" -> "10u". Anything else is kept as printed so
// the Check screen shows exactly what was read.
export function normalizeValue(raw: string): string {
  const s = raw.trim().replace(/\s+/g, '').replace(/[µμ]/g, 'u').replace(/(ohms?|Ω|F)$/i, '');
  return parseValue(s) === undefined ? raw.trim() : s;
}

// A chip label matches a catalog pin name when they are the same ignoring case, or when one
// is the other cut short ("THR" for "THRES", "DIS" for "DISCH").
function labelMatches(label: string, name: string): boolean {
  const a = normCode(label);
  const b = normCode(name);
  if (a === b) return true;
  return Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a));
}

// Short names that schematics and simulators print for a pin. Only used beside a printed pin
// number, to tell that the label agrees with it. They never decide which pin is meant.
const SHORT_NAMES: Record<string, readonly string[]> = {
  VCC: ['VDD', 'V+'],
  GND: ['VSS', '0V'],
  'V+': ['VCC', 'VCC+', 'VDD'],
  'V-': ['VEE', 'VCC-', 'VSS', 'GND'],
  'VCC+': ['V+', 'VCC', 'VDD'],
  'VCC-': ['V-', 'VEE', 'VSS', 'GND'],
  OUT: ['Q'],
  RESET: ['R', 'RST', 'MR'],
  CONT: ['CV', 'CTRL', 'CTL'],
  TRIG: ['TR', 'TRG'],
  THRES: ['TH'],
  DISCH: ['DC'],
};
const labelAgrees = (label: string, pin: CatalogPin) => labelNames(label, pin) || !!SHORT_NAMES[pin.name]?.includes(normCode(label));

// A bare "+" or "-" inside an op-amp symbol marks its inputs, never its supply pins.
function labelNames(label: string, pin: CatalogPin): boolean {
  const sign = normCode(label);
  if (sign === '+' || sign === '-') return pin.type === 'input' && pin.name.endsWith(sign);
  return labelMatches(label, pin.name);
}

// The printed part number to a catalog entry: exact, one of the names it is also printed
// as ("7400" -> "SN74LS00N"), or the catalog part with only a package suffix more
// ("NE555" -> "NE555P"). Two or more candidates means no match.
function matchPart(printed: string, catalog: Catalog): { entry?: CatalogEntry; widened: boolean } {
  const p = normCode(printed);
  if (!p) return { widened: false };
  const entries = catalog.entries();
  const exact = entries.find((e) => normCode(e.id) === p || normCode(e.partNumber) === p);
  if (exact) return { entry: exact, widened: false };
  const named = entries.find((e) => e.printedAs?.some((n) => normCode(n) === p));
  if (named) return { entry: named, widened: true };
  const near = entries.filter((e) => {
    const n = normCode(e.partNumber);
    return n.startsWith(p) && /^[A-Z]{1,3}$/.test(n.slice(p.length));
  });
  return near.length === 1 ? { entry: near[0], widened: true } : { widened: false };
}

interface PinPlan {
  pin?: string;
  problem?: string;
  doubt?: string;
}

// Which catalog pin a printed number and/or label means. A printed number wins over a
// label; when both are printed and disagree, the connection is kept but doubted.
function chipPin(ref: string, entry: CatalogEntry, number: number | undefined, label: string): PinPlan {
  if (number !== undefined) {
    const pin = entry.pins.find((p) => p.number === number);
    if (!pin) return { problem: `${ref} has no pin ${number}; a wire to it was left out.` };
    if (pin.type === 'nc') return { problem: `Pin ${number} of ${ref} is not connected inside the chip; a wire to it was left out.` };
    if (label && !labelAgrees(label, pin)) {
      return { pin: pin.name, doubt: `Pin ${number} is labelled ${label} on the schematic, but pin ${number} of the ${entry.id} is ${pin.name}.` };
    }
    return { pin: pin.name };
  }
  if (label) {
    const hits = entry.pins.filter((p) => p.type !== 'nc' && labelNames(label, p));
    if (hits.length === 1) return { pin: hits[0].name };
    return { problem: `Couldn't tell which pin of ${ref} "${label}" is; a wire to it was left out.` };
  }
  return { problem: `A wire to ${ref} had no pin number or label; it was left out.` };
}

function checkShape(raw: unknown): { parts: unknown[]; nets: unknown[]; supplies: unknown[]; title: string } {
  if (!isObject(raw)) throw new ReadingError('The reading is not an object.');
  if (!Array.isArray(raw.parts) || raw.parts.length === 0) throw new ReadingError('No parts were read.');
  if (!Array.isArray(raw.nets)) throw new ReadingError('No wires were read.');
  return { parts: raw.parts, nets: raw.nets, supplies: Array.isArray(raw.supplies) ? raw.supplies : [], title: text(raw.title) };
}

export function checkReading(raw: unknown, catalog: Catalog): ReadingResult {
  const shape = checkShape(raw);
  const notes: string[] = [];
  const doubts: Doubt[] = [];
  let unclear = 0;
  const flag = (text: string) => {
    notes.push(text);
    unclear++;
  };

  // Parts.
  const parts: Part[] = [];
  const read = new Map<string, ReadPart>();
  const entries = new Map<string, CatalogEntry>();
  let skipped = 0;
  for (const item of shape.parts) {
    if (!isObject(item) || !KINDS.has(item.kind as PartKind) || !normRef(item.ref)) {
      skipped++;
      continue;
    }
    const kind = item.kind as PartKind;
    let ref = normRef(item.ref);
    if (read.has(ref)) {
      const prefix = ref.replace(/\d+$/, '') || 'X';
      let n = 1;
      while (read.has(`${prefix}${n}`)) n++;
      flag(`Two parts were both read as ${ref}; the second one is now ${prefix}${n}.`);
      ref = `${prefix}${n}`;
    }
    const part: ReadPart = {
      ref,
      kind,
      value: text(item.value) || undefined,
      partNumber: text(item.partNumber) || undefined,
      x: typeof item.x === 'number' && Number.isFinite(item.x) ? item.x : 500,
      y: typeof item.y === 'number' && Number.isFinite(item.y) ? item.y : 500,
      rotation: [0, 90, 180, 270].includes(item.rotation as number) ? (item.rotation as ReadPart['rotation']) : undefined,
      sides: isObject(item.sides) ? (item.sides as ReadPart['sides']) : undefined,
      unsure: item.unsure === true,
    };
    read.set(ref, part);

    const out: Part = { ref, kind };
    if (kind === 'ic') {
      const { entry, widened } = matchPart(part.partNumber ?? '', catalog);
      if (entry) {
        out.part = entry.id;
        entries.set(ref, entry);
        if (widened) notes.push(`${ref} was read as ${part.partNumber}; it is shown as the verified ${entry.id} (${entry.package.type}-${entry.package.pins}).`);
      } else {
        if (part.partNumber) out.part = part.partNumber;
        flag(
          part.partNumber
            ? `${ref} (${part.partNumber}) is not in the verified parts catalog yet, so it can't be built.`
            : `No part number was read for ${ref}, so it can't be built until you add one.`,
        );
      }
      if (part.unsure && part.partNumber) flag(`The part number of ${ref} was hard to read (read as ${part.partNumber}). Check it.`);
    } else if (part.value) {
      out.value = kind === 'led' ? part.value.toLowerCase() : normalizeValue(part.value);
      if (part.unsure) flag(`The value of ${ref} was hard to read (read as ${part.value}). Check it.`);
    }
    parts.push(out);
  }
  if (skipped) flag(`${skipped} part${skipped === 1 ? ' was' : 's were'} described too poorly to use and left out.`);
  if (parts.length === 0) throw new ReadingError('None of the parts could be used.');

  // Wire ends. Chip pins resolve right away; legs of two-terminal parts are handed out
  // once every marked leg is known, so a marked "+" fixes which leg the other wire is on.
  type End = { net: number; ref: string; pin?: string; mark?: string; unsure: boolean };
  const ends: End[] = [];
  const netLabels: string[] = [];
  shape.nets.forEach((item, netIndex) => {
    netLabels.push(isObject(item) ? normNet(text(item.label)) : '');
    if (!isObject(item) || !Array.isArray(item.pins)) return;
    for (const p of item.pins) {
      if (!isObject(p)) continue;
      const ref = normRef(p.ref);
      const part = read.get(ref);
      if (!part) {
        if (ref) flag(`A wire went to ${ref}, which wasn't read as a part; it was left out.`);
        continue;
      }
      const number = typeof p.number === 'number' && Number.isInteger(p.number) ? p.number : undefined;
      const label = text(p.label);
      const unsure = p.unsure === true;
      if (part.kind === 'ic') {
        const entry = entries.get(ref);
        if (!entry) {
          const pin = label || (number !== undefined ? String(number) : '');
          if (pin) ends.push({ net: netIndex, ref, pin, unsure });
          continue;
        }
        const plan = chipPin(ref, entry, number, label);
        if (plan.problem) flag(plan.problem);
        if (plan.pin) ends.push({ net: netIndex, ref, pin: plan.pin, unsure: unsure || !!plan.doubt, mark: plan.doubt });
      } else {
        ends.push({ net: netIndex, ref, mark: (label || (number !== undefined ? String(number) : '')).toUpperCase(), unsure });
      }
    }
  });

  // Hand out the legs of two-terminal parts.
  const twoLegged = new Map<string, End[]>();
  for (const e of ends) {
    if (read.get(e.ref)!.kind === 'ic') continue;
    twoLegged.set(e.ref, [...(twoLegged.get(e.ref) ?? []), e]);
  }
  for (const [ref, list] of twoLegged) {
    const kind = read.get(ref)!.kind;
    const legs = TWO_TERMINAL[kind]!;
    const taken = new Set<string>();
    // Ends on the same net are the same leg twice; keep one.
    const unique = list.filter((e, i) => list.findIndex((o) => o.net === e.net) === i);
    for (const e of unique) e.pin = undefined;
    if (unique.length > 2) {
      flag(`${ref} was read as connected in more than two places; check its wires.`);
    }
    // A marked leg is that leg, even if the same mark shows up on two wires: the nets
    // step below then joins those wires and doubts the join.
    for (const e of unique) {
      const mark = POLARIZED.has(kind) ? POLARITY[e.mark ?? ''] : ['1', '2'].includes(e.mark ?? '') ? e.mark : undefined;
      const leg = mark === '+' || mark === 'A' ? legs[0] : mark === '-' || mark === 'K' ? legs[1] : mark;
      if (leg && legs.includes(leg)) {
        e.pin = leg;
        taken.add(leg);
      }
    }
    const unmarked = unique.filter((e) => !e.pin);
    if (POLARIZED.has(kind) && unmarked.length === 2) {
      flag(`The ${kind === 'capacitor-polarized' ? '+' : 'anode'} leg of ${ref} wasn't marked on the schematic. Check which way round it goes.`);
    }
    for (const e of unmarked) {
      const free = legs.find((l) => !taken.has(l));
      if (!free) continue;
      e.pin = free;
      taken.add(free);
    }
    for (const e of list) if (!unique.includes(e)) e.pin = undefined;
  }

  // Nets. A pin the reading put on two wires joins them, and that join is doubted.
  const nets: { name: string; pins: string[] }[] = [];
  const netOf = new Map<string, number>();
  const used = new Set<string>();
  const nameFor = (label: string) => {
    if (label && !used.has(label)) {
      used.add(label);
      return label;
    }
    let n = 1;
    while (used.has(`N${n}`)) n++;
    used.add(`N${n}`);
    return `N${n}`;
  };
  shape.nets.forEach((_, netIndex) => {
    const mine = ends.filter((e) => e.net === netIndex && e.pin);
    const pins = [...new Set(mine.map((e) => `${e.ref}.${e.pin}`))];
    if (pins.length === 0) return;
    const shared = pins.find((p) => netOf.has(p));
    let target: number;
    if (shared !== undefined) {
      target = netOf.get(shared)!;
      const added = pins.filter((p) => !netOf.has(p));
      if (added.length) doubts.push({ pins: [shared, added[0]], note: DOUBT_TWO_WIRES, away: added });
    } else {
      target = nets.length;
      nets.push({ name: nameFor(netLabels[netIndex]), pins: [] });
    }
    for (const p of pins) {
      if (netOf.has(p)) continue;
      netOf.set(p, target);
      nets[target].pins.push(p);
    }
    // Ends the model wasn't sure of, or whose chip label disagreed, are doubted.
    const anchor = mine.find((e) => !e.unsure) ?? mine[0];
    const anchorPin = `${anchor.ref}.${anchor.pin}`;
    for (const e of mine) {
      const pin = `${e.ref}.${e.pin}`;
      if (!e.unsure || pin === anchorPin) continue;
      if (doubts.some((d) => d.pins.includes(pin))) continue;
      doubts.push({ pins: [anchorPin, pin], note: e.mark && read.get(e.ref)!.kind === 'ic' ? e.mark : DOUBT_UNSURE, away: [pin] });
    }
  });

  // Supplies. Ground is 0 V by definition, even when the reading didn't list it.
  const supplies: Supply[] = [];
  for (const item of shape.supplies) {
    if (!isObject(item)) continue;
    const label = normNet(text(item.label));
    const volts = item.volts;
    if (!label || typeof volts !== 'number' || !Number.isFinite(volts)) continue;
    if (!nets.some((n) => n.name === label)) {
      flag(`The supply ${label} isn't joined to any wire that was read.`);
      continue;
    }
    if (!supplies.some((s) => s.net === label)) supplies.push({ net: label, volts });
  }
  for (const ground of ['GND', 'VSS', '0V']) {
    if (nets.some((n) => n.name === ground) && !supplies.some((s) => s.net === ground)) supplies.push({ net: ground, volts: 0 });
  }

  const kept: Net[] = nets.filter((n) => n.pins.length >= 2 || supplies.some((s) => s.net === n.name));
  const keptPins = new Set(kept.flatMap((n) => n.pins));
  const keptDoubts = doubts.filter((d) => d.pins.every((p) => keptPins.has(p)));

  return {
    circuit: {
      format: CIRCUIT_FORMAT,
      title: shape.title || 'Your circuit',
      supplies,
      parts,
      nets: kept,
      layout: layoutFrom([...read.values()], entries),
      ...(keptDoubts.length ? { doubts: keptDoubts } : {}),
    },
    notes,
    unclear,
  };
}

// Image positions (0 to 1000) to schematic units on a 10-unit grid, keeping the student's
// arrangement. Two parts never land on the same spot.
function layoutFrom(parts: ReadPart[], entries: Map<string, CatalogEntry>): SchematicLayout {
  const layout: SchematicLayout = { parts: {} };
  const taken = new Set<string>();
  for (const part of parts) {
    let x = Math.round((part.x * 0.6) / 10) * 10 + 100;
    let y = Math.round((part.y * 0.6) / 10) * 10 + 100;
    while (taken.has(`${x},${y}`)) y += 30;
    taken.add(`${x},${y}`);
    layout.parts[part.ref] = { x, y, ...(part.rotation ? { rot: part.rotation } : {}) };

    const entry = entries.get(part.ref);
    if (!entry || !part.sides) continue;
    const sides: Partial<Record<Side, string[]>> = {};
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const list = part.sides[side];
      if (!Array.isArray(list)) continue;
      const names = list
        .map((item) => {
          const s = String(item).trim();
          return /^\d+$/.test(s) ? chipPin(part.ref, entry, Number(s), '').pin : chipPin(part.ref, entry, undefined, s).pin;
        })
        .filter((n): n is string => !!n);
      if (names.length) sides[side] = names;
    }
    if (Object.keys(sides).length) (layout.sides ??= {})[part.ref] = sides;
  }
  return layout;
}
