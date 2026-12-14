// Two reads of the same photo made into one circuit.
//
// Where both reads put pins on the same wire, the wire is kept as read. Where only one read
// joined two groups of pins, the join is kept but doubted: the student keeps or removes it
// on the Check screen, and removing it takes away exactly the pins that read added. A wire
// one read was unsure of is settled when the other read saw it clearly. What a doubt can't
// express (which part it is, a value, a pin read on two different supplies) follows the
// main read, with a note asking the student to check it.
//
// With a third read (a witness), the main read is a closer look by a stronger model and the
// other two are cheap ones. Its wires stand where a cheap read agrees with it; a wire is only
// asked about where both cheap reads agree with each other against it. Whether a part is a
// diode, an LED or a zener goes by two reads of three, and is asked about where that is not what
// the main read saw. A transistor whose legs the reads put on different wires is one question,
// with each read's legs to pick from.

import { CIRCUIT_FORMAT, GENERIC_PINS, SAME_ENDS } from './circuit.ts';
import type { Circuit, Doubt, Net, Part, PartKind, SchematicLayout, Supply } from './circuit.ts';
import type { Catalog } from './catalog.ts';
import { unlitLeds } from './checks.ts';
import { isThreeLegged, isUnnamed, SAME_LEGS } from './devices.ts';
import { listed } from './naming.ts';
import { DOUBT_CROSSING, DOUBT_TWO_WIRES, DOUBT_UNSURE } from './reading.ts';
import type { ReadingResult } from './reading.ts';
import { validateCircuit } from './validate.ts';
import { onSeries, parseValue, plausibleValue, usualCapacitance } from './values.ts';

export const DOUBT_ONE_READ = 'Only one of the two reads saw this wire.';
export const DOUBT_STRONG_ONLY = 'Only one of the three reads saw this wire.';
export const DOUBT_TWO_OF_THREE = 'Two of the three reads saw this wire.';

// How far apart in the photo (0 to 1000 across and down) two reads may see the same part.
const NEAR = 150;
// How much nearer a part of the same ref counts than one of the same kind, when parts are paired by place.
const SAME_REF = 50;

// Each kind of part, with "a" or "an" in front, as the notes say it.
const A_KIND: Record<PartKind, string> = {
  resistor: 'a resistor',
  capacitor: 'a capacitor',
  'capacitor-polarized': 'an electrolytic capacitor',
  inductor: 'an inductor',
  led: 'an LED',
  diode: 'a diode',
  zener: 'a zener diode',
  photoresistor: 'a photoresistor',
  thermistor: 'a thermistor',
  diac: 'a diac',
  photodiode: 'a photodiode',
  phototransistor: 'a phototransistor',
  microphone: 'a microphone',
  battery: 'a battery',
  lamp: 'a lamp',
  ic: 'a part',
};

// Kinds the reads often take for each other, drawn nearly alike: their legs and values are in the
// same place.
const KIND_GROUP: Partial<Record<PartKind, string>> = { capacitor: 'capacitor', 'capacitor-polarized': 'capacitor', diode: 'diode', led: 'diode', zener: 'diode' };
const sameGroup = (x: PartKind, y: PartKind) => x === y || (!!KIND_GROUP[x] && KIND_GROUP[x] === KIND_GROUP[y]);
// A value means the same on both kinds: farads on either capacitor, not a diode's type and an LED's colour.
const sameMeaning = (x: PartKind, y: PartKind) => x === y || (KIND_GROUP[x] === 'capacitor' && KIND_GROUP[y] === 'capacitor');

const refOf = (pin: string) => pin.slice(0, pin.indexOf('.'));
const legOf = (pin: string) => pin.slice(pin.indexOf('.') + 1);
const family = (kind: PartKind) => (kind === 'ic' ? 'ic' : 'two');

// Where a read saw a part in the photo; a chip drawn in pieces is in the middle of them.
function seenAt(c: Circuit, ref: string): { x: number; y: number } | undefined {
  const spots = c.layout?.seen?.[ref];
  if (!spots?.length) return undefined;
  return { x: spots.reduce((s, p) => s + p.x, 0) / spots.length, y: spots.reduce((s, p) => s + p.y, 0) / spots.length };
}

// A polarized part the two reads saw the other way round, named by its first leg.
const FIRST_LEG: Record<string, string> = { '+': 'plus leg', A: 'anode', C: 'collector', D: 'drain' };
export const turnNote = (ref: string, leg: string) =>
  `The two reads saw ${ref} the other way round. Keep it if its ${FIRST_LEG[leg] ?? `leg ${leg}`} is on the wire your schematic shows; otherwise turn it round.`;
// A transistor's legs, as the choices name them.
const LEG_WORDS: Record<string, string> = { C: 'collector', B: 'base', E: 'emitter', D: 'drain', G: 'gate', S: 'source' };
export const legsNote = (ref: string) => `The reads put the legs of ${ref} on different wires. Pick the one your schematic shows.`;

// The legs of a part with three legs whose order only its type tells: a transistor, a MOSFET or
// a JFET, with or without a part number.
function threeLegs(q: Part, catalog: Catalog): string[] | undefined {
  if (q.kind !== 'ic' || !q.part) return undefined;
  const entry = catalog.entry(q.part);
  if (entry) return isThreeLegged(entry.family) && entry.pins.length === 3 ? entry.pins.map((p) => p.name) : undefined;
  if (!isUnnamed(q.part)) return undefined;
  return q.part === 'transistor' ? ['C', 'B', 'E'] : q.part === 'MOSFET' || q.part === 'JFET' ? ['D', 'G', 'S'] : undefined;
}
// Every order of a few legs, as read first.
const orders = (xs: string[]): string[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest])));

// A part only one read saw: the Check screen asks to remove it if it isn't on the schematic.
const seenOnceNote = (ref: string) => `Only one of the two reads saw ${ref}. Remove it if it isn't on your schematic.`;
// A part the closer look didn't see: it is left out, and the student may add it.
const leftOutNote = (p: Part) => {
  const marked = p.kind === 'ic' ? p.part : p.value;
  return `One read saw ${A_KIND[p.kind]}${marked ? ` marked ${marked}` : ''} that the stronger read didn't, so it is left out. Add it if it is on your schematic.`;
};
export const seenOnce = (notes: string[]): string[] => notes.flatMap((n) => /^Only one of the two reads saw (\S+)\. Remove it/.exec(n)?.[1] ?? []);
// The values and supply voltages the two reads saw differently: the part or supply wire, and what
// each read saw, as their notes say. Also a capacitor's value that is unusual for it: what was
// read, the value it more likely has, and what it is unusual for.
export const readTwoWays = (notes: string[]): { note: string; name: string; seen: [string, string]; unusual?: string }[] =>
  notes.flatMap((note) => {
    const m = /^(\S+) was read as (.+?) (?:once|twice) and (.+?) once; (?!it is shown)(.+) is used\. Check it\.$/.exec(note);
    if (m) return [{ note, name: m[1], seen: [m[2], m[3]] as [string, string] }];
    const u = /^(\S+) was read as (.+?), which is unusual for (.+?); it may be (.+?)\. Check it\.$/.exec(note);
    return u ? [{ note, name: u[1], seen: [u[2], u[4]] as [string, string], unusual: u[3] }] : [];
  });

