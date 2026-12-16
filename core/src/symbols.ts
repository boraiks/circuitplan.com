// Schematics often draw a chip in pieces: one symbol per logic gate or op-amp, with the power
// pins left out. This puts the pieces back together before the reading is checked: symbols
// that belong to one chip become that chip, their ends become its pins, and power pins that
// are not drawn are connected and mentioned.
//
// What decides, in this order: the part number and pin numbers printed on the schematic, the
// letter in the reference (U1A is the first gate of U1), and only then the kind of symbol.
// Which of four equal gates is used when nothing is printed makes no difference to the
// circuit; which pins that gate has always comes from the catalog.

import { drawnAs, GATES } from './catalog.ts';
import type { Catalog, CatalogEntry, CatalogPin, Gate, Inside } from './catalog.ts';
import { inputsOf, isFlipFlop, isPower, pieceNamed, unitsOf } from './chip-units.ts';
import { isObject, labelAgrees, listed, matchPart, normCode, normNet, normRef, sameName, text } from './naming.ts';
import { powerFor } from './power.ts';

// Where each drawn piece of a chip sat in the image (0 to 1000). A piece drawn as a box, such as
// one flip-flop, has no gate.
export interface DrawnUnit {
  unit: number;
  gate?: Gate;
  x: number;
  y: number;
  rotation?: 0 | 90 | 180 | 270;
}

export interface Grouped {
  parts: unknown[];
  nets: unknown[];
  supplies: unknown[];
  units: Map<string, DrawnUnit[]>;
}

interface Tell {
  // Something the reader should look at again.
  flag: (text: string) => void;
  // Something that was done and is worth knowing.
  note: (text: string) => void;
}

interface End {
  net: number;
  pin: Record<string, unknown>;
  number?: number;
  label: string;
}

interface Symbol {
  ref: string;
  base: string;
  letter: number; // 1 for A, 0 for none
  gate?: Gate;
  printed: string;
  // Printed as a part of a chip ("1/4 TL074"): it shares a chip with the others printed so.
  piece: boolean;
  x: number;
  y: number;
  rotation?: DrawnUnit['rotation'];
  unsure: boolean;
  ends: End[];
}

interface Chip {
  ref: string;
  entry: CatalogEntry;
  printed: string;
  members: { symbol: Symbol; unit: number }[];
}

const UNIT_REF = /^([A-Z]+\d+)[.:_-]?([A-H])$/;
// A box that gives a chip drawn piece by piece its power: IC1 beside IC1A and IC1B, or IC2P.
const POWER_BOX = /^([A-Z]+\d+)(?:[.:_-]?(?:P|PWR))?$/;
// The letter such a box is taken to have: after every piece, so it has no gate of its own.
const POWER_PIECE = 26;
// An op-amp's inputs: "+", "-", "IN+", "IN-". A bare "V+" is its supply.
const SIGN = /^(?:IN)?([+-])$/;
const POWER_LABELS = new Set(['V+', 'V-', 'VCC', 'VCC+', 'VCC-', 'VDD', 'VEE', 'VSS', 'GND', 'U+', 'U-', 'VS', 'VS+', 'VS-', '+VS', '+VCC']);
const OUT = new Set(['OUT', 'OUTPUT', 'Y', 'Q', 'F', 'O']);
// References that name a whole chip; any other one (G1, A1) names a single gate.
const CHIP_REF = /^(U|IC)\d+$/;
// "1/4 TL074", "1/2 LM358": the part of the chip that one symbol is, printed before its number.
const FRACTION = /^\d\s*\/\s*\d{1,2}\s*(?=\S)/;
const asPrinted = (v: unknown) => text(v).replace(FRACTION, '');

const GATE_NAME: Record<Inside, string> = {
  and: 'AND gate',
  or: 'OR gate',
  not: 'inverter',
  nand: 'NAND gate',
  nor: 'NOR gate',
  xor: 'XOR gate',
  xnor: 'XNOR gate',
  buffer: 'buffer',
  opamp: 'op-amp',
  comparator: 'comparator',
  amplifier: 'amplifier',
};

// What a gate or op-amp drawn without a part number is called: "op-amp", "3-input NAND gate".
export const isGateName = (name: string | undefined): boolean => !!name && Object.values(GATE_NAME).some((g) => name === g || name.endsWith(`-input ${g}`));

const a = (name: string) => `${/^[AEIOX]/i.test(name) ? 'an' : 'a'} ${name}`;

