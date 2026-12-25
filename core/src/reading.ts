// From what a vision model read off a schematic photo to a circuit for the Check screen.
//
// The model is only trusted to report what is printed: refs, values, part numbers, the pin
// numbers or labels next to chip leads, and which pins each wire joins. Which chip it is
// and which pin a number means are decided here, against the verified catalog. Anything
// that doesn't line up becomes a doubt (a wire the student keeps or removes) or a note,
// never a guess. Whatever comes out still goes through the normal validation and the
// Check screen before anything is built.

import { bandsValue } from './bands.ts';
import { supplyNamed } from './draw.ts';
import { CIRCUIT_FORMAT, GENERIC_PINS, PART_KINDS } from './circuit.ts';
import type { Circuit, Doubt, Net, Part, PartKind, SchematicLayout, Supply } from './circuit.ts';
import { drawnAs } from './catalog.ts';
import type { Catalog, CatalogEntry, CatalogPin, Gate, PinType } from './catalog.ts';
import { isPower } from './chip-units.ts';
import { isUnnamed, resolveDevices, symbolOf } from './devices.ts';
import type { DeviceSymbol, Drawn } from './devices.ts';
import { isLogicChip, isObject, isVoltRange, labelAgrees, labelNames, listed, markedPart, matchPart, nearNote, nearPart, normCode, normNet, normRef, otherName, sameName, shortFor, text, usualChip } from './naming.ts';
import { powerOf, powerSaid } from './mains.ts';
import { firstPlaces, legsOf, onGrid, scaleFor, sideCounts, straighten, tighter, wiresOf } from './places.ts';
import type { Legs, Piece, Room } from './places.ts';
import { powerFor } from './power.ts';
import { regulatorBox } from './stand-in.ts';
import { groupSymbols, isGateName } from './symbols.ts';
import type { DrawnUnit } from './symbols.ts';
import { capacitorValue, DECIMAL_COMMA, parseValue, resistorValue, UNIT } from './values.ts';

export type Side = 'left' | 'right' | 'top' | 'bottom';

// One end of a wire as printed on the schematic.
export interface ReadPin {
  ref: string;
  // Chips: the pin number printed by the lead and/or the label inside the symbol.
  // Two-terminal parts: "+"/"-" or "A"/"K" where the schematic marks them.
  // Gates: "in" or "out"; op-amps: "+", "-" or "out".
  number?: number;
  label?: string;
  // The model could not make this connection out clearly.
  unsure?: boolean;
}

