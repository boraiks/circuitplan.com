// How a reading compares with an answer written by hand, for the measure tool (server/measure.ts):
// which parts are right, which wires are joined or split wrongly, and what the questions on the Check
// screen catch. Kept apart from the tool, which reads photos and costs money, so it can be tested.

import { bandsValue } from '../core/src/bands.ts';
import { batteryPower, batteryVolts, isBattery } from '../core/src/battery.ts';
import { CIRCUIT_FORMAT, GENERIC_PINS, SAME_ENDS } from '../core/src/circuit.ts';
import type { Circuit, Doubt, Part, PartKind } from '../core/src/circuit.ts';
import type { Catalog, CatalogEntry, CatalogPin, PinType } from '../core/src/catalog.ts';
import { inUnit, unitsOf } from '../core/src/chip-units.ts';
import { supplyNamed } from '../core/src/draw.ts';
import { isThreeLegged, isUnnamed, legsDiffer, SAME_LEGS } from '../core/src/devices.ts';
import { moveLegs, splitNet, swapLegs } from '../core/src/edit.ts';
import { readKinds, readTwoWays, seenOnce } from '../core/src/compare.ts';
import { labelAgrees, listed, matchPart, normCode, readNear } from '../core/src/naming.ts';
import { DOUBT_CROSSING } from '../core/src/reading.ts';
import { isGateName } from '../core/src/symbols.ts';
import { twinOf } from '../core/src/twins.ts';
import { fiveVoltOnly } from '../core/src/power.ts';
import { validateCircuit } from '../core/src/validate.ts';
import { parseValue } from '../core/src/values.ts';

export interface Answer {
  parts: Part[];
  nets: { name: string; pins: string[] }[];
  supplies: { net: string; volts: number }[];
}

export interface ScoreOptions {
  // Scored as before 13 December 2026, for numbers that compare with those kept from then: a
  // voltage only matches when it ends in V, a chip read by pin numbers alone never matches one
  // whose pins have names, op-amps drawn apart are each a part, alike parts only change places
  // where their values are the same, and a part the wrong way round counts as every wire it puts
  // wrong. Nor is anything taken as the same that has been since: the names at the legs of a box
  // without a part number, a push button's joined legs, a potentiometer's wiper joined to an end,
  // a chip's pieces named by letter, alike parts kept as named or taken anew once the questions are
  // answered.
  before?: boolean;
  // The parts whose kind the Check screen asks to pick, and the kinds it offers.
  kinds?: { name: string; kinds: PartKind[] }[];
  // The parts marked with a number that is no part, and the part the Check screen proposes instead.
  numbers?: { refs: string[]; near: string }[];
}

const refOf = (pin: string) => pin.slice(0, pin.indexOf('.'));
const legOf = (pin: string) => pin.slice(pin.indexOf('.') + 1);
const family = (kind: PartKind) => (kind === 'ic' ? 'ic' : 'two');
const entryOf = (p: Part, catalog: Catalog): CatalogEntry | undefined => (p.part ? (catalog.entry(p.part) ?? matchPart(p.part, catalog).entry) : undefined);
const describe = (p: Part) => `${p.ref} (${[p.kind === 'ic' ? '' : p.kind, p.part ?? p.value ?? ''].filter(Boolean).join(' ')})`;

// The same value however it is written: "4K7" and "4.7k", "0,1uF" and "0.1u", a battery's "9V",
// "+9V", "9 V" and "9VDC", and a resistor's colour bands ("brown, black, orange" is 10k). Before: a
// voltage only where it ends in V, and no colour bands.
function sameValue(x?: string, y?: string, before = false): boolean {
  if (!x || !y) return !x && !y;
  const u = parseValue((!before && bandsValue(x)) || x);
  const v = parseValue((!before && bandsValue(y)) || y);
  if (u !== undefined && v !== undefined) return Math.abs(u - v) <= 1e-9 * Math.max(Math.abs(u), Math.abs(v));
  const volts = (s: string) => {
    const t = before ? s.trim() : s.trim().replace(/(v)\s*dc$/i, '$1');
    return /v$/i.test(t) ? batteryVolts(t) : undefined;
  };
  const [a, b] = [volts(x), volts(y)];
  if (a !== undefined && b !== undefined) return a === b;
  return x.toLowerCase() === y.toLowerCase();
}
// A gate drawn without a part number, as the reading names it ("OR gate", "3-input NAND gate"), whose inputs may be swapped.
const UNNAMED_GATE = /^(?:\d+-input )?(?:AND|OR|NAND|NOR|XOR|XNOR) gate$/i;
function samePart(x: string | undefined, y: string | undefined, catalog: Catalog): boolean {
  if (!x || !y) return !x && !y;
  const a = catalog.entry(x) ?? matchPart(x, catalog).entry;
  const b = catalog.entry(y) ?? matchPart(y, catalog).entry;
  return a && b ? a.id === b.id : x.toUpperCase() === y.toUpperCase();
}

// The answer's pins in the names the site uses: a chip pin number becomes its name.
export function parseAnswer(json: unknown, catalog: Catalog): { answer: Answer; warnings: string[] } {
  const raw = json as Partial<Answer>;
  const parts = (raw.parts ?? []).map((p) => ({ ...p, ref: p.ref.toUpperCase() }));
  const warnings: string[] = [];
  const pinName = (pin: string) => {
    const ref = refOf(pin).toUpperCase();
    const leg = legOf(pin);
    const part = parts.find((p) => p.ref === ref);
    if (!part) warnings.push(`the answer has a pin ${pin} of no part`);
    const entry = part && entryOf(part, catalog);
    const name = entry && (/^\d+$/.test(leg) ? entry.pins.find((x) => x.number === Number(leg)) : entry.pins.find((x) => x.name.toUpperCase() === leg.toUpperCase()))?.name;
    return `${ref}.${(name ?? leg).toUpperCase()}`;
  };
  const answer: Answer = { parts, nets: (raw.nets ?? []).map((n) => ({ name: n.name, pins: n.pins.map(pinName) })), supplies: raw.supplies ?? [] };
  const circuit: Circuit = { format: CIRCUIT_FORMAT, title: 'answer', ...answer, parts: parts.map((p) => ({ ...p, part: entryOf(p, catalog)?.id ?? p.part })) };
  for (const issue of validateCircuit(circuit, catalog)) warnings.push(`answer: ${issue.message}`);
  return { answer, warnings };
}