export function groupSymbols(raw: { parts: unknown[]; nets: unknown[]; supplies: unknown[] }, catalog: Catalog, tell: Tell): Grouped {
  const symbols = new Map<string, Symbol>();
  const rest: unknown[] = [];
  const bases = new Set(raw.parts.flatMap((p) => (isObject(p) && p.kind === 'gate' ? [UNIT_REF.exec(normRef(p.ref))?.[1] ?? []] : [])).flat());
  // Chips drawn piece by piece, gates or boxes, with the parts printed on their pieces.
  const pieced = new Map<string, Set<string>>();
  for (const p of raw.parts) {
    if (!isObject(p) || (p.kind !== 'gate' && p.kind !== 'ic')) continue;
    const base = UNIT_REF.exec(normRef(p.ref))?.[1];
    if (base) pieced.set(base, (pieced.get(base) ?? new Set<string>()).add(matchPart(asPrinted(p.partNumber), catalog).entry?.id ?? ''));
  }
  // The chip a box of nothing but power pins gives power to: the one drawn in pieces it is named as
  // (IC1 or IC1P beside IC1A), else the only one drawn in pieces that its part number fits.
  const powerOf = (ref: string, printed: string): string | undefined => {
    const named = POWER_BOX.exec(ref)?.[1];
    if (named && pieced.has(named)) return named;
    if (!CHIP_REF.test(ref)) return undefined;
    const id = matchPart(printed, catalog).entry?.id;
    const fits = [...pieced].filter(([, ids]) => !id || ids.has(id) || ids.has(''));
    return fits.length === 1 ? fits[0][0] : undefined;
  };
  // The names drawn at each part's pins, which say whether a box is a whole chip or one piece.
  const labels = new Map<string, string[]>();
  for (const n of raw.nets) {
    if (!isObject(n) || !Array.isArray(n.pins)) continue;
    for (const p of n.pins) if (isObject(p)) labels.set(normRef(p.ref), [...(labels.get(normRef(p.ref)) ?? []), text(p.label)]);
  }
  for (const item of raw.parts) {
    const symbol = asSymbol(item, catalog, bases, labels, powerOf);
    if (!symbol) rest.push(item);
    else if (symbols.has(symbol.ref)) tell.flag(`Two symbols were both read as ${symbol.ref}; the second one was left out. Check it.`);
    else symbols.set(symbol.ref, symbol);
  }
  if (symbols.size === 0) return { ...raw, units: new Map() };

  // The nets are copied: the ends of symbols are rewritten in place below.
  const nets = raw.nets.map((n) => (isObject(n) && Array.isArray(n.pins) ? { ...n, pins: n.pins.map((p) => (isObject(p) ? { ...p } : p)) } : n));
  foldRepeats(nets, new Set([...symbols.values()].filter((s) => s.gate).map((s) => s.ref)));
  nets.forEach((net, i) => {
    if (!isObject(net) || !Array.isArray(net.pins)) return;
    for (const pin of net.pins) {
      if (!isObject(pin)) continue;
      const number = typeof pin.number === 'number' && Number.isInteger(pin.number) ? pin.number : undefined;
      symbols.get(normRef(pin.ref))?.ends.push({ net: i, pin, number, label: normCode(text(pin.label)) });
    }
  });

  const chips = formChips([...symbols.values()], rest, catalog, tell);
  const parts = [...rest];
  const units = new Map<string, DrawnUnit[]>();
  const grouped = new Set<Symbol>();
  for (const chip of chips) {
    const at = (pick: (s: Symbol) => number) => chip.members.reduce((sum, m) => sum + pick(m.symbol), 0) / chip.members.length;
    parts.push({ ref: chip.ref, kind: 'ic', partNumber: chip.printed || chip.entry.id, x: at((s) => s.x), y: at((s) => s.y), unsure: chip.members.some((m) => m.symbol.unsure) });
    for (const { symbol, unit } of chip.members) {
      grouped.add(symbol);
      connect(symbol, unit, chip, tell, nets);
      // A piece with nothing but power pins is drawn with none of the chip's pieces.
      if (unit > 0) {
        const drawn = { unit, ...(symbol.gate ? { gate: symbol.gate } : {}), x: symbol.x, y: symbol.y, rotation: symbol.rotation };
        units.set(chip.ref, [...(units.get(chip.ref) ?? []), drawn]);
      }
    }
    // Boxes named on the drawing (FFA, FFB), and symbols printed as parts of a chip (U1 and U2, each
    // "1/4 TL074"), that became pieces of one chip.
    const pieces = chip.members.filter((m) => m.symbol.piece && !m.symbol.base);
    const named = pieces.length > 1 ? pieces.map((m) => m.symbol.ref) : chip.members.filter((m) => !m.symbol.gate && !m.symbol.base && m.symbol.ref !== chip.ref).map((m) => m.symbol.ref);
    if (named.length) tell.note(`${listed(named)} ${named.length === 1 ? 'is one part' : 'are parts'} of one chip, ${chip.ref} (${chip.entry.id}).`);
  }
  // A symbol no chip was found for stays as it is: shown, but not buildable.
  for (const s of symbols.values()) {
    if (grouped.has(s)) continue;
    if (s.gate) {
      // Each end keeps its own name, so two inputs never become one pin.
      let n = 1;
      for (const e of s.ends) {
        const sign = s.gate === 'opamp' ? SIGN.exec(e.label)?.[1] : undefined;
        e.pin.label = OUT.has(e.label) ? 'OUT' : POWER_LABELS.has(e.label) ? e.label : `IN${sign ?? n++}`;
        delete e.pin.number;
      }
      units.set(s.ref, [{ unit: 1, gate: s.gate, x: s.x, y: s.y, rotation: s.rotation }]);
    }
    const name = s.printed || (s.gate ? `${gateInputs(s) > 2 ? `${gateInputs(s)}-input ` : ''}${GATE_NAME[s.gate]}` : '');
    parts.push({ ref: s.ref, kind: 'ic', partNumber: name, x: s.x, y: s.y, unsure: s.unsure });
  }

  const supplies = [...raw.supplies];
  // Chips powered the same way share one sentence.
  const powered = new Map<string, string[]>();
  for (const chip of chips) {
    const how = addPower(chip, nets, supplies);
    if (how) powered.set(how, [...(powered.get(how) ?? []), chip.ref]);
  }
  for (const [how, refs] of powered) tell.note(`The power pins of ${listed(refs)} aren't drawn: ${how}.`);
  const railed = chips.flatMap((chip) => {
    const rails = chip.entry.gate === 'opamp' ? toRails(chip, nets) : undefined;
    return rails ? [{ ref: chip.ref, rails }] : [];
  });
  if (railed.length) {
    const one = railed.length === 1;
    const rails = [...new Set(railed.flatMap((r) => r.rails))];
    tell.note(`No supply was read for ${listed(railed.map((r) => r.ref))}, so ${one ? 'its' : 'their'} supply pins are put on ${listed(rails)}. Connect ${listed(rails)} to the supply your schematic shows.`);
  }
  return { parts, nets, supplies, units };
}

