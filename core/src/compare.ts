// Two reads of the same photo made into one circuit.
//
// Where both reads put pins on the same wire, the wire is kept as read. Where only one read
// joined two groups of pins, the join is kept but doubted: the student keeps or removes it
// on the Check screen, and removing it takes away exactly the pins that read added. A wire
// one read was unsure of is settled when the other read saw it clearly. What a doubt can't
// express (which part it is, a value, a pin read on two different supplies) follows the
// main read, with a note asking the student to check it.

import { CIRCUIT_FORMAT, GENERIC_PINS, SAME_ENDS } from './circuit.ts';
import type { Circuit, Doubt, Net, Part, PartKind, SchematicLayout, Supply } from './circuit.ts';
import type { Catalog } from './catalog.ts';
import { SAME_LEGS } from './devices.ts';
import { listed } from './naming.ts';
import { DOUBT_CROSSING, DOUBT_TWO_WIRES, DOUBT_UNSURE } from './reading.ts';
import type { ReadingResult } from './reading.ts';
import { validateCircuit } from './validate.ts';
import { parseValue, plausibleValue, usualCapacitance } from './values.ts';

export const DOUBT_ONE_READ = 'Only one of the two reads saw this wire.';

// How far apart in the photo (0 to 1000 across and down) two reads may see the same part.
const NEAR = 150;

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
const FIRST_LEG: Record<string, string> = { '+': 'plus leg', A: 'anode', C: 'collector' };
export const turnNote = (ref: string, leg: string) =>
  `The two reads saw ${ref} the other way round. Keep it if its ${FIRST_LEG[leg] ?? `leg ${leg}`} is on the wire your schematic shows; otherwise turn it round.`;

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
    const m = /^(\S+) was read as (.+?) once and (.+?) once; (?!it is shown)(.+) is used\. Check it\.$/.exec(note);
    if (m) return [{ note, name: m[1], seen: [m[2], m[3]] as [string, string] }];
    const u = /^(\S+) was read as (.+?), which is unusual for (.+?); it may be (.+?)\. Check it\.$/.exec(note);
    return u ? [{ note, name: u[1], seen: [u[2], u[4]] as [string, string], unusual: u[3] }] : [];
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

