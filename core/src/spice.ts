// SPICE netlists (.cir, .net, .sp, ...) to a reading. Most circuit programs write one: Multisim,
// PSpice, ngspice, KiCad and LTspice among them, and lab sheets often give one typed out. A
// netlist says which node every leg of every part is on, but not where anything is drawn, so
// the schematic is drawn afresh.
//
// Nothing is guessed. The order of a chip's legs on its line is set by its model (.subckt), and
// models usually live in a library outside the netlist. A chip whose model isn't in the file, or
// in a model file opened with it, or whose model numbers its legs without naming them, is left
// out and named in a note, with the nodes its legs are on. What a part is, and which catalog part
// it becomes, is decided by checkReading() as for a photo.

import type { ReadNet, ReadPart, ReadPin, ReadSupply } from './reading.ts';
import { mainsNote, MODEL_FILES, NETLIST_FILES } from './files.ts';
import { capacitance, spiceValue } from './values.ts';
import { acAmplitude, dcVolts, ImportError, mainsSource, opampEnds, saysMains, supplyName, voltagesFrom } from './wires.ts';
import type { DcSource, FileReading } from './wires.ts';

export interface SpiceFile {
  name: string;
  text: string;
}

export { MODEL_FILES, NETLIST_FILES };
const endsWith = (name: string, list: string[]) => list.some((ext) => name.toLowerCase().endsWith(ext));
export const isNetlistFile = (name: string): boolean => endsWith(name, NETLIST_FILES);
export const isModelFile = (name: string): boolean => endsWith(name, MODEL_FILES);

// A model of a chip: its name and the names of its legs in the order a line that uses it gives
// its nodes.
interface Subckt {
  name: string;
  pins: string[];
}

// A line of a netlist, with comments taken out and continued lines joined. LTspice 24 and newer
// write the names of a chip's legs after it (;§pnba In+)In-)V+)V-)OUT), so that it can be read
// without its model.
interface Card {
  words: string[];
  legs?: string[];
}

interface Parsed {
  title?: string;
  // The lines outside any model.
  cards: Card[];
  subckts: Subckt[];
  // Each .model by name, lower case: its type and settings ("NPN(IS=1e-14 ...)").
  models: Map<string, string>;
  // .param values by name, lower case.
  params: Map<string, string>;
  // The files it takes models from (.include, .lib).
  includes: string[];
}

// A first line that is a part (R1 1 2 1k) rather than a title: SPICE takes the first line as the
// title whatever it says, but a netlist typed by hand often has none.
const looksLikePart = (line: string) => /^[RCLDQMJVIX][A-Za-z_]*\d\w*\s+\S+\s+\S+/i.test(line);