// Rails the drawing names without a voltage: VCC and VEE, +V and -V.
const PLUS_RAIL = /^(?:V\+|VCC\+?|VDD|VS\+?|\+VS|\+VCC|\+V|U\+)$/;
const MINUS_RAIL = /^(?:V-|VEE|VCC-|VS-|-VS|-VCC|-V|U-)$/;

// An op-amp whose supply pins no read gave, and whose supply no voltage drawn tells (cw1-11: two
// 741s with their supply pins on named flags that weren't read): its plus pin goes on a rail named
// V+, and its minus pin on V-, shared with every op-amp so, or on the rails the drawing names. No
// voltage is made up: the student is told to connect them.
function toRails(chip: Chip, nets: unknown[]): [string, string] | undefined {
  type RawNet = { label?: unknown; pins: unknown[] };
  const list = nets.filter((n): n is RawNet => isObject(n) && Array.isArray(n.pins));
  const plus = chip.entry.pins.find((p) => p.type === 'supply');
  const minus = chip.entry.pins.find((p) => p.type === 'negative-supply');
  const wired = (pin: CatalogPin) => list.some((n) => n.pins.some((p) => isObject(p) && normRef(p.ref) === chip.ref && p.number === pin.number));
  if (!plus || !minus || wired(plus) || wired(minus)) return undefined;
  const named = (rail: RegExp, or: string) => {
    const found = [...new Set(list.map((n) => normNet(text(n.label))).filter((l) => rail.test(l)))];
    return found.length === 1 ? found[0] : or;
  };
  const rails: [string, string] = [named(PLUS_RAIL, 'V+'), named(MINUS_RAIL, 'V-')];
  for (const [pin, rail] of [[plus, rails[0]], [minus, rails[1]]] as const) {
    const at = { ref: chip.ref, number: pin.number };
    const there = list.find((n) => normNet(text(n.label)) === rail);
    if (there) there.pins.push(at);
    else {
      const fresh = { label: rail, pins: [at] };
      nets.push(fresh);
      list.push(fresh);
    }
  }
  return rails;
}

// How many inputs the symbol has. Only an inverter or a buffer has just one; the others are
// sometimes read once with both inputs on one wire.
function gateInputs(s: Symbol): number {
  const n = s.ends.filter((e) => !OUT.has(e.label) && !POWER_LABELS.has(e.label)).length;
  return s.gate === 'not' || s.gate === 'buffer' ? Math.max(1, n) : Math.max(2, n);
}

