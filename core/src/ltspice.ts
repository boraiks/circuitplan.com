// LTspice schematics (.asc) to a reading. An .asc file holds where each symbol is placed and
// where each wire runs, but not where a symbol's pins are: those are in the symbol's own file
// (.asy). The symbols students use most are listed here, with pin positions taken from
// LTspice's own symbol files. Any other symbol can be read when its .asy file comes along.
//
// Nothing is guessed: a symbol whose pins aren't known is left out and named in a note, and
// what a part is, and which catalog part it becomes, is decided by checkReading() as for a photo.

import type { ReadNet, ReadPart, ReadPin, ReadSupply } from './reading.ts';
import { mainsNote } from './files.ts';
import { capacitance, spiceValue } from './values.ts';
import { acAmplitude, dcVolts, ImportError, joinWires, keyOf, mainsSource, opampEnd, opampEnds, rotationOf, saysMains, spreadOver, supplyName, voltagesFrom } from './wires.ts';
import type { DcSource, FileReading, Point, Segment } from './wires.ts';

interface SymbolPin {
  name: string;
  x: number;
  y: number;
  // The chip's pin number, where the symbol is known to number its pins as the chip does.
  number?: number;
}

interface SymbolDef {
  prefix: string;
  value: string;
  pins: SymbolPin[];
  // The model a symbol of one's own names (SYMATTR SpiceModel): the part it stands for.
  model?: string;
  // What its maker says it is (SYMATTR Description).
  description?: string;
  // A block with no prefix stands for a schematic of its own, not for a part. (Chips are drawn
  // as blocks too, with the prefix X.)
  block?: boolean;
}

const pins = (...list: [string, number, number, number?][]): SymbolPin[] => list.map(([name, x, y, number]) => ({ name, x, y, ...(number ? { number } : {}) }));
const DIODE = { prefix: 'D', value: 'D', pins: pins(['+', 16, 0], ['-', 16, 64]) };

// From LTspice's symbol library (lib/sym), as shipped: the prefix, the default value and each
// PIN with its PinName, in the symbol's own coordinates.
const BUILT_IN: Record<string, SymbolDef> = {
  res: { prefix: 'R', value: 'R', pins: pins(['A', 16, 16], ['B', 16, 96]) },
  cap: { prefix: 'C', value: 'C', pins: pins(['A', 16, 0], ['B', 16, 64]) },
  polcap: { prefix: 'C', value: 'C', pins: pins(['+', 16, 0], ['-', 16, 64]) },
  ind: { prefix: 'L', value: 'L', pins: pins(['A', 16, 16], ['B', 16, 96]) },
  diode: DIODE,
  led: DIODE,
  zener: DIODE,
  schottky: DIODE,
  npn: { prefix: 'QN', value: 'NPN', pins: pins(['C', 64, 0], ['B', 0, 48], ['E', 64, 96]) },
  pnp: { prefix: 'QP', value: 'PNP', pins: pins(['C', 64, 0], ['B', 0, 48], ['E', 64, 96]) },
  nmos: { prefix: 'MN', value: 'NMOS', pins: pins(['D', 48, 0], ['G', 0, 80], ['S', 48, 96]) },
  pmos: { prefix: 'MP', value: 'PMOS', pins: pins(['D', 48, 0], ['G', 0, 80], ['S', 48, 96]) },
  voltage: { prefix: 'V', value: 'V', pins: pins(['+', 0, 16], ['-', 0, 96]) },
  current: { prefix: 'I', value: 'I', pins: pins(['+', 0, 0], ['-', 0, 80]) },
  battery: { prefix: 'V', value: 'V', pins: pins(['+', 0, 16], ['-', 0, 96]) },
  cell: { prefix: 'V', value: 'V', pins: pins(['+', 0, 0], ['-', 0, 64]) },
  signal: { prefix: 'V', value: 'SINE(0 1 1K)', pins: pins(['+', 0, 16], ['-', 0, 96]) },
  opamp: { prefix: 'X', value: 'opamp', pins: pins(['invin', -32, 48], ['noninvin', -32, 80], ['out', 32, 64]) },
  opamp2: { prefix: 'X', value: 'opamp2', pins: pins(['In+', -32, 80], ['In-', -32, 48], ['V+', 0, 32], ['V-', 0, 96], ['OUT', 32, 64]) },
  universalopamp2: { prefix: 'X', value: '', pins: pins(['In+', -32, 16], ['In-', -32, -16], ['V+', 0, -32], ['V-', 0, 32], ['OUT', 32, 0]) },
  // The older universal op-amp has the same pins: checked against a Sallen-Key filter whose five
  // wires and supply flags each end on one of them (nunobrum/spicelib, examples/testfiles).
  universalopamp: { prefix: 'X', value: '', pins: pins(['In+', -32, 16], ['In-', -32, -16], ['V+', 0, -32], ['V-', 0, 32], ['OUT', 32, 0]) },
  // Misc\NE555, from a copy of LTspice's symbol (github.com/evenator/LTSpice-Libraries,
  // sym/Misc/NE555.asy), checked against five student schematics whose wires are named after
  // the pin they meet: every pin met the wire with its own name. Its SpiceOrder runs 1 to 8 in
  // the chip's own pin order, so the numbers go along, and checkReading() checks every name
  // against its number (RST against RESET, CV against CONT).
  ne555: {
    prefix: 'X',
    value: 'NE555',
    pins: pins(['GND', -112, -96, 1], ['TRIG', -112, -32, 2], ['OUT', -112, 32, 3], ['RST', -112, 96, 4], ['CV', 112, 96, 5], ['THRS', 112, 32, 6], ['DIS', 112, -32, 7], ['Vcc', 112, -96, 8]),
  },
};

