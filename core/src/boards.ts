// Controller boards such as an Arduino. Powered over USB, a board gives 5 V (and 3.3 V) out of
// its own pins, so a wire joined to one of them is held at that voltage like a supply, whether
// the drawing marks it as one or not. On the breadboard that pin feeds the rail, and no bench
// supply is needed for it.

//
// A module can give a voltage out too: a motor driver has a regulator on it, and a screw terminal with its
// 5 V. Whether that gives 5 V or takes it can hang on a jumper (module.jumpers), which is where the student
// says it is, or where the wiring leaves no doubt that it has to be (jumperPlaces).

import { batteryPower } from './battery.ts';
import { withJumpers } from './catalog.ts';
import type { Catalog, CatalogEntry, ModuleJumper } from './catalog.ts';
import type { Circuit, Part, Supply } from './circuit.ts';
import { directJoins, straightNets } from './direct.ts';

export const isController = (e: CatalogEntry | undefined): boolean => e?.family === 'controller';

export const hasController = (c: Circuit, catalog: Catalog): boolean => c.parts.some((p) => isController(p.part ? catalog.entry(p.part) : undefined));

// The pins of a board for a module's data wire (SDA) and clock wire (SCL), the usual one of each first:
// only where the board's own entry says which they are. That is the Arduino Uno's alone. Its user manual
// (ARDUINO-UNO.json, pinoutReference: section 5, page 10) lists A4/SDA and A5/SCL, and the sockets SDA and
// SCL as A4 and A5 again, so the entry has pins with those names, joined to these. On the ESP32 boards and
// the Pico a program can have other pins for them, so nothing is said of a drawing of those: only when we
// choose the pins ourselves are the usual ones taken (connect.ts).
export interface TwoWires {
  data: readonly string[];
  clock: readonly string[];
}
export function twoWires(e: CatalogEntry | undefined): TwoWires | undefined {
  const named = (name: string) => {
    const joined = isController(e) ? e!.pins.find((p) => p.name === name)?.joined : undefined;
    return joined ? [joined, name] : undefined;
  };
  const [data, clock] = [named('SDA'), named('SCL')];
  return data && clock && { data, clock };
}

interface PowerPin {
  ref: string;
  pin: string;
  volts: number;
}

// Where each module's jumpers are, by its ref: { "5v-en": "on" }.
export type JumperPlaces = ReadonlyMap<string, Record<string, string>>;
const NOWHERE: JumperPlaces = new Map();

// A part of the circuit as it is on the student's table: with the labels and the jumpers of their module.
export function entryOf(part: Part | undefined, catalog: Catalog, places: JumperPlaces = NOWHERE): CatalogEntry | undefined {
  const entry = part?.part ? catalog.entry(part.part, part.labels) : undefined;
  return entry?.module?.jumpers ? withJumpers(entry, places.get(part!.ref)) : entry;
}

// The pins of the circuit's controllers that hold their wire at a fixed voltage: 5 V, 3.3 V
// and ground; and those of its modules that give one out. Board by board in the order of their names (U1 before U2), whatever order the parts
// are listed in, so that where two boards give one wire different voltages, the same one counts.
function powerPins(c: Circuit, catalog: Catalog, places: JumperPlaces): PowerPin[] {
  return [...c.parts].sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true })).flatMap((p) => {
    const entry = entryOf(p, catalog, places);
    if (entry?.module) return entry.pins.flatMap((pin) => (pin.volts !== undefined ? [{ ref: p.ref, pin: pin.name, volts: pin.volts }] : []));
    if (!entry || !isController(entry)) return [];
    return entry.pins.flatMap((pin) => (pin.type === 'ground' ? [{ ref: p.ref, pin: pin.name, volts: 0 }] : pin.volts !== undefined ? [{ ref: p.ref, pin: pin.name, volts: pin.volts }] : []));
  });
}

const netOf = (c: Circuit, pin: string) => c.nets.find((n) => n.pins.includes(pin));

// The circuit with a supply for every wire a controller holds. A wire that is a supply already
// keeps its voltage: if that is another one, the electrical checks say so. A second ground is
// never added: a board whose ground isn't the circuit's ground is a mistake the checks report.
// Batteries become supplies first: what they give comes off the board as well.
export const withBoardPower = (drawn: Circuit, catalog: Catalog): Circuit => powered(drawn, catalog, jumperPlaces(drawn, catalog));

// A battery whose wire goes straight to a screw terminal shares it with no other of its voltage.
export const batteriesOf = (drawn: Circuit, catalog: Catalog) => batteryPower(drawn, straightNets(directJoins(drawn, catalog)));