// A terminal with two names at a symbol's output ("OUT" and "C") is now and then read as two wires,
// the second with nothing on it but that same output. Two wires on one pin fit no chip, so the
// second goes; its name stays where the first wire has none.
function foldRepeats(nets: unknown[], gates: Set<string>): void {
  type RawNet = Record<string, unknown> & { pins: unknown[] };
  const list = nets.filter((n): n is RawNet => isObject(n) && Array.isArray(n.pins));
  const endOf = (pin: unknown) => {
    if (!isObject(pin) || !gates.has(normRef(pin.ref))) return undefined;
    const label = normCode(text(pin.label));
    return { ref: normRef(pin.ref), number: typeof pin.number === 'number' ? pin.number : undefined, label: OUT.has(label) ? 'OUT' : SIGN.exec(label)?.[1] ?? (POWER_LABELS.has(label) ? label : '') };
  };
  for (const net of list) {
    const end = net.pins.length === 1 ? endOf(net.pins[0]) : undefined;
    if (!end || (Array.isArray(net.crossings) && net.crossings.length)) continue;
    // The same pin: by its number where both have one, else by what it is (an input of a gate may be any).
    const same = (pin: unknown) => {
      const e = endOf(pin);
      return !!e && e.ref === end.ref && (e.number !== undefined && end.number !== undefined ? e.number === end.number : !!e.label && e.label === end.label);
    };
    const other = list.find((n) => n !== net && n.pins.some(same));
    if (!other) continue;
    net.pins = [];
    if (!text(other.label) && text(net.label)) other.label = net.label;
    if (Array.isArray(net.marks)) other.marks = [...(Array.isArray(other.marks) ? other.marks : []), ...net.marks];
  }
}

function asSymbol(item: unknown, catalog: Catalog, bases: Set<string>, labels: Map<string, string[]>, powerOf: (ref: string, printed: string) => string | undefined): Symbol | undefined {
  if (!isObject(item)) return undefined;
  const ref = normRef(item.ref);
  if (!ref) return undefined;
  let unit: [string, string, string] | null = UNIT_REF.exec(ref) as [string, string, string] | null;
  const printed = asPrinted(item.partNumber);
  const gate = item.kind === 'gate' && GATES.includes(item.gate as Gate) ? (item.gate as Gate) : undefined;
  // A box with nothing but power pins beside a chip drawn piece by piece is that chip's power piece.
  const names = labels.get(ref) ?? [];
  const chip = item.kind === 'ic' && !unit && names.length > 0 && names.every((l) => POWER_LABELS.has(normCode(l))) ? powerOf(ref, printed) : undefined;
  const power = chip !== undefined;
  if (chip) unit = [ref, chip, String.fromCharCode(64 + POWER_PIECE)];
  else if (!gate) {
    // A box such as half of a 7474 is a piece too, when its reference says so, or when it is drawn
    // as one flip-flop: its pins named as on any one of them (J, CLK, Q), none as on just one (1J).
    if (item.kind !== 'ic') return undefined;
    const entry = matchPart(printed, catalog).entry;
    const pieces = entry ? unitsOf(entry) : new Map<number, CatalogPin[]>();
    if (unit) {
      if (!bases.has(unit[1]) && pieces.size < 2) return undefined;
    } else {
      if (!entry) return undefined;
      const said = (labels.get(ref) ?? []).filter((l) => l && !entry.pins.some((p) => isPower(p) && labelAgrees(l, p)));
      const first = pieces.get(1) ?? [];
      const onePiece =
        pieces.size >= 2 &&
        [...pieces.values()].every(isFlipFlop) &&
        said.length > 0 &&
        said.every((l) => pieceNamed(l, first) && !entry.pins.some((p) => p.unit !== undefined && sameName(l, p)));
      if (!onePiece) return undefined;
    }
  }
  const at = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 500);
  return {
    ref,
    base: unit?.[1] ?? '',
    letter: power ? POWER_PIECE : unit ? unit[2].charCodeAt(0) - 64 : 0,
    gate,
    printed,
    piece: !!printed && FRACTION.test(text(item.partNumber)),
    x: at(item.x),
    y: at(item.y),
    rotation: [0, 90, 180, 270].includes(item.rotation as number) ? (item.rotation as DrawnUnit['rotation']) : undefined,
    unsure: item.unsure === true,
    ends: [],
  };
}