export interface ReadPart {
  ref: string;
  // "gate": a logic gate or op-amp drawn as its own symbol. "connector": a jack, socket or header,
  // which stays off the breadboard.
  kind: PartKind | 'gate' | 'connector' | Drawn;
  gate?: Gate;
  // Transistors and FETs: which way the arrow points.
  polarity?: 'npn' | 'pnp' | 'n' | 'p';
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

// A part once the symbols of a chip are put together.
type WholePart = Omit<ReadPart, 'kind' | 'gate'> & { kind: PartKind };

export interface ReadNet {
  label?: string;
  // Names of generators, probes and meters drawn on the wire.
  marks?: string[];
  // Where this wire crosses (or nearly meets) another and the reader couldn't tell whether the two
  // are joined: the same name ("X1") is on both wires.
  crossings?: string[];
  pins: ReadPin[];
}

export interface ReadSupply {
  label: string;
  volts: number;
}

// How far a picture is turned clockwise.
export type Turn = 90 | 180 | 270;

export interface Reading {
  title?: string;
  // How far the picture must be turned for the page to stand upright (read-flow.ts turns it).
  turn?: Turn;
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
  // Diodes, LEDs and zeners the reading named no leg of: which way round they go is a guess.
  unmarked?: string[];
}

export class ReadingError extends Error {}
// The picture is no schematic at all: a photo of shoes, say. Nothing about it is worth keeping.
export class NotSchematicError extends ReadingError {}

// Names of rails above ground: +VDD, +12V, VCC, VDD, VS, V+, VBAT, VIN, and as Europe writes them,
// UCC, U+ and UB.
const RAIL_ABOVE_GROUND = /^(?:\+.+|V\+|VS\+?|U\+|U(?:CC|B)\+?|V(?:CC|DD|BAT|IN|PP|BB)[A-Z0-9_]*)$/;

export const DOUBT_UNSURE = "The reading wasn't sure about this wire.";
export const DOUBT_TWO_WIRES = 'The reading put this pin on two different wires.';
export const DOUBT_CROSSING = "The reading couldn't tell whether these two lines are joined. Keep it if they meet at a dot or a T; remove it if one only crosses the other.";

const KINDS = new Set<PartKind>(PART_KINDS);
const POLARIZED = new Set<PartKind>(['capacitor-polarized', 'led', 'diode', 'zener', 'photodiode', 'phototransistor', 'microphone', 'battery']);
// Diode types printed often: small-signal, rectifier and Schottky diodes, and zeners.
const PLAIN_DIODE = /^(?:1N(?:914|4148|4448|400[1-7]|540[0-8]|581[7-9]|5711)|BA[TVWS]?\d{2,3}[A-Z]?)$/i;
const ZENER_DIODE = /^(?:1N47[2-6]\d|1N52[2-8]\d|BZ[XVT]\d+\w*|ZPD\w+|ZMM\w+)A?$/i;

// How marks on a polarized part's legs are written.
const POLARITY: Record<string, string> = {
  '+': '+', POS: '+', POSITIVE: '+',
  '-': '-', NEG: '-', NEGATIVE: '-',
  A: 'A', ANODE: 'A',
  K: 'K', C: 'K', CATHODE: 'K',
};

// A phototransistor's legs: the collector comes first, as a diode's anode does.
const COLLECTOR: Record<string, string> = { C: '+', COLLECTOR: '+', E: '-', EMITTER: '-' };

// "10uF" -> "10u", "4.7 kΩ" -> "4.7k", "10µ" -> "10u", "1 mH" -> "1m", "22U" -> "22u". Anything else is
// kept as printed so the Check screen shows exactly what was read.
export function normalizeValue(raw: string): string {
  const s = raw.trim().replace(/\s+/g, '').replace(DECIMAL_COMMA, '$1.$2').replace(/[µμ]/g, 'u').replace(UNIT, '').replace(/^\./, '0.');
  if (parseValue(s) === undefined) return raw.trim();
  return s.replace(/^(\d+(?:\.\d+)?)([UP])(\d?)$/, (_, n: string, unit: string, d: string) => `${n}${unit.toLowerCase()}${d}`);
}

interface PinPlan {
  pin?: string;
  problem?: string;
  doubt?: string;
}

// The power pin of a module drawn with another name than its board prints: VCC or 5V at the pin
// marked +, GND at the one marked -.
function powerPin(entry: CatalogEntry, label: string): CatalogPin | undefined {
  const said = normCode(label);
  const volts = supplyNamed(said);
  const type = said === '-' || said === 'G' || volts === 0 ? 'ground' : said === '+' || said === 'V' || volts === 'plus' || (typeof volts === 'number' && volts > 0) ? 'supply' : undefined;
  return entry.pins.find((p) => p.type === type);
}

// Which catalog pin a printed number and/or label means. A printed number wins over a
// label; when the label names another pin of the chip, the connection is kept but doubted. A
// label that names no pin of it at all (another maker's I1 or O1 for 1B and 1C) says nothing
// against the number.
// A module's pins have no numbers, only labels: its number on a schematic is the symbol's own.
function chipPin(ref: string, entry: CatalogEntry, number: number | undefined, label: string): PinPlan {
  if (number !== undefined && !entry.module) {
    const pin = entry.pins.find((p) => p.number === number);
    if (!pin) return { problem: `${ref} has no pin ${number}; a wire to it was left out.` };
    if (pin.type === 'nc') return { problem: `Pin ${number} of ${ref} is not connected inside the chip; a wire to it was left out.` };
    const another = (p: CatalogPin) => p !== pin && p.type !== 'nc' && (labelAgrees(label, p) || shortFor(label, p.name));
    if (label && !labelAgrees(label, pin) && entry.pins.some(another)) {
      return { pin: pin.name, doubt: `Pin ${number} is labelled ${label} on the schematic, but pin ${number} of the ${entry.id} is ${pin.name}.` };
    }
    return { pin: pin.name };
  }
  if (label) {
    const pins = entry.pins.filter((p) => p.type !== 'nc');
    const same = pins.filter((p) => sameName(label, p));
    if (same.length === 1) return { pin: same[0].name };
    const hits = pins.filter((p) => labelNames(label, p));
    if (hits.length === 1) return { pin: hits[0].name };
    const power = entry.module && powerPin(entry, label);
    if (power) return { pin: power.name };
    // Three legs have so few names that another one for the same leg (VIN for IN) is clear. On a
    // chip another name (RST for RESET), or the name written short (THRS for THRES), only proposes
    // a pin: the wire is kept and asked about, not left out.
    // On a module G is ground, never the enable pin it is on a chip.
    const other = pins.filter((p) => otherName(label, p) && !(entry.module && p.name === 'G'));
    if (other.length === 1 && entry.family) return { pin: other[0].name };
    const short = other.length ? other : pins.filter((p) => shortFor(label, p.name));
    if (short.length === 1) return { pin: short[0].name, doubt: `This pin is labelled ${label} on the schematic; it was taken for ${entry.module ? short[0].name : `${short[0].name}, pin ${short[0].number}`} of the ${entry.id}.` };
    return { problem: `Couldn't tell which pin of ${ref} "${label}" is; a wire to it was left out.` };
  }
  return { problem: `A wire to ${ref} had no pin number or label; it was left out.` };
}

// What labels that name no pin of a regulator say about its legs: a voltage is what a leg puts out,
// and 0 V (or 0V read as OV) is its ground, or on an adjustable one the leg its output is set from.
// Of two voltages the higher is what comes in. A plus (U+, V+) is where the supply comes in, a
// minus on a negative one. Labels are as normCode() writes them. Two labels for one leg, or a
// label on the side of the box where that leg isn't drawn (the input on the right, the output on
// the left), say nothing.
function regulatorLegs(entry: CatalogEntry, labels: string[], sides: ReadPart['sides']): Map<string, CatalogPin> {
  const input = entry.pins.find((p) => p.type === 'supply' || p.type === 'negative-supply');
  const output = entry.pins.find((p) => p.type === 'output');
  const zero = entry.pins.find((p) => p.type === 'ground') ?? entry.pins.find((p) => p.type === 'terminal');
  const volts = (label: string) => {
    const m = /^([+-]?)(\d+(?:[.,]\d+)?|O)V$/.exec(label);
    return m ? (m[2] === 'O' ? 0 : Number(m[2].replace(',', '.'))) * (m[1] === '-' ? -1 : 1) : undefined;
  };
  const powered = labels.filter((l) => !!volts(l)).sort((x, y) => Math.abs(volts(y)!) - Math.abs(volts(x)!));
  const supply = input?.type === 'negative-supply' ? ['-', 'U-', 'V-', '-U', '-V'] : ['+', 'U+', 'V+', '+U', '+V', 'UE', 'UIN'];
  const side = (label: string) => (['left', 'right'] as const).find((s) => Array.isArray(sides?.[s]) && sides![s]!.some((x) => normCode(String(x)) === label));
  const legs = new Map<string, CatalogPin>();
  for (const label of labels) {
    const v = volts(label);
    const pin = v === 0 ? zero : v !== undefined ? (powered.length === 2 && label === powered[0] ? input : powered.length <= 2 ? output : undefined) : supply.includes(label) ? input : undefined;
    if (!pin || (pin === input && side(label) === 'right') || (pin === output && side(label) === 'left')) continue;
    legs.set(label, pin);
  }
  const twice = new Set([...legs.values()].filter((p, i, all) => all.indexOf(p) !== i));
  for (const [label, pin] of legs) if (twice.has(pin)) legs.delete(label);
  return legs;
}

// The chip whose pins have the names and numbers drawn on a box printed without a part number: at
// least four ends both named and numbered as on it, and none that it hasn't. Chips that agree on
// every drawn pin (NE555P and TLC555CP) all build the drawing, so the first is taken.
function chipFromPins(ends: { number?: number; label: string }[], catalog: Catalog): CatalogEntry | undefined {
  if (ends.filter((e) => e.label && e.number !== undefined).length < 4) return undefined;
  const fits = (entry: CatalogEntry) =>
    !entry.module &&
    ends.every((e) => {
      if (e.number === undefined) return !e.label || entry.pins.some((p) => labelAgrees(e.label, p));
      const pin = entry.pins.find((p) => p.number === e.number);
      return !!pin && (!e.label || labelAgrees(e.label, pin));
    });
  return catalog.entries().find(fits);
}

function checkShape(raw: unknown): { parts: unknown[]; nets: unknown[]; supplies: unknown[]; title: string } {
  if (!isObject(raw)) throw new ReadingError('The reading is not an object.');
  if (raw.schematic === false) throw new NotSchematicError("This doesn't look like a schematic.");
  if (!Array.isArray(raw.parts) || raw.parts.length === 0) throw new ReadingError('No parts were read.');
  if (!Array.isArray(raw.nets)) throw new ReadingError('No wires were read.');
  return { parts: raw.parts, nets: onceEach(raw.nets), supplies: Array.isArray(raw.supplies) ? raw.supplies : [], title: text(raw.title) };
}

// A wire written twice, end for end, is one wire. It counts only when an end names one pin (a
// number, or a label such as Q): a gate's "in" takes the next free input each time, so the second
// copy would use up a gate's other input. Two wires between unlabelled legs are kept, as two
// resistors side by side have.
//
// So is a wire whose ends all lie on another wire of the same read, where one of them names one pin:
// the reading gave a node twice, the second time under the name printed at the end of its wire
// (cw1-09: the collector, R1 and R2, then again "out" with the collector and R2). Kept, it would put
// R2's second leg on the node and leave the wire its second leg is on without it. Its name and marks
// go to the wire it is part of, unless both are named differently.
function onceEach(nets: unknown[]): unknown[] {
  const seen = new Map<string, Record<string, unknown>>();
  const endKey = (p: Record<string, unknown>) => `${normRef(p.ref)}|${text(p.label).toUpperCase()}|${typeof p.number === 'number' ? p.number : ''}`;
  const namesOne = (p: Record<string, unknown>) => typeof p.number === 'number' || !['', 'IN'].includes(text(p.label).toUpperCase());
  const once = nets.flatMap((n) => {
    if (!isObject(n) || !Array.isArray(n.pins)) return [n];
    const ends = n.pins.filter(isObject);
    // A copy: a name may be given to it below.
    if (!ends.some(namesOne)) return [{ ...n }];
    const key = ends.map(endKey).sort().join(' ');
    const first = seen.get(key);
    if (!first) {
      const copy = { ...n };
      seen.set(key, copy);
      return [copy];
    }
    if (!text(first.label) && text(n.label)) first.label = n.label;
    return [];
  });
  const folded = new Set<unknown>();
  // Every end of the smaller wire matches an end of the larger, one for one.
  const within = (small: Record<string, unknown>[], large: Record<string, unknown>[]) => {
    const left = large.map(endKey);
    return small.every((p) => {
      const i = left.indexOf(endKey(p));
      if (i < 0) return false;
      left.splice(i, 1);
      return true;
    });
  };
  for (const n of once) {
    if (!isObject(n) || !Array.isArray(n.pins)) continue;
    const ends = n.pins.filter(isObject);
    if (!ends.some(namesOne)) continue;
    const size = n.pins.length;
    const into = once.find((m): m is Record<string, unknown> & { pins: unknown[] } => {
      if (m === n || folded.has(m) || !isObject(m) || !Array.isArray(m.pins) || m.pins.length <= size) return false;
      const [a, b] = [normNet(text(n.label)), normNet(text(m.label))];
      return (!a || !b || a === b) && within(ends, m.pins.filter(isObject));
    });
    if (!into) continue;
    folded.add(n);
    if (!text(into.label) && text(n.label)) into.label = n.label;
    for (const key of ['marks', 'crossings']) {
      if (Array.isArray(n[key])) into[key] = [...new Set([...(Array.isArray(into[key]) ? (into[key] as unknown[]) : []), ...(n[key] as unknown[])])];
    }
  }
  return once.filter((n) => !folded.has(n));
}

// Jacks, sockets and headers (J1, CN2) are where wires leave the board, and a breadboard has no
// place for them. Read as a switch or a chip without a known part number, they would be built as
// one. They are left out, and a wire that went to one ends at a name, so the last step shows the
// hole it goes to. So is a box with a name but no part number and no wires (a music player drawn
// beside the circuit): there is nothing to build.
const CONNECTOR_REF = /^(J|JK|CN)\d+[A-Z]?$/;
// A motor, a pump or a fan drawn in the circuit (cw2-10: the irrigation pump on the relay's
// contact) has no place on a breadboard either, and no part of ours is one. It is wired off the
// board as a connector is, and its wire ends at its name.
const LOAD = /\b(?:MOTOR|PUMP|FAN)\b/i;
// The ends of a 7-segment display: its segments, its dot and its common pins.
const DISPLAY_END = /^(?:[A-G]|DP|H|\.|COM\d*|COMMON|CA|CC)$/;
function offBoard<T extends { parts: unknown[]; nets: unknown[]; supplies: unknown[] }>(raw: T, catalog: Catalog, note: (text: string) => void): T {
  // A display whose every wire goes to an end no 7-segment display has (cw2-01: CLK, CE and RST
  // of a simulator's counter drawn on the output) is an instrument drawn on the circuit, not a
  // part: it is left out, with its wires.
  const ends = new Map<string, Record<string, unknown>[]>();
  for (const n of raw.nets) if (isObject(n) && Array.isArray(n.pins)) for (const p of n.pins) if (isObject(p)) ends.set(normRef(p.ref), [...(ends.get(normRef(p.ref)) ?? []), p]);
  const meters = raw.parts.flatMap((p) => {
    if (!isObject(p) || p.kind !== 'display' || matchPart(text(p.partNumber), catalog).entry) return [];
    const mine = ends.get(normRef(p.ref)) ?? [];
    const labels = [...new Set(mine.map((e) => text(e.label)))];
    return mine.length && mine.every((e) => typeof e.number !== 'number') && labels.every((l) => l && !DISPLAY_END.test(normCode(l))) ? [{ ref: normRef(p.ref), labels }] : [];
  });
  for (const { ref, labels } of meters) {
    note(`${ref} is drawn as a display, but its wires go to ${listed(labels)}, which no 7-segment display has. It looks like a counter or meter drawn on the circuit, so it was left out. Add it if it is a part you build.`);
  }
  if (meters.length) {
    const gone = new Set(meters.map((m) => m.ref));
    raw = {
      ...raw,
      parts: raw.parts.filter((p) => !isObject(p) || !gone.has(normRef(p.ref))),
      nets: raw.nets.map((n) => (isObject(n) && Array.isArray(n.pins) ? { ...n, pins: n.pins.filter((p) => !isObject(p) || !gone.has(normRef(p.ref))) } : n)),
    };
  }
  const wired = new Set(raw.nets.flatMap((n) => (isObject(n) && Array.isArray(n.pins) ? n.pins.map((p) => (isObject(p) ? normRef(p.ref) : '')) : [])));
  const named = raw.parts.flatMap((p) => {
    if (!isObject(p) || p.kind !== 'ic') return [];
    const ref = normRef(p.ref);
    const name = text(p.partNumber);
    const chip = /\d/.test(name) || isGateName(name) || isUnnamed(name) || !!matchPart(name, catalog).entry;
    return name && !chip && ref && !wired.has(ref) ? [{ ref, name }] : [];
  });
  if (named.length) {
    const one = named.length === 1;
    note(`${listed(named.map((d) => `${d.ref} (${d.name})`))} ${one ? 'has' : 'have'} no wires and ${one ? "isn't a part" : "aren't parts"} for the breadboard, so ${one ? 'it was' : 'they were'} left out.`);
    const gone = new Set(named.map((d) => d.ref));
    raw = { ...raw, parts: raw.parts.filter((p) => !isObject(p) || !gone.has(normRef(p.ref))) };
  }
  const loads = new Map<string, string>(); // ref -> the name printed by it
  const refs = new Set(
    raw.parts.flatMap((p) => {
      if (!isObject(p)) return [];
      const ref = normRef(p.ref);
      const box = p.kind === 'ic' && !matchPart(text(p.partNumber), catalog).entry;
      const load = box || p.kind === 'connector' ? [text(p.partNumber), text(p.value)].find((w) => LOAD.test(w)) : undefined;
      if (load && p.kind !== 'connector') loads.set(ref, load);
      return p.kind === 'connector' || load || (CONNECTOR_REF.test(ref) && (p.kind === 'switch' || box)) ? [ref] : [];
    }),
  );
  if (!refs.size) return raw;
  const supplies = new Set(['GND', 'VSS', '0V', ...raw.supplies.flatMap((s) => (isObject(s) ? [normNet(text(s.label))] : []))]);
  const away = (p: unknown): p is Record<string, unknown> => isObject(p) && refs.has(normRef(p.ref));
  // The wires of each connector that still go somewhere and aren't a supply.
  const signals = (n: unknown) => (isObject(n) && Array.isArray(n.pins) && !supplies.has(normNet(text(n.label))) && n.pins.some((p) => !away(p)) ? n.pins.filter(away) : []);
  const count = new Map<string, number>();
  for (const n of raw.nets) for (const ref of new Set(signals(n).map((p) => normRef(p.ref)))) count.set(ref, (count.get(ref) ?? 0) + 1);
  const names: string[] = [];
  const nets = raw.nets.map((n) => {
    if (!isObject(n) || !Array.isArray(n.pins) || !n.pins.some(away)) return n;
    const pins = n.pins.filter((p) => !away(p));
    const [first] = signals(n);
    if (!first) return { ...n, pins };
    const ref = normRef(first.ref);
    const pin = text(first.label) || (typeof first.number === 'number' ? `pin ${first.number}` : '');
    const label = text(n.label) || (count.get(ref)! > 1 && pin ? `${ref} ${pin}` : ref);
    names.push(label);
    return { ...n, label, pins };
  });
  const jacks = [...refs].filter((r) => !loads.has(r));
  const motors = [...loads].map(([ref, name]) => `${ref} (${name})`);
  const what = [
    ...(jacks.length ? [`${listed(jacks)} ${jacks.length === 1 ? 'is a jack or connector' : 'are jacks or connectors'}`] : []),
    ...(motors.length ? [`${listed(motors)} ${motors.length === 1 ? 'is a motor or pump' : 'are motors or pumps'}`] : []),
  ];
  const one = refs.size === 1;
  note(`${what.join(', and ')}, so ${one ? 'it stays' : 'they stay'} off the breadboard.${names.length ? ` "Connect your signals" shows where ${listed(names)} go${names.length === 1 ? 'es' : ''}.` : ''}`);
  return { ...raw, parts: raw.parts.filter((p) => !away(p)), nets };
}

// A wire that ends at an arrow saying where it goes: "TO PIN6" is pin 6 of the same chip, and
// "TO V+" is the wire named V+.
function arrowsTo<T extends { parts: unknown[]; nets: unknown[]; supplies: unknown[] }>(raw: T, note: (text: string) => void): T {
  type RawNet = Record<string, unknown> & { pins: unknown[] };
  const TO = /^TO(?:\s+|(?=[+-]))(.+)$/i;
  const nets: RawNet[] = raw.nets.filter((n): n is RawNet => isObject(n) && Array.isArray(n.pins)).map((n) => ({ ...n, pins: [...n.pins] }));
  const chips = new Set(raw.parts.flatMap((p) => (isObject(p) && p.kind === 'ic' ? [normRef(p.ref)] : [])));
  const gone = new Set<RawNet>();
  const list = (n: RawNet, key: string) => (Array.isArray(n[key]) ? (n[key] as unknown[]) : []);
  const into = (from: RawNet, to: RawNet) => {
    to.pins.push(...from.pins);
    for (const key of ['crossings', 'marks']) if (list(from, key).length) to[key] = [...list(to, key), ...list(from, key)];
    gone.add(from);
  };
  const other = (net: RawNet, ok: (n: RawNet) => boolean) => nets.find((n) => n !== net && !gone.has(n) && ok(n));
  for (const net of nets) {
    const said = text(net.label);
    const pin = /^TO\s*PIN\s*(\d+)$/i.exec(said);
    if (pin) {
      const here = [...new Set(net.pins.flatMap((p) => (isObject(p) && chips.has(normRef(p.ref)) ? [normRef(p.ref)] : [])))];
      const ref = here.length === 1 ? here[0] : here.length === 0 && chips.size === 1 ? [...chips][0] : undefined;
      if (!ref) continue;
      const number = Number(pin[1]);
      delete net.label;
      const there = other(net, (n) => n.pins.some((p) => isObject(p) && normRef(p.ref) === ref && (p.number === number || text(p.label) === pin[1])));
      if (there) into(net, there);
      else net.pins.push({ ref, number });
      note(`"${said}" is read as a wire to ${ref} pin ${number}.`);
      continue;
    }
    const to = TO.exec(said);
    if (!to) continue;
    net.label = to[1];
    const there = other(net, (n) => normNet(text(n.label)) === normNet(to[1]));
    if (there) into(net, there);
  }
  const supplies = raw.supplies.map((s) => (isObject(s) && TO.test(text(s.label)) ? { ...s, label: TO.exec(text(s.label))![1] } : s));
  return { ...raw, nets: nets.filter((n) => !gone.has(n)), supplies };
}

// A logic drawing marks its supply "1(VCC)" and its ground "0(GND)": logic high and low, not
// volts. A supply read as 1 V on a page of logic chips that all need more, and all run on 5 V,
// is 5 V.
function logicHigh<T extends { parts: unknown[]; supplies: unknown[] }>(raw: T, catalog: Catalog, flag: (text: string) => void): T {
  const chips = new Set<CatalogEntry>();
  for (const p of raw.parts) {
    const printed = isObject(p) ? text(p.partNumber) : '';
    const entry = printed ? (markedPart(printed, catalog).entry ?? usualChip(printed, catalog)) : undefined;
    if (entry?.limits?.supplyVolts?.min !== undefined) chips.add(entry);
  }
  const runOn5 = (e: CatalogEntry) => {
    const { min = 0, max } = e.limits!.supplyVolts!;
    return min > 1 && min <= 5 && max >= 5;
  };
  if (![...chips].some(isLogicChip) || ![...chips].every(runOn5)) return raw;
  const supplies = raw.supplies.map((s) => {
    const name = isObject(s) ? normNet(text(s.label)) : '';
    if (!isObject(s) || s.volts !== 1 || !name) return s;
    const ids = [...chips].map((e) => e.id);
    flag(`${name} was read as 1 V, but on a logic drawing a 1 means high, not 1 V. ${listed(ids)} ${ids.length === 1 ? 'runs' : 'run'} on 5 V, so ${name} is +5 V. Check it.`);
    return { ...s, volts: 5 };
  });
  return { ...raw, supplies };
}

// `photo` is the size of the picture, when known: positions in an answer run from 0 to 1000
// both across and down, whatever its proportions.
export function checkReading(raw: unknown, catalog: Catalog, photo?: { width: number; height: number }): ReadingResult {
  const notes: string[] = [];
  const doubts: Doubt[] = [];
  let unclear = 0;
  const flag = (text: string) => {
    notes.push(text);
    unclear++;
  };
  const whole = checkShape(raw);
  const asDrawn = logicHigh(offBoard(arrowsTo(whole, (t) => notes.push(t)), catalog, (t) => notes.push(t)), catalog, flag);

  // Transistors, buttons and the like become their catalog parts, and gates and op-amps drawn
  // one by one the chips they are part of.
  const devices = resolveDevices(asDrawn, catalog, { flag, note: (t) => notes.push(t) });
  const shape = groupSymbols(devices, catalog, { flag, note: (t) => notes.push(t) });

  // Parts. The ends drawn at each part, which can name a chip printed without a part number.
  const drawnAt = new Map<string, { number?: number; label: string }[]>();
  for (const n of shape.nets) {
    if (!isObject(n) || !Array.isArray(n.pins)) continue;
    for (const p of n.pins) {
      if (!isObject(p)) continue;
      const number = typeof p.number === 'number' && Number.isInteger(p.number) ? p.number : undefined;
      drawnAt.set(normRef(p.ref), [...(drawnAt.get(normRef(p.ref)) ?? []), { number, label: text(p.label) }]);
    }
  }
  const parts: Part[] = [];
  const read = new Map<string, WholePart>();
  const entries = new Map<string, CatalogEntry>();
  const shownAs = new Map<string, { refs: string[]; printed: string; entry: CatalogEntry }>();
  const unknown = new Map<string, string[]>();
  let skipped = 0;
  for (const item of shape.parts) {
    // A regulator or a sensor is drawn as a box, like a chip.
    const said = isObject(item) ? item.kind : undefined;
    const kind = (said === 'regulator' || said === 'sensor' ? 'ic' : said) as PartKind;
    if (!isObject(item) || !KINDS.has(kind) || !normRef(item.ref)) {
      skipped++;
      continue;
    }
    let ref = normRef(item.ref);
    const ends = read.has(ref) ? [] : (drawnAt.get(ref) ?? []);
    if (read.has(ref)) {
      const prefix = ref.replace(/\d+$/, '') || 'X';
      let n = 1;
      while (read.has(`${prefix}${n}`)) n++;
      flag(`Two parts were both read as ${ref}; the second one is now ${prefix}${n}.`);
      ref = `${prefix}${n}`;
    }
    const part: WholePart = {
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
      // A transistor or the like is named by devices.ts already: "CD4007 MOSFET" is one MOSFET of a CD4007, not the chip.
      const found = (devices.symbols.has(ref) ? matchPart : markedPart)(part.partNumber ?? '', catalog);
      const usual = found.entry || !part.partNumber ? undefined : usualChip(part.partNumber, catalog);
      const byPins = found.entry || part.partNumber ? undefined : chipFromPins(ends, catalog);
      const entry = found.entry ?? usual ?? byPins;
      const widened = found.widened;
      if (usual) flag(`${ref} is marked "${part.partNumber}" with no part number, so it is built with the ${usual.id}, the usual ${usual.description.toLowerCase()}. If yours is another chip, change it.`);
      if (byPins) flag(`No part number was read for ${ref}, but its pins are named and numbered as on the ${byPins.id}, so it is built with that. If yours is another chip, change it.`);
      if (entry) {
        out.part = entry.id;
        entries.set(ref, entry);
        if (part.value) out.value = normalizeValue(part.value);
        if (widened) shownAs.set(`${part.partNumber}\n${entry.id}`, { refs: [...(shownAs.get(`${part.partNumber}\n${entry.id}`)?.refs ?? []), ref], printed: part.partNumber!, entry });
      } else {
        if (part.partNumber) out.part = part.partNumber;
        if (part.partNumber) unknown.set(part.partNumber, [...(unknown.get(part.partNumber) ?? []), ref]);
        else if (regulatorBox([...new Set(ends.map((e) => e.label))])) flag(`No part number was read for ${ref}. Its legs are those of a voltage regulator, and each type has its own leg order, so pick the one you have.`);
        else flag(`No part number was read for ${ref}, so it can't be built until you add one.`);
      }
      if (part.unsure && part.partNumber) flag(`The part number of ${ref} was hard to read (read as ${part.partNumber}). Check it.`);
    } else {
      // The type printed by a diode (1N4148) is its value, also where the reading gave it as a part number.
      if (!part.value && (kind === 'diode' || kind === 'zener' || kind === 'photodiode')) part.value = part.partNumber;
      // A resistor marked only with its colour bands has the value they spell.
      const bands = kind === 'resistor' && part.value ? bandsValue(part.value) : undefined;
      if (bands) notes.push(`${ref} is marked with colour bands (${part.value}), which spell ${bands}.`);
      if (part.value) {
        const printed = kind === 'capacitor' || kind === 'capacitor-polarized' ? capacitorValue(part.value) : kind === 'resistor' ? (bands ?? resistorValue(part.value)) : part.value;
        out.value = kind === 'led' ? printed.toLowerCase() : normalizeValue(printed);
        if (part.unsure) flag(`The value of ${ref} was hard to read (read as ${part.value}). Check it.`);
      }
      // That type tells a diode from a zener better than the bar drawn on it does.
      const marked = kind === 'zener' && PLAIN_DIODE.test(out.value ?? '') ? 'diode' : kind === 'diode' && ZENER_DIODE.test(out.value ?? '') ? 'zener' : undefined;
      if (marked) {
        out.kind = part.kind = marked;
        notes.push(`${ref} is marked ${out.value}, which is a ${marked === 'zener' ? 'zener diode' : 'plain diode'}, so it is shown as one.`);
      }
    }
    parts.push(out);
  }
  for (const { refs, printed, entry } of shownAs.values()) {
    const one = refs.length === 1;
    notes.push(`${listed(refs)} ${one ? 'was' : 'were'} read as ${printed}; ${one ? 'it is' : 'they are'} shown as the ${entry.id} (${entry.package.type}-${entry.package.pins}) from our parts list.`);
  }
  for (const [name, refs] of unknown) {
    if (isUnnamed(name)) flag(`${listed(refs)} ${refs.length === 1 ? 'has' : 'have'} no part number on the schematic. Each type of ${name} has its own leg order, so pick the one you have.`);
    else if (isGateName(name)) {
      const one = refs.length === 1;
      flag(`${listed(refs)} ${one ? `${/^[aeiou]/i.test(name) ? 'is an' : 'is a'} ${name}` : `are ${name}s`} with no part number on the schematic. Pick the chip you have to build ${one ? 'it' : 'them'}.`);
    }
    else {
      // A number one off a part of the kind drawn (a transistor, a gate) is proposed and asked about.
      const symbol = devices.symbols.get(refs[0]);
      const gate = shape.units.get(refs[0])?.[0]?.gate;
      const near = symbol || gate ? nearPart(name, catalog, (e) => (symbol ? symbolOf(e) === symbol : !!e.gate && drawnAs(e.gate) === gate)) : undefined;
      if (near) flag(nearNote(refs, name, near.id));
      else flag(`${listed(refs)} (${name}) ${refs.length === 1 ? 'is' : 'are'} not in our parts list yet, so ${refs.length === 1 ? 'it' : 'they'} can't be built.`);
    }
  }
  if (skipped) flag(`${skipped} part${skipped === 1 ? ' was' : 's were'} described too poorly to use and left out.`);
  if (parts.length === 0) throw new ReadingError('None of the parts could be used.');

  // Wire ends. Chip pins resolve right away; legs of two-terminal parts are handed out
  // once every marked leg is known, so a marked "+" fixes which leg the other wire is on.
  type End = { net: number; ref: string; pin?: string; mark?: string; unsure: boolean };
  const ends: End[] = [];
  // Ends at a chip whose label names none of its pins, or that have neither a number nor a label.
  const unnamed: { net: number; ref: string; label: string; unsure: boolean; problem: string }[] = [];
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
        if (plan.problem && number === undefined) {
          unnamed.push({ net: netIndex, ref, label, unsure, problem: plan.problem });
          continue;
        }
        if (plan.problem) flag(plan.problem);
        if (plan.pin) ends.push({ net: netIndex, ref, pin: plan.pin, unsure: unsure || !!plan.doubt, mark: plan.doubt });
      } else {
        ends.push({ net: netIndex, ref, mark: (label || (number !== undefined ? String(number) : '')).toUpperCase(), unsure });
      }
    }
  });

  // Ends at a chip whose label names no pin of it. On a regulator the label can say what the leg
  // does (regulatorLegs()); where that names every leg of it, it is built so, with a note. A leg
  // left over where one pin of the chip is left too is taken for that pin, and the wire is asked
  // about, as is every leg of that chip named by what it does. Any other end is left out.
  for (const ref of new Set(unnamed.map((u) => u.ref))) {
    const entry = entries.get(ref)!;
    const mine = unnamed.filter((u) => u.ref === ref);
    const printed = new Map(mine.map((u) => [normCode(u.label), u.label]));
    const labels = [...printed.keys()];
    const named = new Set(ends.filter((e) => e.ref === ref).map((e) => e.pin));
    const roles = entry.family === 'regulator' ? regulatorLegs(entry, labels.filter(Boolean), read.get(ref)!.sides) : new Map<string, CatalogPin>();
    for (const [label, pin] of roles) if (named.has(pin.name)) roles.delete(label);
    const free = entry.pins.filter((p) => p.type !== 'nc' && !named.has(p.name) && ![...roles.values()].includes(p));
    const left = labels.filter((l) => !roles.has(l));
    const guess = left.length === 1 && free.length === 1 ? free[0] : undefined;
    const plain = left.length === 0 && free.length === 0;
    for (const u of mine) {
      const label = normCode(u.label);
      const pin = roles.get(label) ?? (label === left[0] ? guess : undefined);
      if (!pin) {
        flag(u.problem);
        continue;
      }
      const what = u.label ? `This pin is labelled ${u.label} on the schematic` : `This wire to ${ref} has no pin number or label`;
      const mark = plain ? undefined : `${what}; it was taken for ${entry.module ? pin.name : `${pin.name}, pin ${pin.number}`} of the ${entry.id}.`;
      ends.push({ net: u.net, ref, pin: pin.name, unsure: u.unsure || !plain, mark });
    }
    if (plain && roles.size) {
      const one = roles.size === 1;
      notes.push(`${one ? 'A leg' : 'Legs'} of ${ref} ${one ? 'is' : 'are'} labelled ${listed([...roles.keys()].map((l) => printed.get(l)!))} on the schematic, so ${one ? 'it was' : 'they were'} taken for its ${listed([...roles.values()].map((p) => p.name))}. Check ${one ? 'it' : 'them'}.`);
    }
  }

  // A pin number written twice on a chip, once on a supply wire, while a power pin of that kind is
  // drawn nowhere: that end is the undrawn pin, as a 555 drawn with "4" twice and no 8 has its VCC
  // pin on the supply. It is asked about. Any other pin on two wires joins them below, and that
  // join is asked about.
  const volts = new Map(shape.supplies.flatMap((s) => (isObject(s) && typeof s.volts === 'number' ? [[normNet(text(s.label)), s.volts] as const] : [])));
  const railOf = (net: number, besides: End[]): PinType | undefined => {
    for (const e of ends) {
      if (e.net !== net || besides.includes(e)) continue;
      const pin = e.pin === undefined ? undefined : entries.get(e.ref)?.pins.find((p) => p.name === e.pin);
      if (pin && isPower(pin)) return pin.type;
      if (read.get(e.ref)!.kind === 'battery' && (e.mark === '+' || e.mark === '-')) return e.mark === '+' ? 'supply' : 'ground';
    }
    const label = netLabels[net];
    const v = volts.get(label);
    if (v !== undefined) return v > 0 ? 'supply' : v < 0 ? 'negative-supply' : 'ground';
    if (['GND', '0V', 'VSS'].includes(label)) return 'ground';
    if (['VCC', 'VDD', 'V+'].includes(label) || /^\+\d/.test(label)) return 'supply';
    if (['VEE', 'V-'].includes(label) || /^-\d/.test(label)) return 'negative-supply';
    return undefined;
  };
  for (const [ref, entry] of entries) {
    const mine = ends.filter((e) => e.ref === ref);
    const undrawn = entry.pins.filter((p) => isPower(p) && !mine.some((e) => e.pin === p.name));
    for (const pin of entry.pins) {
      const on = mine.filter((e) => e.pin === pin.name);
      const wires = [...new Set(on.map((e) => e.net))];
      if (wires.length !== 2) continue;
      const fits = wires.flatMap((net) => {
        const rail = railOf(net, on);
        return undrawn.filter((p) => p.type === rail).map((p) => ({ net, p }));
      });
      if (fits.length !== 1) continue;
      const { net, p } = fits[0];
      undrawn.splice(undrawn.indexOf(p), 1);
      for (const e of on) {
        if (e.net !== net) continue;
        e.pin = p.name;
        e.unsure = true;
        e.mark = `Pin ${pin.number} of ${ref} is written twice on the schematic and pin ${p.number} nowhere, so the ${pin.number} on this wire was taken for pin ${p.number} (${p.name}).`;
      }
    }
  }

  // Hand out the legs of two-terminal parts.
  const twoLegged = new Map<string, End[]>();
  const unmarkedRefs: string[] = [];
  for (const e of ends) {
    if (read.get(e.ref)!.kind === 'ic') continue;
    twoLegged.set(e.ref, [...(twoLegged.get(e.ref) ?? []), e]);
  }
  for (const [ref, list] of twoLegged) {
    const kind = read.get(ref)!.kind;
    const legs = GENERIC_PINS[kind]!;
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
      const mark = kind === 'phototransistor' ? COLLECTOR[e.mark ?? ''] : POLARIZED.has(kind) ? POLARITY[e.mark ?? ''] : ['1', '2'].includes(e.mark ?? '') ? e.mark : undefined;
      const leg = mark === '+' || mark === 'A' ? legs[0] : mark === '-' || mark === 'K' ? legs[1] : mark;
      if (leg && legs.includes(leg)) {
        e.pin = leg;
        taken.add(leg);
      }
    }
    const unmarked = unique.filter((e) => !e.pin);
    if (POLARIZED.has(kind) && unmarked.length === 2) {
      if (kind === 'diode' || kind === 'led' || kind === 'zener') unmarkedRefs.push(ref);
      flag(`The ${kind === 'capacitor-polarized' || kind === 'microphone' || kind === 'battery' ? '+' : kind === 'phototransistor' ? 'collector' : 'anode'} leg of ${ref} wasn't marked on the schematic. Check which way round it goes.`);
    }
    for (const e of unmarked) {
      const free = legs.find((l) => !taken.has(l));
      if (!free) continue;
      e.pin = free;
      taken.add(free);
    }
    for (const e of list) if (!unique.includes(e)) e.pin = undefined;
  }

  // Two ground symbols are one ground, also when they were read as two wires.
  const supplyLabels = new Set(['GND', 'VSS', '0V', ...shape.supplies.flatMap((s) => (isObject(s) ? [normNet(text(s.label))] : []))]);

  // Lines the reader couldn't tell were joined where they cross: the same crossing name on two
  // wires. They are joined here and the join is doubted below, so the student says which it is.
  // Each join hangs one wire (with whatever already hangs off it) off the other, and removing the
  // join takes exactly that away again. A supply never leaves, and two supplies are never joined.
  const pinsOn = (net: number) => [...new Set(ends.filter((e) => e.net === net && e.pin).map((e) => `${e.ref}.${e.pin}`))];
  const hangsOff = new Map<number, number>();
  const top = (net: number) => {
    while (hangsOff.has(net)) net = hangsOff.get(net)!;
    return net;
  };
  const under = (root: number) =>
    shape.nets.flatMap((_, net) => {
      for (let at: number | undefined = net; at !== undefined; at = hangsOff.get(at)) if (at === root) return [net];
      return [];
    });
  const byName = new Map<string, number[]>();
  shape.nets.forEach((item, net) => {
    if (!isObject(item) || !Array.isArray(item.crossings)) return;
    for (const name of new Set(item.crossings.map(normRef).filter(Boolean))) byName.set(name, [...(byName.get(name) ?? []), net]);
  });
  const crossed: { near: number; far: number; away: number }[] = [];
  for (const [first, ...rest] of byName.values()) {
    for (const other of rest) {
      const x = top(first);
      const y = top(other);
      if (x === y) continue;
      const weigh = (root: number) => {
        const list = under(root);
        return { supply: list.some((n) => supplyLabels.has(netLabels[n])), named: list.some((n) => !!netLabels[n]), pins: [...new Set(list.flatMap(pinsOn))].sort() };
      };
      const a = weigh(x);
      const b = weigh(y);
      if ((a.supply && b.supply) || !a.pins.length || !b.pins.length) continue;
      // The wire that stays: a supply, else a named wire, else the one with more pins.
      const xStays = a.supply !== b.supply ? a.supply : a.named !== b.named ? a.named : a.pins.length !== b.pins.length ? a.pins.length > b.pins.length : a.pins[0] < b.pins[0];
      hangsOff.set(xStays ? y : x, xStays ? x : y);
      crossed.push(xStays ? { near: first, far: other, away: y } : { near: other, far: first, away: x });
    }
  }

  // Nets. A pin the reading put on two wires joins them, and that join is doubted.
  const nets: { name: string; pins: string[]; printed?: string }[] = [];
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
    const mine = ends.filter((e) => top(e.net) === netIndex && e.pin);
    const pins = [...new Set(mine.map((e) => `${e.ref}.${e.pin}`))];
    if (pins.length === 0) return;
    const shared = pins.find((p) => netOf.has(p));
    let target: number;
    if (shared !== undefined) {
      target = netOf.get(shared)!;
      const added = pins.filter((p) => !netOf.has(p));
      if (added.length) doubts.push({ pins: [shared, added[0]], note: DOUBT_TWO_WIRES, away: added });
    } else {
      const label = netLabels[netIndex];
      target = supplyLabels.has(label) ? nets.findIndex((n) => n.name === label) : -1;
      if (target < 0) {
        target = nets.length;
        nets.push({ name: nameFor(label), pins: [] });
      }
    }
    const item = shape.nets[netIndex];
    if (isObject(item) && text(item.label)) nets[target].printed ??= text(item.label);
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
  for (const { near, far, away } of crossed) {
    const leaving = new Set(under(away).flatMap(pinsOn));
    const from = pinsOn(near).find((p) => !leaving.has(p));
    const to = pinsOn(far).find((p) => leaving.has(p));
    if (!from || !to || netOf.get(from) !== netOf.get(to)) continue;
    const net = nets[netOf.get(from)!];
    const gone = net.pins.filter((p) => leaving.has(p));
    if (gone.length < net.pins.length) doubts.push({ pins: [from, to], note: DOUBT_CROSSING, away: gone });
  }

  // Supplies. Ground is 0 V by definition, even when the reading didn't list it.
  const supplies: Supply[] = [];
  for (const item of shape.supplies) {
    if (!isObject(item)) continue;
    const label = normNet(text(item.label));
    const volts = item.volts;
    if (!label || typeof volts !== 'number' || !Number.isFinite(volts)) continue;
    // A rail named as one above ground (+VDD, VCC) read as 0 V had no voltage printed, and the
    // reading had to give a number. It is no supply, so it isn't joined to ground.
    if (volts === 0 && RAIL_ABOVE_GROUND.test(label)) {
      flag(`${label} has no voltage on the schematic, so it isn't taken for a supply.`);
      continue;
    }
    if (isVoltRange(text(item.label))) {
      notes.push(`${text(item.label)} is a range, not one voltage, so it isn't taken for a supply.`);
      continue;
    }
    if (!nets.some((n) => n.name === label)) {
      flag(`The supply ${label} isn't joined to any wire that was read.`);
      continue;
    }
    if (!supplies.some((s) => s.net === label)) supplies.push({ net: label, volts });
  }
  // What a regulator makes is not a supply of its own, even when its wire has a voltage printed
  // on it.
  for (const s of [...supplies]) {
    const from = nets.find((n) => n.name === s.net)?.pins.find((id) => {
      const ref = id.slice(0, id.indexOf('.'));
      const entry = entries.get(ref);
      return entry?.family === 'regulator' && entry.pins.some((p) => p.type === 'output' && `${ref}.${p.name}` === id);
    });
    if (!from || s.volts === 0) continue;
    supplies.splice(supplies.indexOf(s), 1);
    notes.push(`${s.net} comes out of ${from.slice(0, from.indexOf('.'))}, so it needs no supply of its own.`);
  }
  for (const ground of ['GND', 'VSS', '0V']) {
    if (nets.some((n) => n.name === ground) && !supplies.some((s) => s.net === ground)) supplies.push({ net: ground, volts: 0 });
  }

  // Simulators give every chip its own supply symbol. The same voltage comes from the same
  // supply on the bench, so those are one.
  const joined = new Map<string, string[]>();
  for (const s of [...supplies]) {
    const first = supplies.find((x) => x.volts === s.volts)!;
    if (first === s) continue;
    const into = nets.find((n) => n.name === first.net)!;
    const from = nets.find((n) => n.name === s.net)!;
    into.pins.push(...from.pins);
    nets.splice(nets.indexOf(from), 1);
    supplies.splice(supplies.indexOf(s), 1);
    joined.set(first.net, [...(joined.get(first.net) ?? [first.net]), s.net]);
  }
  if (joined.size) {
    const list = [...joined].map(([net, names]) => {
      const { volts } = supplies.find((s) => s.net === net)!;
      return `${names.join(', ')} (${volts > 0 ? '+' : ''}${volts} V)`;
    });
    notes.push(`Supplies with the same voltage are joined into one: ${list.join('; ')}.`);
  }

  // A chip drawn as a box whose power pins aren't drawn gets them, as a chip drawn gate by gate
  // does: logic diagrams leave them out, and KiCad hides them on its 74xx symbols. Only from
  // supplies the drawing has.
  const powered = new Map<string, { refs: string[]; pins: number }>();
  for (const [ref, entry] of supplies.length ? entries : []) {
    if (entry.family) continue;
    const plan = powerFor(entry, (p) => nets.some((n) => n.pins.includes(`${ref}.${p.name}`)), supplies, 'GND');
    if (!plan.joins.length) continue;
    if (plan.added) supplies.push(plan.added);
    for (const { pin, net } of plan.joins) {
      const at = nets.find((n) => n.name === net);
      if (at) at.pins.push(`${ref}.${pin.name}`);
      else nets.push({ name: net, pins: [`${ref}.${pin.name}`] });
      if (net === 'GND' && !supplies.some((x) => x.volts === 0)) supplies.push({ net: 'GND', volts: 0 });
    }
    powered.set(plan.how, { refs: [...(powered.get(plan.how)?.refs ?? []), ref], pins: plan.joins.length });
  }
  for (const [how, { refs, pins }] of powered) {
    const many = pins > 1 || refs.length > 1;
    notes.push(`The power ${many ? 'pins' : 'pin'} of ${listed(refs)} ${many ? "aren't" : "isn't"} drawn: ${how}.`);
  }

  // Names printed at wires (A, VIN, OUT): where the circuit meets switches, signals and meters.
  // A wire with one pin, or with nothing but chip inputs on it, still waits for something.
  const pinOf = (id: string) => {
    const dot = id.indexOf('.');
    return { ref: id.slice(0, dot), pin: entries.get(id.slice(0, dot))?.pins.find((x) => x.name === id.slice(dot + 1)) };
  };
  const terminals = nets
    .filter((n) => n.printed && !supplies.some((s) => s.net === n.name))
    .map((n) => ({ name: n.printed!, pin: n.pins.find((id) => pinOf(id).pin?.type === 'output' || id.endsWith('.OUT')) ?? n.pins[0] }));
  // Generators, probes and meters: where the student's own instruments go.
  shape.nets.forEach((item, netIndex) => {
    if (!isObject(item) || !Array.isArray(item.marks)) return;
    const pin = ends.find((e) => e.net === netIndex && e.pin);
    if (!pin) return;
    for (const mark of item.marks.map(text)) {
      if (mark && !terminals.some((t) => t.name === mark && netOf.get(t.pin) === netOf.get(`${pin.ref}.${pin.pin}`))) terminals.push({ name: mark, pin: `${pin.ref}.${pin.pin}` });
    }
  });
  const open = terminals.filter((t) => {
    const ref = t.pin.slice(0, t.pin.indexOf('.'));
    if (read.get(ref)?.kind === 'ic' && !entries.has(ref)) return false;
    const pins = nets.find((n) => n.pins.includes(t.pin))?.pins ?? [];
    return pins.length === 1 || pins.every((id) => pinOf(id).pin?.type === 'input');
  });
  if (open.length) {
    const where = open.map(({ name, pin }) => {
      const at = pinOf(pin);
      if (at.pin && entries.get(at.ref)?.family) return `${name} is leg ${at.pin.name} of ${at.ref}`;
      return `${name} is ${at.pin ? `${at.ref} pin ${at.pin.number}` : `the free leg of ${at.ref}`}`;
    });
    notes.push(`Open ends, for your switches and meter: ${where.join(', ')}.`);
  }

  const kept: Net[] = nets.filter((n) => n.pins.length >= 2 || supplies.some((s) => s.net === n.name)).map(({ name, pins }) => ({ name, pins }));
  const keptPins = new Set(kept.flatMap((n) => n.pins));
  const keptDoubts = doubts.filter((d) => d.pins.every((p) => keptPins.has(p)));

  const circuit: Circuit = {
    format: CIRCUIT_FORMAT,
    title: asDrawn.title || 'Your circuit',
    supplies,
    parts,
    nets: kept,
    ...(terminals.length ? { terminals } : {}),
    layout: layoutFrom([...read.values()], entries, shape.units, devices.symbols, photo ? photo.height / photo.width : 1, kept, supplies),
    ...(keptDoubts.length ? { doubts: keptDoubts } : {}),
  };
  const runsOn = powerOf(circuit) ? undefined : powerSaid(whole);
  return {
    circuit: runsOn ? { ...circuit, runsOn } : circuit,
    notes,
    unclear,
    ...(unmarkedRefs.length ? { unmarked: unmarkedRefs } : {}),
  };
}

