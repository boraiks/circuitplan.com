// What each pin of a part is joined to, in words, so that the student can compare it with the
// schematic on paper.

import { namesOf } from './called.ts';
import { afterRef, isBox, labelOn, labelsPicked, pinSaid } from './catalog.ts';
import type { Catalog } from './catalog.ts';
import { isLoose } from './module-board.ts';
import { leftOpen, SAME_ENDS } from './circuit.ts';
import type { Circuit } from './circuit.ts';
import { voltsName } from './edit.ts';

export interface PinWords {
  pin: string; // "U1.TRIG"
  // The pin on its own ("TRIG", "anode"), or empty where both legs are the same.
  name: string;
  number?: number;
  // What it is joined to. Empty when nothing is.
  to: string[];
  // The student says it has no wire on the schematic either.
  open?: true;
}

const LEG: Record<string, string> = { A: 'anode', K: 'cathode' };
const DEVICE_LEG: Record<string, Record<string, string>> = {
  transistor: { B: 'base', C: 'collector', E: 'emitter' },
  mosfet: { G: 'gate', D: 'drain', S: 'source' },
  jfet: { G: 'gate', D: 'drain', S: 'source' },
  scr: { A: 'anode', K: 'cathode', G: 'gate' },
  triac: { MT1: 'main terminal 1', MT2: 'main terminal 2', G: 'gate' },
  put: { A: 'anode', K: 'cathode', G: 'gate' },
  ujt: { E: 'emitter', B1: 'base 1', B2: 'base 2' },
  relay: { COIL1: 'coil', COIL2: 'coil', COM1: 'common 1', NC1: 'normally closed 1', NO1: 'normally open 1', COM2: 'common 2', NC2: 'normally closed 2', NO2: 'normally open 2' },
  switch: { 1: 'side 1', 3: 'side 2', COM: 'middle' },
  potentiometer: { 1: 'end 1', 3: 'end 2', W: 'wiper' },
  button: { 1: 'side 1', 2: 'side 1', 3: 'side 2', 4: 'side 2' },
};

const split = (pin: string): [string, string] => [pin.slice(0, pin.indexOf('.')), pin.slice(pin.indexOf('.') + 1)];

// The pin without its part: "TRIG", "cathode", "base", "leg 2".
function pinName(c: Circuit, catalog: Catalog, pin: string): string {
  const [ref, name] = split(pin);
  const part = c.parts.find((p) => p.ref === ref);
  if (part?.kind !== 'ic') return LEG[name] ?? (name === '+' ? 'plus leg' : name === '-' ? 'minus leg' : `leg ${name}`);
  const entry = part.part ? catalog.entry(part.part) : undefined;
  // By what is printed at it on the student's board.
  if (entry?.module) return isLoose(entry.pins.find((p) => p.name === name)?.end) && labelsPicked(entry, part.labels) && entry.pins.find((p) => p.name === name)!.end !== 'plug' ? pinSaid(entry, entry.pins.find((p) => p.name === name)!, part.labels) : afterRef(labelOn(entry, name, part.labels));
  const family = entry?.family;
  if (family === 'buzzer') return name === '+' ? 'plus leg' : 'minus leg';
  if (family === 'dipswitch') return `pin ${name}`;
  return (family && DEVICE_LEG[family]?.[name]) ?? name;
}

// Either way round is the same, so its legs need no names.
const sameLegs = (c: Circuit, catalog: Catalog, ref: string): boolean => {
  const part = c.parts.find((p) => p.ref === ref);
  if (part && SAME_ENDS.has(part.kind)) return true;
  const family = part?.part ? catalog.entry(part.part)?.family : undefined;
  return family === 'button' || family === 'speaker';
};

export const pinInFull = (c: Circuit, catalog: Catalog, pin: string): string => {
  const [ref] = split(pin);
  return namesOf(c, catalog).in(`${ref} ${pinName(c, catalog, pin)}`);
};

// Parts in a list come in the order of their numbers: R2 before R10.
const byNumber = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

// Everything on a wire: the names printed at it, then its pins. `not` is left out.
export function netInWords(c: Circuit, catalog: Catalog, name: string, not?: string): string[] {
  const pins = c.nets.find((n) => n.name === name)?.pins ?? [];
  const named = (c.terminals ?? []).filter((t) => pins.includes(t.pin)).map((t) => t.name);
  const mine = not && sameLegs(c, catalog, split(not)[0]) ? split(not)[0] : undefined;
  const others = pins
    .filter((p) => p !== not && split(p)[0] !== mine)
    .map((p) => (sameLegs(c, catalog, split(p)[0]) ? namesOf(c, catalog).of(split(p)[0]) : pinInFull(c, catalog, p)))
    .sort(byNumber);
  return [...new Set([...named, ...others])];
}

export function pinsInWords(c: Circuit, catalog: Catalog, pins: string[]): PinWords[] {
  const open = leftOpen(c);
  return pins.map((pin) => {
    const [ref] = split(pin);
    const part = c.parts.find((p) => p.ref === ref);
    const entry = part?.part ? catalog.entry(part.part) : undefined;
    // Only boxes have their pin numbers on a schematic, and a module's pins have none.
    const number = !isBox(entry) || entry?.module ? undefined : entry?.pins.find((p) => `${ref}.${p.name}` === pin)?.number;
    const net = c.nets.find((n) => n.pins.includes(pin));
    const supply = c.supplies.find((s) => s.net === net?.name);
    const named = (c.terminals ?? []).filter((t) => (net ? net.pins.includes(t.pin) : t.pin === pin)).map((t) => t.name);
    const all = supply ? [...new Set([...named, voltsName(supply.volts)])] : net ? netInWords(c, catalog, net.name, pin) : named;
    const name = sameLegs(c, catalog, ref) ? '' : pinName(c, catalog, pin);
    // A wire named as the pin it leaves says nothing new: D13 goes to R1, not to "D13 and R1".
    const to = all.filter((t) => !name || t.toLowerCase() !== name.toLowerCase());
    return { pin, name, ...(number === undefined ? {} : { number }), to, ...(open.has(pin) ? { open: true as const } : {}) };
  });
}