// LTspice's simulation elements: behavioral and controlled sources, controlled switches, loads,
// transmission lines and the ideal digital parts. They stand for a behaviour, not a part on a
// breadboard.
const SIMULATION = new Set(['bv', 'bi', 'bi2', 'e', 'e2', 'f', 'g', 'g2', 'h', 'sw', 'csw', 'tline', 'ltline', 'urc', 'load', 'load2']);
const simulationOnly = (symbol: string) => SIMULATION.has(baseName(symbol)) || /^(digital|specialfunctions)[\\/]/i.test(symbol);

// The op-amp symbols. Any other X symbol is drawn as a box, unless its pins are an op-amp's: a
// symbol of one's own for a dual op-amp such as the LM358 is often one op-amp, In+ In- V+ V- OUT.
const OPAMPS = new Set(['opamp', 'opamp2', 'universalopamp', 'universalopamp2']);

// Values a symbol has before anyone types one.
const DEFAULT_VALUES = new Set(['R', 'C', 'L', 'D', 'V', 'I', 'NPN', 'PNP', 'NMOS', 'PMOS', 'NJF', 'PJF', 'OPAMP', 'OPAMP2']);
const COLOURS = new Set(['red', 'green', 'blue', 'yellow', 'white', 'orange', 'amber', 'pink', 'purple', 'violet', 'uv', 'ir', 'infrared', 'warm white', 'rgb']);
// Parts whose value LTspice reads as a number, in its own letters.
const PASSIVE = new Set(['resistor', 'capacitor', 'capacitor-polarized', 'inductor', 'potentiometer']);

// Where a pin at (x, y) in the symbol lands when the symbol is placed at (ox, oy), turned by R
// or mirrored by M first and then turned. Checked against wires in real LTspice files.
function placer(ox: number, oy: number, orient: string): ((p: Point) => Point) | undefined {
  const turns: Record<string, (x: number, y: number) => [number, number]> = {
    R0: (x, y) => [x, y],
    R90: (x, y) => [-y, x],
    R180: (x, y) => [-x, -y],
    R270: (x, y) => [y, -x],
    M0: (x, y) => [-x, y],
    M90: (x, y) => [y, x],
    M180: (x, y) => [x, -y],
    M270: (x, y) => [-y, -x],
  };
  const turn = turns[orient.toUpperCase()];
  if (!turn) return undefined;
  return (p) => {
    const [x, y] = turn(p.x, p.y);
    return { x: ox + x, y: oy + y };
  };
}

// "Misc\\NE555" -> "NE555"; baseName() for comparing, "ne555".
const shortName = (name: string) => name.split(/[\\/]+/).pop()!.replace(/\.asy$/i, '');
const baseName = (name: string) => shortName(name).toLowerCase();

