// Transistors, potentiometers, switches, displays and buzzers have symbols of their own on a
// schematic, usually without pin numbers. Here each becomes its catalog part, and the ends of
// its symbol become that part's pins.

import { isBox } from './catalog.ts';
import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { isObject, listed, matchPart, normCode, normNet, normRef, text } from './naming.ts';
import { addPower } from './symbols.ts';

// How a symbol is drawn on the Check screen.
export const DEVICE_SYMBOLS = ['npn', 'pnp', 'nmos', 'pmos', 'njf', 'pjf', 'potentiometer', 'button', 'switch', 'display', 'buzzer'] as const;
export type DeviceSymbol = (typeof DEVICE_SYMBOLS)[number];

// The parts with a symbol of their own. Regulators, sensors and controller boards are drawn as
// boxes, like chips.
export type Drawn = Exclude<Family, 'regulator' | 'sensor' | 'controller'>;
// Three legs whose order only the part number tells.
export const isThreeLegged = (family: Family | undefined): family is 'transistor' | 'mosfet' | 'jfet' => family === 'transistor' || family === 'mosfet' || family === 'jfet';

// The symbol of a catalog part, or undefined where it is a box.
export function symbolOf(entry: CatalogEntry): DeviceSymbol | undefined {
  const { family } = entry;
  if (isBox(entry)) return undefined;
  return isThreeLegged(family) ? legged(family, entry.polarity) : (family as Exclude<Drawn, 'transistor' | 'mosfet' | 'jfet'>);
}

function legged(family: 'transistor' | 'mosfet' | 'jfet', polarity: string | undefined): DeviceSymbol {
  if (family === 'transistor') return polarity === 'pnp' ? 'pnp' : 'npn';
  const p = polarity === 'p';
  return family === 'mosfet' ? (p ? 'pmos' : 'nmos') : p ? 'pjf' : 'njf';
}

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

const NAMES: Record<Drawn, string> = { transistor: 'transistor', mosfet: 'MOSFET', jfet: 'JFET', potentiometer: 'potentiometer', button: 'push button', switch: 'switch', display: '7-segment display', buzzer: 'buzzer' };
// What a transistor without a part number is called. Nobody can tell its legs apart.
export const isUnnamed = (part: string | undefined): boolean => !!part && [NAMES.transistor, NAMES.mosfet, NAMES.jfet].includes(part);
export const DRAWN = Object.keys(NAMES) as Drawn[];
const isDrawn = (kind: unknown): kind is Drawn => typeof kind === 'string' && Object.hasOwn(NAMES, kind);
// The fourth leg of a MOSFET's symbol. In a part with three legs it is joined to the source inside.
const BODY = new Set(['B', 'BODY', 'BULK', 'SUB', 'SUBSTRATE']);

// "npn", "n", "nmos", "n-channel": the letter in front is all that counts.
const polarityOf = (family: Drawn, said: unknown): string | undefined => {
  const p = /^[np]/i.exec(text(said))?.[0].toLowerCase();
  return !p ? undefined : family === 'transistor' ? (p === 'n' ? 'npn' : 'pnp') : p;
};

