// Controller boards such as an Arduino. Powered over USB, a board gives 5 V (and 3.3 V) out of
// its own pins, so a wire joined to one of them is held at that voltage like a supply, whether
// the drawing marks it as one or not. On the breadboard that pin feeds the rail, and no bench
// supply is needed for it.

import { batteryPower } from './battery.ts';
import type { Catalog, CatalogEntry } from './catalog.ts';
import type { Circuit, Supply } from './circuit.ts';

export const isController = (e: CatalogEntry | undefined): boolean => e?.family === 'controller';

export const hasController = (c: Circuit, catalog: Catalog): boolean => c.parts.some((p) => isController(p.part ? catalog.entry(p.part) : undefined));

interface PowerPin {
  ref: string;
  pin: string;
  volts: number;
}

// The pins of the circuit's controllers that hold their wire at a fixed voltage: 5 V, 3.3 V
// and ground. Board by board in the order of their names (U1 before U2), whatever order the parts
// are listed in, so that where two boards give one wire different voltages, the same one counts.
function powerPins(c: Circuit, catalog: Catalog): PowerPin[] {
  return [...c.parts].sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true })).flatMap((p) => {
    const entry = p.part ? catalog.entry(p.part) : undefined;
    if (!entry || !isController(entry)) return [];
    return entry.pins.flatMap((pin) => (pin.type === 'ground' ? [{ ref: p.ref, pin: pin.name, volts: 0 }] : pin.volts !== undefined ? [{ ref: p.ref, pin: pin.name, volts: pin.volts }] : []));
  });
}

const netOf = (c: Circuit, pin: string) => c.nets.find((n) => n.pins.includes(pin));

// The circuit with a supply for every wire a controller holds. A wire that is a supply already
// keeps its voltage: if that is another one, the electrical checks say so. A second ground is
// never added: a board whose ground isn't the circuit's ground is a mistake the checks report.
// Batteries become supplies first: what they give comes off the board as well.
export function withBoardPower(drawn: Circuit, catalog: Catalog): Circuit {
  const c = batteryPower(drawn).circuit;
  const added: Supply[] = [];
  for (const { ref, pin, volts } of powerPins(c, catalog)) {
    const net = netOf(c, `${ref}.${pin}`);
    const all = [...c.supplies, ...added];
    if (!net || all.some((s) => s.net === net.name) || (volts === 0 && all.some((s) => s.volts === 0))) continue;
    added.push({ net: net.name, volts });
  }
  return added.length ? { ...c, supplies: [...c.supplies, ...added] } : c;
}

// The supply wires a controller feeds itself, each with the board that does.
export function boardFed(c: Circuit, catalog: Catalog): Map<string, string> {
  const fed = new Map<string, string>();
  for (const { ref, pin, volts } of powerPins(c, catalog)) {
    const net = netOf(c, `${ref}.${pin}`);
    const supply = net && c.supplies.find((s) => s.net === net.name);
    if (net && supply?.volts === volts && !fed.has(net.name)) fed.set(net.name, ref);
  }
  return fed;
}