// Which way a two-legged part lies in the photo, where the reading didn't say: along the line from
// where the wire of its first leg goes to where that of its second goes, as far as the photo shows
// (the middle of the other parts on each; a little above the part for a supply, below it for ground).
// Upright where that line is steeper than flat, its first leg at the end its wire goes to (its turn
// as SchematicLayout has it). Undefined where neither wire goes anywhere the photo shows.
function turnFrom(part: WholePart, parts: WholePart[], nets: Net[], supplies: Supply[], tall: number): 0 | 90 | 180 | 270 | undefined {
  const names = GENERIC_PINS[part.kind];
  if (!names || part.kind === 'ic' || (part.x === 500 && part.y === 500)) return undefined;
  const at = new Map(parts.filter((p) => p.x !== 500 || p.y !== 500).map((p) => [p.ref, { x: p.x, y: p.y * tall }]));
  const ways = names.map((name) => {
    const net = nets.find((n) => n.pins.includes(`${part.ref}.${name}`));
    if (!net) return undefined;
    const supply = supplies.find((x) => x.net === net.name);
    if (supply) return { x: 0, y: supply.volts > 0 ? -SUPPLY_NEAR : SUPPLY_NEAR };
    const others = net.pins.filter((id) => !id.startsWith(`${part.ref}.`)).flatMap((id) => at.get(id.slice(0, id.indexOf('.'))) ?? []);
    if (!others.length) return undefined;
    return { x: others.reduce((t, p) => t + p.x, 0) / others.length - part.x, y: others.reduce((t, p) => t + p.y, 0) / others.length - part.y * tall };
  });
  if (!ways[0] && !ways[1]) return undefined;
  const [a, b] = [ways[0] ?? { x: 0, y: 0 }, ways[1] ?? { x: 0, y: 0 }];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  if (!dx && !dy) return undefined;
  return Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? 90 : 270) : dx >= 0 ? 0 : 180;
}
// How far from a part a supply's end is taken to be, of the photo's 1000 (turnFrom).
const SUPPLY_NEAR = 40;