export function resolveDevices(raw: Raw, catalog: Catalog, tell: Tell): Raw & { symbols: Map<string, DeviceSymbol> } {
  const symbols = new Map<string, DeviceSymbol>();
  if (!raw.parts.some((p) => isObject(p) && isDrawn(p.kind))) return { ...raw, symbols };

  const nets = raw.nets.map((n) => (isObject(n) && Array.isArray(n.pins) ? { ...n, pins: n.pins.map((p) => (isObject(p) ? { ...p } : p)) } : n));
  const supplies = [...raw.supplies];
  const built = new Map<CatalogEntry, string[]>();
  const taken = new Set(raw.parts.filter(isObject).map((p) => normRef(p.ref)));
  const chips: { ref: string; entry: CatalogEntry; pins: Map<number, number>; members: { ref: string; x: unknown; y: unknown }[] }[] = [];
  const parts = raw.parts.flatMap((item) => {
    if (!isObject(item) || !isDrawn(item.kind)) return [item];
    const ref = normRef(item.ref);
    const ends: End[] = nets.flatMap((net, i) =>
      isObject(net) && Array.isArray(net.pins)
        ? net.pins.filter((p): p is Record<string, unknown> => isObject(p) && normRef(p.ref) === ref).map((pin) => ({ net: i, pin, number: typeof pin.number === 'number' ? pin.number : undefined, label: normCode(text(pin.label)) }))
        : [],
    );
    const value = text(item.value);
    const printed = text(item.partNumber) || (isThreeLegged(item.kind) && matchPart(value, catalog).entry ? value : '');
    const inside = isThreeLegged(item.kind) && printed ? matchPart(printed, catalog).entry : undefined;
    if (inside && !inside.family && joinChip(item, ref, inside, ends)) return [];

    const entry = entryFor(item.kind, printed, `${printed} ${value}`, ends);
    // Read as one kind of transistor, but its part number says another.
    const family = isThreeLegged(item.kind) && isThreeLegged(entry?.family) ? entry.family : item.kind;
    if (family !== item.kind) tell.flag(`${ref} is drawn as a ${NAMES[item.kind]}, but the ${entry!.id} is a ${NAMES[family]}. Check it.`);
    const drawn = polarityOf(family, item.polarity);
    if (entry && printed !== entry.partNumber && !named(printed, entry)) built.set(entry, [...(built.get(entry) ?? []), ref]);
    if (entry?.polarity && drawn && drawn !== entry.polarity) tell.flag(`${ref} is drawn as ${sayPolarity(drawn)}, but the ${entry.id} is ${sayPolarity(entry.polarity)}. Check it.`);
    symbols.set(ref, isThreeLegged(family) ? legged(family, entry?.polarity ?? drawn) : family);
    if (family === 'potentiometer' && !value) tell.flag(`${ref} has no value on the schematic. Tap it and type one.`);
    connect(ref, family, entry, ends);
    // One transistor of a chip, without the pin numbers that say which.
    if (inside && !inside.family) tell.flag(`${ref} is inside a ${printed}, but its legs have no pin numbers, so nobody can tell which of its transistors it is.`);
    return [{ ...item, kind: 'ic', partNumber: entry?.id ?? (inside && !inside.family ? `${printed} ${NAMES[family]}` : printed || NAMES[family]), value: family === 'potentiometer' ? item.value : undefined }];
  });
  for (const [entry, refs] of built) {
    tell.note(`${listed(refs)} ${refs.length === 1 ? 'is' : 'are'} built with the ${entry.id} (${entry.description.toLowerCase()}). Another maker's part works if its legs are the same.`);
  }
  for (const { ref, entry, members } of chips) {
    const mean = (of: (m: { x: unknown; y: unknown }) => unknown) => members.reduce((sum, m) => sum + (typeof of(m) === 'number' ? (of(m) as number) : 500), 0) / members.length;
    parts.push({ ref, kind: 'ic', partNumber: entry.id, x: mean((m) => m.x), y: mean((m) => m.y) });
    tell.note(`${listed(members.map((m) => m.ref))} ${members.length === 1 ? 'is' : 'are'} inside one chip, ${ref} (${entry.id}). It is drawn as a box.`);
    const how = addPower({ ref, entry }, nets, supplies);
    if (how) tell.note(`The power pins of ${ref} aren't drawn: ${how}.`);
  }
  return { ...raw, parts, nets, supplies, symbols };

  // MOSFETs of a CD4007: one chip, put together by the pin numbers at their legs. Two of them
  // are in the same chip as long as no pin would be on two wires.
  function joinChip(item: Record<string, unknown>, ref: string, entry: CatalogEntry, ends: End[]): boolean {
    const legs = ends.filter((e) => e.number !== undefined || !BODY.has(e.label));
    if (legs.length === 0 || legs.some((e) => !entry.pins.some((p) => p.number === e.number))) return false;
    let chip = chips.find((c) => c.entry === entry && legs.every((e) => (c.pins.get(e.number!) ?? e.net) === e.net));
    if (!chip) {
      let n = 1;
      while (taken.has(`U${n}`)) n++;
      taken.add(`U${n}`);
      chip = { ref: `U${n}`, entry, pins: new Map(), members: [] };
      chips.push(chip);
    }
    chip.members.push({ ref, x: item.x, y: item.y });
    for (const e of ends) {
      if (!legs.includes(e)) {
        e.pin.ref = '';
        continue;
      }
      // The same pin of two MOSFETs is one pin.
      e.pin.ref = chip.pins.has(e.number!) ? '' : chip.ref;
      delete e.pin.label;
      chip.pins.set(e.number!, e.net);
    }
    return true;
  }

  function named(printed: string, entry: CatalogEntry): boolean {
    return !!printed && matchPart(printed, catalog).entry === entry;
  }

  function entryFor(family: Drawn, printed: string, words: string, ends: End[]): CatalogEntry | undefined {
    const match = printed ? matchPart(printed, catalog).entry : undefined;
    if (match) return match.family === family || (isThreeLegged(match.family) && isThreeLegged(family)) ? match : undefined;
    // Every transistor has its own pin order, so it takes a part number to know it.
    if (isThreeLegged(family)) return undefined;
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
  function connect(ref: string, family: Drawn, entry: CatalogEntry | undefined, ends: End[]): void {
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

    if (isThreeLegged(family)) {
      const names: Record<string, string> =
        family === 'transistor'
          ? { B: 'B', BASE: 'B', C: 'C', COLLECTOR: 'C', E: 'E', EMITTER: 'E', G: 'B', D: 'C', S: 'E' }
          : { G: 'G', GATE: 'G', D: 'D', DRAIN: 'D', S: 'S', SOURCE: 'S', ...(ends.some((e) => /^[CE]$/.test(e.label)) ? { B: 'G', C: 'D', E: 'S' } : {}) };
      const source = ends.find((e) => names[e.label] === 'S')?.net;
      for (const e of ends) {
        if (byName(e, names)) continue;
        if (family === 'mosfet' && BODY.has(e.label)) {
          e.pin.ref = '';
          if (e.net !== source) tell.flag(`The body of ${ref} isn't on its source, but in a part with three legs it always is. Check it.`);
        } else if (!numbered(e)) drop(e, "Couldn't tell which leg is meant");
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
    if (family === 'switch') {
      // One that only opens and closes uses the middle contact and one of the others.
      const said = ends.find((e) => /^(COM|COMMON|C|P|POLE|W)$/.test(e.label)) ?? (ends.length > 2 ? ends.find((e) => e.number === 2 || e.label === '2') : undefined);
      const com = said ?? ends[0];
      if (!said && new Set(ends.map((e) => e.net)).size > 2) tell.flag(`The middle contact of ${ref} (the one that moves) wasn't marked. Check its wires.`);
      const free = ['1', '3'];
      for (const e of ends) {
        if (e === com || e.net === com.net) {
          if (e === com) set(e, 'COM');
          else e.pin.ref = '';
          continue;
        }
        const name = free.includes(e.label) && ends.length > 2 ? e.label : free[0];
        if (!name) {
          drop(e, 'There is one leg too many');
          continue;
        }
        free.splice(free.indexOf(name), 1);
        set(e, name);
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

const sayPolarity = (p: string): string => (p === 'n' || p === 'p' ? `${p.toUpperCase()}-channel` : p.toUpperCase());

// Legs that can be swapped without changing the circuit.
export const SAME_LEGS: Partial<Record<Family, [string, string][]>> = {
  button: [['1', '3'], ['2', '4']],
  potentiometer: [['1', '3']],
  switch: [['1', '3']],
};