// Which kind a part is, where the reads saw it as different kinds: the kind shown first, then the others.
const kindNote = (ref: string, shown: PartKind, seen: PartKind[]) => {
  const said = seen.map((k) => `${A_KIND[k]} ${seen.filter((x) => x === k).length === 2 ? 'twice' : 'once'}`).filter((s, i, all) => all.indexOf(s) === i);
  return `${ref} was read as ${listed(said)}; it is shown as ${A_KIND[shown]}. Check it.`;
};
const KIND_OF = new Map(Object.entries(A_KIND).map(([k, a]) => [a, k as PartKind]));
export const readKinds = (notes: string[]): { note: string; name: string; kinds: PartKind[] }[] =>
  notes.flatMap((note) => {
    const m = /^(\S+) was read as (.+); it is shown as (.+?)\. Check it\.$/.exec(note);
    const said = m?.[2].split(/, | and /).map((s) => KIND_OF.get(s.replace(/ (?:once|twice)$/, '')));
    const shown = m && KIND_OF.get(m[3]);
    if (!m || !shown || !said?.length || said.some((k) => !k)) return [];
    return [{ note, name: m[1], kinds: [shown, ...(said as PartKind[]).filter((k) => k !== shown)] }];
  });

// A capacitor whose value is unusual for it (values.ts) is asked about with the value it more
// likely has, unless its value is asked about already.
export function askUnusual<T extends ReadingResult>(result: T): T {
  const asked = new Set(readTwoWays(result.notes).map((d) => d.name));
  const notes = result.circuit.parts.flatMap((p) => {
    const likely = p.value && !asked.has(p.ref) ? usualCapacitance(p.kind, p.value) : undefined;
    return likely ? [`${p.ref} was read as ${p.value}, which is unusual for ${A_KIND[p.kind]}; it may be ${likely}. Check it.`] : [];
  });
  return notes.length ? { ...result, notes: [...result.notes, ...notes] } : result;
}

// An electrolytic with its plus leg on the base of an NPN transistor and its minus leg on the
// collector of one is asked about which way round it goes: a collector sits higher than a base, so
// the plus leg goes there. Not asked where it is asked already.
export function askReversed<T extends ReadingResult>(result: T, catalog: Catalog): T {
  const c = result.circuit;
  const npn = (pin: string, leg: string) => {
    const part = c.parts.find((p) => p.ref === pin.slice(0, pin.indexOf('.')));
    const entry = part?.part ? catalog.entry(part.part) : undefined;
    return pin.endsWith(`.${leg}`) && entry?.family === 'transistor' && entry.polarity === 'npn';
  };
  const on = (pin: string, leg: string) => c.nets.find((n) => n.pins.includes(pin))?.pins.find((p) => npn(p, leg));
  const doubts = c.parts.flatMap((p): Doubt[] => {
    const [plus, minus] = [`${p.ref}.+`, `${p.ref}.-`];
    const [base, collector] = [on(plus, 'B'), on(minus, 'C')];
    if (p.kind !== 'capacitor-polarized' || !base || !collector || c.doubts?.some((d) => d.turn && d.pins.includes(plus))) return [];
    const note = `${p.ref} looks the wrong way round: its plus leg is on the base of ${refOf(base)} and its minus leg on the collector of ${refOf(collector)}, which is the higher side. Keep it if your schematic shows it so; otherwise turn it round.`;
    return [{ pins: [plus, minus], note, turn: true }];
  });
  // An LED that can never light as read, and could turned round (checks.ts).
  for (const { ref } of unlitLeds(c, catalog)) {
    const [a, k] = [`${ref}.A`, `${ref}.K`];
    if (c.doubts?.some((d) => d.turn && d.pins.includes(a))) continue;
    doubts.push({ pins: [a, k], note: ledNote(ref), turn: true });
  }
  return doubts.length ? { ...result, circuit: { ...c, doubts: [...(c.doubts ?? []), ...doubts] } } : result;
}
export const ledNote = (ref: string) => `${ref} looks the wrong way round: as shown, its anode is never higher than its cathode, so it can't light. Keep it if your schematic shows it so; otherwise turn it round.`;

function sameValue(x: string, y: string): boolean {
  const u = parseValue(x);
  const v = parseValue(y);
  if (u !== undefined && v !== undefined) return Math.abs(u - v) <= 1e-9 * Math.max(Math.abs(u), Math.abs(v));
  return x.toLowerCase() === y.toLowerCase();
}

