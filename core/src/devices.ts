// Transistors, potentiometers, buttons, displays and buzzers have symbols of their own on a
// schematic, usually without pin numbers. Here each becomes its catalog part, and the ends of
// its symbol become that part's pins.

import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { isObject, listed, matchPart, normCode, normNet, normRef, text } from './naming.ts';

// How a symbol is drawn on the Check screen.
export type DeviceSymbol = 'npn' | 'pnp' | 'potentiometer' | 'button' | 'display' | 'buzzer';

interface Tell {
  flag: (text: string) => void;
  note: (text: string) => void;
}

interface Raw {
  parts: unknown[];
  nets: unknown[];
  supplies: unknown[];
}

interface End {
  net: number;
  pin: Record<string, unknown>;
  number?: number;
  label: string;
}

const NAMES: Record<Family, string> = { transistor: 'transistor', potentiometer: 'potentiometer', button: 'push button', display: '7-segment display', buzzer: 'buzzer' };
const isFamily = (kind: unknown): kind is Family => typeof kind === 'string' && kind in NAMES;

export function resolveDevices(raw: Raw, catalog: Catalog, tell: Tell): Raw & { symbols: Map<string, DeviceSymbol> } {
  const symbols = new Map<string, DeviceSymbol>();
  if (!raw.parts.some((p) => isObject(p) && isFamily(p.kind))) return { ...raw, symbols };

  const nets = raw.nets.map((n) => (isObject(n) && Array.isArray(n.pins) ? { ...n, pins: n.pins.map((p) => (isObject(p) ? { ...p } : p)) } : n));
  const built = new Map<CatalogEntry, string[]>();
  const parts = raw.parts.map((item) => {
    if (!isObject(item) || !isFamily(item.kind)) return item;
    const family = item.kind;
    const ref = normRef(item.ref);
    const ends: End[] = nets.flatMap((net, i) =>
      isObject(net) && Array.isArray(net.pins)
        ? net.pins.filter((p): p is Record<string, unknown> => isObject(p) && normRef(p.ref) === ref).map((pin) => ({ net: i, pin, number: typeof pin.number === 'number' ? pin.number : undefined, label: normCode(text(pin.label)) }))
        : [],
    );
    const drawn = item.polarity === 'npn' || item.polarity === 'pnp' ? item.polarity : undefined;
    const printed = text(item.partNumber);
    const entry = entryFor(family, printed, `${printed} ${text(item.value)}`, ends);
    if (entry && printed !== entry.partNumber && !named(printed, entry)) built.set(entry, [...(built.get(entry) ?? []), ref]);
    if (entry?.polarity && drawn && drawn !== entry.polarity) tell.flag(`${ref} is drawn as ${drawn.toUpperCase()}, but the ${entry.id} is ${entry.polarity.toUpperCase()}. Check it.`);
    symbols.set(ref, family === 'transistor' ? (entry?.polarity ?? drawn ?? 'npn') : family);
    if (family === 'potentiometer' && !text(item.value)) tell.flag(`${ref} has no value on the schematic. Tap it and type one.`);
    connect(ref, family, entry, ends);
    return { ...item, kind: 'ic', partNumber: entry?.id ?? (printed || NAMES[family]), value: family === 'potentiometer' ? item.value : undefined };
  });
  for (const [entry, refs] of built) {
    tell.note(`${listed(refs)} ${refs.length === 1 ? 'is' : 'are'} built with the ${entry.id} (${entry.description.toLowerCase()}). Another maker's part works if its legs are the same.`);
  }
  return { ...raw, parts, nets, symbols };

  function named(printed: string, entry: CatalogEntry): boolean {
    return !!printed && matchPart(printed, catalog).entry === entry;
  }

  function entryFor(family: Family, printed: string, words: string, ends: End[]): CatalogEntry | undefined {
    const match = printed ? matchPart(printed, catalog).entry : undefined;
    if (match) return match.family === family ? match : undefined;
    // Every transistor has its own pin order, so it takes a part number to know it.
    if (family === 'transistor') return undefined;
    let some = catalog.entries().filter((e) => e.family === family);
    if (family === 'display') {
      const common = commonOf(words, ends);
      some = some.filter((e) => e.common === common);
    }
    return some.length === 1 ? some[0] : undefined;
  }

  // Which side a display's segments share: as printed, or from where its common pin goes.
  function commonOf(words: string, ends: End[]): 'anode' | 'cathode' | undefined {
    const p = words.toUpperCase();
    if (/ANODE|(^|[^A-Z])CA([^A-Z]|$)/.test(p)) return 'anode';
    if (/CATHODE|(^|[^A-Z])CC([^A-Z]|$)/.test(p)) return 'cathode';
    const com = ends.find((e) => e.label.startsWith('COM') || (e.label === '' && (e.number === 3 || e.number === 8)));
    const net = com ? nets[com.net] : undefined;
    const label = isObject(net) ? normNet(text(net.label)) : '';
    if (!label) return undefined;
    if (label === 'GND' || label === 'VSS' || label === '0V') return 'cathode';
    const supply = raw.supplies.find((s) => isObject(s) && normNet(text(s.label)) === label);
    const volts = isObject(supply) && typeof supply.volts === 'number' ? supply.volts : undefined;
    return volts === undefined ? undefined : volts > 0 ? 'anode' : volts === 0 ? 'cathode' : undefined;
  }

  // Gives every end the number of its pin (or its name, when the part isn't known).
  function connect(ref: string, family: Family, entry: CatalogEntry | undefined, ends: End[]): void {
    const set = (e: End, name: string) => {
      const pin = entry?.pins.find((p) => p.name === name);
      if (pin) {
        e.pin.number = pin.number;
        delete e.pin.label;
      } else {
        delete e.pin.number;
        e.pin.label = name;
      }
    };
    const drop = (e: End, why: string) => {
      e.pin.ref = '';
      tell.flag(`${why} on ${ref}; a wire to it was left out.`);
    };
    const byName = (e: End, names: Record<string, string>): boolean => {
      const name = names[e.label];
      if (name) set(e, name);
      return !!name;
    };
    const numbered = (e: End) => e.number !== undefined && entry?.pins.some((p) => p.number === e.number);

    if (family === 'transistor') {
      for (const e of ends) {
        if (byName(e, { B: 'B', BASE: 'B', C: 'C', COLLECTOR: 'C', E: 'E', EMITTER: 'E' })) continue;
        if (!numbered(e)) drop(e, "Couldn't tell which leg is meant");
      }
      return;
    }
    if (family === 'display') {
      const commons = ['COM', 'COM2'];
      for (const e of ends) {
        if (/^(COM|COMMON|CA|CC)\d*$/.test(e.label)) set(e, commons.shift() ?? 'COM');
        else if (/^[A-G]$/.test(e.label)) set(e, e.label.toLowerCase());
        else if (e.label === 'DP' || e.label === 'H' || e.label === '.') set(e, 'dp');
        else if (!numbered(e)) drop(e, "Couldn't tell which segment is meant");
        else delete e.pin.label;
      }
      return;
    }
    if (family === 'potentiometer') {
      const wiper = ends.find((e) => /^W(IPER)?$/.test(e.label)) ?? ends.find((e) => e.number === 2 || e.label === '2');
      const rest = ends.filter((e) => e !== wiper);
      if (wiper) set(wiper, 'W');
      else if (ends.length > 2) tell.flag(`The middle leg (wiper) of ${ref} wasn't marked. Check its wires.`);
      const free = ['1', '3'];
      for (const e of rest) {
        const want = e.number === 3 || e.label === '3' ? '3' : e.number === 1 || e.label === '1' ? '1' : free[0];
        const name = free.includes(want) ? want : free[0];
        if (!name) {
          drop(e, 'There is one leg too many');
          continue;
        }
        free.splice(free.indexOf(name), 1);
        set(e, name);
      }
      return;
    }
    if (family === 'button') {
      // However its legs are numbered, a button has two sides.
      const sides = [...new Set(ends.map((e) => e.net))];
      const legs = [['1', '2'], ['3', '4']];
      for (const e of ends) {
        const name = legs[sides.indexOf(e.net)]?.shift();
        if (name) set(e, name);
        else drop(e, 'There is one leg too many');
      }
      return;
    }
    // A buzzer, or anything else with a plus and a minus.
    const free = ['+', '-'];
    for (const e of ends) {
      if (e.label !== '+' && e.label !== '-') continue;
      set(e, e.label);
      free.splice(free.indexOf(e.label), 1);
    }
    const bare = ends.filter((e) => e.label !== '+' && e.label !== '-');
    if (bare.length === 2) tell.flag(`The + leg of ${ref} wasn't marked on the schematic. Check which way round it goes.`);
    for (const e of bare) {
      const name = free.shift();
      if (name) set(e, name);
      else drop(e, 'There is one leg too many');
    }
  }
}

// Legs that can be swapped without changing the circuit.
export const SAME_LEGS: Partial<Record<Family, [string, string][]>> = {
  button: [['1', '3'], ['2', '4']],
  potentiometer: [['1', '3']],
};