function powered(drawn: Circuit, catalog: Catalog, places: JumperPlaces): Circuit {
  const c = batteriesOf(drawn, catalog).circuit;
  const added: Supply[] = [];
  for (const { ref, pin, volts } of powerPins(c, catalog, places)) {
    const net = netOf(c, `${ref}.${pin}`);
    const all = [...c.supplies, ...added];
    if (!net || all.some((s) => s.net === net.name) || (volts === 0 && all.some((s) => s.volts === 0))) continue;
    added.push({ net: net.name, volts });
  }
  return added.length ? { ...c, supplies: [...c.supplies, ...added] } : c;
}

// Where the jumpers of the circuit's modules are: as the student said, or where the wiring settles it. That
// is so where only one place leaves no pin of the module without the supply it needs, and no place makes
// it give a voltage onto a wire that has one from elsewhere: there it matters where the jumper really is, and
// the student is asked (ask-jumpers.ts).
export function jumperPlaces(drawn: Circuit, catalog: Catalog): JumperPlaces {
  const modules = drawn.parts.flatMap((part) => {
    const jumpers = part.part ? catalog.entry(part.part, part.labels)?.module?.jumpers : undefined;
    return jumpers ? [{ part, entry: catalog.entry(part.part!, part.labels)!, jumpers }] : [];
  });
  if (!modules.length) return NOWHERE;
  const c = powered(drawn, catalog, NOWHERE);
  const on = (pin: string) => netOf(c, pin);
  const held = (pin: string) => !!on(pin) && c.supplies.some((s) => s.net === on(pin)!.name);
  const placeOf = (ref: string, entry: CatalogEntry, j: ModuleJumper): string | undefined => {
    const as = (id: string) => withJumpers(entry, { [j.id]: id }).pins.filter((p) => j.places.some((x) => p.name in x.pins));
    if (j.places.some((x) => as(x.id).some((p) => p.volts !== undefined && held(`${ref}.${p.name}`)))) return undefined;
    // A pin that takes its supply wherever the jumper is tells nothing of that.
    const tells = (name: string) => new Set(j.places.map((x) => as(x.id).find((p) => p.name === name)!.type)).size > 1;
    const fits = j.places.filter((x) => as(x.id).every((p) => !tells(p.name) || p.type !== 'supply' || p.optional || held(`${ref}.${p.name}`)));
    const wired = j.places.some((x) => Object.keys(x.pins).some((name) => tells(name) && on(`${ref}.${name}`)));
    return fits.length === 1 || (fits.length && !wired) ? fits[0].id : undefined;
  };
  return new Map(modules.map(({ part, entry, jumpers }) => [part.ref, Object.fromEntries(jumpers.flatMap((j) => {
    const said = j.places.find((x) => x.id === part.jumpers?.[j.id])?.id ?? placeOf(part.ref, entry, j);
    return said === undefined ? [] : [[j.id, said]];
  }))]));
}

// The outputs of modules that give a voltage onto a wire that has one from elsewhere, and where from: the
// pin of a board, a battery ("BT1"), or a supply drawn there (nothing).
export function givesTwice(drawn: Circuit, catalog: Catalog): { ref: string; pin: string; volts: number; by?: string }[] {
  const { circuit: c, leads } = batteriesOf(drawn, catalog);
  const pins = powerPins(c, catalog, jumperPlaces(drawn, catalog));
  const module = (ref: string) => !!entryOf(c.parts.find((p) => p.ref === ref), catalog)?.module;
  return pins.filter((p) => module(p.ref)).flatMap((p) => {
    const net = netOf(c, `${p.ref}.${p.pin}`);
    const other = pins.find((x) => x.ref !== p.ref && !!net && netOf(c, `${x.ref}.${x.pin}`) === net);
    if (!net || !(other || c.supplies.some((s) => s.net === net.name))) return [];
    const by = other ? `${other.ref} ${other.pin}` : leads.get(net.name)?.[0].split(' ')[0];
    return [{ ...p, ...(by ? { by } : {}) }];
  });
}

// The supply wires a controller, or a module, feeds itself, each with the board that does. `places`: of the
// circuit as it was drawn (jumperPlaces), before these supplies were in it.
export function boardFed(c: Circuit, catalog: Catalog, places: JumperPlaces): Map<string, string> {
  const fed = new Map<string, string>();
  for (const { ref, pin, volts } of powerPins(c, catalog, places)) {
    const net = netOf(c, `${ref}.${pin}`);
    const supply = net && c.supplies.find((s) => s.net === net.name);
    if (net && supply?.volts === volts && !fed.has(net.name)) fed.set(net.name, ref);
  }
  return fed;
}
