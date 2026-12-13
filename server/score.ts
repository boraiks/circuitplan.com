// How a reading compares with an answer written by hand, for the measure tool (server/measure.ts):
// which parts are right, which wires are joined or split wrongly, and what the questions on the Check
// screen catch. Kept apart from the tool, which reads photos and costs money, so it can be tested.

import { batteryPower, batteryVolts, isBattery } from '../core/src/battery.ts';
import { CIRCUIT_FORMAT, GENERIC_PINS, SAME_ENDS } from '../core/src/circuit.ts';
import type { Circuit, Doubt, Part, PartKind } from '../core/src/circuit.ts';
import type { Catalog, CatalogEntry, PinType } from '../core/src/catalog.ts';
import { inUnit, unitsOf } from '../core/src/chip-units.ts';
import { SAME_LEGS } from '../core/src/devices.ts';
import { splitNet, swapLegs } from '../core/src/edit.ts';
import { readTwoWays, seenOnce } from '../core/src/compare.ts';
import { matchPart } from '../core/src/naming.ts';
import { DOUBT_CROSSING } from '../core/src/reading.ts';
import { validateCircuit } from '../core/src/validate.ts';
import { parseValue } from '../core/src/values.ts';

export interface Answer {
  parts: Part[];
  nets: { name: string; pins: string[] }[];
  supplies: { net: string; volts: number }[];
}

const refOf = (pin: string) => pin.slice(0, pin.indexOf('.'));
const legOf = (pin: string) => pin.slice(pin.indexOf('.') + 1);
const family = (kind: PartKind) => (kind === 'ic' ? 'ic' : 'two');
const entryOf = (p: Part, catalog: Catalog): CatalogEntry | undefined => (p.part ? (catalog.entry(p.part) ?? matchPart(p.part, catalog).entry) : undefined);
const describe = (p: Part) => `${p.ref} (${[p.kind === 'ic' ? '' : p.kind, p.part ?? p.value ?? ''].filter(Boolean).join(' ')})`;

function sameValue(x?: string, y?: string): boolean {
  if (!x || !y) return !x && !y;
  const u = parseValue(x);
  const v = parseValue(y);
  if (u !== undefined && v !== undefined) return Math.abs(u - v) <= 1e-9 * Math.max(Math.abs(u), Math.abs(v));
  // A battery's voltage, written "9V" or "+9V".
  const volts = (s: string) => (/v$/i.test(s.trim()) ? batteryVolts(s) : undefined);
  const [a, b] = [volts(x), volts(y)];
  if (a !== undefined && b !== undefined) return a === b;
  return x.toLowerCase() === y.toLowerCase();
}
// Parts that are the same as far as the drawing says: which is which is anyone's guess where it names neither.
const alike = (x: Part, y: Part, catalog: Catalog) => x.kind === y.kind && sameValue(x.value, y.value) && samePart(x.part, y.part, catalog);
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
function pairUp(read: Part[], answer: Part[], catalog: Catalog): Map<string, Part> {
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
  const same = (r: Part, a: Part) => r.kind === a.kind && sameValue(r.value, a.value) && samePart(r.part, a.part, catalog);
  pass((r, a) => r.ref.toUpperCase() === a.ref && same(r, a));
  pass(same);
  pass((r, a) => r.ref.toUpperCase() === a.ref && family(r.kind) === family(a.kind));
  // A part read as another kind, with the value printed by it: one part wrong, not one missing and one extra.
  pass((r, a) => r.kind !== 'ic' && a.kind !== 'ic' && a.value !== undefined && sameValue(r.value, a.value));
  pass((r, a) => r.kind === a.kind);
  return pairs;
}

export interface Score {
  parts: string[];
  partsRight: number;
  // Parts the Check screen asks about (only one read saw them), and values it asks to pick. The part
  // errors these catch (an extra part, a value with the drawn one among the choices), and the part
  // errors left once each is answered the way the drawing says.
  partsAsked: number;
  valuesAsked: number;
  partsCaught: number;
  // The parts whose value the Check screen asks to pick although it was read right.
  valuesRight: string[];
  partsAfter: number;
  wires: string[];
  wiresWrong: number;
  supplies: string[];
  asked: { doubt: Doubt; crossing: boolean; keep: boolean | undefined }[];
  wiresWrongAfter: number;
  after: string[];
}

// A chip's supply pins, which a drawing of gates leaves out.
const POWER = new Set<PinType>(['supply', 'negative-supply', 'ground']);

// What the Check screen asks about a read: the parts only one read saw, and the values to pick from,
// while the part still has one of them.
export function questionsIn(c: Circuit, notes: string[]): { parts: string[]; values: ReturnType<typeof readTwoWays> } {
  const values = readTwoWays(notes).filter((d) => {
    const value = c.parts.find((p) => p.ref === d.name)?.value;
    return !!value && d.seen.includes(value);
  });
  return { parts: seenOnce(notes), values };
}