// Which read part is which part of the answer: the same ref, then the same kind and value, then
// the same kind. Parts alike on the drawing are sorted out by their wires later (score()).
function pairUp(read: Part[], answer: Part[], catalog: Catalog, before: boolean): Map<string, Part> {
  const pairs = new Map<string, Part>();
  const taken = new Set<string>();
  const pass = (ok: (r: Part, a: Part) => boolean) => {
    for (const r of read) {
      if (pairs.has(r.ref)) continue;
      const a = answer.find((x) => !taken.has(x.ref) && ok(r, x));
      if (!a) continue;
      pairs.set(r.ref, a);
      taken.add(a.ref);
    }
  };
  // A name only counts first when the part matches too: a reading may number two chips the other way round.
  const same = (r: Part, a: Part) => r.kind === a.kind && sameValue(r.value, a.value, before) && samePart(r.part, a.part, catalog);
  pass((r, a) => r.ref.toUpperCase() === a.ref && same(r, a));
  pass(same);
  pass((r, a) => r.ref.toUpperCase() === a.ref && family(r.kind) === family(a.kind));
  // A part read as another kind, with the value printed by it: one part wrong, not one missing and one extra.
  pass((r, a) => r.kind !== 'ic' && a.kind !== 'ic' && a.value !== undefined && sameValue(r.value, a.value, before));
  pass((r, a) => r.kind === a.kind);
  // A part left over of a kind drawn nearly alike (an LED for a diode): one part wrong, not one
  // missing and one extra.
  if (!before) pass((r, a) => !!KIND_GROUP[r.kind] && KIND_GROUP[r.kind] === KIND_GROUP[a.kind]);
  return pairs;
}
// The legs of a push button that are joined inside it: the first of each pair names that side.
const BUTTON_SIDES: [string, string][] = [['1', '2'], ['3', '4']];
const KIND_GROUP: Partial<Record<PartKind, string>> = { capacitor: 'capacitor', 'capacitor-polarized': 'capacitor', diode: 'diode', led: 'diode', zener: 'diode', photodiode: 'diode' };

export interface Score {
  parts: string[];
  partsRight: number;
  // Parts the Check screen asks about (only one read saw them), and values and kinds it asks to pick.
  // The part errors these catch (an extra part, a value or kind with the drawn one among the
  // choices), and the part errors left once each is answered the way the drawing says.
  partsAsked: number;
  valuesAsked: number;
  kindsAsked: number;
  // Parts asked about whether they are the part one character off their printed number.
  numbersAsked: number;
  partsCaught: number;
  // The parts whose value the Check screen asks to pick although it was read right.
  valuesRight: string[];
  partsAfter: number;
  wires: string[];
  wiresWrong: number;
  supplies: string[];
  // Supplies the read has on a wire the drawing gives no voltage: a made-up 5 V on a bare VCC, a
  // ground that isn't drawn. Counted in nothing else.
  suppliesAdded: string[];
  asked: { doubt: Doubt; crossing: boolean; keep: boolean | undefined }[];
  wiresWrongAfter: number;
  after: string[];
  // Parts read the wrong way round, or with two legs swapped: one error each, apart from the wires,
  // as the Check screen first shows them and as they are left after the questions.
  turns: string[];
  turnsAfter: string[];
  // How many parts the read has, the op-amps of one chip drawn apart counted once, as that chip.
  partsRead: number;
}

// A chip's supply pins, which a drawing of gates leaves out.
const POWER = new Set<PinType>(['supply', 'negative-supply', 'ground']);

// What an op-amp drawn on its own (an "op-amp" with no part number) names its supply pins.
const UP = new Set(['V+', 'VCC', 'VCC+', 'VDD', 'U+', 'VS', 'VS+', '+VS', '+VCC']);
const DOWN = new Set(['V-', 'VCC-', 'VEE', 'VSS', 'GND', 'U-', 'VS-', '-VS', '-VCC']);
const LOOSE_OPAMP = /^op-?amp$/i;
// What an op-amp pin does in its op-amp: "IN+", "IN-" or "OUT". "1IN+" and "IN1+" are both "IN+".
const roleOf = (pin: CatalogPin) => normCode(pin.name).replace(pin.unit === undefined ? '' : String(pin.unit), '');
// A transistor's legs, as a sentence names them.
const LEG_WORDS: Record<string, string> = { C: 'collector', E: 'emitter', B: 'base', D: 'drain', S: 'source', G: 'gate' };

// What the Check screen asks about a read: the parts only one read saw, the values to pick from,
// while the part still has one of them, the kinds to pick from, while it is one of them, and the part
// proposed for a number that is no part, while the parts are still marked so.
export function questionsIn(
  c: Circuit,
  notes: string[],
): { parts: string[]; values: ReturnType<typeof readTwoWays>; kinds: ReturnType<typeof readKinds>; numbers: ReturnType<typeof readNear> } {
  const values = readTwoWays(notes).filter((d) => {
    const value = c.parts.find((p) => p.ref === d.name)?.value;
    return !!value && d.seen.includes(value);
  });
  const kinds = readKinds(notes).filter((d) => {
    const kind = c.parts.find((p) => p.ref === d.name)?.kind;
    return !!kind && d.kinds.includes(kind);
  });
  const numbers = readNear(notes)
    .map((d) => ({ ...d, refs: d.refs.filter((ref) => c.parts.find((p) => p.ref === ref)?.part === d.printed) }))
    .filter((d) => d.refs.length > 0);
  return { parts: seenOnce(notes), values, kinds, numbers };
}

export function score(
  reading: Circuit,
  key: Answer,
  catalog: Catalog,
  askedParts: string[] = [],
  askedValues: { name: string; seen: string[] }[] = [],
  options: ScoreOptions = {},
): Score {
  const first = scoreOnce(reading, key, catalog, askedParts, askedValues, options, false);
  const mistakes = (x: Score) => [x.parts.length + x.wiresWrong + x.turns.length, x.partsAfter + x.wiresWrongAfter + x.turnsAfter.length];
  if (options.before || !first.refsSwapped || mistakes(first.score).every((n) => n === 0)) return first.score;
  // Alike parts the read names as the drawing does were taken for each other above, where the wires
  // as read agreed better so. That is a guess made one pair at a time: the parts kept as named are
  // scored too, and whichever leaves fewer mistakes is taken.
  const held = scoreOnce(reading, key, catalog, askedParts, askedValues, options, true).score;
  const [m, n] = [mistakes(first.score), mistakes(held)];
  return n[0] < m[0] || (n[0] === m[0] && n[1] < m[1]) ? held : first.score;
}