// A symbol file of the student's own: its prefix, value and pins.
export function parseSymbol(text: string): SymbolDef | undefined {
  const def: SymbolDef = { prefix: '', value: '', pins: [] };
  let pin: SymbolPin | undefined;
  for (const line of text.split(/\r?\n/)) {
    const words = line.trim().split(/\s+/);
    const [head] = words;
    if (head === 'PIN' && words.length >= 3) {
      pin = { name: '', x: Number(words[1]), y: Number(words[2]) };
      if (Number.isFinite(pin.x) && Number.isFinite(pin.y)) def.pins.push(pin);
      else pin = undefined;
    } else if (head === 'PINATTR' && words[1] === 'PinName' && pin) {
      pin.name = rest(line, 2);
    } else if (head === 'SYMATTR' && words[1] === 'Prefix') {
      def.prefix = rest(line, 2).toUpperCase();
    } else if (head === 'SYMATTR' && words[1] === 'Value') {
      def.value = rest(line, 2);
    } else if (head === 'SYMATTR' && words[1] === 'SpiceModel' && words.length === 3) {
      def.model = words[2];
    } else if (head === 'SYMATTR' && words[1] === 'Description') {
      def.description = rest(line, 2);
    } else if (head === 'SymbolType' && /^block$/i.test(words[1] ?? '')) {
      def.block = true;
    }
  }
  if (def.prefix) delete def.block;
  return def.pins.length ? def : undefined;
}

// What follows the first `n` words of a line, spaces kept.
function rest(line: string, n: number): string {
  const m = new RegExp(`^\\s*(?:\\S+\\s+){${n}}(.*)$`).exec(line);
  return m ? m[1].trim() : '';
}

interface Placed {
  symbol: string;
  def?: SymbolDef;
  at: (p: Point) => Point;
  origin: Point;
  attrs: Record<string, string>;
}

type Role =
  | { is: 'part'; kind: ReadPart['kind']; polarity?: ReadPart['polarity']; gate?: ReadPart['gate'] }
  | { is: 'voltage' }
  | { is: 'current' };

// What a symbol is, from its name and the letter its references start with.
function roleOf(symbol: string, def: SymbolDef): Role | undefined {
  const name = baseName(symbol);
  const prefix = def.prefix || '';
  const names = def.pins.map((p) => p.name.toUpperCase());
  switch (prefix[0]) {
    case 'R':
      return { is: 'part', kind: /pot/.test(name) ? 'potentiometer' : 'resistor' };
    case 'C':
      return { is: 'part', kind: names.includes('+') ? 'capacitor-polarized' : 'capacitor' };
    case 'L':
      return { is: 'part', kind: 'inductor' };
    case 'D':
      return { is: 'part', kind: /led/.test(name) ? 'led' : /zener/.test(name) ? 'zener' : 'diode' };
    case 'Q':
      return { is: 'part', kind: 'transistor', polarity: prefix === 'QP' || /pnp/.test(name) ? 'pnp' : prefix === 'QN' || /npn/.test(name) ? 'npn' : undefined };
    case 'M':
      return { is: 'part', kind: 'mosfet', polarity: prefix === 'MP' || /pmos/.test(name) ? 'p' : prefix === 'MN' || /nmos/.test(name) ? 'n' : undefined };
    case 'J':
      return { is: 'part', kind: 'jfet', polarity: prefix === 'JP' || /pjf/.test(name) ? 'p' : prefix === 'JN' || /njf/.test(name) ? 'n' : undefined };
    case 'V':
      return { is: 'voltage' };
    case 'I':
      return { is: 'current' };
    case 'X':
    case 'U':
      if (OPAMPS.has(name) || opampEnds(def.pins.map((p) => p.name))) return { is: 'part', kind: 'gate', gate: 'opamp' };
      return logicGate(def) ? { is: 'part', kind: 'gate', gate: logicGate(def) } : { is: 'part', kind: 'ic' };
    default:
      return undefined;
  }
}

// One gate of a logic chip drawn as a symbol of one's own, as libraries for LTspice draw a
// CD4093B: inputs A and B, output Y, and its power pins. What gate it is, its maker says in its
// description (2-input NAND SCHMITT trigger, Inverting buffer). A flip-flop or any other box stays
// a box.
function logicGate(def: SymbolDef): ReadPart['gate'] | undefined {
  const names = def.pins.map((p) => p.name.toUpperCase());
  const outs = names.filter((n) => /^(Y|OUT|OUTPUT|O)$/.test(n));
  const power = names.filter((n) => /^(VDD|VCC|VSS|GND|VEE|V[+-])$/.test(n));
  const ins = names.filter((n) => !outs.includes(n) && !power.includes(n));
  if (outs.length !== 1 || ins.length === 0 || !ins.every((n) => /^(IN\d*|I\d|[A-H]\d?|\d[A-H])$/.test(n))) return undefined;
  const said = def.description ?? '';
  const gate = /\binvert(er|ing)\b/i.test(said) ? 'not' : /\bbuffer\b/i.test(said) ? 'buffer' : (/\b(XNOR|XOR|NAND|NOR|AND|OR)\b/.exec(said)?.[1].toLowerCase() as ReadPart['gate']);
  if (!gate) return undefined;
  return (gate === 'not' || gate === 'buffer') === (ins.length === 1) ? gate : undefined;
}