export function score(reading: Circuit, key: Answer, catalog: Catalog, askedParts: string[] = [], askedValues: { name: string; seen: string[] }[] = []): Score {
  // A battery and the supplies it gives are the same circuit: where only one side has a battery,
  // it becomes its supplies, as the site turns it before placing.
  const battery = (parts: Part[]) => parts.some(isBattery);
  const read = battery(reading.parts) && !battery(key.parts) ? batteryPower(reading).circuit : reading;
  let answer = key;
  if (battery(key.parts) && !battery(reading.parts)) {
    const { parts, nets, supplies } = batteryPower({ format: CIRCUIT_FORMAT, title: 'answer', ...key }).circuit;
    answer = { parts, nets, supplies };
  }
  const pairs = pairUp(read.parts, answer.parts, catalog);
  const paired = new Set([...pairs.values()].map((a) => a.ref));
  const readParts = new Map(read.parts.map((p) => [p.ref, p]));
  const readOf = (a: Part) => {
    for (const [ref, x] of pairs) if (x.ref === a.ref) return readParts.get(ref);
  };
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
  const toAnswer = (pin: string): string | undefined => {
    const a = pairs.get(refOf(pin));
    if (!a) return undefined;
    let leg = legOf(pin).toUpperCase();
    // A part read as another kind counts once, under parts: its legs are taken in order.
    const r = readParts.get(refOf(pin));
    if (r && r.kind !== a.kind) {
      const [from, to] = [GENERIC_PINS[r.kind], GENERIC_PINS[a.kind]];
      const i = from?.indexOf(leg) ?? -1;
      if (to && i >= 0 && i < to.length) leg = to[i];
    }
    const chip = piecesOf(a);
    const own = chip?.entry.pins.find((x) => x.name.toUpperCase() === leg);
    const piece = own?.unit !== undefined ? pieces.get(a.ref)?.get(own.unit) : undefined;
    if (own && piece !== undefined && piece !== own.unit) {
      const twin = chip!.entry.pins.find((x) => x.unit === piece && inUnit(x) === inUnit(own));
      if (twin) leg = twin.name.toUpperCase();
    }
    leg = inputs.get(a.ref)?.get(leg) ?? leg;
    const pair = turned.has(a.ref) ? swaps(a, r)?.find((x) => x.includes(leg)) : undefined;
    if (pair) leg = pair[1 - pair.indexOf(leg)];
    return `${a.ref}.${leg}`;
  };
  const mapped = (c: Circuit) => c.nets.map((n) => n.pins.map(toAnswer).filter((p): p is string => !!p && !unsaid.has(p)));
  const agreement = () => {
    let n = 0;
    for (const net of mapped(read)) for (let i = 0; i < net.length; i++) for (let j = i + 1; j < net.length; j++) if (answerNet.has(net[i]) && answerNet.get(net[i]) === answerNet.get(net[j])) n++;
    return n;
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
  for (let round = 0; round < 8; round++) {
    let changed = false;
    // Inputs first: what a piece or a part is taken for is only weighed right with its inputs right.
    for (const a of answer.parts) if (paired.has(a.ref) && bestInputs(a)) changed = true;
    // On a drawing without names, which of two alike parts is which is anyone's guess too: two read
    // parts swap the answer parts they are taken for where the wires agree better that way, each
    // turned the way that agrees best (a resistor taken for another is mostly turned too).
    const readRefs = [...pairs.keys()];
    for (const [i, x] of readRefs.entries()) {
      for (const y of readRefs.slice(i + 1)) {
        const [ax, ay] = [pairs.get(x)!, pairs.get(y)!];
        if (!alike(ax, ay, catalog)) continue;
        const before = agreement();
        const was = [ax, ay].map((a) => turned.has(a.ref));
        pairs.set(x, ay).set(y, ax);
        if (bestTurns([ax, ay]) > before) changed = true;
        else {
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
    if (r.kind !== 'ic' && a.value !== undefined && !sameValue(r.value, a.value)) wrong.push(`value ${r.value ?? 'none'}, is ${a.value}`);
    else if (askedValues.some((v) => v.name === r.ref)) valuesRight.push(r.ref);
    if (!wrong.length) {
      partsRight++;
      continue;
    }
    // A value the Check screen asks to pick, with the drawn one among the choices: right once
    // answered, where the value was all that was wrong.
    const picked = r.kind === a.kind && r.kind !== 'ic' && wrong.length === 1 && !!askedValues.find((v) => v.name === r.ref)?.seen.some((s) => sameValue(s, a.value));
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
  const before = wiresOf(read);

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

  // The questions, answered the way the drawing says: keep a doubted wire if its two pins are on
  // one wire of the answer. Removing one takes its pins away, as on the Check screen. A part asked
  // about which way round it goes is kept as shown unless turned round it has fewer wrong wires.
  const truth = (d: Doubt, c: Circuit) => {
    if (d.turn) {
      const shown = wiresOf(c).wrong;
      const turned = wiresOf(swapLegs(c, d.pins[0], d.pins[1])).wrong;
      return shown === turned ? undefined : shown < turned;
    }
    const [p, q] = d.pins.map(toAnswer);
    if (!p || !q || unsaid.has(p) || unsaid.has(q)) return undefined;
    return answerNet.has(p) && answerNet.get(p) === answerNet.get(q);
  };
  const asked: Score['asked'] = [];
  let left = read;
  for (let i = 0; left.doubts?.length && i < 100; i++) {
    const [doubt, ...rest] = left.doubts;
    const keep = truth(doubt, left);
    asked.push({ doubt, crossing: doubt.note === DOUBT_CROSSING, keep });
    const settled = { ...left, doubts: rest.length ? rest : undefined };
    const net = left.nets.find((n) => n.pins.includes(doubt.pins[0]));
    if (keep === false && doubt.turn) left = swapLegs(settled, doubt.pins[0], doubt.pins[1]);
    else left = keep === false && doubt.away && net ? splitNet(settled, net.name, doubt.away) : settled;
  }
  const after = wiresOf(left);
  const partsAsked = askedParts.filter((ref) => readParts.has(ref)).length;
  const valuesAsked = askedValues.filter((v) => readParts.has(v.name)).length;
  return { parts, partsRight, partsAsked, valuesAsked, partsCaught, valuesRight, partsAfter: parts.length - partsCaught, wires: before.lines, wiresWrong: before.wrong, supplies, asked, wiresWrongAfter: after.wrong, after: after.lines };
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
