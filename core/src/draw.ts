// A circuit the student draws from nothing: what is still to do until it can be built. While it is
// being drawn nothing is wrong with a leg that has no wire yet, it is only not done.

import { askJumpers, jumperMissing } from './ask-jumpers.ts';
import { askLabels, labelsMissing } from './ask-labels.ts';
import { boardFed, entryOf, hasController, jumperPlaces, withBoardPower } from './boards.ts';
import { plugsAstray, directJoins, straightNets } from './direct.ts';
import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { GENERIC_PINS, leftOpen } from './circuit.ts';
import type { Circuit, Part } from './circuit.ts';
import { listed } from './naming.ts';
import { pinsNotThere, validateCircuit } from './validate.ts';

// A supply nothing is joined to any more was only tried out.
export function withoutIdleSupplies(c: Circuit): Circuit {
  const idle = new Set(c.supplies.map((s) => s.net).filter((net) => !c.nets.some((n) => n.name === net && n.pins.length > 0)));
  if (idle.size === 0) return c;
  return { ...c, supplies: c.supplies.filter((s) => !idle.has(s.net)), nets: c.nets.filter((n) => !idle.has(n.name)) };
}

export interface ToDo {
  // The part to look at, if it is about one.
  ref?: string;
  // A few words: "R1 value", "D1 leg".
  words: string;
  // The whole of it, in a sentence.
  text: string;
  // Not just unfinished: it can't stay like this.
  wrong?: boolean;
  // Which labels are on a module's board, or where its jumper is: asked on a card of its own once the rest
  // is done.
  labels?: true;
}

const ALL_LEGS = new Set<Family>(['transistor', 'mosfet', 'jfet', 'scr', 'triac', 'put', 'ujt', 'regulator', 'sensor', 'buzzer', 'speaker']);
const POWER_TYPES = new Set(['supply', 'ground', 'negative-supply']);

// The legs a part can't do without, where the catalog doesn't say it. A chip needs its supply and
// ground pins; its other legs may stay free: the electrical checks know which ones matter. A
// board's power pins give power, so it needs none of them.
// A module needs all of its pins but those its entry says may stay open, and one of several outputs
// will do: a joystick's switch may stay free.
function neededLegs(part: Part, entry: CatalogEntry | undefined, done: (leg: string) => boolean): { legs: string[]; least: number; power: CatalogEntry['pins'] } {
  const generic = GENERIC_PINS[part.kind];
  if (generic) return { legs: [...generic], least: generic.length, power: [] };
  const legs = entry?.pins.map((p) => p.name) ?? [];
  if (entry?.family && ALL_LEGS.has(entry.family)) return { legs, least: legs.length, power: [] };
  if (entry?.module) {
    // Nor the pins of a half of it that nothing is on, such as a motor driver's second motor.
    const used = (unit: number) => entry.pins.some((p) => p.unit === unit && done(p.name));
    const pins = entry.pins.filter((p) => !p.optional && (p.unit === undefined || used(p.unit) || !entry.pins.some((x) => x.unit !== undefined && done(x.name))));
    const outputs = pins.filter((p) => p.type === 'output').map((p) => p.name);
    const needed = [...pins.filter((p) => p.type !== 'output').map((p) => p.name), ...(outputs.length ? [outputs.find(done) ?? outputs[0]] : [])];
    return { legs: needed, least: needed.length, power: [] };
  }
  const power = entry && entry.family !== 'controller' ? entry.pins.filter((p) => POWER_TYPES.has(p.type) && !p.joined) : [];
  return { legs, least: Math.min(2, legs.length), power };
}

// What a chip's power pin is for, in a few words.
const powerWords = (type: string) => (type === 'ground' ? 'it goes to ground' : type === 'negative-supply' ? 'it goes to minus, or to ground on one supply' : 'the chip gets its power there');

// The supply a name at a wire stands for, if it reads as one: +5V, 5 V, 0V, GND, VCC. A number of
// volts, or plus or minus without one. Schematics from Europe write U for a voltage: Ucc, U+, +UB.
export function supplyNamed(name: string): number | 'plus' | 'minus' | undefined {
  const n = name.trim().toUpperCase().replace(/\s+/g, '').replace('\u2212', '-');
  if (/^(GND|AGND|DGND|GROUND|0V?|VSS)$/.test(n)) return 0;
  if (/^(\+?VCC|\+?VDD|VCC\+|VDD\+|V\+|\+V|VS\+|\+VS|VBAT|PLUS|\+?UCC|UCC\+|U\+|\+U|\+?UB)$/.test(n)) return 'plus';
  if (/^(-?VEE|-VCC|VCC-|-VDD|V-|-V|-VS|VS-|MINUS|-UCC|UCC-|U-|-U|-UB)$/.test(n)) return 'minus';
  const m = /^(?:V(?:CC|DD)?)?([+-]?)(\d+)(?:[.,](\d+))?V(\d+)?$/.exec(n);
  if (!m) return undefined;
  const volts = Number(`${m[2]}.${m[3] ?? m[4] ?? '0'}`) * (m[1] === '-' ? -1 : 1);
  return Number.isFinite(volts) && Math.abs(volts) <= 60 ? volts : undefined;
}