// "U1 OUT", "U1 OUT and R3 1", "U1 OUT, R3 1 and C2 2", "5 pins".
function pinList(pins: string[]): string {
  const names = pins.map((p) => p.replace('.', ' '));
  if (names.length > 3) return `${names.length} pins`;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

// A read is worth a second opinion when it left anything unclear: a doubt, a note about
// something it couldn't make out, or a problem the normal validation finds.
export function needsSecondRead(result: ReadingResult, catalog: Catalog): boolean {
  return result.unclear > 0 || (result.circuit.doubts?.length ?? 0) > 0 || validateCircuit(result.circuit, catalog).length > 0;
}

interface Group {
  pins: string[];
  a?: number; // net index in the main read
  b?: number; // net index in the other read
}

// How many times further out, across and down, the other read saw the parts both named alike than
// the main read did: a read now and then gives its spots on a scale of its own. A factor is only
// taken where it is a tenth or more off and three in four of those parts sit within 40 of where it
// puts them; a read that mixes scales part by part gets none.
function scaleOf(a: Circuit, b: Circuit): { x: number; y: number } {
  const pairs = b.parts.flatMap((p) => {
    const q = a.parts.find((x) => x.ref === p.ref && family(x.kind) === family(p.kind));
    const s = seenAt(b, p.ref);
    const t = q && seenAt(a, q.ref);
    return s && t ? [{ s, t }] : [];
  });
  const fit = (axis: 'x' | 'y') => {
    const list = pairs.filter(({ s, t }) => s[axis] >= 50 && t[axis] >= 50);
    if (list.length < 4) return 1;
    const ratios = list.map(({ s, t }) => t[axis] / s[axis]).sort((m, n) => m - n);
    const f = ratios[Math.floor(ratios.length / 2)];
    const close = list.filter(({ s, t }) => Math.abs(s[axis] * f - t[axis]) <= 40).length;
    return Math.abs(f - 1) >= 0.1 && close >= 0.75 * list.length ? f : 1;
  };
  return { x: fit('x'), y: fit('y') };
}

// Which part of the other read is which part of the main read (other ref -> main part): the same
// ref or the same kind in about the same spot, then the same ref anywhere. The spot is where the
// read saw it in the photo, on the main read's scale: each read's layout is spread out by its own
// parts.
function pairParts(a: Circuit, b: Circuit): Map<string, Part> {
  const fit = scaleOf(a, b);
  const apart = (p: Part, q: Part) => {
    const s = seenAt(b, p.ref);
    const t = seenAt(a, q.ref);
    return s && t ? Math.hypot(s.x * fit.x - t.x, s.y * fit.y - t.y) : Infinity;
  };
  const mainOf = new Map<string, Part>(); // other ref -> main part
  const otherOf = new Map<string, Part>(); // main ref -> other part
  // First, the parts of a kind both reads named alike (R1, R2 and R3 in each) go by their refs
  // where the spots can't pair them: more of them have no part of the kind near them in the other
  // read than sit nearest a part of another ref. A read may give some spots in pixels of the photo
  // and others from 0 to 1000.
  const sort = (p: Part) => p.kind.replace(/-polarized$/, '');
  for (const kind of new Set(a.parts.filter((q) => q.kind !== 'ic').map(sort))) {
    const mine = a.parts.filter((q) => sort(q) === kind);
    const theirs = b.parts.filter((p) => sort(p) === kind);
    const refs = (list: Part[]) => list.map((x) => x.ref).sort().join(' ');
    if (refs(mine) !== refs(theirs)) continue;
    const nearest = (p: Part) => mine.reduce((m, q) => (apart(p, q) < apart(p, m) ? q : m));
    const lost = theirs.filter((p) => apart(p, nearest(p)) > NEAR).length;
    const crossed = theirs.filter((p) => apart(p, nearest(p)) <= NEAR && nearest(p).ref !== p.ref).length;
    if (lost <= crossed) continue;
    for (const p of theirs) {
      mainOf.set(p.ref, mine.find((q) => q.ref === p.ref)!);
      otherOf.set(p.ref, p);
    }
  }
  const pairUp = (ok: (p: Part, q: Part) => boolean, score: (p: Part, q: Part) => number) => {
    const pairs: { p: Part; q: Part; s: number }[] = [];
    for (const p of b.parts) {
      if (mainOf.has(p.ref)) continue;
      for (const q of a.parts) if (!otherOf.has(q.ref) && ok(p, q)) pairs.push({ p, q, s: score(p, q) });
    }
    pairs.sort((x, y) => x.s - y.s);
    for (const { p, q } of pairs) {
      if (mainOf.has(p.ref) || otherOf.has(q.ref)) continue;
      mainOf.set(p.ref, q);
      otherOf.set(q.ref, p);
    }
  };
  // The nearest first, a part of the same ref counted a little nearer than one of the same kind: two
  // reads that numbered alike parts the other way round see each where the other read sees it.
  const sameRef = (p: Part, q: Part) => p.ref === q.ref && family(p.kind) === family(q.kind);
  pairUp((p, q) => (sameRef(p, q) || p.kind === q.kind) && apart(p, q) <= NEAR, (p, q) => apart(p, q) - (sameRef(p, q) ? SAME_REF : 0));
  pairUp(sameRef, () => 0);
  // Last, a part each read has just one of, by what it is, wherever they put it: two reads that
  // named it differently and placed it apart would otherwise make it two parts. Without a value on
  // both, it is the only part of its kind in each read.
  const single = (c: Circuit, kind: PartKind) => c.parts.filter((x) => x.kind === kind).length === 1;
  const sameAs = (p: Part, q: Part) =>
    p.kind === q.kind &&
    (p.kind === 'ic'
      ? !!p.part && p.part === q.part && (!p.value || !q.value || sameValue(p.value, q.value))
      : p.value && q.value
        ? sameValue(p.value, q.value)
        : single(a, p.kind) && single(b, p.kind));
  const leftA = () => a.parts.filter((q) => !otherOf.has(q.ref));
  const leftB = () => b.parts.filter((p) => !mainOf.has(p.ref));
  for (const p of leftB()) {
    const [q, more] = leftA().filter((x) => sameAs(p, x));
    if (!q || more || leftB().filter((x) => sameAs(x, q)).length > 1) continue;
    mainOf.set(p.ref, q);
    otherOf.set(q.ref, p);
  }
  return mainOf;
}

// A verified part beats an unverified one; otherwise the main read's part is used.
const usesOther = (q: Part, p: Part, catalog: Catalog) => !!p.part && (!q.part || (!catalog.entry(q.part) && !!catalog.entry(p.part)));

// How the other read's parts and pins are named in the result.
interface Aligned {
  mainOf: Map<string, Part>; // other ref -> main part
  otherOf: Map<string, Part>; // main ref -> other part
  leftOut: Set<string>; // other refs left out of a closer look
  refFor: Map<string, string>; // other ref -> ref in the result
  // Refs whose pins only one read can place.
  onlyMain: Set<string>;
  onlyOther: Set<string>;
  // Other refs whose legs are taken another way than read: each leg -> the main read's leg.
  turned: Map<string, Map<string, string>>;
  // What each of those is: a part with a plus and a minus the other way round, or a part with three legs.
  turns: Map<string, 'polar' | 'legs'>;
  mapPin: (pin: string) => string | undefined;
}

function align(a: Circuit, b: Circuit, catalog: Catalog, closer: boolean): Aligned {
  const mainOf = pairParts(a, b);
  const otherOf = new Map([...mainOf].map(([ref, q]) => [q.ref, b.parts.find((p) => p.ref === ref)!]));
  // Refs in the result are the main read's; a part only the other read saw keeps its own ref
  // unless the main read already uses it.
  const leftOut = new Set(closer ? b.parts.filter((p) => !mainOf.has(p.ref)).map((p) => p.ref) : []);
  const refFor = new Map<string, string>();
  const taken = new Set(a.parts.map((q) => q.ref));
  for (const p of b.parts) {
    const q = mainOf.get(p.ref);
    if (q) {
      refFor.set(p.ref, q.ref);
      continue;
    }
    if (leftOut.has(p.ref)) continue;
    let ref = p.ref;
    if (taken.has(ref)) {
      const prefix = ref.replace(/\d+$/, '') || 'X';
      let n = 1;
      while (taken.has(`${prefix}${n}`)) n++;
      ref = `${prefix}${n}`;
    }
    taken.add(ref);
    refFor.set(p.ref, ref);
  }
  // A part the other read didn't see, or a chip the two reads took for different parts: its pins
  // come from the read whose part is used, and join the circuit as that read has them.
  const onlyMain = new Set<string>();
  const onlyOther = new Set<string>();
  for (const q of a.parts) {
    const p = otherOf.get(q.ref);
    if (!p) onlyMain.add(q.ref);
    else if (q.kind === 'ic' && q.part !== p.part) (usesOther(q, p, catalog) ? onlyOther : onlyMain).add(q.ref);
  }
  for (const p of b.parts) if (!mainOf.has(p.ref) && !leftOut.has(p.ref)) onlyOther.add(refFor.get(p.ref)!);

  // A chip's gates (or flip-flops) are all alike, so the two reads may have used them in a
  // different order. The one drawn in the same place in the photo is the same one.
  const gatePin = new Map<string, string>(); // other read's pin -> the same pin of the gate in the main read
  for (const p of b.parts) {
    const q = mainOf.get(p.ref);
    const entry = q?.part !== undefined && q.part === p.part ? catalog.entry(q.part) : undefined;
    const from = b.layout?.units?.[p.ref] ?? [];
    const to = q ? (a.layout?.units?.[q.ref] ?? []) : [];
    // In the order of the pieces.
    const seenFrom = b.layout?.seen?.[p.ref] ?? [];
    const seenTo = q ? (a.layout?.seen?.[q.ref] ?? []) : [];
    if (!entry || !from.length || from.length !== to.length || seenFrom.length !== from.length || seenTo.length !== to.length) continue;
    const pairs = from
      .flatMap((f, i) => to.map((t, j) => ({ f, t, d: Math.hypot(seenFrom[i].x - seenTo[j].x, seenFrom[i].y - seenTo[j].y) })))
      .filter(({ f, t, d }) => f.gate === t.gate && d <= NEAR)
      .sort((x, y) => x.d - y.d);
    const matched = new Map<number, number>();
    for (const { f, t } of pairs) if (!matched.has(f.unit) && ![...matched.values()].includes(t.unit)) matched.set(f.unit, t.unit);
    if (matched.size !== from.length) continue;
    const bare = (name: string, unit: number) => name.replace(String(unit), '');
    for (const [f, t] of matched) {
      for (const x of entry.pins.filter((pin) => pin.unit === f)) {
        const twin = entry.pins.find((pin) => pin.unit === t && bare(pin.name, t) === bare(x.name, f));
        if (twin) gatePin.set(`${p.ref}.${x.name}`, twin.name);
      }
    }
  }

  // The other read's pins in the result's names. A leg of a part the two reads took for
  // different two-terminal kinds keeps its place (first leg to first leg), unless it is turned.
  const otherPart = new Map(b.parts.map((p) => [p.ref, p]));
  const turned = new Map<string, Map<string, string>>();
  const placed = (p: Part, q: Part, leg: string) => (q.kind === p.kind ? leg : GENERIC_PINS[q.kind]?.[GENERIC_PINS[p.kind]?.indexOf(leg) ?? -1]);
  const mapPin = (pin: string): string | undefined => {
    const from = refOf(pin);
    const ref = refFor.get(from);
    if (!ref || (onlyMain.has(ref) && otherOf.has(ref))) return undefined;
    const p = otherPart.get(from)!;
    const q = a.parts.find((x) => x.ref === ref);
    if (q && q.kind !== p.kind) {
      const leg = placed(p, q, turned.get(from)?.get(legOf(pin)) ?? legOf(pin));
      return leg ? `${ref}.${leg}` : undefined;
    }
    const leg = gatePin.get(pin) ?? legOf(pin);
    return `${ref}.${turned.get(from)?.get(leg) ?? leg}`;
  };
  // Which leg of a resistor is leg 1 is anyone's guess, and the two reads may guess
  // differently. Each such part is turned the way that agrees best with the main read. A
  // polarized part is turned too, so that its wires compare, but which way round it goes is
  // then asked about: the two reads saw it differently. So is a part the two reads took for
  // different two-terminal kinds where one of them has legs alike, as an electrolytic read once
  // as a plain capacitor. A switch that only opens and closes has two legs wired, and either may
  // be the one that moves. A transistor's (or a MOSFET's) three legs are taken in the order that
  // agrees best, and which order is right is asked about.
  const wired = (c: Circuit, ref: string) => [...new Set(c.nets.flatMap((n) => n.pins).filter((x) => refOf(x) === ref).map(legOf))].sort();
  const swaps = (q: Part, p: Part): { pairs: [string, string][]; polar?: true } | undefined => {
    if (SAME_ENDS.has(q.kind)) return { pairs: [['1', '2']] };
    const family = q.part ? catalog.entry(q.part)?.family : undefined;
    if (family === 'switch') {
      const [mine, theirs] = [wired(a, q.ref), wired(b, p.ref)];
      if (mine.length === 2 && mine.join() === theirs.join()) return { pairs: [[mine[0], mine[1]]] };
    }
    const alike = family ? SAME_LEGS[family] : undefined;
    if (alike) return { pairs: alike };
    const legs = q.part ? undefined : GENERIC_PINS[q.kind];
    return legs?.length === 2 ? { pairs: [[legs[0], legs[1]]], polar: true } : undefined;
  };
  const both = (pairs: [string, string][]) => new Map(pairs.flatMap(([x, y]) => [[x, y], [y, x]] as [string, string][]));
  // The ways the other read's legs of a part may be taken besides as read.
  const ways = (p: Part, q: Part): Map<string, string>[] => {
    if (q.kind !== p.kind) {
      const legs = (SAME_ENDS.has(p.kind) || SAME_ENDS.has(q.kind)) && GENERIC_PINS[q.kind]?.length === 2 ? GENERIC_PINS[p.kind] : undefined;
      return legs?.length === 2 ? [both([[legs[0], legs[1]]])] : [];
    }
    if (q.part !== p.part) return [];
    const three = threeLegs(q, catalog);
    if (three) return orders(three).slice(1).map((o) => new Map(three.map((leg, i) => [leg, o[i]])));
    const turn = swaps(q, p);
    return turn ? [both(turn.pairs)] : [];
  };
  const mainNet = new Map(a.nets.flatMap((n, i) => n.pins.map((p) => [p, i] as const)));
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    const nets = b.nets.map((n) => n.pins.map((p) => ({ from: p, to: mapPin(p) })));
    for (const p of b.parts) {
      const q = mainOf.get(p.ref);
      const options = q ? ways(p, q) : [];
      if (!q || !options.length) continue;
      // How many other pins would share its wires in both reads.
      const agreement = (turn: Map<string, string> | undefined) => {
        let n = 0;
        for (const net of nets) {
          for (const pin of net.filter((x) => refOf(x.from) === p.ref)) {
            const leg = legOf(pin.from);
            const here = mainNet.get(`${q.ref}.${placed(p, q, turn?.get(leg) ?? leg)}`);
            n += net.filter((x) => x.to && refOf(x.from) !== p.ref && here !== undefined && mainNet.get(x.to) === here).length;
          }
        }
        return n;
      };
      const now = turned.get(p.ref);
      let [best, most] = [now, agreement(now)];
      for (const way of [undefined, ...options]) {
        const n = agreement(way);
        if (n > most) [best, most] = [way, n];
      }
      if (best === now) continue;
      changed = true;
      if (best) turned.set(p.ref, best);
      else turned.delete(p.ref);
    }
    if (!changed) break;
  }
  const turns = new Map<string, 'polar' | 'legs'>();
  for (const [ref, way] of turned) {
    const p = otherPart.get(ref)!;
    const q = mainOf.get(ref)!;
    if (![...way].some(([x, y]) => x !== y)) continue;
    if (q.kind === p.kind && q.part === p.part && threeLegs(q, catalog)) turns.set(ref, 'legs');
    else if (q.kind !== 'ic' && !SAME_ENDS.has(q.kind) && GENERIC_PINS[q.kind]?.length === 2) turns.set(ref, 'polar');
  }
  return { mainOf, otherOf, leftOut, refFor, onlyMain, onlyOther, turned, turns, mapPin };
}