function formChips(symbols: Symbol[], rest: unknown[], catalog: Catalog, tell: Tell): Chip[] {
  const taken = new Set(rest.filter(isObject).map((p) => normRef(p.ref)));
  const free = () => {
    let n = 1;
    while (taken.has(`U${n}`)) n++;
    taken.add(`U${n}`);
    return `U${n}`;
  };
  // References printed on the schematic come first, so a made-up one never collides.
  for (const s of symbols) if (s.base) taken.add(s.base);

  // The symbols whose chip is taken by the pin numbers drawn on them, where no usual chip has those numbers.
  const byNumbers = new Set<Symbol>();
  const entryFor = (s: Symbol): CatalogEntry | undefined => {
    const printed = s.printed || symbols.find((o) => s.base && o.base === s.base && o.printed)?.printed || '';
    if (printed) {
      const { entry } = matchPart(printed, catalog);
      if (!entry || !s.gate) return entry;
      const inside = entry.gate && drawnAs(entry.gate);
      if (inside === s.gate) return entry;
      if (!entry.gate || (inside === 'opamp') !== (s.gate === 'opamp')) {
        tell.flag(`${s.ref} is drawn as ${a(GATE_NAME[s.gate])}, but the ${entry.id} isn't one, so it was left out.`);
        return undefined;
      }
      tell.flag(`${s.ref} is drawn as ${a(GATE_NAME[s.gate])}, but the ${entry.id} has ${GATE_NAME[entry.gate]}s. Check it.`);
      return entry;
    }
    if (!s.gate) return undefined;
    // An open output needs a resistor the schematic doesn't show.
    const fits = catalog.entries().filter((e) => e.gate === s.gate && !e.openOutput && (s.gate === 'opamp' || inputsOf(e) === gateInputs(s)));
    const usual = fits.filter((e) => e.usual || !fits.some((o) => o.usual));
    if (usual.length === 1) return usual[0];
    // Pin numbers drawn on the symbol can decide: an op-amp with its offset pins 1 and 5 drawn is
    // a single one such as the LM741, not half of an LM358. Where every chip left puts the drawn
    // ends on the same pins, any of them builds the drawing, and the first is taken.
    if (!s.ends.some((e) => e.number !== undefined)) return undefined;
    // The numbers on all the symbols of the chip decide together: U1A with pins 1 to 3 and U1B with
    // 12 to 14 are one quad op-amp, not half of a pair and a quad. Where no usual chip has them, the
    // chip they fit is taken, if every chip they fit is wired alike.
    const group = symbols.filter((o) => o.gate === s.gate && !o.printed && (s.base ? o.base === s.base : !o.base) && o.ends.some((e) => e.number !== undefined));
    const together = (list: CatalogEntry[]) =>
      list.flatMap((e) => {
        const at = group.map((o) => drawnPins(o, e));
        const pieces = group.map((o) => pieceOf(o, e)).filter((u) => u !== undefined);
        return at.every((x) => x !== undefined) && new Set(pieces).size === pieces.length ? [{ e, at: at.join('|') }] : [];
      });
    const alike = (placed: { e: CatalogEntry; at: string }[]) => placed.length > 0 && placed.every((p) => p.at === placed[0].at);
    const common = together(usual);
    if (alike(common)) return common[0].e;
    if (!common.length) {
      const any = together(fits);
      if (alike(any)) {
        for (const o of group) byNumbers.add(o);
        return (any.find((p) => p.e.id === USUAL_BY_SIZE[p.e.package.pins]) ?? any[0]).e;
      }
    }
    const placed = usual.flatMap((e) => {
      const at = drawnPins(s, e);
      return at ? [{ e, at }] : [];
    });
    return alike(placed) ? placed[0].e : undefined;
  };

  const chips: Chip[] = [];
  const shared = new Set<Chip>(); // chips that symbols without a chip reference fill up
  const pooled = new Set<Chip>(); // chips that logic gates drawn with a reference of their own (U1, U2) fill up
  // The references of symbols drawn as chips of their own, which a chip of pieces doesn't take.
  const own = new Set(symbols.filter((s) => !s.base && !s.piece && s.printed && CHIP_REF.test(s.ref) && (!s.gate || s.gate === 'opamp')).map((s) => s.ref));
  // Symbols whose printed pin numbers are another chip's, by the chip they were taken for.
  const foreign = new Map<CatalogEntry, string[]>();
  // Top to bottom, left to right: the same drawing always gives the same chips.
  const order = [...symbols].sort((a, b) => a.letter - b.letter || a.y - b.y || a.x - b.x);
  for (const s of order) {
    const entry = entryFor(s) ?? (s.letter === POWER_PIECE ? chips.find((c) => c.ref === s.base)?.entry : undefined);
    if (!entry) continue;
    if (s.gate && numbersOfAnother(s, entry)) {
      for (const e of s.ends) {
        e.number = undefined;
        delete e.pin.number;
      }
      foreign.set(entry, [...(foreign.get(entry) ?? []), s.ref]);
    }
    const units = unitsOf(entry);
    // A piece with nothing but power pins belongs to the chip and to none of its gates.
    const power = !s.gate && (s.letter > units.size || (s.ends.length > 0 && s.ends.every((e) => entry.pins.some((p) => isPower(p) && (p.number === e.number || (e.number === undefined && labelAgrees(e.label, p)))))));
    const numbered = new Set(s.ends.map((e) => entry.pins.find((p) => p.number === e.number)).flatMap((p) => (p && !isPower(p) ? [p.unit ?? 1] : [])));
    if (numbered.size > 1) tell.flag(`The pin numbers on ${s.ref} belong to different parts of the ${entry.id}. Check them.`);
    const wanted = numbered.size === 1 ? [...numbered][0] : s.letter > 0 && units.has(s.letter) ? s.letter : undefined;
    const room = (c: Chip) => {
      if (power) return 0;
      const used = new Set(c.members.map((m) => m.unit));
      return wanted !== undefined ? (used.has(wanted) ? undefined : wanted) : [...units.keys()].sort((a, b) => a - b).find((u) => !used.has(u));
    };

    let chip: Chip | undefined;
    if (s.base) {
      chip = chips.find((c) => c.ref === s.base);
      if (chip && (chip.entry !== entry || room(chip) === undefined)) {
        tell.flag(chip.entry !== entry ? `${s.ref} was read as a different chip than the rest of ${s.base}. Check it.` : `${s.ref} uses the same pins as another part of ${s.base}. Check it.`);
        chip = undefined;
      } else if (!chip) {
        chip = { ref: s.base, entry, printed: s.printed, members: [] };
        chips.push(chip);
      }
      if (!chip) {
        chip = { ref: free(), entry, printed: s.printed, members: [] };
        chips.push(chip);
      }
    } else if (s.printed && CHIP_REF.test(s.ref) && !s.piece && s.gate && s.gate !== 'opamp') {
      // One logic gate drawn with a reference of its own (U1, U2, U3), as some programs and students
      // draw them: a logic gate is never a whole chip, so the gates of one part fill up a chip before the next.
      chip = chips.find((c) => c.entry === entry && pooled.has(c) && room(c) !== undefined);
      if (!chip) {
        const ref = taken.has(s.ref) ? free() : s.ref;
        taken.add(ref);
        chip = { ref, entry, printed: s.printed, members: [] };
        chips.push(chip);
        pooled.add(chip);
      }
    } else if (s.printed && CHIP_REF.test(s.ref) && !s.piece) {
      // Drawn as a chip of its own.
      const ref = taken.has(s.ref) ? free() : s.ref;
      taken.add(ref);
      chip = { ref, entry, printed: s.printed, members: [] };
      chips.push(chip);
    } else {
      chip = chips.find((c) => c.entry === entry && shared.has(c) && room(c) !== undefined);
      if (!chip) {
        // A piece printed as one ("1/4 TL074" on U1) keeps its own reference for the chip, where it is free.
        const mine = s.piece && CHIP_REF.test(s.ref) && !taken.has(s.ref) && !own.has(s.ref);
        if (mine) taken.add(s.ref);
        chip = { ref: mine ? s.ref : free(), entry, printed: '', members: [] };
        chips.push(chip);
        shared.add(chip);
      }
    }
    chip.printed ||= s.printed;
    chip.members.push({ symbol: s, unit: room(chip) ?? wanted ?? 1 });
  }
  for (const [entry, refs] of foreign) {
    const one = refs.length === 1;
    const ends = entry.gate === 'opamp' ? ' (+, - and out)' : '';
    tell.flag(`The pin numbers on ${listed(refs)} don't fit the ${entry.id}, so ${one ? 'its' : 'their'} pins are taken by what the symbol shows${ends}. Check them.`);
  }

  for (const c of pooled) {
    if (c.members.length < 2) continue;
    tell.note(`${listed(c.members.map((m) => m.symbol.ref))} are each one gate of the ${c.entry.id}, so they share one chip, ${c.ref}.`);
  }

  // An inverter with nothing printed goes on a spare NAND or NOR gate, its inputs joined, when that
  // saves a whole chip. Pin numbers drawn on it would be for an inverter chip, so then it stays.
  for (const inv of chips.filter((c) => shared.has(c) && !c.printed && c.entry.gate === 'not')) {
    if (inv.members.some((m) => m.symbol.ends.some((e) => e.number !== undefined))) continue;
    const spare = chips
      .filter((c) => c !== inv && (c.entry.gate === 'nand' || c.entry.gate === 'nor') && !c.entry.openOutput)
      .flatMap((c) => {
        const used = new Set(c.members.map((m) => m.unit));
        return [...unitsOf(c.entry).keys()].sort((a, b) => a - b).filter((u) => !used.has(u)).map((unit) => ({ c, unit }));
      });
    if (spare.length < inv.members.length) continue;
    for (const { symbol } of inv.members) {
      const { c, unit } = spare.shift()!;
      c.members.push({ symbol, unit });
      const all = inputsOf(c.entry) > 2 ? 'all its inputs' : 'both inputs';
      tell.note(`${symbol.ref} is an inverter: it is built with a spare ${GATE_NAME[c.entry.gate!]} of ${c.ref}, ${all} joined, so it needs no chip of its own.`);
    }
    chips.splice(chips.indexOf(inv), 1);
  }

  // One sentence for the chips that nothing printed asked for, and one for each taken by its pin numbers.
  const picked = new Map<CatalogEntry, number>();
  for (const c of chips) {
    if (c.printed) continue;
    if (c.members.some((m) => byNumbers.has(m.symbol))) {
      tell.note(`No part number is printed for ${c.ref}, but its pin numbers fit the ${c.entry.id} (${GATE_NAME[c.entry.gate!]}s), so it is built with that. If yours is another chip, change it.`);
    } else picked.set(c.entry, (picked.get(c.entry) ?? 0) + 1);
  }
  if (picked.size) {
    const list = [...picked].map(([e, n]) => `${n > 1 ? `${n} x ` : ''}${e.id} (${GATE_NAME[e.gate!]}s)`);
    tell.note(`No part numbers are printed for some symbols, so they are built with ${listed(list)}.`);
  }
  return chips;
}

