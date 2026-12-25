// Transistors, SCRs, triacs, PUTs, UJTs, potentiometers, switches, relays, displays, buzzers and speakers have symbols of their own on a
// schematic, usually without pin numbers. Here each becomes its catalog part, and the ends of
// its symbol become that part's pins.

import { isBox } from './catalog.ts';
import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { isObject, listed, matchPart, normCode, normNet, normRef, text } from './naming.ts';
import { addPower } from './symbols.ts';

// How a symbol is drawn on the Check screen.
export const DEVICE_SYMBOLS = ['npn', 'pnp', 'nmos', 'pmos', 'njf', 'pjf', 'potentiometer', 'button', 'switch', 'display', 'buzzer', 'scr', 'relay', 'speaker', 'triac', 'put', 'ujt'] as const;
export type DeviceSymbol = (typeof DEVICE_SYMBOLS)[number];

// The parts with a symbol of their own. Regulators, sensors, controller boards and modules are drawn
// as boxes, like chips.
export type Drawn = Exclude<Family, 'regulator' | 'sensor' | 'controller' | 'dipswitch' | 'module'>;
// Three legs whose order only the part number tells.
export const isThreeLegged = (family: Family | undefined): family is 'transistor' | 'mosfet' | 'jfet' => family === 'transistor' || family === 'mosfet' || family === 'jfet';
// Those, SCRs, triacs, PUTs and UJTs: every type has its own leg order, so it takes the part
// number to know them.
export const legsDiffer = (family: Family | undefined): boolean => isThreeLegged(family) || family === 'scr' || family === 'triac' || family === 'put' || family === 'ujt';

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

const NAMES: Record<Drawn, string> = {
  transistor: 'transistor',
  mosfet: 'MOSFET',
  jfet: 'JFET',
  scr: 'SCR',
  triac: 'triac',
  put: 'PUT',
  ujt: 'UJT',
  potentiometer: 'potentiometer',
  button: 'push button',
  switch: 'switch',
  relay: 'relay',
  display: '7-segment display',
  buzzer: 'buzzer',
  speaker: 'speaker',
};
// What a transistor, an SCR, a triac, a PUT or a UJT without a part number is called. Nobody can
// tell its legs apart.
export const isUnnamed = (part: string | undefined): boolean => !!part && [NAMES.transistor, NAMES.mosfet, NAMES.jfet, NAMES.scr, NAMES.triac, NAMES.put, NAMES.ujt].includes(part);
// What any part with a symbol of its own is called without a part number: "relay", "buzzer",
// "transistor". Such a name says what the part is, not which one.
export const isGenericName = (part: string | undefined): boolean => !!part && Object.values(NAMES).some((n) => n.toLowerCase() === part.trim().toLowerCase());
// The kind of such a part: its legs keep their names (C, B and E; D, G and S) without a part number.
export const unnamedFamily = (part: string | undefined): 'transistor' | 'mosfet' | 'jfet' | undefined =>
  part === NAMES.transistor ? 'transistor' : part === NAMES.mosfet ? 'mosfet' : part === NAMES.jfet ? 'jfet' : undefined;
export const DRAWN = Object.keys(NAMES) as Drawn[];
const isDrawn = (kind: unknown): kind is Drawn => typeof kind === 'string' && Object.hasOwn(NAMES, kind);
// What schematics print at the legs of the parts whose legs only have names, and which leg each is.
// A triac's main terminals are T1 and T2, A1 and A2, or MT1 and MT2.
const LEG_NAMES: Partial<Record<Drawn, Record<string, string>>> = {
  scr: { A: 'A', ANODE: 'A', K: 'K', C: 'K', CATHODE: 'K', G: 'G', GATE: 'G' },
  triac: { MT1: 'MT1', T1: 'MT1', A1: 'MT1', MT2: 'MT2', T2: 'MT2', A2: 'MT2', G: 'G', GATE: 'G' },
  put: { A: 'A', ANODE: 'A', K: 'K', C: 'K', CATHODE: 'K', G: 'G', GATE: 'G' },
  ujt: { E: 'E', EMITTER: 'E', B1: 'B1', BASE1: 'B1', B2: 'B2', BASE2: 'B2' },
};
// The fourth leg of a MOSFET's symbol. In a part with three legs it is joined to the source inside.
const BODY = new Set(['B', 'BODY', 'BULK', 'SUB', 'SUBSTRATE']);