// Image positions (0 to 1000) to schematic units on a 10-unit grid, keeping the student's
// arrangement. No two symbols land on top of each other (places.ts). Two-legged parts the reading
// gave no turn are turned the way their wires go (turnFrom), and those whose wires nearly line up are
// lined up (straighten).
function layoutFrom(parts: WholePart[], entries: Map<string, CatalogEntry>, units: Map<string, DrawnUnit[]>, symbols: Map<string, DeviceSymbol>, tall: number, nets: Net[], supplies: Supply[]): SchematicLayout {
  const turns = new Map(parts.map((p) => [p, p.rotation ?? turnFrom(p, parts, nets, supplies, tall)]));
  const seen: NonNullable<SchematicLayout['seen']> = {};
  const layout: SchematicLayout = { parts: {}, seen };
  // Which pins of a chip the reading saw drawn on which side of it.
  const readSides = (part: WholePart): Partial<Record<Side, string[]>> | undefined => {
    const entry = entries.get(part.ref);
    if (!entry || !part.sides) return undefined;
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
    return Object.keys(sides).length ? sides : undefined;
  };
  const room = (p: WholePart): Room => (symbols.has(p.ref) && symbols.get(p.ref) !== 'display' ? 'gate' : p.kind === 'ic' ? 'chip' : turns.get(p) === 90 || turns.get(p) === 270 ? 'upright' : 'flat');
  const box = (p: WholePart) => {
    const entry = entries.get(p.ref);
    return entry && room(p) === 'chip' ? { sides: sideCounts(entry.pins, readSides(p), entry.family === 'controller') } : {};
  };
  const pieces = parts.map((p): Piece[] => units.get(p.ref)?.map((u) => ({ x: u.x, y: u.y, room: u.gate ? 'gate' : 'chip' })) ?? [{ x: p.x, y: p.y, room: room(p), ...box(p) }]);
  const scale = scaleFor(pieces.flat(), tall);
  layout.scale = scale;
  // Each symbol where it was, then moved apart from the others.
  const first = firstPlaces(pieces.flat(), scale).places;
  const legs = parts.flatMap((p, i): (Legs | undefined)[] => pieces[i].map(() => (units.has(p.ref) ? undefined : legsOf(p.ref, p.kind, turns.get(p)))));
  const places = straighten(pieces.flat(), first, legs, wiresOf(nets, supplies));
  const placed = new Map(parts.map((p, i) => [p, places.splice(0, pieces[i].length)]));
  const spot = (part: WholePart, i = 0) => placed.get(part)![i];
  for (const part of parts) {
    const drawn = units.get(part.ref);
    // The middle of the photo is what a part without a position was given.
    const spots = drawn ?? [part];
    if (spots.every((p) => p.x !== 500 || p.y !== 500)) seen[part.ref] = spots.map(({ x, y }) => ({ x, y }));
    if (drawn) {
      // Drawn piece by piece; the chip itself is in the middle of them.
      (layout.units ??= {})[part.ref] = drawn.map((d, i) => ({ unit: d.unit, ...(d.gate ? { gate: d.gate } : {}), ...spot(part, i), ...(d.rotation ? { rot: d.rotation } : {}) }));
      layout.parts[part.ref] = onGrid(part, scale);
      continue;
    }
    const turn = turns.get(part);
    layout.parts[part.ref] = { ...spot(part), ...(turn ? { rot: turn } : {}) };
    const symbol = symbols.get(part.ref);
    if (symbol) (layout.symbols ??= {})[part.ref] = symbol;
    const sides = readSides(part);
    if (sides) (layout.sides ??= {})[part.ref] = sides;
  }
  return layout;
}