// The usual chip of its size among those that pin numbers drawn on op-amps fit, where no usual
// chip has those numbers: the LM324N for four op-amps, as the LM358P is the usual pair.
const USUAL_BY_SIZE: Record<number, string> = { 14: 'LM324N' };

// Pin numbers printed for another chip: a single op-amp's 2, 3 and 6 on each "1/4 TL074". They fall
// on more than one piece of the chip, and one of them is not what the symbol shows at that end (its
// output on pin 6, an input of the TL074). Numbers that stay on one piece only disagree with the
// symbol, which is asked about as before.
function numbersOfAnother(s: Symbol, entry: CatalogEntry): boolean {
  const numbered = s.ends.flatMap((e) => (e.number === undefined ? [] : [{ e, pin: entry.pins.find((p) => p.number === e.number) }]));
  const pieces = new Set(numbered.flatMap(({ pin }) => (pin && !isPower(pin) ? [pin.unit ?? 1] : [])));
  const fits = (e: End, pin: CatalogPin | undefined) => {
    if (!pin || pin.type === 'nc') return false;
    const sign = s.gate === 'opamp' ? SIGN.exec(e.label)?.[1] : undefined;
    if (sign) return pin.type === 'input' && pin.name.endsWith(sign);
    if (OUT.has(e.label)) return pin.type === 'output';
    if (POWER_LABELS.has(e.label)) return isPower(pin);
    return e.label !== 'IN' || pin.type === 'input';
  };
  return pieces.size > 1 && numbered.some(({ e, pin }) => !fits(e, pin));
}

