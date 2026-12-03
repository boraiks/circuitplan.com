// A circuit the student draws from nothing: an empty one to start with, and what is still to do
// until it can be built. While it is being drawn nothing is wrong with a leg that has no wire
// yet, it is only not done.

import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { CIRCUIT_FORMAT, GENERIC_PINS } from './circuit.ts';
import type { Circuit, Part } from './circuit.ts';
import { validateCircuit } from './validate.ts';

export const emptyCircuit = (title: string): Circuit => ({ format: CIRCUIT_FORMAT, title, supplies: [], parts: [], nets: [], layout: { parts: {} } });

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
}

const ALL_LEGS = new Set<Family>(['transistor', 'mosfet', 'jfet', 'regulator', 'sensor', 'buzzer']);

// The legs a part can't do without, where the catalog doesn't say it. The other legs of a chip
// may stay free: the electrical checks know which ones matter.
function neededLegs(part: Part, entry: CatalogEntry | undefined): { legs: string[]; least: number } {
  const generic = GENERIC_PINS[part.kind];
  if (generic) return { legs: [...generic], least: generic.length };
  const legs = entry?.pins.map((p) => p.name) ?? [];
  if (entry?.family && ALL_LEGS.has(entry.family)) return { legs, least: legs.length };
  return { legs, least: Math.min(2, legs.length) };
}

export function stillToDo(c: Circuit, catalog: Catalog): ToDo[] {
  if (c.parts.length === 0) return [];
  const out: ToDo[] = [];
  const done = new Set([...c.nets.flatMap((n) => n.pins), ...(c.terminals ?? []).map((t) => t.pin)]);
  const issues = validateCircuit(c, catalog);

  for (const part of c.parts) {
    const { ref } = part;
    for (const i of issues) {
      if (i.ref !== ref || i.code === 'UNCONNECTED_PIN') continue;
      if (i.code === 'MISSING_VALUE') out.push({ ref, words: `${ref} value`, text: `${ref} needs a value.` });
      else out.push({ ref, words: ref, text: i.message, wrong: true });
    }
    const { legs, least } = neededLegs(part, part.part ? catalog.entry(part.part) : undefined);
    const free = least - legs.filter((name) => done.has(`${ref}.${name}`)).length;
    if (free === 0 || free < 0) continue;
    const none = free === least;
    out.push({ ref, words: none || free > 1 ? `${ref} legs` : `${ref} leg`, text: none ? `${ref} isn't joined to anything yet.` : `${ref} has ${free === 1 ? 'a leg' : `${free} legs`} without a wire.` });
  }
  for (const i of issues) if (!i.ref) out.push({ words: i.net ?? 'Circuit', text: i.message, wrong: true });

  // What the board's rails can take: one ground, one plus and one minus.
  const of = (sign: number) => c.supplies.filter((s) => Math.sign(s.volts) === sign);
  if (of(0).length === 0) out.push({ words: 'Ground', text: 'Nothing goes to ground yet.' });
  if (of(1).length + of(-1).length === 0 && !c.terminals?.length) out.push({ words: 'Plus', text: 'Nothing goes to plus yet.' });
  for (const [sign, name] of [[1, 'plus'], [-1, 'minus']] as const) {
    const two = of(sign).map((s) => `${s.volts > 0 ? '+' : ''}${s.volts} V`);
    if (two.length > 1) out.push({ words: two.join(' and '), text: `${two.join(' and ')}: the board has room for one ${name} supply.`, wrong: true });
  }
  return out;
}
