// What each pin of a part is joined to, in words, so that the student can compare it with the
// schematic on paper.

import type { Catalog } from './catalog.ts';
import type { Circuit } from './circuit.ts';
import { voltsName } from './edit.ts';

export interface PinWords {
  pin: string; // "U1.TRIG"
  // The pin on its own ("TRIG", "anode"), or empty where both legs are the same.
  name: string;
  number?: number;
  // What it is joined to. Empty when nothing is.
  to: string[];
}

const LEG: Record<string, string> = { A: 'anode', K: 'cathode' };
const DEVICE_LEG: Record<string, Record<string, string>> = {
  transistor: { B: 'base', C: 'collector', E: 'emitter' },
  potentiometer: { 1: 'end 1', 3: 'end 2', W: 'wiper' },
  button: { 1: 'side 1', 2: 'side 1', 3: 'side 2', 4: 'side 2' },
};

const split = (pin: string): [string, string] => [pin.slice(0, pin.indexOf('.')), pin.slice(pin.indexOf('.') + 1)];

// The pin without its part: "TRIG", "cathode", "base", "leg 2".
export function pinName(c: Circuit, catalog: Catalog, pin: string): string {
  const [ref, name] = split(pin);
  const part = c.parts.find((p) => p.ref === ref);
  if (part?.kind !== 'ic') return LEG[name] ?? (name === '+' ? 'plus leg' : name === '-' ? 'minus leg' : `leg ${name}`);
  const family = part.part ? catalog.entry(part.part)?.family : undefined;
  if (family === 'buzzer') return name === '+' ? 'plus leg' : 'minus leg';
  return (family && DEVICE_LEG[family]?.[name]) ?? name;
}

// Either way round is the same, so its legs need no names.
const sameLegs = (c: Circuit, catalog: Catalog, ref: string): boolean => {
  const part = c.parts.find((p) => p.ref === ref);
  if (part?.kind === 'resistor' || part?.kind === 'capacitor') return true;
  return !!part?.part && catalog.entry(part.part)?.family === 'button';
};

export const pinInFull = (c: Circuit, catalog: Catalog, pin: string): string => {
  const [ref] = split(pin);
  return `${ref} ${pinName(c, catalog, pin)}`;
};

// Parts in a list come in the order of their numbers: R2 before R10.
const byNumber = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

export function pinsInWords(c: Circuit, catalog: Catalog, pins: string[]): PinWords[] {
  return pins.map((pin) => {
    const [ref] = split(pin);
    const part = c.parts.find((p) => p.ref === ref);
    const entry = part?.part ? catalog.entry(part.part) : undefined;
    // Only chips have their pin numbers on a schematic.
    const number = entry?.family ? undefined : entry?.pins.find((p) => `${ref}.${p.name}` === pin)?.number;
    const net = c.nets.find((n) => n.pins.includes(pin));
    const supply = c.supplies.find((s) => s.net === net?.name);
    const named = (c.terminals ?? []).filter((t) => t.pin === pin || net?.pins.includes(t.pin)).map((t) => t.name);
    const others = supply
      ? [voltsName(supply.volts)]
      : (net?.pins ?? [])
          .filter((p) => p !== pin && !(sameLegs(c, catalog, ref) && split(p)[0] === ref))
          .map((p) => (sameLegs(c, catalog, split(p)[0]) ? split(p)[0] : pinInFull(c, catalog, p)))
          .sort(byNumber);
    return { pin, name: sameLegs(c, catalog, ref) ? '' : pinName(c, catalog, pin), ...(number === undefined ? {} : { number }), to: [...new Set([...named, ...others])] };
  });
}