// Which piece of the chip the numbered ends of a symbol are on, if any are.
function pieceOf(s: Symbol, entry: CatalogEntry): number | undefined {
  for (const e of s.ends) {
    const p = e.number === undefined ? undefined : entry.pins.find((x) => x.number === e.number);
    if (p && !isPower(p)) return p.unit ?? 1;
  }
  return undefined;
}

// Which pin of the chip each end of a symbol drawn without a part number would be, as one string
// ("2 7 3 6 1 5 4"), or nothing if the chip can't be what is drawn: a numbered end on a pin it
// hasn't, a "-" on a pin that isn't an inverting input, two wires on one pin, or numbers from two
// of its op-amps.
function drawnPins(s: Symbol, entry: CatalogEntry): string | undefined {
  const units = s.ends.flatMap((e) => {
    const p = e.number === undefined ? undefined : entry.pins.find((x) => x.number === e.number);
    return p && !isPower(p) ? [p.unit ?? 1] : [];
  });
  if (units.some((u) => u !== units[0])) return undefined;
  const pins = unitsOf(entry).get(units[0] ?? 1) ?? [];
  const netOf = new Map<number, number>();
  const at: (number | string)[] = [];
  for (const e of s.ends) {
    const sign = SIGN.exec(e.label)?.[1];
    let pin: CatalogPin | undefined;
    if (e.number !== undefined) {
      pin = entry.pins.find((p) => p.number === e.number);
      if (!pin || pin.type === 'nc') return undefined;
      if ((sign && !(pin.type === 'input' && pin.name.endsWith(sign))) || (OUT.has(e.label) && pin.type !== 'output') || (POWER_LABELS.has(e.label) && !isPower(pin))) return undefined;
    } else if (sign) pin = pins.find((p) => p.type === 'input' && p.name.endsWith(sign));
    else if (OUT.has(e.label)) pin = pins.find((p) => p.type === 'output');
    else if (e.label) pin = entry.pins.find((p) => isPower(p) && labelAgrees(e.label, p));
    else {
      at.push('-');
      continue;
    }
    if (!pin || (netOf.has(pin.number) && netOf.get(pin.number) !== e.net)) return undefined;
    netOf.set(pin.number, e.net);
    at.push(pin.number);
  }
  return at.join(' ');
}