// The end of a pin as the reading names it.
function endLabel(role: Extract<Role, { is: 'part' }>, pinName: string): string | undefined {
  const n = pinName.toUpperCase();
  switch (role.kind) {
    case 'resistor':
    case 'capacitor':
    case 'inductor':
      return undefined;
    case 'capacitor-polarized':
      return n === '+' || n === '-' ? n : undefined;
    case 'led':
    case 'diode':
    case 'zener':
      return n === '+' || n === 'A' || n === 'ANODE' ? 'A' : n === '-' || n === 'K' || n === 'C' || n === 'CATHODE' ? 'K' : undefined;
    case 'gate':
      // A logic gate's pins keep their names: the reading knows Y and OUT for its output.
      return role.gate === 'opamp' ? (opampEnd(pinName) ?? pinName) : pinName || undefined;
    case 'ic':
      // LTspice draws a line over a name that starts with "_": _Q is Q with a line over it.
      return pinName.replace(/^_(?=\w)/, '~') || undefined;
    default:
      return pinName || undefined;
  }
}

// A value as it is in the file: the first word. A parameter ({R}) is no value, unless a .param
// directive on the sheet gives it one. LTspice writes an emptied value as "".
function cleanValue(raw: string | undefined, params: Map<string, string>): { value?: string; param?: string } {
  let v = (raw ?? '').trim();
  if (v === '""') return {};
  const param = /^\{\s*(\w+)\s*\}$/.exec(v);
  if (param && params.has(param[1].toLowerCase())) v = params.get(param[1].toLowerCase())!;
  if (!v) return {};
  if (v.startsWith('{')) return { param: v };
  const first = v.split(/\s+/)[0];
  return DEFAULT_VALUES.has(first.toUpperCase()) ? {} : { value: first };
}

// The .param values the sheet's directives give, by name in lower case: only plain values (10k,
// 3.3V), not formulas, and none that a .step directive sweeps, since then there is no one value.
function paramsOf(lines: string[]): Map<string, string> {
  const directives = lines.flatMap((l) => (/^\s*TEXT\s/.test(l) && rest(l, 5).startsWith('!') ? rest(l, 5).slice(1).split('\\n') : []));
  const params = new Map<string, string>();
  const stepped = new Set<string>();
  for (const d of directives) {
    if (/^\s*\.params?\s/i.test(d)) for (const m of d.matchAll(/([A-Za-z_]\w*)\s*=\s*(\{[^}]*\}|\S+)/g)) params.set(m[1].toLowerCase(), m[2]);
    const step = /^\s*\.step\b.*?\bparam\s+(\w+)/i.exec(d);
    if (step) stepped.add(step[1].toLowerCase());
  }
  for (const [name, value] of params) if (stepped.has(name) || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?[a-zµΩ]*$/i.test(value)) params.delete(name);
  return params;
}