function scoreOnce(
  reading: Circuit,
  key: Answer,
  catalog: Catalog,
  askedParts: string[],
  askedValues: { name: string; seen: string[] }[],
  { before: asBefore = false, kinds: askedKinds = [], numbers: askedNumbers = [] }: ScoreOptions,
  holdRefs: boolean,
): { score: Score; refsSwapped: boolean } {
  let refsSwapped = false;
  // A battery and the supplies it gives are the same circuit: where only one side has a battery,
  // it becomes its supplies, as the site turns it before placing.
  const battery = (parts: Part[]) => parts.some(isBattery);
  const read = battery(reading.parts) && !battery(key.parts) ? batteryPower(reading).circuit : reading;
  let answer = key;
  if (battery(key.parts) && !battery(reading.parts)) {
    const { parts, nets, supplies } = batteryPower({ format: CIRCUIT_FORMAT, title: 'answer', ...key }).circuit;
    answer = { parts, nets, supplies };
  }
  // A push button's legs are joined in pairs inside it (the B3F-1000's 1 with 2 and 3 with 4), so a
  // wire to either leg of a pair is a wire to that side: a read with legs 1 and 3 is the drawing's
  // 1, 2, 3 and 4. Each side is named by its first leg. Not before.
  const sideOf = new Map<string, string>(); // answer pin -> its side's first leg
  if (!asBefore) {
    for (const a of answer.parts) {
      const e = entryOf(a, catalog);
      if (e?.family !== 'button' || e.pins.length !== 4) continue;
      for (const [x, y] of BUTTON_SIDES) sideOf.set(`${a.ref}.${y}`, `${a.ref}.${x}`);
    }
    if (sideOf.size) answer = { ...answer, nets: answer.nets.map((n) => ({ ...n, pins: [...new Set(n.pins.map((p) => sideOf.get(p) ?? p))] })) };
  }
  const same = (x?: string, y?: string) => sameValue(x, y, asBefore);
  const pairs = pairUp(read.parts, answer.parts, catalog, asBefore);
  // A potentiometer whose wiper is joined to one of its ends is a variable resistor between that wire
  // and its other end's, whichever end the wiper is joined to: where the drawing and the read both
  // wire it so, its wiper is left out of both. Not before.
  const withEnd = (nets: { pins: string[] }[], ref: string) => nets.some((n) => n.pins.includes(`${ref}.W`) && (n.pins.includes(`${ref}.1`) || n.pins.includes(`${ref}.3`)));
  const wipers = new Set(asBefore ? [] : [...pairs].flatMap(([ref, a]) => (entryOf(a, catalog)?.family === 'potentiometer' && withEnd(answer.nets, a.ref) && withEnd(read.nets, ref) ? [`${a.ref}.W`] : [])));
  if (wipers.size) answer = { ...answer, nets: answer.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => !wipers.has(p)) })) };
  const paired = new Set([...pairs.values()].map((a) => a.ref));
  const readParts = new Map(read.parts.map((p) => [p.ref, p]));
  const readOf = (a: Part) => {
    for (const [ref, x] of pairs) if (x.ref === a.ref) return readParts.get(ref);
  };

  // The op-amps of one chip read as another op-amp chip, or drawn apart as op-amps of their own
  // (U1 an LM358P beside U1B, U1C and U1D, where the answer has one LM324N): each read op-amp is
  // taken for an op-amp of the answer's chip, its pins by what they do there (IN1+ of the LM358P is
  // 1IN+ of the LM324N). Op-amps no read part was paired with become pieces of the answer's chip
  // while it has op-amps left, and are no extra part.
  const opampOf = (p: Part) => {
    const e = p.kind === 'ic' ? entryOf(p, catalog) : undefined;
    return e?.gate === 'opamp' && unitsOf(e).size ? e : undefined;
  };
  const loose = (p: Part) => p.kind === 'ic' && !entryOf(p, catalog) && LOOSE_OPAMP.test(p.part ?? '');
  // Which op-amp of the read part a pin is in (0 for a supply pin), and what it does there.
  const opampPin = (r: Part, leg: string): { unit: number; role: string } | undefined => {
    const e = opampOf(r);
    if (!e) return UP.has(leg) ? { unit: 0, role: 'V+' } : DOWN.has(leg) ? { unit: 0, role: 'V-' } : ['IN+', 'IN-', 'OUT'].includes(leg) ? { unit: 1, role: leg } : undefined;
    const pin = e.pins.find((x) => x.name.toUpperCase() === leg);
    if (!pin) return undefined;
    if (pin.type === 'supply') return { unit: 0, role: 'V+' };
    if (pin.type === 'negative-supply' || pin.type === 'ground') return { unit: 0, role: 'V-' };
    return { unit: pin.unit ?? 1, role: roleOf(pin) };
  };
  const opampLeg = (e: CatalogEntry, unit: number, role: string) =>
    role === 'V+'
      ? e.pins.find((x) => x.type === 'supply')
      : role === 'V-'
        ? (e.pins.find((x) => x.type === 'negative-supply') ?? e.pins.find((x) => x.type === 'ground'))
        : e.pins.find((x) => (x.unit ?? 1) === unit && !POWER.has(x.type) && roleOf(x) === role);
  const opampsUsed = (r: Part) =>
    [...new Set(read.nets.flatMap((n) => n.pins).flatMap((p) => (refOf(p) === r.ref ? [opampPin(r, legOf(p).toUpperCase())?.unit ?? 0] : [])))].filter((u) => u > 0).sort((x, y) => x - y);
  const folded = new Map<string, Part>(); // read ref -> the answer's op-amp chip it is a piece of
  const slots = new Map<string, number>(); // read ref # its op-amp -> the answer's op-amp it is first taken for
  const bySlot = (r: Part, a: Part) => folded.has(r.ref) || (!!opampOf(a) && (loose(r) || (!!opampOf(r) && opampOf(r)!.id !== opampOf(a)!.id)));
  if (!asBefore) {
    const left = new Map<string, number[]>(); // answer ref -> its op-amps no read op-amp is taken for yet
    for (const a of answer.parts) {
      const e = opampOf(a);
      if (!e) continue;
      let units = [...unitsOf(e).keys()].sort((x, y) => x - y);
      const r = readOf(a);
      if (r && bySlot(r, a)) for (const u of opampsUsed(r)) slots.set(`${r.ref}#${u}`, units.shift() ?? 0);
      else if (r) units = units.filter((u) => !opampsUsed(r).includes(u));
      left.set(a.ref, units);
    }
    for (const r of read.parts) {
      if (pairs.has(r.ref) || !(loose(r) || opampOf(r))) continue;
      const need = opampsUsed(r);
      const fit = answer.parts.filter((a) => need.length && (left.get(a.ref)?.length ?? 0) >= need.length);
      const base = r.ref.replace(/(?<=\d)[A-H]$/, '');
      const a = fit.find((x) => x.ref === base || readOf(x)?.ref === base) ?? fit[0];
      if (!a) continue;
      folded.set(r.ref, a);
      paired.add(a.ref);
      for (const u of need) slots.set(`${r.ref}#${u}`, left.get(a.ref)!.shift()!);
    }
  }
  // Pieces of one chip read as boxes of their own (three inverters of one CD4007 with its pin
  // numbers): a box no answer part is taken for, of the same part as a read chip that is, wired to
  // none of the pins that chip and its other pieces are wired to, is a piece of that chip. Supply
  // pins don't count: the reading gives each box its own.
  const pieceOf = new Map<string, string>(); // read ref -> the read chip it is a piece of
  if (!asBefore) {
    const signal = (r: Part) => {
      const e = entryOf(r, catalog);
      return read.nets.flatMap((n) => n.pins).filter((p) => refOf(p) === r.ref && !POWER.has(e?.pins.find((x) => x.name.toUpperCase() === legOf(p).toUpperCase())?.type ?? 'terminal')).map(legOf);
    };
    for (const r of read.parts) {
      const e = r.kind === 'ic' && !pairs.has(r.ref) && !folded.has(r.ref) ? entryOf(r, catalog) : undefined;
      if (!e) continue;
      const host = read.parts.find((x) => {
        const a = pairs.get(x.ref);
        if (!a || x.kind !== 'ic' || entryOf(x, catalog)?.id !== e.id || !samePart(x.part, a.part, catalog)) return false;
        const taken = [x, ...read.parts.filter((y) => pieceOf.get(y.ref) === x.ref)].flatMap(signal);
        return signal(r).every((leg) => !taken.includes(leg));
      });
      if (host) pieceOf.set(r.ref, host.ref);
    }
  }
  // A chip's supply pins the answer leaves out don't count: the drawing shows its gates, and the
  // reading powers the chip, as the site does.
  const said = new Set(answer.nets.flatMap((n) => n.pins));
  const unsaid = new Set(
    answer.parts.flatMap((a) => (entryOf(a, catalog)?.pins ?? []).filter((x) => POWER.has(x.type)).map((x) => `${a.ref}.${x.name.toUpperCase()}`)).filter((pin) => !said.has(pin)),
  );

  // Only pins of parts both have count: a missing part is already counted above.
  const answerNet = new Map<string, number>();
  answer.nets.forEach((n, i) => n.pins.forEach((p) => paired.has(refOf(p)) && answerNet.set(p, i)));
  // Which leg of a resistor is leg 1 is anyone's guess: each such part is turned the way that agrees
  // best. So is which way round a part goes that was read as a kind with no plus.
  const turned = new Set<string>();
  const drawn = new Map<string, Set<string>>(); // answer ref -> the legs the answer wires
  for (const p of said) drawn.set(refOf(p), (drawn.get(refOf(p)) ?? new Set<string>()).add(legOf(p)));
  const swaps = (a: Part, r?: Part): [string, string][] | undefined => {
    const legs = GENERIC_PINS[a.kind];
    if (legs?.length === 2 && (SAME_ENDS.has(a.kind) || (r && SAME_ENDS.has(r.kind)))) return [[legs[0], legs[1]]];
    const f = entryOf(a, catalog)?.family;
    // A switch that only opens and closes has two legs wired, and either may be the one that moves.
    const two = [...(drawn.get(a.ref) ?? [])];
    if (f === 'switch' && two.length === 2) return [[two[0], two[1]]];
    return f ? SAME_LEGS[f] : undefined;
  };
  const flip = (ref: string) => (turned.has(ref) ? turned.delete(ref) : turned.add(ref));
  // Which of a chip's gates or flip-flops is which is anyone's guess too: each read piece is
  // taken for the answer's piece that agrees best.
  const pieces = new Map<string, Map<number, number>>(); // answer ref -> read piece -> answer piece
  const piecesOf = (a: Part) => {
    const entry = a.kind === 'ic' ? entryOf(a, catalog) : undefined;
    return entry && unitsOf(entry).size > 1 ? { entry, units: [...unitsOf(entry).keys()].sort((x, y) => x - y) } : undefined;
  };
  // So is which input of an AND, OR or XOR gate a wire goes to: each gate's inputs may be swapped.
  const inputs = new Map<string, Map<string, string>>(); // answer ref -> answer input -> the one it is taken for
  const SWAPPABLE = new Set(['and', 'or', 'nand', 'nor', 'xor', 'xnor']);
  const inputsOf = (a: Part): string[][] => {
    const entry = a.kind === 'ic' ? entryOf(a, catalog) : undefined;
    if (!entry && a.kind === 'ic' && UNNAMED_GATE.test(a.part ?? '')) {
      const ins = [...new Set(answer.nets.flatMap((n) => n.pins).filter((p) => refOf(p) === a.ref && /^IN\d+$/.test(legOf(p))).map(legOf))];
      return ins.length > 1 ? [ins] : [];
    }
    if (!entry?.gate || !SWAPPABLE.has(entry.gate)) return [];
    return [...unitsOf(entry).values()].map((pins) => pins.filter((p) => p.type === 'input').map((p) => p.name.toUpperCase())).filter((l) => l.length > 1);
  };
  // A box read without a part number, its legs by the names printed at them, where the answer has a
  // chip of the catalog: each name is the pin of that chip it is another name for (VI and VO on a
  // regulator drawn without a number are its IN and OUT), where every leg so names a pin of its own.
  const named = new Map<string, Map<string, string> | undefined>();
  const namedLegs = (r: Part, a: Part): Map<string, string> | undefined => {
    const key = `${r.ref}>${a.ref}`;
    if (named.has(key)) return named.get(key);
    const e = r.kind === 'ic' && a.kind === 'ic' && !entryOf(r, catalog) && !isGateName(r.part) && !isUnnamed(r.part) && !LOOSE_OPAMP.test(r.part ?? '') ? entryOf(a, catalog) : undefined;
    const legs = e ? [...new Set(read.nets.flatMap((n) => n.pins).filter((p) => refOf(p) === r.ref).map((p) => legOf(p).toUpperCase()))] : [];
    const pins = legs.map((leg) => e!.pins.filter((x) => x.type !== 'nc' && labelAgrees(leg, x)));
    const one = legs.length > 0 && legs.every((l) => !/^\d+$/.test(l)) && pins.every((p) => p.length === 1) && new Set(pins.map((p) => p[0])).size === legs.length;
    const map = one ? new Map(legs.map((l, i) => [l, pins[i][0].name.toUpperCase()])) : undefined;
    named.set(key, map);
    return map;
  };
  const toAnswer = (pin: string): string | undefined => {
    const a = pairs.get(refOf(pin)) ?? folded.get(refOf(pin)) ?? pairs.get(pieceOf.get(refOf(pin)) ?? '');
    if (!a) return undefined;
    let leg = legOf(pin).toUpperCase();
    // The supply pins the reading gave a piece of a chip are its chip's own.
    if (pieceOf.has(refOf(pin)) && POWER.has(entryOf(a, catalog)?.pins.find((x) => x.name.toUpperCase() === leg)?.type ?? 'terminal')) return undefined;
    // A part read as another kind counts once, under parts: its legs are taken in order.
    const r = readParts.get(refOf(pin));
    if (r && r.kind !== a.kind) {
      const [from, to] = [GENERIC_PINS[r.kind], GENERIC_PINS[a.kind]];
      const i = from?.indexOf(leg) ?? -1;
      if (to && i >= 0 && i < to.length) leg = to[i];
    }
    if (!asBefore && r && bySlot(r, a)) {
      const at = opampPin(r, leg);
      const unit = at?.unit ? slots.get(`${r.ref}#${at.unit}`) : 0;
      const own = at && unit !== undefined ? opampLeg(opampOf(a)!, unit, at.role) : undefined;
      leg = own ? own.name.toUpperCase() : `?${leg}`;
    }
    // A chip read by its pin numbers alone, without a part number: each number is the pin of the
    // answer's chip with that number.
    const keyed = !asBefore && r && /^\d+$/.test(leg) && !entryOf(r, catalog) ? entryOf(a, catalog)?.pins.find((x) => x.number === Number(leg)) : undefined;
    if (keyed) leg = keyed.name.toUpperCase();
    else if (!asBefore && r) leg = namedLegs(r, a)?.get(leg) ?? leg;
    const chip = piecesOf(a);
    const own = chip?.entry.pins.find((x) => x.name.toUpperCase() === leg);
    const piece = own?.unit !== undefined ? pieces.get(a.ref)?.get(own.unit) : undefined;
    if (own && piece !== undefined && piece !== own.unit) {
      // Before: only pins whose names differ by the number of their piece.
      const twin = asBefore ? chip!.entry.pins.find((x) => x.unit === piece && inUnit(x) === inUnit(own)) : twinOf(chip!.entry, own, piece);
      if (twin) leg = twin.name.toUpperCase();
    }
    leg = inputs.get(a.ref)?.get(leg) ?? leg;
    const pair = turned.has(a.ref) ? swaps(a, r)?.find((x) => x.includes(leg)) : undefined;
    if (pair) leg = pair[1 - pair.indexOf(leg)];
    return sideOf.get(`${a.ref}.${leg}`) ?? `${a.ref}.${leg}`;
  };
  const mapped = (c: Circuit) => c.nets.map((n) => n.pins.map(toAnswer).filter((p): p is string => !!p && !unsaid.has(p) && !wipers.has(p)));
  const agreement = (c: Circuit = read) => {
    let n = 0;
    for (const net of mapped(c)) for (let i = 0; i < net.length; i++) for (let j = i + 1; j < net.length; j++) if (answerNet.has(net[i]) && answerNet.get(net[i]) === answerNet.get(net[j])) n++;
    return n;
  };
  // The ways a read part may have been read the wrong way round, or with legs swapped, as moves of
  // its legs (moveLegs()): two legs swapped, or all three of a transistor moved round. Parts whose
  // legs may go either way have none.
  const legMoves = (r: Part, a: Part, c: Circuit): Record<string, string>[] => {
    if (swaps(a, r)) return [];
    const two = [GENERIC_PINS[r.kind], GENERIC_PINS[a.kind]];
    if (r.kind !== 'ic') return two[0]?.length === 2 && two[1]?.length === 2 ? [{ [two[0][0]]: two[0][1], [two[0][1]]: two[0][0] }] : [];
    const f = (entryOf(r, catalog) ?? entryOf(a, catalog))?.family;
    if (!legsDiffer(f) && !isUnnamed(r.part) && !isUnnamed(a.part)) return [];
    const legs = [...new Set(c.nets.flatMap((n) => n.pins).filter((p) => refOf(p) === r.ref).map(legOf))].sort();
    const pairs = legs.flatMap((x, i) => legs.slice(i + 1).map((y) => ({ [x]: y, [y]: x })));
    const [x, y, z] = legs;
    const round = legs.length === 3 && (isThreeLegged(f) || isUnnamed(r.part)) ? [{ [x]: y, [y]: z, [z]: x }, { [x]: z, [z]: y, [y]: x }] : [];
    return [...pairs, ...round];
  };
  // How well the wires agree with two read parts each read as it is or with its legs moved.
  const bestLegs = (x: string, y: string) => {
    const ways = (ref: string) => [undefined, ...legMoves(readParts.get(ref)!, pairs.get(ref)!, read)];
    let best = -1;
    for (const mx of ways(x)) {
      for (const my of ways(y)) {
        let c = mx ? moveLegs(read, x, mx) : read;
        if (my) c = moveLegs(c, y, my);
        best = Math.max(best, agreement(c));
      }
    }
    return best;
  };
  // Each gate's inputs taken the way that agrees best: every order where a gate has few inputs, so
  // that no order needing two swaps at once is missed, else one swap at a time.
  const orders = (xs: string[]): string[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest])));
  const bestInputs = (a: Part): boolean => {
    let changed = false;
    for (const group of inputsOf(a)) {
      const map = inputs.get(a.ref) ?? new Map<string, string>();
      inputs.set(a.ref, map);
      if (group.length <= 4) {
        let best = agreement();
        let pick = group.map((x) => map.get(x) ?? x);
        for (const order of orders(group)) {
          group.forEach((x, i) => map.set(x, order[i]));
          const n = agreement();
          if (n > best) [best, pick, changed] = [n, order, true];
        }
        group.forEach((x, i) => map.set(x, pick[i]));
        continue;
      }
      for (const [i, x] of group.entries()) {
        for (const y of group.slice(i + 1)) {
          const swap = () => {
            const [to, from] = [map.get(x) ?? x, map.get(y) ?? y];
            map.set(x, from).set(y, to);
          };
          const before = agreement();
          swap();
          if (agreement() > before) changed = true;
          else swap();
        }
      }
    }
    return changed;
  };
  // Tries the parts turned every way together, keeps the way that agrees best, and says how well.
  const bestTurns = (parts: Part[]): number => {
    const can = parts.filter((a) => swaps(a, readOf(a)));
    const start = can.map((a) => turned.has(a.ref));
    let best = -1;
    let pick = start;
    for (let mask = 0; mask < 1 << can.length; mask++) {
      can.forEach((a, i) => turned.has(a.ref) !== (start[i] !== !!(mask & (1 << i))) && flip(a.ref));
      const n = agreement();
      if (n > best) [best, pick] = [n, can.map((x) => turned.has(x.ref))];
    }
    can.forEach((a, i) => turned.has(a.ref) !== pick[i] && flip(a.ref));
    return best;
  };
  // Parts that are the same as far as the drawing says: which is which is anyone's guess where it
  // names neither. Two read parts may change the answer parts they are taken for where those are
  // of one kind and part, and no value right before is then wrong: a part drawn without a value is
  // alike to any of its kind, and refs the drawing doesn't print don't hold them. Before: only
  // parts whose values are the same.
  const valueWrong = (r: Part | undefined, a: Part) => !!r && r.kind !== 'ic' && a.value !== undefined && !same(r.value, a.value);
  // So are an LED and a diode where the read took both for one kind: swapped, no more kinds are wrong.
  const wrongs = (r: Part | undefined, a: Part) => Number(valueWrong(r, a)) + Number(!!r && r.kind !== a.kind);
  const alike = (x: string, y: string) => {
    const [ax, ay] = [pairs.get(x)!, pairs.get(y)!];
    const kinds = ax.kind === ay.kind || (!asBefore && !!KIND_GROUP[ax.kind] && KIND_GROUP[ax.kind] === KIND_GROUP[ay.kind]);
    if (!kinds || !samePart(ax.part, ay.part, catalog)) return false;
    if (asBefore) return same(ax.value, ay.value);
    const [rx, ry] = [readParts.get(x), readParts.get(y)];
    return wrongs(rx, ay) + wrongs(ry, ax) <= wrongs(rx, ax) + wrongs(ry, ay);
  };
  for (let round = 0; round < 8; round++) {
    let changed = false;
    // Inputs first: what a piece or a part is taken for is only weighed right with its inputs right.
    for (const a of answer.parts) if (paired.has(a.ref) && bestInputs(a)) changed = true;
    // On a drawing without names, which of two alike parts is which is anyone's guess too: two read
    // parts swap the answer parts they are taken for where the wires agree better that way, each
    // turned the way that agrees best (a resistor taken for another is mostly turned too). Not
    // where each read the wrong way round, or with legs swapped, agrees as well: that is a turn
    // each, counted below, not two parts taken for each other.
    const readRefs = [...pairs.keys()];
    for (const [i, x] of readRefs.entries()) {
      for (const y of readRefs.slice(i + 1)) {
        const [ax, ay] = [pairs.get(x)!, pairs.get(y)!];
        if (!alike(x, y)) continue;
        // With refs held, two parts the read names as the drawing does keep the parts they name.
        if (holdRefs && x === ax.ref.toUpperCase() && y === ay.ref.toUpperCase()) continue;
        const before = agreement();
        const kept = asBefore ? before : bestLegs(x, y);
        const was = [ax, ay].map((a) => turned.has(a.ref));
        pairs.set(x, ay).set(y, ax);
        const swapped = bestTurns([ax, ay]);
        if ((asBefore ? swapped : Math.max(swapped, bestLegs(x, y))) > kept) {
          changed = true;
          if (x === ax.ref.toUpperCase() && y === ay.ref.toUpperCase()) refsSwapped = true;
        } else {
          pairs.set(x, ax).set(y, ay);
          [ax, ay].forEach((a, k) => turned.has(a.ref) !== was[k] && flip(a.ref));
        }
      }
    }
    for (const a of answer.parts) {
      if (!paired.has(a.ref)) continue;
      // A chip's pieces, each pair swapped with the gates' inputs taken again for where they now go.
      const chip = piecesOf(a);
      for (const [i, x] of (chip?.units ?? []).entries()) {
        for (const y of chip!.units.slice(i + 1)) {
          const map = new Map(pieces.get(a.ref) ?? chip!.units.map((u) => [u, u]));
          const swap = () => {
            const [from, to] = [[...map].find(([, v]) => v === x)![0], [...map].find(([, v]) => v === y)![0]];
            map.set(from, y).set(to, x);
            pieces.set(a.ref, map);
          };
          const before = agreement();
          const ins = new Map(inputs.get(a.ref) ?? []);
          swap();
          bestInputs(a);
          if (agreement() > before) changed = true;
          else {
            swap();
            inputs.set(a.ref, ins);
          }
        }
      }
      if (!swaps(a, readOf(a))) continue;
      const before = agreement();
      flip(a.ref);
      if (agreement() > before) changed = true;
      else flip(a.ref);
    }
    if (!changed) break;
  }

  // Parts. A value is only checked where the drawing prints one.
  const parts: string[] = [];
  let partsRight = 0;
  let partsCaught = 0;
  const valuesRight: string[] = [];
  for (const r of read.parts) {
    if (folded.has(r.ref) || pieceOf.has(r.ref)) continue;
    const a = pairs.get(r.ref);
    if (!a) {
      // A battery whose wires keep it from becoming supplies: that shows under wires and supplies.
      if (isBattery(r) && answer.supplies.length) continue;
      parts.push(`extra part ${describe(r)}${askedParts.includes(r.ref) ? ' (asked about)' : ''}`);
      if (askedParts.includes(r.ref)) partsCaught++;
      continue;
    }
    const wrong: string[] = [];
    if (r.kind !== a.kind) wrong.push(`kind ${r.kind}, is ${a.kind}`);
    else if (r.kind === 'ic' && !samePart(r.part, a.part, catalog)) wrong.push(`part ${r.part ?? 'none'}, is ${a.part ?? 'none'}`);
    if (valueWrong(r, a)) wrong.push(`value ${r.value ?? 'none'}, is ${a.value}`);
    else if (askedValues.some((v) => v.name === r.ref)) valuesRight.push(r.ref);
    if (!wrong.length) {
      partsRight++;
      continue;
    }
    // A value or a kind the Check screen asks to pick, with the drawn one among the choices: right
    // once answered, where it was all that was wrong.
    const value = r.kind === a.kind && r.kind !== 'ic' && wrong.length === 1 && !!askedValues.find((v) => v.name === r.ref)?.seen.some((s) => same(s, a.value));
    const kind = r.kind !== a.kind && wrong.length === 1 && !!askedKinds.find((k) => k.name === r.ref)?.kinds.includes(a.kind);
    const number = r.kind === 'ic' && r.kind === a.kind && wrong.length === 1 && askedNumbers.some((n) => n.refs.includes(r.ref) && samePart(n.near, a.part, catalog));
    const picked = value || kind || number;
    parts.push(`${a.ref}${r.ref !== a.ref ? ` (read as ${r.ref})` : ''}: ${wrong.join('; ')}${picked ? ' (asked about)' : ''}`);
    if (picked) partsCaught++;
  }
  for (const a of answer.parts) if (!paired.has(a.ref)) parts.push(`missing part ${describe(a)}`);

  // Wires: a read wire that joins pins the answer keeps apart, and an answer wire the read split.
  const wiresOf = (c: Circuit) => {
    const lines: string[] = [];
    let wrong = 0;
    const nets = mapped(c);
    const readNet = new Map<string, number>();
    nets.forEach((n, i) => n.forEach((p) => readNet.set(p, i)));
    const groups = (pins: string[], by: Map<string, number>) => {
      const out = new Map<string, string[]>();
      for (const p of pins) out.set(by.has(p) ? String(by.get(p)) : p, [...(out.get(by.has(p) ? String(by.get(p)) : p) ?? []), p]);
      return [...out.values()];
    };
    for (const net of nets) {
      const g = groups(net, answerNet);
      if (g.length < 2) continue;
      wrong += g.length - 1;
      lines.push(`joined, but apart on the drawing: ${g.map((x) => x.join(' ')).join(' | ')}`);
    }
    for (const net of answer.nets) {
      const pins = net.pins.filter((p) => paired.has(refOf(p)));
      const g = groups(pins, readNet);
      if (g.length < 2) continue;
      wrong += g.length - 1;
      lines.push(`apart, but joined on the drawing (${net.name}): ${g.map((x) => x.join(' ')).join(' | ')}`);
    }
    return { lines, wrong };
  };
  // A part read the wrong way round, or a transistor read with two legs swapped or all three moved
  // round, is one mistake, not every wire it puts wrong: where moving its legs puts right at least
  // two wires, it is counted once, as a turn, and its wires as moved. Parts whose legs may go
  // either way are left alone, but one side by side with the part (a resistor across a diode) was
  // turned above to agree with it as it was read, so it is tried both ways.
  const beside = (c: Circuit, ref: string): string[] => {
    const on = c.nets.filter((n) => n.pins.some((p) => refOf(p) === ref));
    return c.parts.flatMap((x) => {
      const a = pairs.get(x.ref);
      return x.ref !== ref && a && swaps(a, x) && on.filter((n) => n.pins.some((p) => refOf(p) === x.ref)).length >= 2 ? [a.ref] : [];
    });
  };
  const turnsIn = (start: Circuit) => {
    let c = start;
    let wires = wiresOf(c);
    const turns: string[] = [];
    const legs = new Map<string, Record<string, string>>(); // read ref -> how its legs were moved
    if (asBefore) return { wires, turns, legs };
    for (const r of c.parts) {
      const a = pairs.get(r.ref);
      if (!a) continue;
      let best: { c: Circuit; wires: ReturnType<typeof wiresOf>; move: Record<string, string>; with: string[] } | undefined;
      const near = beside(c, r.ref).slice(0, 3);
      for (const move of legMoves(r, a, c)) {
        const t = moveLegs(c, r.ref, move);
        for (let mask = 0; mask < 1 << near.length; mask++) {
          const others = near.filter((_, i) => mask & (1 << i));
          others.forEach(flip);
          const w = wiresOf(t);
          others.forEach(flip);
          if (w.wrong <= (best ? best.wires.wrong - 1 : wires.wrong - 2)) best = { c: t, wires: w, move, with: others };
        }
      }
      if (!best) continue;
      best.with.forEach(flip);
      [c, wires] = [best.c, best.wires];
      legs.set(r.ref, best.move);
      const name = `${a.ref}${r.ref !== a.ref ? ` (read as ${r.ref})` : ''}`;
      const moved = Object.keys(best.move).map((leg) => LEG_WORDS[leg] ?? `leg ${leg}`);
      turns.push(r.kind !== 'ic' ? `${name} is the wrong way round` : moved.length === 2 ? `${name} has its ${moved[0]} and ${moved[1]} swapped` : `${name} has its ${listed(moved)} on the wrong wires`);
    }
    return { wires, turns, legs };
  };
  const shown = turnsIn(read);
  const before = shown.wires;

  // Supplies, on the wire they power.
  const supplies: string[] = [];
  const readNetOf = (pin: string) => read.nets.find((n) => n.pins.some((p) => toAnswer(p) === pin));
  for (const s of answer.supplies) {
    const net = answer.nets.find((n) => n.name === s.net);
    const there = net?.pins.map(readNetOf).find((n) => !!n);
    const volts = there && read.supplies.find((x) => x.net === there.name)?.volts;
    if (volts === undefined) supplies.push(`no supply read on ${s.net} (${s.volts} V)`);
    else if (volts !== s.volts) supplies.push(`${s.net} read as ${volts} V, is ${s.volts} V`);
  }

  // Supplies the drawing doesn't give, on the wire most of their pins are on there. A battery of the
  // answer gives the supplies it stands for, its minus ground where it has no voltage; a wire named
  // for its voltage (+6V, GND) gives that, and so do the ground pin of a chip and the supply pin of
  // one that runs on nothing but 5 V. The power pins of a chip the drawing leaves out don't count.
  const pinGives = (pin: string): number | undefined => {
    const a = answer.parts.find((p) => p.ref === refOf(pin));
    if (a && isBattery(a)) return legOf(pin) === '-' ? 0 : undefined;
    const entry = a && entryOf(a, catalog);
    const type = entry?.pins.find((x) => x.name.toUpperCase() === legOf(pin))?.type;
    return type === 'ground' ? 0 : type === 'supply' && fiveVoltOnly(entry!) ? 5 : undefined;
  };
  const given = [answer, batteryPower({ format: CIRCUIT_FORMAT, title: 'answer', ...answer }).circuit].flatMap((c) =>
    c.nets.flatMap((n) => {
      const volts = [...c.supplies.filter((s) => s.net === n.name).map((s) => s.volts), supplyNamed(n.name), ...n.pins.map(pinGives)].find((v) => typeof v === 'number');
      return typeof volts === 'number' ? [{ pins: new Set(n.pins), volts }] : [];
    }),
  );
  const suppliesAdded = read.supplies.flatMap((s) => {
    const pins = (read.nets.find((n) => n.name === s.net)?.pins ?? []).map(toAnswer).filter((p): p is string => !!p && !unsaid.has(p));
    const on = (g: (typeof given)[number]) => 2 * pins.filter((p) => g.pins.has(p)).length >= pins.length;
    // Another voltage on a supply of the answer is said above.
    const known = (s.volts === 5 && read.nets.some((n) => n.name === s.net && n.pins.some((p) => pinGives(toAnswer(p) ?? '') === 5))) || given.some((g) => on(g) && (g.volts === s.volts || answer.supplies.some((x) => x.volts === g.volts)));
    return !pins.length || known ? [] : [`${s.net} (${s.volts} V) on ${pins.slice(0, 4).join(' ')}${pins.length > 4 ? ` and ${pins.length - 4} more` : ''}`];
  });

  // The questions, answered the way the drawing says: keep a doubted wire if its two pins are on
  // one wire of the answer. Removing one takes its pins away, as on the Check screen. A part asked
  // about which way round it goes is kept as shown unless turned round it has fewer wrong wires.
  // A leg of a part read turned is the leg the drawing has there: a wire to the emitter the read
  // calls the collector is a wire to the drawn emitter.
  // A part whose legs the Check screen asks to pick takes the choice with the fewest wrong wires; it
  // is kept as shown where that is as few as any.
  const turnedLegs = new Map(shown.legs);
  const asDrawn = (pin: string) => {
    const leg = turnedLegs.get(refOf(pin))?.[legOf(pin)];
    return leg ? `${refOf(pin)}.${leg}` : pin;
  };
  const truth = (d: Doubt, c: Circuit): { keep: boolean | undefined; take?: Record<string, string> } => {
    if (d.legs) {
      const wrong = d.legs.map((choice) => wiresOf(moveLegs(c, refOf(d.pins[0]), choice.take)).wrong);
      const fewest = Math.min(...wrong);
      if (wrong.every((n) => n === fewest)) return { keep: undefined };
      return wrong[0] === fewest ? { keep: true } : { keep: false, take: d.legs[wrong.indexOf(fewest)].take };
    }
    if (d.turn) {
      const shown = wiresOf(c).wrong;
      const turned = wiresOf(swapLegs(c, d.pins[0], d.pins[1])).wrong;
      return { keep: shown === turned ? undefined : shown < turned };
    }
    const [p, q] = d.pins.map(asDrawn).map(toAnswer);
    if (!p || !q || unsaid.has(p) || unsaid.has(q)) return { keep: undefined };
    return { keep: answerNet.has(p) && answerNet.get(p) === answerNet.get(q) };
  };
  const asked: Score['asked'] = [];
  let left = read;
  let moved = false;
  for (let i = 0; left.doubts?.length && i < 100; i++) {
    const [doubt, ...rest] = left.doubts;
    const { keep, take } = truth(doubt, left);
    asked.push({ doubt, crossing: doubt.note === DOUBT_CROSSING, keep });
    const settled = { ...left, doubts: rest.length ? rest : undefined };
    const net = left.nets.find((n) => n.pins.includes(doubt.pins[0]));
    if (keep === false) moved = true;
    if (keep === false && take) {
      left = moveLegs(settled, refOf(doubt.pins[0]), take);
      turnedLegs.delete(refOf(doubt.pins[0]));
    } else if (keep === false && doubt.turn) {
      left = swapLegs(settled, doubt.pins[0], doubt.pins[1]);
      turnedLegs.delete(refOf(doubt.pins[0]));
    } else left = keep === false && doubt.away && net ? splitNet(settled, net.name, doubt.away) : settled;
  }
  let answered = turnsIn(left);
  // Alike parts are taken for each other anew once the questions are answered, where that leaves
  // fewer mistakes: which is which is anyone's guess, and the wires the answers moved can say
  // otherwise than the wires first shown did (two switches each read with its middle leg on the
  // other's wire). Not before.
  if (!asBefore && moved && answered.wires.wrong + answered.turns.length > 0) {
    const again = score({ ...left, doubts: undefined }, key, catalog, askedParts, askedValues, { kinds: askedKinds, numbers: askedNumbers });
    if (again.wiresWrong + again.turns.length < answered.wires.wrong + answered.turns.length) answered = { wires: { lines: again.wires, wrong: again.wiresWrong }, turns: again.turns, legs: answered.legs };
  }
  const after = answered.wires;
  const partsAsked = askedParts.filter((ref) => readParts.has(ref)).length;
  const valuesAsked = askedValues.filter((v) => readParts.has(v.name)).length;
  const kindsAsked = askedKinds.filter((k) => readParts.has(k.name)).length;
  const numbersAsked = askedNumbers.flatMap((n) => n.refs).filter((ref) => readParts.has(ref)).length;
  const result: Score = {
    parts,
    partsRight,
    partsAsked,
    valuesAsked,
    kindsAsked,
    numbersAsked,
    partsCaught,
    valuesRight,
    partsAfter: parts.length - partsCaught,
    wires: before.lines,
    wiresWrong: before.wrong,
    supplies,
    suppliesAdded,
    asked,
    wiresWrongAfter: after.wrong,
    after: after.lines,
    turns: shown.turns,
    turnsAfter: answered.turns,
    partsRead: reading.parts.length - folded.size - pieceOf.size,
  };
  return { score: result, refsSwapped };
}