// Turns the ends of one symbol into pin numbers of its chip.
function connect(s: Symbol, unit: number, chip: Chip, tell: Tell, nets: unknown[]): void {
  const pins = unitsOf(chip.entry).get(unit) ?? [];
  const used = new Set(s.ends.map((e) => e.number).filter((n) => n !== undefined));
  const inputs = pins.filter((p) => p.type === 'input' && !used.has(p.number));
  for (const e of s.ends) {
    e.pin.ref = chip.ref;
    if (e.number !== undefined) {
      const pin = chip.entry.pins.find((p) => p.number === e.number);
      if (!pin) continue;
      const drawnAsOutput = OUT.has(e.label);
      if (s.gate && !isPower(pin) && (e.label !== '' || s.gate !== 'opamp') && drawnAsOutput !== (pin.type === 'output')) {
        tell.flag(`Pin ${pin.number} is drawn as an ${drawnAsOutput ? 'output' : 'input'} of ${s.ref}, but on the ${chip.entry.id} it is ${pin.name}. Check it.`);
      }
      // "in" and "out" only said which end it was, and a piece's own labels leave out its number.
      const sign = s.gate === 'opamp' ? SIGN.exec(e.label)?.[1] : undefined;
      if (sign) e.pin.label = sign;
      else if (s.gate ? !isPower(pin) : pieceNamed(e.label, pins) === pin) delete e.pin.label;
      continue;
    }
    const pin = find(e);
    delete e.pin.label;
    if (!pin) {
      e.pin.ref = '';
      tell.flag(`One end of ${s.ref} doesn't fit a pin of the ${chip.entry.id}; it was left out.`);
      continue;
    }
    e.pin.number = pin.number;
  }
  // An inverter on a NAND or NOR gate: its other inputs go on the same wire as the one drawn.
  if (s.gate === 'not' && chip.entry.gate !== 'not' && inputs.length) {
    const into = s.ends.find((e) => e.pin.ref === chip.ref && chip.entry.pins.find((p) => p.number === e.pin.number)?.type === 'input');
    const net = into ? nets[into.net] : undefined;
    if (isObject(net) && Array.isArray(net.pins)) for (const p of inputs.splice(0)) net.pins.push({ ref: chip.ref, number: p.number });
  }

  function find(e: End): CatalogPin | undefined {
    const power = e.label === '' || SIGN.test(e.label) ? undefined : chip.entry.pins.find((p) => isPower(p) && labelAgrees(e.label, p));
    if (power) return power;
    if (!s.gate) return pieceNamed(e.label, pins);
    if (OUT.has(e.label)) return pins.find((p) => p.type === 'output');
    if (s.gate === 'opamp') return SIGN.test(e.label) ? take((p) => p.name.endsWith(SIGN.exec(e.label)![1])) : undefined;
    return take(() => true);
  }
  function take(ok: (p: CatalogPin) => boolean): CatalogPin | undefined {
    const i = inputs.findIndex(ok);
    return i < 0 ? undefined : inputs.splice(i, 1)[0];
  }
}

// Connects power pins that are not drawn. Says what was done.
export function addPower(chip: { ref: string; entry: CatalogEntry }, nets: unknown[], supplies: unknown[]): string {
  type RawNet = { label?: unknown; pins: unknown[] };
  const list = nets.filter((n): n is RawNet => isObject(n) && Array.isArray(n.pins));
  const known = supplies.filter(isObject).flatMap((s) => (typeof s.volts === 'number' && normNet(text(s.label)) ? [{ net: normNet(text(s.label)), volts: s.volts }] : []));
  const ground = list.map((n) => normNet(text(n.label))).find((l) => l === 'GND' || l === 'VSS' || l === '0V') ?? 'GND';
  const wired = (pin: CatalogPin) => list.some((n) => n.pins.some((p) => isObject(p) && normRef(p.ref) === chip.ref && p.number === pin.number));
  const plan = powerFor(chip.entry, wired, known, ground);
  if (plan.added) supplies.push({ label: plan.added.net, volts: plan.added.volts });
  for (const { pin, net } of plan.joins) {
    const at = { ref: chip.ref, number: pin.number };
    const there = list.find((n) => normNet(text(n.label)) === net);
    if (there) there.pins.push(at);
    else {
      const fresh = { label: net, pins: [at] };
      nets.push(fresh);
      list.push(fresh);
    }
  }
  return plan.how;
}