export function readLtspice(text: string, title: string, symbolFiles: Record<string, string> = {}): FileReading {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (!lines.some((l) => /^\s*Version\s+\d/.test(l)) || !lines.some((l) => /^\s*(SYMBOL|WIRE)\s/.test(l))) {
    throw new ImportError("This doesn't look like an LTspice schematic (.asc).");
  }
  const own = new Map<string, SymbolDef>();
  for (const [file, body] of Object.entries(symbolFiles)) {
    const def = parseSymbol(body);
    if (def) own.set(baseName(file), def);
  }

  const wires: Segment[] = [];
  const flags: { at: Point; name: string }[] = [];
  const placed: Placed[] = [];
  const unplaceable: string[] = [];
  for (const line of lines) {
    const words = line.trim().split(/\s+/);
    const nums = (from: number, n: number) => words.slice(from, from + n).map(Number);
    if (words[0] === 'WIRE' && words.length >= 5) {
      const [x1, y1, x2, y2] = nums(1, 4);
      if ([x1, y1, x2, y2].every(Number.isFinite)) wires.push({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
    } else if (words[0] === 'FLAG' && words.length >= 4) {
      const [x, y] = nums(1, 2);
      if (Number.isFinite(x) && Number.isFinite(y)) flags.push({ at: { x, y }, name: rest(line, 3) });
    } else if (words[0] === 'SYMBOL' && words.length >= 5) {
      // The name may hold spaces; position and orientation are the last three words.
      const orient = words.at(-1)!;
      const [x, y] = [Number(words.at(-3)), Number(words.at(-2))];
      // A folder in the name is written with two backslashes (Misc\\NE555), a space in it with one
      // before it (My\ parts\\LM358); shown as they are.
      const symbol = (/^\s*SYMBOL\s+(.*?)\s+\S+\s+\S+\s+\S+\s*$/.exec(line)?.[1] ?? '').replace(/\\(\\| )/g, '$1');
      const at = Number.isFinite(x) && Number.isFinite(y) ? placer(x, y, orient) : undefined;
      if (!at) {
        unplaceable.push(symbol);
        continue;
      }
      const name = baseName(symbol);
      placed.push({ symbol, def: own.get(name) ?? BUILT_IN[name], at, origin: { x, y }, attrs: {} });
    } else if (words[0] === 'SYMATTR' && words.length >= 2 && placed.length) {
      placed.at(-1)!.attrs[words[1]] = rest(line, 2);
    }
  }
  if (placed.length === 0) throw new ImportError('There are no parts in this schematic.');
  const params = paramsOf(lines);

  const flagsOut: string[] = [];
  const notes: string[] = [];
  if (unplaceable.length) flagsOut.push(`${unplaceable.length} symbol${unplaceable.length === 1 ? ' has' : 's have'} a position that couldn't be read, and ${unplaceable.length === 1 ? 'was' : 'were'} left out.`);

  // Every pin end, labelled with its symbol, before the wires are joined.
  type End = { place: Placed; pin: SymbolPin; at: Point };
  const ends: End[] = placed.flatMap((p) => (p.def ? p.def.pins.map((pin) => ({ place: p, pin, at: p.at(pin) })) : []));
  const joins = joinWires(wires, [...ends.map((e) => e.at), ...flags.map((f) => f.at)]);
  const netOf = (p: Point) => joins.find(keyOf(p));

  // Flags with the same name are one net, wherever they are; "0" is ground.
  const named = new Map<string, string>();
  for (const f of flags) {
    const name = f.name === '0' ? 'GND' : f.name;
    if (!name) continue;
    const key = netOf(f.at);
    if (named.has(name)) joins.join(named.get(name)!, key);
    else named.set(name, key);
  }

  // References, made up in LTspice's own style where the file has none, or one that can't name a
  // pin (R1.1): "/" or ".".
  const refs = new Map<Placed, string>();
  const usable = (ref: string | undefined) => !!ref && /^[A-Za-z]\w*$/.test(ref);
  const used = new Set(placed.map((p) => p.attrs.InstName?.trim()).filter(usable));
  const odd: string[] = [];
  for (const p of placed) {
    let ref = p.attrs.InstName?.trim();
    if (!usable(ref)) {
      if (ref) odd.push(`"${ref}"`);
      const prefix = (p.def?.prefix || 'X').slice(0, 1);
      let n = 1;
      while (used.has(`${prefix}${n}`)) n++;
      ref = `${prefix}${n}`;
      used.add(ref);
    }
    refs.set(p, ref!);
  }
  if (odd.length) notes.push(`The part name${odd.length === 1 ? '' : 's'} ${odd.join(', ')} in the file can't name a pin, so ${odd.length === 1 ? 'that part was' : 'those parts were'} numbered here.`);

  // Sources. A 0 V source is how LTspice measures a current: on the board it is a wire. The
  // amplitude for an AC sweep is in a second value (Value2: "AC 1"), and makes the source a signal
  // whatever its steady voltage, as in a netlist.
  const dc: (DcSource & { place: Placed })[] = [];
  const signals: { ref: string; plus: Point; minus: Point; what: string }[] = [];
  let mains: string | undefined;
  for (const p of placed) {
    if (!p.def) continue;
    const role = roleOf(p.symbol, p.def);
    if (role?.is !== 'voltage' && role?.is !== 'current') continue;
    const ref = refs.get(p)!;
    const plus = p.def.pins.find((x) => x.name === '+') ?? p.def.pins[0];
    const minus = p.def.pins.find((x) => x.name === '-') ?? p.def.pins[1];
    if (!plus || !minus) continue;
    let value = (p.attrs.Value ?? p.def.value ?? '').trim().replace(/^""$/, '');
    const param = /^\{\s*(\w+)\s*\}$/.exec(value);
    if (param && params.has(param[1].toLowerCase())) value = params.get(param[1].toLowerCase())!;
    const ac = acAmplitude(`${value} ${p.attrs.Value2 ?? ''}`, params);
    const sweep = ac !== undefined && ac !== 0;
    const volts = role.is === 'voltage' && !sweep ? dcVolts(value) : undefined;
    if (role.is === 'voltage') mains ??= mainsSource(value, params);
    if (volts === 0) {
      joins.join(netOf(p.at(plus)), netOf(p.at(minus)));
      notes.push(`The 0 V source ${ref} is how LTspice measures a current. On the board it is a plain wire.`);
    } else if (volts !== undefined) {
      dc.push({ ref, plus: keyOf(p.at(plus)), minus: keyOf(p.at(minus)), volts, place: p });
    } else {
      const kind = role.is === 'current' ? 'current source' : /^(\w+)\s*\(/.exec(value)?.[1].toLowerCase() ?? '';
      const what = role.is === 'current' ? 'current source' : kind ? `${kind} source` : sweep || (value && !value.startsWith('{') && !DEFAULT_VALUES.has(value.toUpperCase())) ? 'signal source' : 'source';
      signals.push({ ref, plus: p.at(plus), minus: p.at(minus), what });
      if (role.is === 'current') flagsOut.push(`The current source ${ref} is shown as an open end: breadboards are powered by voltage.`);
      else if (what === 'source' && value.startsWith('{')) flagsOut.push(`The voltage of ${ref} is a parameter in the file, so it is shown as an open end. If it is a supply, set its voltage.`);
      else if (what === 'source') flagsOut.push(`The source ${ref} has no voltage in the file, so it is shown as an open end. If it is a supply, set its voltage.`);
    }
  }
  if (mains && !saysMains(text)) flagsOut.unshift(mainsNote(mains));

  // Nets, now that every join is known: their names, and the voltage of each supply.
  const root = (key: string) => joins.find(key);
  const ground = named.has('GND') ? [root(named.get('GND')!)] : [];
  const { volts, loose, clash } = voltagesFrom(ground, dc.map((s) => ({ ...s, plus: root(s.plus), minus: root(s.minus) })));
  if (dc.length && ground.length === 0) flagsOut.push('The schematic has no ground (a 0 flag), so the supply voltages are not known. Set them on the next screen.');
  else if (loose.length) flagsOut.push(`The source${loose.length === 1 ? '' : 's'} ${loose.join(', ')} ${loose.length === 1 ? "isn't" : "aren't"} tied to ground, so ${loose.length === 1 ? 'its' : 'their'} voltage is not known.`);
  if (clash.length) flagsOut.push(`The source${clash.length === 1 ? '' : 's'} ${clash.join(', ')} ${clash.length === 1 ? 'disagrees' : 'disagree'} with another source on the same wires. Check the supplies.`);

  const labelOf = new Map<string, string>();
  for (const [name, key] of named) {
    const r = root(key);
    const had = labelOf.get(r);
    if (!had) labelOf.set(r, name);
    else if (name === 'GND') {
      notes.push(`The wire named ${had} is also ground, so it is read as GND.`);
      labelOf.set(r, name);
    } else notes.push(`The wire named ${had} is also named ${name}; it is read as ${had}.`);
  }
  const supplies: ReadSupply[] = [];
  const supplyNets = new Set(dc.flatMap((s) => [root(s.plus), root(s.minus)]));
  for (const r of supplyNets) {
    const v = volts.get(r);
    if (v === undefined || v === 0) continue;
    let label = labelOf.get(r);
    if (!label) {
      label = supplyName(v);
      let n = 2;
      while ([...labelOf.values()].includes(label)) label = `${supplyName(v)}_${n++}`;
      labelOf.set(r, label);
    }
    supplies.push({ label, volts: v });
  }
  // VSS with no source is an open end under its name: as a name, it would be taken for ground,
  // as a photo's VSS is, while next to an op-amp it is the negative supply.
  const open = new Map<string, string>();
  for (const [r, name] of labelOf) {
    if (!/^VSS$/i.test(name) || ground.includes(r) || volts.get(r) !== undefined) continue;
    open.set(r, name);
    labelOf.delete(r);
    flagsOut.push(`The file doesn't say what voltage ${name} is, so it is shown as an open end. Connect it to a supply on the next screen.`);
  }

  // Parts.
  const parts: ReadPart[] = [];
  const pinsOf = new Map<string, ReadPin[]>();
  const addPin = (net: string, pin: ReadPin) => pinsOf.set(net, [...(pinsOf.get(net) ?? []), pin]);
  const unknown = new Map<string, string[]>();
  const strange = new Map<string, string[]>();
  const simulated = new Map<string, string[]>();
  const blocks = new Map<string, string[]>();
  const unvalued: string[] = [];
  const big: string[] = [];
  const centres = placed.map((p) => {
    const at = p.def?.pins.map((pin) => p.at(pin)) ?? [];
    return at.length ? { x: at.reduce((s, q) => s + q.x, 0) / at.length, y: at.reduce((s, q) => s + q.y, 0) / at.length } : p.origin;
  });
  const spread = spreadOver([...centres, ...wires.flatMap((w) => [w.a, w.b])]);
  placed.forEach((p, i) => {
    const ref = refs.get(p)!;
    if (p.def?.block) {
      blocks.set(p.symbol, [...(blocks.get(p.symbol) ?? []), ref]);
      return;
    }
    const role = p.def && roleOf(p.symbol, p.def);
    if (!role || !p.def) {
      const into = simulationOnly(p.symbol) ? simulated : p.def ? strange : unknown;
      into.set(p.symbol, [...(into.get(p.symbol) ?? []), ref]);
      return;
    }
    if (role.is !== 'part') return;
    const { value, param } = cleanValue(p.attrs.Value ?? p.def.value, params);
    if (param) unvalued.push(`${ref} (${param})`);
    const part: ReadPart = { ref, kind: role.kind, ...spread.at(centres[i]) };
    if (role.polarity) part.polarity = role.polarity;
    if (role.gate) part.gate = role.gate;
    if (role.kind === 'led') {
      if (value && COLOURS.has(value.toLowerCase())) part.value = value;
    } else if (role.kind === 'ic' || role.kind === 'gate' || role.kind === 'transistor' || role.kind === 'mosfet' || role.kind === 'jfet') {
      // A chip, or an op-amp drawn with a symbol of one's own, is the part it is named after or
      // whose model the symbol names.
      const own = p.def !== BUILT_IN[baseName(p.symbol)];
      const number = value ?? (role.kind === 'ic' ? (p.def.model ?? baseName(p.symbol).toUpperCase()) : role.kind === 'gate' && own ? (p.def.model ?? shortName(p.symbol)) : undefined);
      if (number) part.partNumber = number;
    } else if (value) part.value = PASSIVE.has(role.kind) ? (spiceValue(value) ?? value.replace(/meg/i, 'M')) : value;
    if (role.kind === 'capacitor' && (capacitance(part.value) ?? 0) >= 1e-6) big.push(ref);

    const at = p.def.pins.map((pin) => ({ pin, at: p.at(pin) }));
    if (at.length === 2 && role.kind !== 'gate' && role.kind !== 'ic') {
      const polarized = role.kind !== 'resistor' && role.kind !== 'capacitor' && role.kind !== 'inductor';
      part.rotation = rotationOf(at[0].at, at[1].at, polarized);
    }
    if (role.kind === 'gate') {
      const out = at.find((e) => endLabel(role, e.pin.name) === 'out');
      const ins = at.filter((e) => ['+', '-'].includes(endLabel(role, e.pin.name) ?? ''));
      if (out && ins.length) {
        const mid = { x: ins.reduce((s, e) => s + e.at.x, 0) / ins.length, y: ins.reduce((s, e) => s + e.at.y, 0) / ins.length };
        // The side the inputs are on, as rotationOf() gives for a polarized part's first leg.
        part.rotation = rotationOf(mid, out.at, true);
      }
    }
    if (role.kind === 'ic') {
      const sides = sidesOf(at.map((e) => ({ name: e.pin.name, at: e.at })));
      if (sides) part.sides = sides;
    }
    parts.push(part);
    for (const e of at) {
      const label = endLabel(role, e.pin.name);
      const number = role.kind === 'ic' ? e.pin.number : undefined;
      addPin(root(keyOf(e.at)), { ref, ...(number ? { number } : {}), ...(label ? { label } : {}) });
    }
  });

  const left: string[] = [];
  for (const [symbol, list] of unknown) {
    // LTspice's own symbols are in its lib\sym folder, in a subfolder named as in the file.
    const folder = symbol.includes('\\') ? `\\${symbol.slice(0, symbol.lastIndexOf('\\'))}` : '';
    left.push(
      `The LTspice symbol ${symbol} (${list.join(', ')}) has pins CircuitPlan doesn't know, so ${list.length === 1 ? 'that part was' : 'those parts were'} left out. ` +
        `To read ${list.length === 1 ? 'it' : 'them'}, open the .asc again together with ${shortName(symbol)}.asy: LTspice keeps its symbols in lib\\sym${folder} ` +
        `(on Windows usually in AppData\\Local\\LTspice); a symbol you were given comes with the schematic.`,
    );
  }
  for (const [symbol, list] of strange) flagsOut.push(`The symbol ${symbol} (${list.join(', ')}) is not a kind of part CircuitPlan can build, so ${list.length === 1 ? 'that part was' : 'those parts were'} left out.`);
  for (const [symbol, list] of blocks) {
    const one = list.length === 1;
    flagsOut.push(`The block ${symbol} (${list.join(', ')}) is a schematic of its own, so ${one ? 'it was' : 'they were'} left out here. Open ${shortName(symbol)}.asc on its own to see what is inside.`);
  }
  if (simulated.size) {
    const all = [...simulated.values()].flat();
    const named = [...simulated].map(([symbol, list]) => `${symbol} (${list.join(', ')})`).join(', ');
    // A switch a source opens and closes is how LTspice draws a button or a switch someone presses.
    const switches = [...simulated].filter(([symbol]) => /^c?sw$/.test(baseName(symbol))).flatMap(([, list]) => list);
    const pressed = switches.length ? ` If ${switches.length === 1 ? `${switches[0]} stands` : `${switches.join(' and ')} stand`} for a button or a switch, add one on the next screen.` : '';
    flagsOut.push(`The simulation element${all.length === 1 ? '' : 's'} ${named} ${all.length === 1 ? 'has' : 'have'} no part to put on a breadboard, so ${all.length === 1 ? 'it was' : 'they were'} left out.${pressed}`);
  }
  if (unvalued.length) flagsOut.push(`The value of ${unvalued.join(', ')} is a parameter in the file. Type the value on the next screen.`);
  // Many draw an electrolytic capacitor with the plain symbol, which has no + leg.
  if (big.length) {
    const one = big.length === 1;
    const names = one ? big[0] : `${big.slice(0, -1).join(', ')} and ${big.at(-1)}`;
    notes.push(`${names} ${one ? 'is' : 'are'} drawn as ${one ? 'a plain capacitor' : 'plain capacitors'}. Capacitors this big are usually electrolytic: if ${one ? 'it is' : 'they are'}, make ${one ? 'it' : 'them'} one on the next screen and check which leg is +.`);
  }

  // Signals, generators and current sources: open ends for the student's own instruments.
  const marks = new Map<string, string[]>();
  const addMark = (net: string, mark: string) => marks.set(net, [...(marks.get(net) ?? []), mark]);
  for (const [r, name] of open) addMark(r, name);
  for (const s of signals) {
    const plus = root(keyOf(s.plus));
    const minus = root(keyOf(s.minus));
    if (plus === minus) continue;
    if (!ground.includes(plus)) addMark(plus, `${s.ref} ${s.what}`);
    if (!ground.includes(minus)) addMark(minus, `${s.ref} ${s.what} (-)`);
  }

  const nets: ReadNet[] = [];
  for (const [key, list] of pinsOf) {
    const net: ReadNet = { pins: list };
    const label = labelOf.get(key);
    if (label) net.label = label;
    if (marks.has(key)) net.marks = marks.get(key);
    nets.push(net);
  }
  if (parts.length === 0) throw new ImportError(flagsOut.length + left.length ? [...flagsOut, ...left].join(' ') : 'None of the parts in this schematic can be built.');

  return { reading: { title, parts, nets, supplies }, flags: flagsOut, notes, left, size: spread.size, grounded: ground.length > 0 };
}

// Which side of a box each pin is drawn on, top to bottom and left to right.
export function sidesOf(list: { name: string; at: Point }[]): ReadPart['sides'] | undefined {
  const named = list.filter((e) => e.name);
  if (named.length < 2) return undefined;
  const xs = named.map((e) => e.at.x);
  const ys = named.map((e) => e.at.y);
  const box = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  const sides: Required<NonNullable<ReadPart['sides']>> = { left: [], right: [], top: [], bottom: [] };
  const placedOn = named.map((e) => {
    const gaps = { left: e.at.x - box.left, right: box.right - e.at.x, top: e.at.y - box.top, bottom: box.bottom - e.at.y };
    const side = (Object.keys(gaps) as (keyof typeof gaps)[]).reduce((a, b) => (gaps[b] < gaps[a] ? b : a));
    return { ...e, side };
  });
  for (const side of ['left', 'right'] as const) sides[side] = placedOn.filter((e) => e.side === side).sort((a, b) => a.at.y - b.at.y).map((e) => e.name);
  for (const side of ['top', 'bottom'] as const) sides[side] = placedOn.filter((e) => e.side === side).sort((a, b) => a.at.x - b.at.x).map((e) => e.name);
  const out: NonNullable<ReadPart['sides']> = {};
  for (const side of ['left', 'right', 'top', 'bottom'] as const) if (sides[side].length) out[side] = sides[side];
  return out;
}