// closer: the main read is a closer look by a stronger model. A part only the other read saw is then
// left out with a note, not added. witness: a third read of the same photo. Where the two disagree
// on a part's value and the third agrees with one of them, that one is shown; where only one of the
// three made out a value, it is not taken for the part's value.
export function compareReadings(main: ReadingResult, other: ReadingResult, catalog: Catalog, closer = false, witness?: ReadingResult): ReadingResult {
  const a = main.circuit;
  const b = other.circuit;
  const notes: string[] = [];
  let unclear = 0;
  const flag = (text: string) => {
    notes.push(text);
    unclear++;
  };

  const { mainOf, otherOf, leftOut, refFor, onlyMain, onlyOther, turned, turns, mapPin } = align(a, b, catalog, closer);
  // The third read on the main read's names.
  const w3 = witness && align(a, witness.circuit, catalog, true);
  const third = w3?.otherOf; // main ref -> its part in the third read
  // How many parts of a kind with a value a read has, an electrolytic counted with the plain ones.
  const many = (c: Circuit, kind: PartKind, value: string) => c.parts.filter((x) => sameGroup(x.kind, kind) && !!x.value && sameValue(x.value, value)).length;
  // A change to the value of a part of the main read that the other two reads back: each has more
  // parts of the kind with the value it gives, and fewer with the one it takes away, than the main
  // read has. Where a read names its parts the other way round (its R2 is the main read's R3),
  // they don't.
  const backed = (kind: PartKind, gain: string | undefined, loss: string) =>
    !!witness && [b, witness.circuit].every((c) => (!gain || many(c, kind, gain) > many(a, kind, gain)) && many(c, kind, loss) < many(a, kind, loss));

  // Parts.
  const parts: Part[] = [];
  for (const q of a.parts) {
    const p = otherOf.get(q.ref);
    if (!p) {
      parts.push(q);
      flag(`Only one of the two reads saw ${q.ref}. Remove it if it isn't on your schematic.`);
      continue;
    }
    if (q.kind === 'ic') {
      if (q.part === p.part) {
        parts.push(q);
        continue;
      }
      const part = usesOther(q, p, catalog) ? p.part : q.part;
      parts.push({ ...q, part });
      flag(`${q.ref} was read as ${q.part ?? 'no part number'} once and ${p.part ?? 'no part number'} once; it is shown as ${part}. Check it.`);
      continue;
    }
    // The part in the third read, where there is one and it saw the part.
    const w = third?.get(q.ref);
    // A diode, an LED or a zener goes by two reads of three, and where that is not the main read's
    // kind it is asked about.
    const seen = [q.kind, p.kind, ...(w && sameGroup(w.kind, q.kind) ? [w.kind] : [])];
    const voted = !!witness && KIND_GROUP[q.kind] === 'diode' && seen.every((k) => sameGroup(k, q.kind));
    const kind = voted ? (seen.find((k) => seen.filter((x) => x === k).length >= 2) ?? q.kind) : q.kind;
    const out: Part = { ...q, kind };
    if (kind !== q.kind) flag(kindNote(q.ref, kind, seen));
    else if (q.kind !== p.kind) flag(`One read took ${q.ref} for ${A_KIND[q.kind]}, the other for ${A_KIND[p.kind]}; it is shown as ${A_KIND[q.kind]}. Check it.`);
    // A diode's type is no LED's colour: the value is the one the reads of the kind shown saw.
    if (!sameMeaning(q.kind, kind)) {
      const value = [p, w].find((x) => x?.kind === kind && x.value)?.value;
      if (value) out.value = value;
      else delete out.value;
      parts.push(out);
      continue;
    }
    const lone = (value: string) => `Only one of three reads saw a value for ${q.ref} (${value}), so it has none. Add it if your schematic shows one.`;
    const pv = sameMeaning(p.kind, kind) ? p.value : undefined;
    const wv = w && sameMeaning(w.kind, kind) ? w : undefined;
    // A value one read of three gave, where the other two saw the part without one, isn't taken: a
    // part with no value drawn has none.
    if (!q.value && pv && wv && !wv.value && many(witness!.circuit, kind, pv) <= many(a, kind, pv)) flag(lone(pv));
    else if (!q.value && pv) {
      out.value = pv;
      flag(`Only one read made out the value of ${q.ref} (${pv}). Check it.`);
    } else if (q.value && !pv && sameMeaning(p.kind, kind) && wv && !wv.value && backed(kind, undefined, q.value)) {
      delete out.value;
      flag(lone(q.value));
    } else if (q.value && pv && !sameValue(q.value, pv)) {
      // A value the part can't have loses to one it can, and one the third read saw too wins, unless
      // it is a resistor value no resistor is made in (420) and the other is one (470).
      const twice = wv?.value && sameValue(wv.value, pv) ? pv : wv?.value && sameValue(wv.value, q.value) ? q.value : undefined;
      if (!plausibleValue(kind, q.value) && plausibleValue(kind, pv)) out.value = pv;
      else if (twice === pv && backed(kind, pv, q.value) && (onSeries(kind, pv) || !onSeries(kind, q.value))) out.value = pv;
      const once = twice === pv ? q.value : pv;
      flag(twice ? `${q.ref} was read as ${twice} twice and ${once} once; ${out.value} is used. Check it.` : `${q.ref} was read as ${q.value} once and ${pv} once; ${out.value} is used. Check it.`);
    }
    parts.push(out);
  }
  for (const p of b.parts) {
    if (mainOf.has(p.ref)) continue;
    if (leftOut.has(p.ref)) {
      flag(leftOutNote(p));
      continue;
    }
    const ref = refFor.get(p.ref)!;
    parts.push({ ...p, ref });
    flag(seenOnceNote(ref));
  }

  const keepMain = (pin: string) => !(onlyOther.has(refOf(pin)) && otherOf.has(refOf(pin)));
  const bNets = b.nets.map((n) => ({ name: n.name, pins: n.pins.map(mapPin).filter((p): p is string => !!p) }));
  const netA = new Map<string, number>();
  a.nets.forEach((n, i) => n.pins.filter(keepMain).forEach((p) => netA.set(p, i)));
  const netB = new Map<string, number>();
  bNets.forEach((n, i) => n.pins.forEach((p) => netB.set(p, i)));
  const oneSided = (pin: string) => onlyMain.has(refOf(pin)) || onlyOther.has(refOf(pin));

  // The third read's wires, on the main read's pins. It knows a pin where it saw the part as the
  // main read did.
  const netW = new Map<string, number>();
  const knows = (pin: string) => !!w3 && w3.otherOf.has(refOf(pin)) && !w3.onlyMain.has(refOf(pin)) && !w3.onlyOther.has(refOf(pin));
  witness?.circuit.nets.forEach((n, i) =>
    n.pins.forEach((p) => {
      const to = w3!.mapPin(p);
      if (to && knows(to)) netW.set(to, i);
    }),
  );
  // Pins one read alone places are left out: they hang on a group of their net by chance.
  const thirdJoins = (xs: string[], ys: string[]) => xs.some((x) => !oneSided(x) && netW.has(x) && ys.some((y) => !oneSided(y) && netW.get(y) === netW.get(x)));
  const thirdApart = (xs: string[], ys: string[]) => xs.some((x) => !oneSided(x) && knows(x)) && ys.some((y) => !oneSided(y) && knows(y)) && !thirdJoins(xs, ys);
  // Both cheap reads put a group's pins on one wire with the same other pins.
  const cheapAgree = (y: number) => {
    const b = groups[y].b;
    if (b === undefined) return false;
    const mine = groups[y].pins.filter((p) => !oneSided(p));
    const theirs = bNets[b].pins.filter((p) => !oneSided(p));
    return mine.some((x) => netW.has(x) && theirs.some((p) => p !== x && netW.get(p) === netW.get(x)));
  };

  // Groups: pins both reads can place, grouped by (main net, other net). A pin a read left
  // unconnected is a group of its own. Within a group the reads agree; between groups on
  // one net, exactly one read joined them.
  const groups: Group[] = [];
  const groupOf = new Map<string, number>();
  const byKey = new Map<string, number>();
  const pins = [...new Set([...netA.keys(), ...netB.keys()])];
  for (const pin of pins) {
    if (oneSided(pin)) continue;
    const ga = netA.get(pin);
    const gb = netB.get(pin);
    const key = `${ga ?? pin}|${gb ?? pin}`;
    let i = byKey.get(key);
    if (i === undefined) {
      i = groups.length;
      byKey.set(key, i);
      groups.push({ pins: [], a: ga, b: gb });
    }
    groups[i].pins.push(pin);
    groupOf.set(pin, i);
  }
  // Pins only one read can place go with the biggest group on their net in that read.
  for (const pin of pins) {
    if (groupOf.has(pin)) continue;
    const side = onlyOther.has(refOf(pin)) ? 'b' : 'a';
    const net = side === 'a' ? netA.get(pin) : netB.get(pin);
    let best = -1;
    groups.forEach((g, i) => {
      if (g[side] === net && (best < 0 || g.pins.length > groups[best].pins.length)) best = i;
    });
    if (best < 0) {
      best = groups.length;
      groups.push(side === 'a' ? { pins: [], a: net } : { pins: [], b: net });
    }
    groups[best].pins.push(pin);
    groupOf.set(pin, best);
  }

  // Supplies. The other read's supply names in the main read's words (it may call the same
  // net something else), then the supply each group is on.
  const suppliesA = new Set(a.supplies.map((s) => s.net));
  const suppliesB = new Set(b.supplies.map((s) => s.net));
  const nameA = (i?: number) => (i === undefined ? undefined : a.nets[i].name);
  const nameB = (i?: number) => (i === undefined ? undefined : bNets[i].name);
  const votes = new Map<string, Map<string, number>>();
  for (const g of groups) {
    const s = nameA(g.a);
    const t = nameB(g.b);
    if (!s || !t || !suppliesA.has(s) || !suppliesB.has(t)) continue;
    const tally = votes.get(t) ?? new Map<string, number>();
    tally.set(s, (tally.get(s) ?? 0) + g.pins.length);
    votes.set(t, tally);
  }
  const alias = (t: string) => (suppliesA.has(t) ? t : ([...(votes.get(t) ?? [])].sort((x, y) => y[1] - x[1])[0]?.[0] ?? t));
  const supplyOf = groups.map((g) => {
    const s = nameA(g.a);
    if (s && suppliesA.has(s)) return s;
    const t = nameB(g.b);
    return t && suppliesB.has(t) ? alias(t) : undefined;
  });

  // Join the groups each read put on one wire, main read first. Two different supplies are
  // never joined: that pin stays where the main read (or the first wire) put it.
  const parent = groups.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const power: (string | undefined)[] = [...supplyOf];
  // Nor are two legs of one part that neither read put on one wire: two reads that went wrong
  // in different places would otherwise chain into one wire that shorts a transistor's base to
  // its emitter. Such a wire stays as the main read has it.
  const held = groups.map((g) => [...g.pins]);
  const together = (p: string, q: string) => (netA.has(p) && netA.get(p) === netA.get(q)) || (netB.has(p) && netB.get(p) === netB.get(q));
  const shorted = (x: number, y: number) => held[y].filter((q) => held[x].some((p) => refOf(p) === refOf(q) && !together(p, q))).map(refOf);
  const keptApart = new Set<string>();
  // With a third read, the other read joins groups the main read has apart only where the third
  // read joins them too: a wire of the other read falls into the pieces the third read agrees on.
  const backedB = (x: number, y: number) => !witness || thirdJoins(groups[x].pins, groups[y].pins);
  const pieces = (members: number[]): number[][] => {
    if (!witness) return [members];
    let out: number[][] = [];
    for (const j of members) {
      const into = out.filter((list) => list.some((k) => backedB(j, k)));
      out = [...out.filter((list) => !into.includes(list)), [...into.flat(), j]];
    }
    return out;
  };
  const wires = [
    ...a.nets.map((n, i) => ({ supply: suppliesA.has(n.name) ? n.name : undefined, members: groups.flatMap((g, j) => (g.a === i ? [j] : [])) })),
    ...bNets.flatMap((n, i) => pieces(groups.flatMap((g, j) => (g.b === i ? [j] : []))).map((members) => ({ supply: suppliesB.has(n.name) ? alias(n.name) : undefined, members }))),
  ];
  for (const wire of wires) {
    if (wire.members.length < 2) continue;
    const base = wire.members.find((j) => wire.supply && power[find(j)] === wire.supply) ?? wire.members[0];
    for (const j of wire.members) {
      const rb = find(base);
      const rj = find(j);
      if (rb === rj) continue;
      if (power[rb] && power[rj] && power[rb] !== power[rj]) {
        const list = groups[j].pins;
        flag(
          `The reads disagree on whether ${pinList(list)} ${list.length === 1 ? 'is' : 'are'} on ${power[rj]} or on ${power[rb]}; ${list.length === 1 ? 'it is' : 'they are'} shown on ${power[rj]}. Check it.`,
        );
        continue;
      }
      const refs = shorted(rb, rj);
      if (refs.length) {
        for (const ref of refs) keptApart.add(ref);
        continue;
      }
      parent[rj] = rb;
      power[rb] ??= power[rj];
      held[rb].push(...held[rj]);
    }
  }
  if (keptApart.size) {
    const refs = [...keptApart].sort();
    flag(`The two reads joined the legs of ${listed(refs)} in different ways, so ${refs.length === 1 ? 'its wires follow' : 'their wires follow'} the first read. Check ${refs.length === 1 ? 'them' : 'each one'}.`);
  }

  // The doubts each read raised, in the result's names.
  const mapDoubt = (d: Doubt): Doubt | undefined => {
    const p = mapPin(d.pins[0]);
    const q = mapPin(d.pins[1]);
    return p && q ? { ...d, pins: [p, q], away: d.away?.map(mapPin).filter((x): x is string => !!x) } : undefined;
  };
  const doubtsA = (a.doubts ?? []).filter((d) => d.pins.every(keepMain));
  const doubtsB = (b.doubts ?? []).map(mapDoubt).filter((d): d is Doubt => !!d);
  const crossings = [...doubtsA, ...doubtsB].filter((d) => d.note === DOUBT_CROSSING);

  // Each joined set becomes a net. Its biggest agreed group (on a supply: the biggest group
  // on that supply) is the trunk; every other group hangs off a group it shares a wire with,
  // by a doubted connection whose removal takes that branch away.
  const sets = new Map<number, number[]>();
  groups.forEach((_, i) => sets.set(find(i), [...(sets.get(find(i)) ?? []), i]));
  const byMain = (x: number, y: number) => groups[x].a !== undefined && groups[x].a === groups[y].a;
  const linked = (x: number, y: number) => byMain(x, y) || (groups[x].b !== undefined && groups[x].b === groups[y].b && backedB(x, y));
  // A question names a pin the student can find on the drawing: a chip's power pins are often
  // left off it, and joined by the reading.
  const powerPin = (id: string) => {
    const dot = id.lastIndexOf('.');
    const chip = parts.find((x) => x.ref === id.slice(0, dot))?.part;
    const type = chip ? catalog.entry(chip)?.pins.find((x) => x.name === id.slice(dot + 1))?.type : undefined;
    return type === 'supply' || type === 'ground' || type === 'negative-supply';
  };
  const firstPin = (i: number) => [...groups[i].pins].sort((x, y) => Number(oneSided(x)) - Number(oneSided(y)) || Number(powerPin(x)) - Number(powerPin(y)) || x.localeCompare(y))[0];
  const ordered = [...sets.entries()].sort(([r, x], [s, y]) => Number(!power[r]) - Number(!power[s]) || x[0] - y[0]);
  const used = new Set<string>();
  const supplyNames = new Set([...suppliesA, ...[...suppliesB].map(alias)]);
  const fresh = () => {
    let n = 1;
    while (used.has(`N${n}`) || supplyNames.has(`N${n}`)) n++;
    return `N${n}`;
  };
  const nets: (Net & { order: number })[] = [];
  const doubts: Doubt[] = [];
  let disagreements = 0;
  for (const [root, members] of ordered) {
    const supply = power[root];
    const bySize = [...members].sort((x, y) => groups[y].pins.length - groups[x].pins.length || x - y);
    const trunk = bySize.find((i) => supply && supplyOf[i] === supply) ?? bySize[0];
    const order = [trunk];
    const up = new Map<number, number>();
    for (let k = 0; k < order.length; k++) {
      for (const y of bySize) {
        if (y === order[k] || up.has(y) || y === trunk || !linked(order[k], y)) continue;
        up.set(y, order[k]);
        order.push(y);
      }
    }
    for (const y of bySize) {
      if (order.includes(y)) continue;
      up.set(y, trunk);
      order.push(y);
    }
    const branch = (i: number): string[] => [...groups[i].pins, ...order.filter((y) => up.get(y) === i).flatMap(branch)];
    const netPins = order.flatMap((i) => groups[i].pins);
    if (netPins.length < 2 && !supply) continue;

    let name = supply && !used.has(supply) ? supply : undefined;
    for (const candidate of [nameA(groups[trunk].a), nameB(groups[trunk].b)]) {
      if (name) break;
      if (candidate && !used.has(candidate) && !supplyNames.has(candidate)) name = candidate;
    }
    name ??= fresh();
    used.add(name);
    nets.push({ name, pins: netPins, order: Math.min(...members) });
    for (const y of order.slice(1)) {
      const away = branch(y);
      const rest = netPins.filter((p) => !away.includes(p));
      // With a third read, a join only the main read made stands unless both cheap reads have these
      // pins apart from the rest, on one wire with the same other pins.
      const mainOnly = byMain(up.get(y)!, y);
      if (witness && mainOnly && (!thirdApart(groups[y].pins, rest) || !cheapAgree(y))) continue;
      // Only one read joined these, and a read said it couldn't tell whether the lines are joined.
      const crossing = crossings.some((d) => d.pins.every((p) => netPins.includes(p)) && away.includes(d.pins[0]) !== away.includes(d.pins[1]));
      const note = crossing ? DOUBT_CROSSING : !witness ? DOUBT_ONE_READ : mainOnly ? DOUBT_STRONG_ONLY : DOUBT_TWO_OF_THREE;
      doubts.push({ pins: [firstPin(up.get(y)!), firstPin(y)], note, away });
      disagreements++;
    }
  }
  nets.sort((x, y) => x.order - y.order);

  // Doubts each read raised on a wire both reads agree on. One read being unsure is settled
  // when the other read saw the same wire without a doubt; a pin label that disagrees with
  // the catalog stays, since both reads are reading the same label. A crossing one read
  // couldn't make out is never settled by the other: that is where reads go wrong. With a third
  // read, only the main read's own doubts are asked.
  const touches = (list: Doubt[], pin: string) => list.some((d) => d.pins.includes(pin));
  const pairKey = (d: Doubt) => [...d.pins].sort().join(' ');
  const seen = new Set(doubts.map(pairKey));
  for (const [list, others] of [
    [doubtsA, doubtsB],
    [witness ? [] : doubtsB, doubtsA],
  ] as const) {
    for (const d of list) {
      const [p, q] = d.pins;
      const g = groupOf.get(p);
      if (g === undefined || g !== groupOf.get(q) || seen.has(pairKey(d))) continue;
      const checkedByBoth = !oneSided(p) && !oneSided(q);
      const settled = checkedByBoth && (d.note === DOUBT_UNSURE || d.note === DOUBT_TWO_WIRES) && !touches(others, p) && !touches(others, q);
      if (settled) continue;
      // Both reads doubting the same crossing is one question.
      if (d.note === DOUBT_CROSSING && doubts.some((k) => k.note === DOUBT_CROSSING && k.away?.some((x) => d.away?.includes(x)))) continue;
      seen.add(pairKey(d));
      const away = d.away?.filter((x) => groups[g].pins.includes(x));
      doubts.push({ pins: d.pins, note: d.note, ...(away?.length ? { away } : {}) });
    }
  }

  // A polarized part the two reads saw the other way round: shown as the main read saw it, and
  // asked about. With a third read, not where it saw the part as the main read did.
  for (const [from, what] of turns) {
    const q = mainOf.get(from)!;
    const w = third?.get(q.ref);
    if (what !== 'polar' || (w && w.kind === q.kind && !w3!.turned.has(w.ref))) continue;
    const [x, y] = GENERIC_PINS[q.kind]!;
    doubts.push({ pins: [`${q.ref}.${x}`, `${q.ref}.${y}`], note: turnNote(q.ref, x), turn: true });
  }

  // Supplies on nets that made it, the main read's volts first.
  const names = new Set(nets.map((n) => n.name));
  const supplies: Supply[] = a.supplies.filter((s) => names.has(s.net));
  for (const s of b.supplies) {
    const net = alias(s.net);
    if (!names.has(net)) continue;
    const have = supplies.find((x) => x.net === net);
    if (!have) supplies.push({ net, volts: s.volts });
    else if (have.volts !== s.volts) flag(`${net} was read as ${have.volts} V once and ${s.volts} V once; ${have.volts} V is used. Check it.`);
  }

  // Layout: the main read's, plus where the other read saw what only it saw.
  const layout: SchematicLayout = { parts: { ...(a.layout?.parts ?? {}) }, ...(a.layout?.sides ? { sides: { ...a.layout.sides } } : {}), ...(a.layout?.units ? { units: { ...a.layout.units } } : {}), ...(a.layout?.symbols ? { symbols: { ...a.layout.symbols } } : {}), seen: { ...a.layout?.seen }, ...(a.layout?.scale ? { scale: a.layout.scale } : {}) };
  const spots = new Set(Object.values(layout.parts).map((s) => `${s.x},${s.y}`));
  for (const p of b.parts) {
    const ref = refFor.get(p.ref);
    if (!ref) continue;
    const at = b.layout?.parts[p.ref];
    if (at && !layout.parts[ref]) {
      let y = at.y;
      while (spots.has(`${at.x},${y}`)) y += 30;
      spots.add(`${at.x},${y}`);
      layout.parts[ref] = { ...at, y };
    }
    const seen = b.layout?.seen?.[p.ref];
    if (seen && !layout.seen![ref]) layout.seen![ref] = seen;
    const symbol = b.layout?.symbols?.[p.ref];
    if (symbol && onlyOther.has(ref) && !layout.symbols?.[ref]) (layout.symbols ??= {})[ref] = symbol;
    const units = b.layout?.units?.[p.ref];
    if (units && onlyOther.has(ref) && !layout.units?.[ref]) (layout.units ??= {})[ref] = units;
    const sides = b.layout?.sides?.[p.ref];
    if (sides && p.kind === 'ic' && !onlyMain.has(ref) && (onlyOther.has(ref) || !layout.sides?.[ref])) (layout.sides ??= {})[ref] = sides;
  }

  // A part with three legs the reads put on different wires: one question, the choices each read's
  // legs, as shown first. A read's leg L is on the wire of the leg shown as way(L), so that leg
  // becomes L.
  const shownNets = nets.map(({ name, pins: p }) => ({ name, pins: p }));
  const legWays = (ref: string): Map<string, string>[] => {
    const p = otherOf.get(ref);
    const w = third?.get(ref);
    return [p && turns.get(p.ref) === 'legs' ? turned.get(p.ref) : undefined, w && w3!.turns.get(w.ref) === 'legs' ? w3!.turned.get(w.ref) : undefined].filter((x): x is Map<string, string> => !!x);
  };
  for (const q of a.parts) {
    const legs = threeLegs(q, catalog);
    const found = legs ? legWays(q.ref) : [];
    if (!legs || !found.length) continue;
    const takes = [new Map<string, string>(), ...found.map((way) => new Map(legs.map((l) => [way.get(l) ?? l, l])))];
    // Where each leg goes: a supply by its name, else the first part on its wire, plain parts first.
    const wireOf = (pin: string) => {
      const net = shownNets.find((n) => n.pins.includes(pin));
      if (!net) return 'nothing';
      if (supplies.some((s) => s.net === net.name)) return net.name;
      const near = net.pins.filter((x) => refOf(x) !== q.ref).sort((x, y) => Number(parts.find((z) => z.ref === refOf(x))?.kind === 'ic') - Number(parts.find((z) => z.ref === refOf(y))?.kind === 'ic') || x.localeCompare(y))[0];
      return near ? refOf(near) : 'nothing';
    };
    const label = (take: Map<string, string>) => legs.map((l) => `${LEG_WORDS[l] ?? l} to ${wireOf(`${q.ref}.${[...take].find(([, to]) => to === l)?.[0] ?? l}`)}`).join(', ');
    const choices: { label: string; take: Record<string, string> }[] = [];
    for (const take of takes) {
      const text = label(take);
      if (choices.some((c) => c.label === text)) continue;
      choices.push({ label: text, take: Object.fromEntries([...take].filter(([x, y]) => x !== y)) });
    }
    if (choices.length < 2) continue;
    doubts.push({ pins: [`${q.ref}.${legs[0]}`, `${q.ref}.${legs[2]}`], note: legsNote(q.ref), legs: choices });
  }

  notes.unshift(
    disagreements === 0
      ? 'The two reads agree on every wire.'
      : `The two reads disagree on ${disagreements} wire${disagreements === 1 ? '' : 's'}; decide on ${disagreements === 1 ? 'it' : 'each one'} below.`,
  );
  return {
    circuit: {
      format: CIRCUIT_FORMAT,
      title: a.title === 'Your circuit' ? b.title : a.title,
      supplies,
      parts,
      nets: shownNets,
      ...(a.terminals ? { terminals: a.terminals } : {}),
      layout,
      ...(doubts.length ? { doubts } : {}),
    },
    notes: [...notes, ...main.notes.filter((n) => !notes.includes(n))],
    unclear: unclear + disagreements,
  };
}