// What a drawing program prints where the part number goes when it has none: the type of the part
// ("NPN", "PNP", "N-channel", "MOSFET"). It says which way the arrow points, not which part it is.
const TYPE_WORD = /^(?:NPN|PNP|BJT|TRANSISTOR|[NP]?(?:CH|CHANNEL|MOS|MOSFET|FET|JFET|JF)|SCR|TRIAC|PUT|UJT|THYRISTOR)$/;
const isTypeWord = (printed: string): boolean => TYPE_WORD.test(normCode(printed));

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
    // A type printed as the part number ("NPN") leaves it without one, drawn the way the type says.
    const typed = legsDiffer(item.kind) && isTypeWord(text(item.partNumber)) ? text(item.partNumber) : '';
    const printed = (typed ? '' : text(item.partNumber)) || ((legsDiffer(item.kind) || item.kind === 'relay') && matchPart(value, catalog).entry ? value : '');
    const inside = isThreeLegged(item.kind) && printed ? matchPart(printed, catalog).entry : undefined;
    if (inside && !inside.family && joinChip(item, ref, inside, ends)) return [];

    const entry = entryFor(item.kind, printed, `${printed} ${value}`, ends);
    // Read as one kind of transistor, but its part number says another.
    const family = isThreeLegged(item.kind) && isThreeLegged(entry?.family) ? entry.family : item.kind;
    if (family !== item.kind) tell.flag(`${ref} is drawn as a ${NAMES[item.kind]}, but the ${entry!.id} is a ${NAMES[family]}. Check it.`);
    const drawn = polarityOf(family, item.polarity) ?? (isThreeLegged(family) ? polarityOf(family, typed) : undefined);
    if (entry && printed !== entry.partNumber && !named(printed, entry)) built.set(entry, [...(built.get(entry) ?? []), ref]);
    if (entry?.polarity && drawn && drawn !== entry.polarity) tell.flag(`${ref} is drawn as ${sayPolarity(drawn)}, but the ${entry.id} is ${sayPolarity(entry.polarity)}. Check it.`);
    symbols.set(ref, isThreeLegged(family) ? legged(family, entry?.polarity ?? drawn) : family);
    if (family === 'potentiometer' && !value) tell.flag(`${ref} has no value on the schematic. Tap it and type one.`);
    connect(ref, family, entry, ends, !!entry && named(printed, entry));
    // One transistor of a chip, without the pin numbers that say which.
    if (inside && !inside.family) tell.flag(`${ref} is inside a ${printed}, but its legs have no pin numbers, so nobody can tell which of its transistors it is.`);
    return [{ ...item, kind: 'ic', partNumber: entry?.id ?? (inside && !inside.family ? `${printed} ${NAMES[family]}` : printed || NAMES[family]), value: family === 'potentiometer' ? item.value : undefined }];
  });
  for (const [entry, refs] of built) {
    tell.note(`${listed(refs)} ${refs.length === 1 ? 'is' : 'are'} built with the ${entry.id} (${entry.description.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase())}). Another maker's part works if its legs are the same.`);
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
    // Every transistor and SCR has its own pin order, so it takes a part number to know it.
    if (legsDiffer(family)) return undefined;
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

  // Gives every end the number of its pin (or its name, when the part isn't known). `byNumber`:
  // the symbol is that part's own, so the numbers at its ends are the part's pin numbers.
  function connect(ref: string, family: Drawn, entry: CatalogEntry | undefined, ends: End[], byNumber: boolean): void {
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
    const names = LEG_NAMES[family];
    if (names) {
      for (const e of ends) if (!byName(e, names) && !numbered(e)) drop(e, "Couldn't tell which leg is meant");
      return;
    }
    if (family === 'relay') {
      relay(ends, byNumber);
      return;
    }
    if (family === 'speaker') {
      // Either way round is the same.
      const free = ['1', '2'];
      for (const e of ends) {
        const name = free.shift();
        if (name) set(e, name);
        else drop(e, 'There is one leg too many');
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
      const endLeg = (e: End) => (e.number === 1 || e.label === '1' ? '1' : e.number === 3 || e.label === '3' ? '3' : undefined);
      // Two legs and no wiper: a variable resistor, an arrow across a resistor. Its two ends would
      // make a fixed resistor, so it is one end and the wiper, unless both ends are numbered.
      if (!wiper && ends.length === 2 && !(endLeg(ends[0]) && endLeg(ends[1]))) {
        const end = ends.find(endLeg) ?? ends[0];
        set(end, endLeg(end) ?? '1');
        set(ends.find((e) => e !== end)!, 'W');
        tell.note(`${ref} is drawn as a variable resistor, so it uses an end leg and the middle leg (wiper): turning it changes the resistance.`);
        return;
      }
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

    // A relay's ends by what they are: the coil, and the moving contact (COM) of each pole with
    // the contact it touches at rest (NC) and the one it touches when the coil is on (NO). Also
    // by the IEC numbers (A1 and A2 for the coil, 11, 12 and 14 for the first pole, 21, 22 and 24
    // for the second), or by the part's own pin numbers on its own symbol.
    function relay(ends: End[], byNumber: boolean): void {
      const coil = ['COIL1', 'COIL2'];
      const IEC: Record<string, string> = { 11: 'COM1', 12: 'NC1', 14: 'NO1', 21: 'COM2', 22: 'NC2', 24: 'NO2' };
      const taken = new Set<string>();
      const take = (e: End, name: string) => {
        if (taken.has(name)) return drop(e, `There are two ${name.replace(/\d$/, '')} ends of one pole`);
        taken.add(name);
        set(e, name);
      };
      for (const e of ends) {
        const l = e.label.replace(/[\s_-]/g, '');
        const number = /^\d+$/.test(l) ? Number(l) : e.number;
        if (byNumber && number !== undefined && entry?.pins.some((p) => p.number === number)) {
          const pin = entry.pins.find((p) => p.number === number)!;
          taken.add(pin.name);
          e.pin.number = number;
          delete e.pin.label;
          if (pin.name.startsWith('COIL')) coil.splice(coil.indexOf(pin.name), 1);
          continue;
        }
        const pole = /^(COM|COMMON|C|NC|NO)([12])$/.exec(l);
        if (/^(COIL|L|A)[12]?$/.test(l) || l === '+' || l === '-') {
          const name = coil.shift();
          if (name) set(e, name);
          else drop(e, 'There is one coil end too many');
        } else if (IEC[l]) take(e, IEC[l]);
        else if (pole) take(e, `${pole[1] === 'COMMON' || pole[1] === 'C' ? 'COM' : pole[1]}${pole[2]}`);
        else if (/^(COM|COMMON|C)$/.test(l)) take(e, 'COM1');
        else if (l === 'NC' || l === 'NO') take(e, `${l}1`);
        else drop(e, "Couldn't tell which end of the relay is meant");
      }
    }
  }
}

const sayPolarity = (p: string): string => (p === 'n' || p === 'p' ? `${p.toUpperCase()}-channel` : p.toUpperCase());

// Legs that can be swapped without changing the circuit.
export const SAME_LEGS: Partial<Record<Family, [string, string][]>> = {
  button: [['1', '3'], ['2', '4']],
  potentiometer: [['1', '3']],
  switch: [['1', '3']],
  // The coil has no plus and minus.
  relay: [['COIL1', 'COIL2']],
  speaker: [['1', '2']],
};