// How much room a sheet drawn smaller than it is (tighter) keeps between its symbols past their own,
// for their names, values and wires; and how much smaller it may be drawn at most.
const SHEET_ROOM = { x: 30, y: 20 };
const SHEET_LEAST = 0.5;

// A schematic file's own layout, which a file reader gives as a photo's: each part where it is on
// the sheet, `unit` schematic units to a unit of the file (KiCad's millimetres, LTspice's steps), the
// same both ways, so that its symbols are about as big as on the sheet; smaller where the sheet leaves
// more room between them than ours need, so that it is easier to read. Symbols that would still be on
// top of each other are moved apart by as little as will do (firstPlaces). `size`: how much of the
// sheet 0 to 1000 across and down is (spreadOver in wires.ts). The drawing finds the places again from
// `seen` and `scale` (photoOf in web/src/check/schematic.ts), which is how it knows to draw a supply
// the file draws as a line as one, and to keep each part where it was whichever other part is moved.
export function fileLayout(layout: SchematicLayout, parts: Part[], catalog: Catalog, size: { width: number; height: number }, unit: number): SchematicLayout {
  const scale = { x: (size.width / 1000) * unit, y: (size.height / 1000) * unit };
  if (!(scale.x > 0) || !(scale.y > 0) || !layout.seen) return layout;
  // Parts on the sheet's grid are a whole number of grid steps apart: once the part of a step they
  // all share is taken off, each is on ours (the reader rounds places to whole thousandths, which
  // is less than a step off).
  const seen = Object.entries(layout.seen).flatMap(([, spots]) => spots);
  const share = (u: 'x' | 'y') => {
    let [c, s] = [0, 0];
    for (const p of seen) {
      const turn = ((p[u] * scale[u]) / 10) * 2 * Math.PI;
      c += Math.cos(turn);
      s += Math.sin(turn);
    }
    return c || s ? (Math.atan2(s, c) / (2 * Math.PI)) * 10 : 0;
  };
  const [dx, dy] = [share('x') / scale.x, share('y') / scale.y];
  const moved: NonNullable<SchematicLayout['seen']> = Object.fromEntries(Object.entries(layout.seen).map(([ref, spots]) => [ref, spots.map((p) => ({ x: p.x - dx, y: p.y - dy }))]));
  // The pieces as the drawing makes them out (photoOf), so that it finds the same places.
  const pieces: (Piece & { ref: string; unit?: number })[] = [];
  for (const part of parts) {
    const spots = moved[part.ref] ?? [];
    const units = layout.units?.[part.ref];
    if (units?.length) units.forEach((u, i) => spots[i] && pieces.push({ ref: part.ref, unit: u.unit, ...spots[i], room: u.gate ? 'gate' : 'chip' }));
    else if (spots.length) {
      const symbol = layout.symbols?.[part.ref];
      const rot = layout.parts[part.ref]?.rot;
      const room: Room = symbol && symbol !== 'display' ? 'gate' : part.kind === 'ic' ? 'chip' : rot === 90 || rot === 270 ? 'upright' : 'flat';
      const entry = part.part ? catalog.entry(part.part) : undefined;
      pieces.push({ ref: part.ref, ...spots[0], room, ...(entry && room === 'chip' ? { sides: sideCounts(entry.pins, layout.sides?.[part.ref], entry.family === 'controller') } : {}) });
    }
  }
  // A sheet that leaves more room between its parts than ours need is drawn smaller, the same both
  // ways, so that it is bigger on the screen and all its parts are where they were to each other. The
  // few that then come too close are moved apart.
  const f = tighter(pieces, scale, SHEET_ROOM, 0.1, SHEET_LEAST);
  [scale.x, scale.y] = [scale.x * f, scale.y * f];
  // Where a few can't all be moved clear of each other (our chips take more room than some sheets
  // give them), the whole sheet is drawn a little bigger, as little as will do.
  const first = firstPlaces(pieces, scale);
  let places = first.places;
  for (const more of first.clear ? [] : [1.15, 1.3, 1.5, 1.75, 2]) {
    const bigger = { x: scale.x * more, y: scale.y * more };
    const tried = firstPlaces(pieces, bigger);
    if (!tried.clear) continue;
    [places, scale.x, scale.y] = [tried.places, bigger.x, bigger.y];
    break;
  }
  const out: SchematicLayout = { ...layout, parts: { ...layout.parts }, seen: moved, scale, sheet: true };
  if (layout.units) out.units = { ...layout.units };
  pieces.forEach((p, i) => {
    const at = places[i];
    if (p.unit === undefined) {
      out.parts[p.ref] = { ...out.parts[p.ref], ...at };
      return;
    }
    out.units![p.ref] = out.units![p.ref].map((u) => (u.unit === p.unit ? { ...u, ...at } : u));
  });
  // A chip drawn piece by piece is in the middle of its pieces.
  for (const [ref, units] of Object.entries(out.units ?? {})) {
    if (!units.length) continue;
    const mid = { x: units.reduce((s, u) => s + u.x, 0) / units.length, y: units.reduce((s, u) => s + u.y, 0) / units.length };
    out.parts[ref] = { ...out.parts[ref], x: Math.round(mid.x / 10) * 10, y: Math.round(mid.y / 10) * 10 };
  }
  return out;
}