// --- First sight -------------------------------------------------------------------------------

// How the first read of a photo scored, with the code it was read with: the photo seen before
// anything was fixed for it.
export interface FirstSight {
  code: string;
  date: string;
  parts: number;
  wires: number;
  asked: number;
  caught: number;
  after: number;
}

// What a kept read says about first sight: the code it was read with, on a photo's first read only.
export interface Sighted {
  code?: string;
  firstSight?: FirstSight;
}

// What a new read of a photo keeps from its earlier read. A photo read before keeps its first sight
// and never gets one again; only its first read ever carries the code, and so may get one.
export function carried(earlier: Sighted | undefined, code: string): Sighted {
  if (!earlier) return { code };
  return earlier.firstSight ? { firstSight: earlier.firstSight } : {};
}

// A first sight is still to be taken: this is the photo's first read, it has none yet, and the code
// is still the code it was read with.
export const awaitsFirstSight = (read: Sighted, code: string): boolean => !read.firstSight && read.code === code;

// The first sight this score is, if one is still to be taken.
export function firstSightOf(read: Sighted, code: string, s: Score, date: string): FirstSight | undefined {
  if (!awaitsFirstSight(read, code)) return undefined;
  return { code, date, parts: s.parts.length, wires: s.wiresWrong, asked: s.asked.length, caught: s.asked.filter((q) => q.keep === false).length, after: s.wiresWrongAfter };
}