// closer: the main read is a closer look by a stronger model. A part only the other read saw is then
// left out with a note, not added.
export function compareReadings(main: ReadingResult, other: ReadingResult, catalog: Catalog, closer = false): ReadingResult {
  const a = main.circuit;
  const b = other.circuit;
  const notes: string[] = [];
  let unclear = 0;
  const flag = (text: string) => {
    notes.push(text);
    unclear++;
  };

  // Which part of the other read is which part of the main read: the same ref in about the
  // same spot, then the same kind in about the same spot, then the same ref anywhere. The spot
  // is where the read saw it in the photo: each read's layout is spread out by its own parts.
  const apart = (p: Part, q: Part) => {
    const s = seenAt(b, p.ref);
    const t = seenAt(a, q.ref);
    return s && t ? Math.hypot(s.x - t.x, s.y - t.y) : Infinity;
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
  pairUp((p, q) => p.ref === q.ref && family(p.kind) === family(q.kind) && apart(p, q) <= NEAR, apart);
  pairUp((p, q) => p.kind === q.kind && apart(p, q) <= NEAR, apart);
  pairUp((p, q) => p.ref === q.ref && family(p.kind) === family(q.kind), () => 0);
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

  // Parts. Refs in the result are the main read's; a part only the other read saw keeps its
  // own ref unless the main read already uses it.
  const leftOut = new Set(closer ? b.parts.filter((p) => !mainOf.has(p.ref)).map((p) => p.ref) : []); // other refs
  const refFor = new Map<string, string>(); // other ref -> ref in the result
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

  // Refs whose pins only one read can place: a part the other read didn't see, or a chip
  // the two reads took for different parts (its pins then come from the read whose part is
  // used). Those pins join the circuit as that read has them, without a doubt.
  const onlyMain = new Set<string>();
  const onlyOther = new Set<string>();
  const parts: Part[] = [];
  const verified = (id?: string) => !!id && !!catalog.entry(id);
  for (const q of a.parts) {
    const p = otherOf.get(q.ref);
    if (!p) {
      parts.push(q);
      onlyMain.add(q.ref);
      flag(`Only one of the two reads saw ${q.ref}. Remove it if it isn't on your schematic.`);
      continue;
    }
    if (q.kind === 'ic') {
      if (q.part === p.part) {
        parts.push(q);
        continue;
      }
      // A verified part beats an unverified one; otherwise the main read's part is used.
      const useOther = !!p.part && (!q.part || (!verified(q.part) && verified(p.part)));
      const part = useOther ? p.part : q.part;
      parts.push({ ...q, part });
      (useOther ? onlyOther : onlyMain).add(q.ref);
      flag(`${q.ref} was read as ${q.part ?? 'no part number'} once and ${p.part ?? 'no part number'} once; it is shown as ${part}. Check it.`);
      continue;
    }
    const out: Part = { ...q };
    if (q.kind !== p.kind) {
      flag(`One read took ${q.ref} for ${A_KIND[q.kind]}, the other for ${A_KIND[p.kind]}; it is shown as ${A_KIND[q.kind]}. Check it.`);
    }
    if (!q.value && p.value) {
      out.value = p.value;
      flag(`Only one read made out the value of ${q.ref} (${p.value}). Check it.`);
    } else if (q.value && p.value && !sameValue(q.value, p.value)) {
      // A value the part can't have loses to one it can.
      if (!plausibleValue(q.kind, q.value) && plausibleValue(q.kind, p.value)) out.value = p.value;
      flag(`${q.ref} was read as ${q.value} once and ${p.value} once; ${out.value} is used. Check it.`);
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
    onlyOther.add(ref);
    flag(seenOnceNote(ref));
  }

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
  const turned = new Map<string, Map<string, string>>(); // other ref -> its legs the other way round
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
  // as a plain capacitor.
  const swaps = (q: Part): { pairs: [string, string][]; polar?: true } | undefined => {
    if (SAME_ENDS.has(q.kind)) return { pairs: [['1', '2']] };
    const family = q.part ? catalog.entry(q.part)?.family : undefined;
    const alike = family ? SAME_LEGS[family] : undefined;
    if (alike) return { pairs: alike };
    const legs = q.part ? undefined : GENERIC_PINS[q.kind];
    return legs?.length === 2 ? { pairs: [[legs[0], legs[1]]], polar: true } : undefined;
  };
  const mainNet = new Map(a.nets.flatMap((n, i) => n.pins.map((p) => [p, i] as const)));
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    const nets = b.nets.map((n) => n.pins.map((p) => ({ from: p, to: mapPin(p) })));
    for (const p of b.parts) {
      const q = mainOf.get(p.ref);
      const legs = q && q.kind !== p.kind && (SAME_ENDS.has(p.kind) || SAME_ENDS.has(q.kind)) && GENERIC_PINS[q.kind]?.length === 2 ? GENERIC_PINS[p.kind] : undefined;
      const pairs = q && q.kind === p.kind && q.part === p.part ? swaps(q)?.pairs : legs?.length === 2 ? [[legs[0], legs[1]] as [string, string]] : undefined;
      if (!q || !pairs) continue;
      // How many other pins would share its wires in both reads.
      const agreement = (turn: boolean) => {
        let n = 0;
        for (const net of nets) {
          for (const pin of net.filter((x) => refOf(x.from) === p.ref)) {
            const leg = legOf(pin.from);
            const pair = pairs.find((x) => x.includes(leg));
            const here = mainNet.get(`${q.ref}.${placed(p, q, turn && pair ? pair[1 - pair.indexOf(leg)] : leg)}`);
            n += net.filter((x) => x.to && refOf(x.from) !== p.ref && here !== undefined && mainNet.get(x.to) === here).length;
          }
        }
        return n;
      };
      const isTurned = turned.has(p.ref);
      if (agreement(!isTurned) <= agreement(isTurned)) continue;
      changed = true;
      if (isTurned) turned.delete(p.ref);
      else turned.set(p.ref, new Map(pairs.flatMap(([x, y]) => [[x, y], [y, x]] as [string, string][])));
    }
    if (!changed) break;
  }
  const keepMain = (pin: string) => !(onlyOther.has(refOf(pin)) && otherOf.has(refOf(pin)));
  const bNets = b.nets.map((n) => ({ name: n.name, pins: n.pins.map(mapPin).filter((p): p is string => !!p) }));
  const netA = new Map<string, number>();
  a.nets.forEach((n, i) => n.pins.filter(keepMain).forEach((p) => netA.set(p, i)));
  const netB = new Map<string, number>();
  bNets.forEach((n, i) => n.pins.forEach((p) => netB.set(p, i)));
  const oneSided = (pin: string) => onlyMain.has(refOf(pin)) || onlyOther.has(refOf(pin));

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
  const wires = [
    ...a.nets.map((n, i) => ({ supply: suppliesA.has(n.name) ? n.name : undefined, members: groups.flatMap((g, j) => (g.a === i ? [j] : [])) })),
    ...bNets.map((n, i) => ({ supply: suppliesB.has(n.name) ? alias(n.name) : undefined, members: groups.flatMap((g, j) => (g.b === i ? [j] : [])) })),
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
  const linked = (x: number, y: number) =>
    (groups[x].a !== undefined && groups[x].a === groups[y].a) || (groups[x].b !== undefined && groups[x].b === groups[y].b);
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
      // Only one read joined these, and a read said it couldn't tell whether the lines are joined.
      const crossing = crossings.some((d) => d.pins.every((p) => netPins.includes(p)) && away.includes(d.pins[0]) !== away.includes(d.pins[1]));
      doubts.push({ pins: [firstPin(up.get(y)!), firstPin(y)], note: crossing ? DOUBT_CROSSING : DOUBT_ONE_READ, away });
      disagreements++;
    }
  }
  nets.sort((x, y) => x.order - y.order);

  // Doubts each read raised on a wire both reads agree on. One read being unsure is settled
  // when the other read saw the same wire without a doubt; a pin label that disagrees with
  // the catalog stays, since both reads are reading the same label. A crossing one read
  // couldn't make out is never settled by the other: that is where reads go wrong.
  const touches = (list: Doubt[], pin: string) => list.some((d) => d.pins.includes(pin));
  const pairKey = (d: Doubt) => [...d.pins].sort().join(' ');
  const seen = new Set(doubts.map(pairKey));
  for (const [list, others] of [
    [doubtsA, doubtsB],
    [doubtsB, doubtsA],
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

  // A polarized part the two reads saw the other way round: shown as the main read saw it.
  for (const from of turned.keys()) {
    const q = mainOf.get(from)!;
    if (!swaps(q)?.polar) continue;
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
  const layout: SchematicLayout = { parts: { ...(a.layout?.parts ?? {}) }, ...(a.layout?.sides ? { sides: { ...a.layout.sides } } : {}), ...(a.layout?.units ? { units: { ...a.layout.units } } : {}), ...(a.layout?.symbols ? { symbols: { ...a.layout.symbols } } : {}), seen: { ...a.layout?.seen } };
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
      nets: nets.map(({ name, pins: p }) => ({ name, pins: p })),
      ...(a.terminals ? { terminals: a.terminals } : {}),
      layout,
      ...(doubts.length ? { doubts } : {}),
    },
    notes: [...notes, ...main.notes.filter((n) => !notes.includes(n))],
    unclear: unclear + disagreements,
  };
}