export function stillToDo(drawn: Circuit, catalog: Catalog): ToDo[] {
  if (drawn.parts.length === 0) return [];
  // A wire joined to a controller board's 5 V or ground pin is a supply, drawn as one or not.
  const c = withBoardPower(drawn, catalog);
  const places = jumperPlaces(drawn, catalog);
  const out: ToDo[] = [];
  // A leg with a name needs no wire, but a battery's does: it gives its voltage between two wires.
  const batteryLeg = (pin: string) => c.parts.some((p) => p.kind === 'battery' && pin.startsWith(`${p.ref}.`));
  const done = new Set([...c.nets.flatMap((n) => n.pins), ...(c.terminals ?? []).map((t) => t.pin).filter((pin) => !batteryLeg(pin)), ...leftOpen(c)]);
  const issues = validateCircuit(c, catalog);

  for (const part of c.parts) {
    const { ref } = part;
    for (const i of issues) {
      if (i.ref !== ref || i.code === 'UNCONNECTED_PIN') continue;
      if (i.code === 'MISSING_VALUE') out.push({ ref, words: `${ref} value`, text: `${ref} needs a value.` });
      else out.push({ ref, words: ref, text: i.message, wrong: true });
    }
    const { legs, least, power } = neededLegs(part, entryOf(part, catalog, places), (leg) => done.has(`${ref}.${leg}`));
    const free = least - legs.filter((name) => done.has(`${ref}.${name}`)).length;
    const none = free === least && least > 0;
    // Once it has a wire, each power pin that has none is said by its name.
    const unpowered = none ? [] : power.filter((p) => !done.has(`${ref}.${p.name}`));
    for (const p of unpowered) out.push({ ref, words: `${ref} ${p.name}`, text: `${ref} ${p.name} (pin ${p.number}) has no wire: ${powerWords(p.type)}.` });
    if (free <= 0 || unpowered.length) continue;
    out.push({ ref, words: none || free > 1 ? `${ref} legs` : `${ref} leg`, text: none ? `${ref} isn't joined to anything yet.` : `${ref} has ${free === 1 ? 'a leg' : `${free} legs`} without a wire.` });
  }
  for (const ask of askLabels(c, catalog)) out.push({ ref: ask.ref, words: `${ask.ref} ${ask.colours ? 'colours' : 'labels'}`, text: labelsMissing(ask), labels: true, ...(ask.other ? { wrong: true } : {}) });
  for (const ask of askJumpers(drawn, catalog)) out.push({ ref: ask.ref, words: `${ask.ref} jumper`, text: jumperMissing(ask), labels: true });
  for (const { ref, message } of plugsAstray(drawn, catalog)) out.push({ ref, words: `${ref} plug`, text: message, wrong: true });
  for (const i of pinsNotThere(c, catalog)) out.push({ ref: i.ref, words: `${i.ref} ${i.pin}`, text: i.message, wrong: true });
  for (const i of issues) if (!i.ref) out.push({ words: i.net ?? 'Circuit', text: i.message, wrong: true });

  // What the board's rails can take: one ground and two others, of which one may be minus. An
  // Arduino's own pins give power; a circuit with one needs no plus of its own, and its 3.3 V
  // next to its 5 V is wired straight from its pin, without a rail.
  const fed = boardFed(c, catalog, places);
  // What goes straight from a battery to a screw terminal takes no rail.
  const aside = straightNets(directJoins(drawn, catalog));
  const of = (sign: number) =>
    c.supplies
      .filter((s) => Math.sign(s.volts) === sign && (sign === 0 || !aside.has(s.net)))
      .sort((a, b) => b.volts - a.volts)
      .filter((s, i) => sign !== 1 || i === 0 || !fed.has(s.net));
  const say = (list: { volts: number }[]) => listed(list.map((s) => `${s.volts > 0 ? '+' : ''}${s.volts} V`));
  // A battery still in the circuit gives both once it has its voltage and its wires.
  const battery = c.parts.some((p) => p.kind === 'battery');
  // A signal that comes in at a name may stand in for plus; a name that reads as a supply is not one.
  const signal = c.terminals?.some((t) => supplyNamed(t.name) === undefined);
  if (of(0).length === 0 && !battery) out.push({ words: 'Ground', text: 'Nothing goes to ground yet.' });
  if (of(1).length + of(-1).length === 0 && !battery && !signal && !hasController(c, catalog)) out.push({ words: 'Plus', text: 'Nothing goes to plus yet.' });
  if (of(-1).length > 1) out.push({ words: say(of(-1)), text: `The board has room for one minus supply, not ${say(of(-1))}.`, wrong: true });
  else if (of(1).length + of(-1).length > 2) {
    const all = [...of(1), ...of(-1)];
    out.push({ words: say(all), text: `The board has room for two supplies besides ground, not ${say(all)}.`, wrong: true });
  }
  return out;
}