function parse(text: string, titled: boolean): Parsed {
  const out: Parsed = { cards: [], subckts: [], models: new Map(), params: new Map(), includes: [] };
  const lines: { words: string[]; above: string[]; legs?: string[] }[] = [];
  let first = titled;
  let comments: string[] = [];
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (/^\s*\*/.test(line)) {
      // A comment as the first line is the title. (LTspice writes its schematic's path there.)
      const text = line.replace(/^\s*\*+/, '');
      if (first) {
        first = false;
        if (text.trim()) out.title = text.trim();
      } else comments.push(text);
      continue;
    }
    // Comments after a line: ";" in LTspice and PSpice, "$ " in ngspice and HSPICE (a node may
    // start with $).
    const clean = line.replace(/\t/g, ' ').replace(/;.*$/, '').replace(/(^|\s)\$(\s.*)?$/, '').trim();
    if (!clean) continue;
    const legs = /;\s*§pnba\s+(.*)$/.exec(line)?.[1].split(')').map((n) => n.trim()).filter(Boolean);
    if (clean.startsWith('+')) {
      lines.at(-1)?.words.push(...clean.slice(1).trim().split(/\s+/).filter(Boolean));
      continue;
    }
    if (first) {
      first = false;
      if (!clean.startsWith('.') && !looksLikePart(clean)) {
        out.title = clean;
        continue;
      }
    }
    lines.push({ words: clean.split(/\s+/), above: comments, ...(legs?.length ? { legs } : {}) });
    comments = [];
  }

  let depth = 0;
  let ended = false;
  const stepped = new Set<string>();
  // ngspice's commands for running the simulation (run, plot, let, alter) are not parts.
  let control = false;
  lines.forEach(({ words, above, legs }, i) => {
    const head = words[0].toLowerCase();
    if (ended) return;
    if (head === '.control') control = true;
    if (control) {
      if (head === '.endc') control = false;
      return;
    }
    if (head === '.subckt') {
      if (depth++ === 0 && words[1]) out.subckts.push({ name: words[1], pins: namesOf(nodesOf(words.slice(2)), above, lines[i + 1]?.above[0]) });
      return;
    }
    if (head === '.ends') {
      depth = Math.max(0, depth - 1);
      return;
    }
    if (depth > 0) return;
    if (head === '.end') {
      ended = true;
      return;
    }
    if (head === '.model' && words[1]) out.models.set(words[1].toLowerCase(), words.slice(2).join(' '));
    else if (head === '.param' || head === '.params') {
      for (const m of words.slice(1).join(' ').matchAll(/([A-Za-z_]\w*)\s*=\s*(\S+)/g)) out.params.set(m[1].toLowerCase(), m[2]);
    } else if (head === '.step') {
      // A swept parameter has no one value.
      const swept = /\bparam\s+(\w+)/i.exec(words.join(' '))?.[1];
      if (swept) stepped.add(swept.toLowerCase());
    } else if ((head === '.include' || head === '.inc' || head === '.lib') && words[1]) {
      out.includes.push(words[1].replace(/^["']|["']$/g, '').replace(/^.*[\\/]/, ''));
    } else if (head === '.title') out.title = words.slice(1).join(' ');
    else if (!head.startsWith('.')) out.cards.push({ words, ...(legs ? { legs } : {}) });
  });
  for (const name of stepped) out.params.delete(name);
  return out;
}

// The nodes (and a model) on a line, without the settings after them: "params:" and on, and
// anything with "=" in it.
function nodesOf(words: string[]): string[] {
  const cut = words.findIndex((w) => /^params:/i.test(w));
  return (cut < 0 ? words : words.slice(0, cut)).filter((w) => !w.includes('='));
}

// A model's leg names: its own, unless they are only numbers; then those in a CONNECTIONS comment
// above it, one leg a line, as makers write them for their op-amps:
//   * CONNECTIONS:   NON-INVERTING INPUT
//   *                | INVERTING INPUT
//   *                | | POSITIVE POWER SUPPLY
//   *                | | | NEGATIVE POWER SUPPLY
//   *                | | | | OUTPUT
//   .SUBCKT uA741 1 2 3 4 5
// or those on a line of their own labelled PINOUT ORDER, or, for an op-amp, the line right above
// or below it, as course notes write them:
//   *                IN+ IN- OUT  VCC  VEE
//   .SUBCKT OPAMP2   1   2   81   101   102
function namesOf(pins: string[], above: string[], below = ''): string[] {
  if (!pins.every((p) => /^\d+$/.test(p))) return pins;
  const at = above.findIndex((l) => /\bconnections?\s*:/i.test(l));
  if (at >= 0) {
    const names: string[] = [];
    above.slice(at).forEach((l, i) => {
      const text = (i === 0 ? l.replace(/^.*?connections?\s*:/i, '') : l.slice(l.lastIndexOf('|') + 1)).trim();
      if (text) names.push(text);
    });
    return names.length === pins.length ? names : pins;
  }
  const words = (l: string) => l.trim().split(/\s+/).filter(Boolean);
  const labelled = above.map((l) => /^\s*pin(?:out)?\s*order\s*:?\s*(.*)$/i.exec(l)?.[1]).find((l) => l && words(l).length === pins.length && !words(l).every((w) => /^\d+$/.test(w)));
  if (labelled) return words(labelled);
  const next = [above.at(-1) ?? '', below].map(words).find((w) => w.length === pins.length && opampEnds(w));
  return next ?? pins;
}

// A value as the reading writes it: in the letters CircuitPlan reads (10Meg as 10M, 10M as 10m),
// without Ω. A parameter ({R}) is no value, unless a .param line gives it one.
function valueOf(word: string | undefined, params: Map<string, string>): { value?: string; param?: string } {
  if (!word) return {};
  let v = /^(?:r|c|l|value)=(.+)$/i.exec(word)?.[1] ?? word;
  if (v.includes('=')) return {};
  const param = /^[{'](\w+)[}']$/.exec(v);
  if (param && params.has(param[1].toLowerCase())) v = params.get(param[1].toLowerCase())!;
  if (/^[{']/.test(v)) return { param: word };
  v = v.replace(/(Ω|ohms?)$/i, '');
  v = spiceValue(v) ?? v.replace(/meg/i, 'M');
  return v ? { value: v } : {};
}

// What a voltage source gives: a steady voltage, a signal, or nothing the file says.
function sourceOf(spec: string, params: Map<string, string>): { volts?: number; what?: string; param?: boolean } {
  const wave = /\b(sine?|pulse|pwl|exp|sffm|am|trnoise|trrandom)\b/i.exec(spec);
  if (wave) return { what: `${/^sin/i.test(wave[1]) ? 'sine' : wave[1].toLowerCase()} source` };
  // "AC 1" is a signal for a frequency sweep; "ac 0 0", as Multisim writes for every source, isn't.
  const ac = acAmplitude(spec, params);
  if (ac !== undefined && ac !== 0) return { what: 'signal source' };
  let dc = /\bdc\s*=?\s*(\S+)/i.exec(spec)?.[1] ?? spec.split(/\s+/)[0];
  const param = /^[{'](\w+)[}']$/.exec(dc);
  if (param && params.has(param[1].toLowerCase())) dc = params.get(param[1].toLowerCase())!;
  if (/^[{']/.test(dc)) return { param: true };
  // PSpice writes 5Vdc.
  const volts = dcVolts(dc.replace(/v?dc$/i, 'V'));
  return volts === undefined ? {} : { volts };
}

// Nodes are one net when a 0 V source joins them, as LTspice and PSpice measure currents.
class Nets {
  private parent = new Map<string, string>();
  find(a: string): string {
    if (!this.parent.has(a)) this.parent.set(a, a);
    let r = a;
    while (this.parent.get(r) !== r) r = this.parent.get(r)!;
    return r;
  }
  join(a: string, b: string): void {
    const [ra, rb] = [this.find(a), this.find(b)];
    // Ground stays the root, so that the joined net is ground.
    if (ra === rb) return;
    if (ra === '0') this.parent.set(rb, ra);
    else this.parent.set(ra, rb);
  }
}

// Nodes a person named (VCC, out), rather than ones a program numbered: 1, N001, $N_0002,
// Net-(R1-Pad2), Net-_R1-Pad2_, unconnected-(U1-Pad5).
const numbered = (n: string) => /^\d+$/.test(n) || /^\$?n_?\d+$/i.test(n) || /^net-?[(_]/i.test(n) || /^_?net\d+$/i.test(n) || /^unconnected/i.test(n);
const labelFrom = (node: string): string | undefined => {
  const name = node.replace(/^\/+/, '');
  return !numbered(name) && /^[A-Za-z_][\w+\-.]*$/.test(name) ? name : undefined;
};

// Node names that say what the node is for: a supply, and where a signal goes in or comes out.
const SUPPLY_NAME = /^(vcc|vdd|vee|vss|v\+|v-|vbat|vs[+-]?)$/i;
const IN_OUT = /^(v_?)?(in|out|input|output|sig|signal|probe|tp)(_?\d+)?[+-]?$/i;

// Generic models: no part number. PSpice's are its Break parts.
const GENERIC = new Set(['D', 'DI', 'DIODE', 'DEFAULT', 'LED', 'NPN', 'PNP', 'NMOS', 'PMOS', 'NJF', 'PJF', 'DMOD', 'QMOD', 'MMOD', 'JMOD', 'DBREAK', 'QBREAKN', 'QBREAKP', 'MBREAKN', 'MBREAKP', 'JBREAKN', 'JBREAKP']);
// PSpice's own library puts a letter before the part number: Q2N3904, D1N4148. A model the file
// gives no settings (.model mod1 D, .model generic NPN) is the simulator's plain device, not a part.
const partNumberOf = (model: string, models: Map<string, string>) =>
  GENERIC.has(model.toUpperCase()) || /^\w+\s*(\(\s*\))?$/.test(models.get(model.toLowerCase())?.trim() ?? '-') ? undefined : model.replace(/^[DQJM](?=[123]N\d)/i, '');
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

// Elements that stand for a behaviour, not a part on a breadboard: controlled and behavioural
// sources, switch models, coupled inductors, transmission lines, digital and XSPICE models.
const SIMULATION: Record<string, string> = {
  B: 'behavioural source',
  E: 'controlled source',
  F: 'controlled source',
  G: 'controlled source',
  H: 'controlled source',
  K: 'inductor coupling',
  S: 'switch model',
  W: 'switch model',
  T: 'transmission line',
  O: 'transmission line',
  U: 'simulation element',
  A: 'simulation element',
  N: 'simulation element',
  P: 'simulation element',
  Y: 'simulation element',
  Z: 'simulation element',
};

// A part's name as a reference. PSpice writes R_R1 and X_U1, most others XU1 for a chip U1, and
// LTspice 24 and newer X§U1, or D§LED1 for a part whose name doesn't start with its letter.
function refOf(name: string, letter: string): string {
  const ltspice = /^[A-Za-z]§(.+)$/.exec(name);
  if (ltspice) return ltspice[1];
  const pspice = /^([A-Za-z])_([A-Za-z]\w*)$/.exec(name);
  if (pspice && (pspice[2][0].toUpperCase() === letter || letter === 'X')) return pspice[2];
  if (letter === 'X' && /^X[A-Za-z]/i.test(name)) return name.slice(1);
  return name;
}

// "R1", "R1 and R2", "R1, R2 and R3"; past eight, "and 12 more".
const list = (names: string[]) => {
  const shown = names.length > 8 ? [...names.slice(0, 7), `${names.length - 7} more`] : names;
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
};
const s = (n: number, one: string, more: string) => (n === 1 ? one : more);

type Leg = { node: string; pin: ReadPin };

export function readSpice(files: SpiceFile[], stem: string): FileReading {
  const kicadPcb = files.find((f) => isNetlistFile(f.name) && /^\s*\(export\b/.test(f.text));
  if (kicadPcb) throw new ImportError('This is a KiCad netlist for a circuit board, not a SPICE netlist. Open the .kicad_sch schematic instead.');
  const parsed = files.map((f) => ({ file: f, parsed: parse(f.text, isNetlistFile(f.name)) }));
  const mains = parsed.filter((p) => isNetlistFile(p.file.name) && p.parsed.cards.length);
  if (mains.length === 0) {
    if (!files.some((f) => isNetlistFile(f.name))) throw new ImportError('A model file (.lib, .sub, .mod) holds only models. Open it together with the netlist (.cir, .net or .sp) that uses it.');
    // A netlist file can hold nothing but models too, as one that an LTspice schematic includes.
    if (parsed.some((p) => p.parsed.subckts.length || p.parsed.models.size)) throw new ImportError('This file holds only models (.subckt or .model), no circuit. Open it together with the netlist that uses it.');
    throw new ImportError("This doesn't look like a SPICE netlist: there are no parts in it.");
  }
  if (mains.length > 1) throw new ImportError('Open one netlist at a time, with any model files it needs.');
  const main = mains[0].parsed;
  // Models in the netlist itself win over those in a library opened with it.
  const subckts = new Map<string, Subckt>();
  const models = new Map<string, string>();
  for (const { parsed: p } of [...parsed.filter((p) => p !== mains[0]), mains[0]]) {
    for (const sub of p.subckts) subckts.set(sub.name.toLowerCase(), sub);
    for (const [name, m] of p.models) models.set(name, m);
  }
  const params = main.params;

  const flags: string[] = [];
  const notes: string[] = [];
  const nets = new Nets();
  const spelled = new Map<string, string>();
  const node = (n: string) => {
    const key = /^(0|gnd!?|ground)$/i.test(n) ? '0' : n.toLowerCase();
    if (!spelled.has(key)) spelled.set(key, n);
    nets.find(key);
    return key;
  };

  // References: unique, and able to name a pin (R1.1).
  const used = new Set<string>();
  const renamed: string[] = [];
  const refFor = (name: string, letter: string, numbered = letter) => {
    let ref = refOf(name, letter);
    if (!/^[A-Za-z]\w*$/.test(ref) || used.has(ref)) {
      renamed.push(`"${name}"`);
      let n = 1;
      while (used.has(`${numbered}${n}`)) n++;
      ref = `${numbered}${n}`;
    }
    used.add(ref);
    return ref;
  };

  const parts: { part: ReadPart; legs: Leg[] }[] = [];
  const add = (part: Omit<ReadPart, 'x' | 'y'>, legs: [string, string | undefined][]) =>
    parts.push({ part: { ...part, x: 500, y: 500 }, legs: legs.map(([n, label]) => ({ node: node(n), pin: { ref: part.ref, ...(label ? { label } : {}) } })) });
  const dc: (DcSource & { at: [string, string] })[] = [];
  const signals: { ref: string; plus: string; minus: string; what: string }[] = [];
  const simulated = new Map<string, string[]>();
  const noModel: string[] = [];
  const unnamed: string[] = [];
  const valueParams: string[] = [];
  const big: string[] = [];
  const bodies: string[] = [];
  const short: string[] = [];
  const unread: string[] = [];
  let mainsAt: string | undefined;

  for (const { words, legs: legNames } of main.cards) {
    const name = words[0];
    const letter = name[0].toUpperCase();
    const args = words.slice(1);
    const plain = args.filter((w) => !w.includes('='));
    const enough = (n: number) => {
      if (plain.length >= n) return true;
      short.push(name);
      return false;
    };
    if (!/^[A-Za-z][\w$#.+§-]*$/.test(name)) {
      unread.push(name);
      continue;
    }
    if (SIMULATION[letter]) {
      const what = SIMULATION[letter];
      simulated.set(what, [...(simulated.get(what) ?? []), name]);
      continue;
    }
    switch (letter) {
      case 'R':
      case 'C':
      case 'L': {
        if (!enough(2)) break;
        const ref = refFor(name, letter);
        const word = args.slice(2).find((w) => !/^(tc|temp|m|ic|rser|rpar|cpar|lser)\w*=/i.test(w)) ?? args[2];
        // R47 is 0.47 Ω, as resistors are marked (ngspice reads it so too).
        const { value, param } = valueOf(letter === 'R' && /^R\d+$/i.test(word ?? '') ? `0.${word.slice(1)}` : word, params);
        if (param) valueParams.push(`${ref} (${param})`);
        const kind: ReadPart['kind'] = letter === 'R' ? 'resistor' : letter === 'C' ? 'capacitor' : 'inductor';
        if (kind === 'capacitor' && (capacitance(value) ?? 0) >= 1e-6) big.push(ref);
        add({ ref, kind, ...(value ? { value } : {}) }, [
          [plain[0], undefined],
          [plain[1], undefined],
        ]);
        break;
      }
      case 'D': {
        if (!enough(3)) break;
        const ref = refFor(name, letter);
        const model = plain[2];
        const spec = `${model} ${models.get(model.toLowerCase()) ?? ''}`;
        const kind: ReadPart['kind'] = /\bled\b|^led|type\s*=\s*led/i.test(spec) ? 'led' : /zener|^(bzx|bzt|1n47\d\d|1n52\d\d)/i.test(spec) ? 'zener' : 'diode';
        // A diode's type is its value (1N4148), as on a photo; an LED's model is no colour.
        const type = kind === 'led' ? undefined : partNumberOf(model, models);
        add({ ref, kind, ...(type ? { value: type } : {}) }, [
          [plain[0], 'A'],
          [plain[1], 'K'],
        ]);
        break;
      }
      case 'Q':
      case 'J':
      case 'M': {
        if (!enough(4)) break;
        const ref = refFor(name, letter);
        const legs = letter === 'Q' ? ['C', 'B', 'E'] : ['D', 'G', 'S'];
        // The model follows the nodes: the first word that names a model in the file, or else the
        // last word that isn't a number (a substrate or body node may come before it, an area
        // after it). LTspice's power MOSFETs (VDMOS) have no body node; with the word thermal,
        // ngspice's have two nodes for the temperature of the chip and its case instead.
        const thermal = plain.slice(3).some((w) => /^thermal$/i.test(w));
        const after = plain.slice(3).filter((w) => !/^(thermal|off)$/i.test(w));
        const model = after.find((w) => models.has(w.toLowerCase())) ?? after.filter((w) => !NUMBER.test(w)).at(-1) ?? after[0];
        const at = after.indexOf(model);
        if (letter === 'M' && !thermal && at > 0 && node(after[0]) !== node(plain[2])) bodies.push(ref);
        const spec = (models.get(model.toLowerCase()) ?? model).toUpperCase();
        const kind: ReadPart['kind'] = letter === 'Q' ? 'transistor' : letter === 'M' ? 'mosfet' : 'jfet';
        let polarity: ReadPart['polarity'];
        if (letter === 'Q') polarity = /^PNP|^QBREAKP$/.test(spec) ? 'pnp' : /^NPN|^QBREAKN$/.test(spec) ? 'npn' : undefined;
        else if (letter === 'M') polarity = /^PMOS|\bPCHAN\b|^MBREAKP$/.test(spec) ? 'p' : /^NMOS|^VDMOS|^MBREAKN$/.test(spec) ? 'n' : undefined;
        else polarity = /^PJF|^JBREAKP$/.test(spec) ? 'p' : /^NJF|^JBREAKN$/.test(spec) ? 'n' : undefined;
        const partNumber = model ? partNumberOf(model, models) : undefined;
        add({ ref, kind, ...(polarity ? { polarity } : {}), ...(partNumber ? { partNumber } : {}) }, legs.map((l, i) => [plain[i], l]));
        break;
      }
      case 'X': {
        const own = nodesOf(args);
        if (own.length < 2) {
          short.push(name);
          break;
        }
        const model = own.at(-1)!;
        const legs = own.slice(0, -1);
        const ref = refFor(name, 'X', 'U');
        const found = subckts.get(model.toLowerCase());
        // The model in the files, else the names LTspice wrote after the line.
        const sub = found && found.pins.length === legs.length ? found : legNames?.length === legs.length ? { name: model, pins: legNames } : found;
        const where = `${ref} (${model}, on ${legs.join(', ')})`;
        if (!sub || sub.pins.length !== legs.length) noModel.push(where);
        else if (sub.pins.every((p) => /^\d+$/.test(p))) unnamed.push(where);
        else {
          const ends = opampEnds(sub.pins);
          if (ends) add({ ref, kind: 'gate', gate: 'opamp', partNumber: model }, legs.map((n, i) => [n, ends[i]]));
          else add({ ref, kind: 'ic', partNumber: model }, legs.map((n, i) => [n, sub.pins[i]]));
        }
        break;
      }
      case 'V':
      case 'I': {
        if (!enough(2)) break;
        const ref = refFor(name, letter);
        const [plus, minus] = [node(plain[0]), node(plain[1])];
        const spec = args.slice(2).join(' ');
        const source = letter === 'V' ? sourceOf(spec, params) : { what: 'current source' };
        if (letter === 'V') mainsAt ??= mainsSource(spec, params);
        if (source.volts === 0) {
          nets.join(plus, minus);
          notes.push(`The 0 V source ${ref} measures a current in the simulation. On the board it is a plain wire.`);
        } else if (source.volts !== undefined) {
          dc.push({ ref, plus, minus, volts: source.volts, at: [plus, minus] });
        } else {
          signals.push({ ref, plus, minus, what: source.what ?? 'source' });
          if (letter === 'I') flags.push(`The current source ${ref} is shown as an open end: breadboards are powered by voltage.`);
          else if (source.param) flags.push(`The voltage of ${ref} is a parameter in the file, so it is shown as an open end. If it is a supply, set its voltage.`);
          else if (!source.what) flags.push(`The source ${ref} has no voltage in the file, so it is shown as an open end. If it is a supply, set its voltage.`);
        }
        break;
      }
    }
  }

  if (mainsAt && !saysMains(mains[0].file.text)) flags.unshift(mainsNote(mainsAt));
  if (unread.length && parts.length === 0) throw new ImportError("This doesn't look like a SPICE netlist: its lines aren't parts.");
  if (unread.length) flags.push(`${unread.length} ${s(unread.length, "line isn't a part", "lines aren't parts")} CircuitPlan can read, and ${s(unread.length, 'was', 'were')} left out.`);
  if (renamed.length) notes.push(`The part ${s(renamed.length, 'name', 'names')} ${list(renamed)} in the file can't name a pin, so ${s(renamed.length, 'that part was', 'those parts were')} numbered here.`);
  if (short.length) flags.push(`The ${s(short.length, 'line', 'lines')} for ${list(short)} ${s(short.length, 'has', 'have')} too few nodes, so ${s(short.length, 'that part was', 'those parts were')} left out.`);
  for (const [what, names] of simulated) {
    // A switch model is how a simulation draws a button or a switch someone presses.
    const pressed = what === 'switch model' ? ` If ${list(names)} ${s(names.length, 'stands', 'stand')} for a button or a switch, add one on the next screen.` : '';
    flags.push(`The ${what}${s(names.length, '', 's')} ${list(names)} ${s(names.length, 'has', 'have')} no part to put on a breadboard, so ${s(names.length, 'it was', 'they were')} left out.${pressed}`);
  }
  const left: string[] = [];
  if (noModel.length) {
    const from = main.includes.length ? ` The netlist takes its models from ${list(main.includes)}.` : '';
    left.push(
      `The model of ${list(noModel)} isn't in the file, so the order of ${s(noModel.length, 'its', 'their')} legs isn't known and ${s(noModel.length, 'that part was', 'those parts were')} left out.${from} ` +
        `Open the netlist again together with the model file (.lib, .sub or .mod), or add ${s(noModel.length, 'the part', 'them')} on the next screen. An LTspice or KiCad schematic opens best as its own file (.asc or .kicad_sch).`,
    );
  }
  if (unnamed.length) left.push(`The model of ${list(unnamed)} numbers ${s(unnamed.length, 'its', 'their')} legs without saying what they are, so ${s(unnamed.length, 'that part was', 'those parts were')} left out. Add ${s(unnamed.length, 'it', 'them')} on the next screen.`);
  if (valueParams.length) flags.push(`The value of ${list(valueParams)} is a parameter in the file. Type the value on the next screen.`);
  if (bodies.length) notes.push(`The body of ${list(bodies)} is on another node than ${s(bodies.length, 'its', 'their')} source in the file. On a MOSFET for a breadboard it is tied to the source inside.`);
  if (big.length) notes.push(`A netlist doesn't say which capacitors are electrolytic. If ${list(big)} ${s(big.length, 'is', 'are')}, make ${s(big.length, 'it', 'them')} one on the next screen and check which leg is +.`);
  if (parts.length === 0) throw new ImportError(flags.length + left.length ? [...flags, ...left].join(' ') : 'None of the parts in this netlist can be built.');

  // Supplies: the voltage of every net a DC source ties to ground.
  const root = (key: string) => nets.find(key);
  const hasGround = spelled.has('0');
  const ground = hasGround ? [root('0')] : [];
  const { volts, loose, clash } = voltagesFrom(ground, dc.map((d) => ({ ...d, plus: root(d.at[0]), minus: root(d.at[1]) })));
  if (dc.length && !hasGround) flags.push('The netlist has no ground (node 0), so the supply voltages are not known. Set them on the next screen.');
  else if (loose.length) flags.push(`The ${s(loose.length, 'source', 'sources')} ${list(loose)} ${s(loose.length, "isn't", "aren't")} tied to ground, so ${s(loose.length, 'its', 'their')} voltage is not known.`);
  if (clash.length) flags.push(`The ${s(clash.length, 'source', 'sources')} ${list(clash)} ${s(clash.length, 'disagrees', 'disagree')} with another source on the same nodes. Check the supplies.`);

  // Names: ground is GND; a supply with no name of its own is named for its voltage.
  const labelOf = new Map<string, string>();
  if (hasGround) labelOf.set(root('0'), 'GND');
  for (const [key, spelling] of spelled) {
    const r = root(key);
    const label = labelFrom(spelling);
    if (!labelOf.has(r) && label) labelOf.set(r, label);
  }
  const supplies: ReadSupply[] = [];
  const supplyNets: string[] = [];
  for (const r of new Set(dc.flatMap((d) => [root(d.at[0]), root(d.at[1])]))) {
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
    supplyNets.push(r);
  }

  // Signals and current sources: open ends for the student's own instruments.
  const marks = new Map<string, string[]>();
  const addMark = (r: string, mark: string) => marks.set(r, [...(marks.get(r) ?? []), mark]);
  for (const sig of signals) {
    const [plus, minus] = [root(sig.plus), root(sig.minus)];
    if (plus === minus) continue;
    if (!ground.includes(plus)) addMark(plus, `${sig.ref} ${sig.what}`);
    if (!ground.includes(minus)) addMark(minus, `${sig.ref} ${sig.what} (-)`);
  }

  const pinsOf = new Map<string, ReadPin[]>();
  for (const { legs } of parts) for (const leg of legs) pinsOf.set(root(leg.node), [...(pinsOf.get(root(leg.node)) ?? []), leg.pin]);
  const readNets: ReadNet[] = [];
  const powered = new Set([...ground, ...supplyNets]);
  for (const [r, pins] of pinsOf) {
    const net: ReadNet = { pins };
    const label = labelOf.get(r);
    // A name on a wire is where a switch, a signal or a meter goes (checkReading's terminals). A
    // netlist names nodes only to tell them apart, often every one, so the name is kept for the
    // supplies, an end left open, a supply's name (VCC with no source) and an input or output.
    const kept = label && (powered.has(r) || (!marks.has(r) && (pins.length === 1 || SUPPLY_NAME.test(label) || IN_OUT.test(label))));
    if (kept) net.label = label;
    if (marks.has(r)) net.marks = marks.get(r);
    readNets.push(net);
  }

  arrange(
    parts.map((p) => p.part),
    parts.map((p) => p.legs.map((l) => root(l.node))),
    new Set([...ground, ...supplyNets]),
  );
  // A program's own title says nothing a student wrote.
  const title = main.title && !/[\\/]|^kicad schematic$|netlist/i.test(main.title) ? main.title : stem;
  return { reading: { title, parts: parts.map((p) => p.part), nets: readNets, supplies }, flags, notes, left, size: { width: 1000, height: 1000 }, grounded: hasGround };
}

// Where each part is drawn. A netlist has no drawing, so parts that share a wire go next to each
// other, row by row and back, starting from the chip with the most connections. Ground and the
// supplies reach nearly every part, so they don't count.
function arrange(parts: ReadPart[], netsOf: string[][], busy: Set<string>): void {
  const on = new Map<string, number[]>();
  netsOf.forEach((list, i) => {
    for (const r of new Set(list)) if (!busy.has(r)) on.set(r, [...(on.get(r) ?? []), i]);
  });
  const near = netsOf.map((list, i) => new Set(list.flatMap((r) => (busy.has(r) ? [] : (on.get(r) ?? []))).filter((j) => j !== i)));
  const chip = (i: number) => (parts[i].kind === 'ic' || parts[i].kind === 'gate' ? 1 : 0);
  const starts = parts.map((_, i) => i).sort((a, b) => chip(b) - chip(a) || near[b].size - near[a].size || a - b);
  const order: number[] = [];
  const done = new Set<number>();
  for (const start of starts) {
    if (done.has(start)) continue;
    done.add(start);
    const queue = [start];
    while (queue.length) {
      const i = queue.shift()!;
      order.push(i);
      for (const j of [...near[i]].sort((a, b) => a - b)) {
        if (done.has(j)) continue;
        done.add(j);
        queue.push(j);
      }
    }
  }
  const cols = Math.max(1, Math.ceil(Math.sqrt(parts.length * 1.6)));
  const step = 1000 / (cols + 1);
  order.forEach((i, k) => {
    const row = Math.floor(k / cols);
    const col = row % 2 ? cols - 1 - (k % cols) : k % cols;
    parts[i].x = Math.round(step * (col + 1));
    parts[i].y = Math.round(step * (row + 1));
  });
}
