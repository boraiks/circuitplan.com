// KiCad schematics (.kicad_sch, KiCad 6 and newer) to a reading. Unlike LTspice, a KiCad file
// carries a copy of every symbol it uses, pins included, so where each pin lands is worked out
// from the file alone. Chip pins come with their numbers, which checkReading() checks against the
// verified catalog, as it does for a photo.
//
// How a placed symbol's pins are found, from KiCad's source and checked against its demo
// schematics: a library pin at (x, y) is at (x, -y) on the sheet (libraries count y upwards),
// then turned by the symbol's angle, then mirrored, then moved to the symbol's position.

import { batteryVolts } from './battery.ts';
import type { Catalog } from './catalog.ts';
import { labelAgrees, matchPart } from './naming.ts';
import type { ReadNet, ReadPart, ReadPin, ReadSupply } from './reading.ts';
import { sidesOf } from './ltspice.ts';
import { ImportError } from './files.ts';
import { dcVolts, joinWires, keyOf, rotationOf, spreadOver, supplyName, voltagesFrom } from './wires.ts';
import type { DcSource, FileReading, Point, Segment } from './wires.ts';

// --- S-expressions ---

type Sx = string | Sx[];

const UNREADABLE = "This .kicad_sch file couldn't be read.";
export const KICAD5 = 'This is from KiCad 5 or older. Save it in a newer KiCad and open that.';

export function parseSexpr(text: string): Sx {
  const stack: Sx[][] = [[]];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '(') {
      const list: Sx[] = [];
      stack.at(-1)!.push(list);
      stack.push(list);
      i++;
    } else if (c === ')') {
      if (stack.length < 2) throw new ImportError(UNREADABLE);
      stack.pop();
      i++;
    } else if (c === '"') {
      let s = '';
      i++;
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n) {
          const e = text[i + 1];
          s += e === 'n' ? '\n' : e === 't' ? '\t' : e;
          i += 2;
        } else s += text[i++];
      }
      i++;
      stack.at(-1)!.push(s);
    } else if (c === ' ' || c === '\n' || c === '\r' || c === '\t') {
      i++;
    } else {
      let j = i;
      while (j < n && !/[\s()"]/.test(text[j])) j++;
      stack.at(-1)!.push(text.slice(i, j));
      i = j;
    }
  }
  if (stack.length !== 1 || stack[0].length === 0) throw new ImportError(UNREADABLE);
  return stack[0][0];
}

const isList = (x: Sx | undefined): x is Sx[] => Array.isArray(x);
const lists = (node: Sx[], name: string): Sx[][] => node.filter((x): x is Sx[] => isList(x) && x[0] === name);
const list = (node: Sx[], name: string): Sx[] | undefined => lists(node, name)[0];
const str = (x: Sx | undefined): string => (typeof x === 'string' ? x : '');
const num = (x: Sx | undefined): number => Number(str(x));
const atOf = (node: Sx[]): { x: number; y: number; angle: number } | undefined => {
  const at = list(node, 'at');
  if (!at) return undefined;
  const p = { x: num(at[1]), y: num(at[2]), angle: at[3] === undefined ? 0 : num(at[3]) };
  return Number.isFinite(p.x) && Number.isFinite(p.y) ? p : undefined;
};
// "(hide yes)" in KiCad 8 and newer, a bare "hide" before that.
const hidden = (node: Sx[]): boolean => node.includes('hide') || str(list(node, 'hide')?.[1]) === 'yes';

// --- symbols ---

interface LibPin {
  type: string;
  x: number;
  y: number;
  name: string;
  number: string;
  hidden: boolean;
  unit: number;
  style: number;
}

interface LibSymbol {
  name: string;
  power: boolean;
  pins: LibPin[];
  units: number;
  // The letters its references start with: "R" for a resistor.
  prefix: string;
  // What its library says it is: the description and the keywords.
  about: string;
  // Lines of its drawing that say which way a relay's contacts rest (relayRoles()): the filled
  // ones, and the thick ones.
  filled: Point[][];
  thick: Point[][];
}

function readLibSymbols(root: Sx[]): Map<string, LibSymbol> {
  const out = new Map<string, LibSymbol>();
  const raw = new Map<string, Sx[]>();
  const holder = list(root, 'lib_symbols');
  for (const sym of holder ? lists(holder, 'symbol') : []) raw.set(str(sym[1]), sym);
  const build = (name: string, seen = new Set<string>()): LibSymbol | undefined => {
    if (out.has(name)) return out.get(name);
    const sym = raw.get(name);
    if (!sym || seen.has(name)) return undefined;
    seen.add(name);
    const pins: LibPin[] = [];
    const filled: Point[][] = [];
    const thick: Point[][] = [];
    const take = (node: Sx[], unit: number, style: number) => {
      for (const pin of lists(node, 'pin')) {
        const at = atOf(pin);
        if (!at) continue;
        pins.push({ type: str(pin[1]), x: at.x, y: at.y, name: str(list(pin, 'name')?.[1]), number: str(list(pin, 'number')?.[1]), hidden: hidden(pin), unit, style });
      }
      for (const line of lists(node, 'polyline')) {
        const pts = lists(list(line, 'pts') ?? [], 'xy').map((p) => ({ x: num(p[1]), y: num(p[2]) }));
        if (str(list(list(line, 'fill') ?? [], 'type')?.[1]) === 'outline') filled.push(pts);
        if (num(list(list(line, 'stroke') ?? [], 'width')?.[1]) >= 0.5) thick.push(pts);
      }
    };
    take(sym, 0, 0);
    // Sub-symbols are named <symbol>_<unit>_<style>; unit 0 is shared by all units.
    for (const sub of lists(sym, 'symbol')) {
      const m = /_(\d+)_(\d+)$/.exec(str(sub[1]));
      take(sub, m ? Number(m[1]) : 0, m ? Number(m[2]) : 0);
    }
    // A symbol made from another one has the other one's pins. Its name is in the same library.
    const parent = str(list(sym, 'extends')?.[1]);
    if (parent && pins.length === 0) {
      const lib = name.includes(':') ? `${name.slice(0, name.indexOf(':'))}:` : '';
      const from = build(lib + parent, seen) ?? build(parent, seen);
      pins.push(...(from?.pins ?? []));
      filled.push(...(from?.filled ?? []));
      thick.push(...(from?.thick ?? []));
    }
    const prefix = str(lists(sym, 'property').find((p) => p[1] === 'Reference')?.[2]).replace(/[?\d]+$/, '');
    // KiCad 8 and newer write Description, older ones ki_description.
    const about = lists(sym, 'property').filter((p) => ['Description', 'ki_description', 'ki_keywords'].includes(str(p[1]))).map((p) => str(p[2])).join(' ');
    const symbol = { name, power: !!list(sym, 'power'), pins, units: Math.max(1, ...pins.map((p) => p.unit)), prefix, about, filled, thick };
    out.set(name, symbol);
    return symbol;
  };
  for (const name of raw.keys()) build(name);
  return out;
}

// KiCad's way of putting a line over a name: ~{RESET}. "~" alone is no name.
function cleanName(name: string): string {
  if (name === '~' || name === '') return '';
  const whole = /^~\{(.+)\}$/.exec(name);
  if (whole) return `~${whole[1]}`;
  return name.replace(/~\{([^}]*)\}/g, '$1').replace(/\{slash\}/g, '/');
}
// A wire named with a line over all of it (~{CLK}) is another wire than CLK, as in KiCad: the
// one written CLK_BAR.
const cleanLabel = (name: string) => {
  const whole = /^~\{(.+)\}$/.exec(name);
  return whole ? `${cleanName(whole[1])}_BAR` : cleanName(name).replace(/^~/, '');
};

// --- what a symbol is ---

type Kind = ReadPart['kind'];
type Role =
  | { is: 'part'; kind: Kind; polarity?: ReadPart['polarity']; partNumber?: string }
  | { is: 'source'; current: boolean }
  | { is: 'connector' }
  | { is: 'skip' };

const SOURCE = /^(VDC|VSIN|VPULSE|VPWL|VEXP|VAM|VFM|VSFFM|VTRNOISE|VTRRANDOM|VAC|VSOURCE|V)$/;
const CURRENT = /^(IDC|ISIN|IPULSE|IPWL|IEXP|IAM|IFM|ISFFM|ITRNOISE|ITRRANDOM|IAC|ISOURCE|I)$/;
// Its symbol's pin numbers are the symbol's own, not the part's legs.
const threeLegged = (k: Kind) => k === 'transistor' || k === 'mosfet' || k === 'jfet' || k === 'scr' || k === 'triac' || k === 'put' || k === 'ujt';
const NO_CATALOG = { entries: () => [] } as unknown as Catalog;

// KiCad 6 keeps its own copy of a symbol in the project as "<project>:<Name>-<Library>". The
// library it came from says what it is: "v_i_sources:R-Device" is "Device:R".
const LIBRARIES =
  /^(Device|power|pspice|Simulation_SPICE|SPICE_\w+|XSPICE_\w+|Transistor_\w+|Diode\w*|LED|Connector\w*|Switch|Amplifier_\w+|Timer\w*|Regulator_\w+|Sensor\w*|Display_\w+|Logic_\w+|74xx\w*|4xxx\w*|Relay\w*|Triac_Thyristor|Buzzer_Beeper|Battery\w*|Mechanical|Graphic|Analog\w*|Comparator\w*|MCU_\w+|Interface\w*|Driver_\w+|Isolator\w*|Oscillator\w*|Reference_\w+|Potentiometer\w*)$/;
// KiCad 5 put the symbols it rescued into "<project>-rescue" under the same kind of name, from any
// library, the user's own too: "GluecksraD-rescue:R-!Goody" is the R of the library "!Goody".
export function libraryId(libId: string): string {
  const colon = libId.indexOf(':');
  const rescued = /-rescue$/i.test(libId.slice(0, Math.max(colon, 0)));
  const m = (rescued ? /^(.+)-([^-]+)$/ : /^(.+)-([A-Za-z]\w*)$/).exec(colon >= 0 ? libId.slice(colon + 1) : libId);
  return m && (rescued || LIBRARIES.test(m[2])) ? `${m[2]}:${m[1]}` : libId;
}

// A field shown in another one: KiCad 7 and newer can show the simulation parameters as the
// value, written ${SIM.PARAMS}.
const fieldOf = (props: Record<string, string>, name: string): string | undefined => props[Object.keys(props).find((k) => k.toUpperCase() === name.toUpperCase()) ?? ''];
const expand = (text: string, props: Record<string, string>) => text.replace(/\$\{([^}]+)\}/g, (_, name: string) => fieldOf(props, name) ?? '');

// The value field of a symbol nobody typed a value into: its own name, a simulator's default, or
// the R_Pot that KiCad's potentiometers come with.
const DEFAULT_VALUE = /^(~|R|C|L|D|LED|CP|CAP|INDUCTOR|DIODE|NPN|PNP|NMOS|PMOS|NJFET|PJFET|QNPN|QPNP|MNMOS|MPMOS|OPAMP|VSIN|VDC|VSOURCE|ISOURCE|R_POT\w*)$/i;
// Simulation parameters (POLE=30 GAIN=100k) are no part number and no value.
const isParams = (v: string) => /=/.test(v);

// A symbol named after one part (Diode:1N4001, Transistor_FET:IRF540N) has the part number as its
// name; KiCad's general ones (Q_NPN_BCE, D_Small, LED) don't.
const namesAPart = (name: string) => /\d/.test(name) && !DEFAULT_VALUE.test(name) && !/^(Q_|D_|LED|R_|C_|L_|CP_|SW_|CONN|BATTERY|BUZZER|TRANSFORMER)/i.test(name);

// The part a name stands for: SPICE models put a Q before a transistor's number (Q2N2222), and
// KiCad adds the package to some symbol names (LM317_TO-220). Its DIP switches are named SW_DIP_x04,
// which is no package.
export function partOf(name: string): string {
  if (/^SW_DIP_x\d+$/i.test(name)) return name;
  return name.replace(/^Q(?=(2N|PN|BC|BD|BF|MPS)\d)/i, '').replace(/_(TO|SOT|DIP|SOIC|SO|TSSOP|DPAK|D2PAK|DFN|QFN|PDIP)[-\w.]*$/i, '');
}

// SPICE writes 1UF, 10NF and 1MEG; read as 1u, 10n and 1M. "1M" itself is left as written.
export function spiceValue(v: string): string {
  return v.replace(/^(\d+(?:\.\d+)?)\s*(meg|g|u|n|p)(?:f|h)?$/i, (_, n: string, s: string) => n + (s.toLowerCase() === 'meg' ? 'M' : s.toLowerCase() === 'g' ? 'G' : s.toLowerCase()));
}

// The value of a resistor, capacitor or inductor: as typed, or from its simulation parameters
// (r=5, c=100u, l=10m).
function passiveValue(value: string, props: Record<string, string>, kind: Kind): string | undefined {
  const key = kind === 'resistor' ? 'r' : kind === 'inductor' ? 'l' : kind === 'capacitor' || kind === 'capacitor-polarized' ? 'c' : undefined;
  for (const text of [value, fieldOf(props, 'Sim.Params') ?? '']) {
    if (key && isParams(text)) {
      // A number; an expression ('TIME*10') is for the simulator only.
      const m = new RegExp(`(?:^|\\s)${key}\\s*=\\s*(\\d\\S*)`, 'i').exec(text);
      if (m) return spiceValue(m[1]);
    } else if (text && text === value && !DEFAULT_VALUE.test(text)) {
      // "225k/2.2uF", a capacitor's printed code and then its value: the part in farads.
      const farads = key === 'c' ? text.split(/[\s/]+/).find((t) => /^\d+(?:[.,]\d+)?\s*[pnuµm]?F$/i.test(t)) : undefined;
      return spiceValue(farads ?? text.split(/\s+/)[0]);
    }
  }
  return undefined;
}

// N or P, as a transistor's description or keywords say it ("N-Channel MOSFET", "pmos", "NPN").
// Undefined when they say neither, or both (a complementary pair).
function channelOf(about: string, bjt: boolean): 'n' | 'p' | undefined {
  const t = about.toUpperCase();
  const says = (c: 'N' | 'P') => (bjt ? new RegExp(`(^|[^A-Z])${c === 'N' ? 'NPN' : 'PNP'}([^A-Z]|$)`) : new RegExp(`(^|[^A-Z])${c}[\\s-]?(CH|CHANNEL|MOS|MOSFET|FET|JFET)([^A-Z]|$)`)).test(t);
  // "N and P channel", "N/P-MOSFET": both.
  if (!bjt && /(^|[^A-Z])N\s*(AND|&|\/|\+)\s*P[\s-]?(CH|CHANNEL|MOS)/.test(t)) return undefined;
  const n = says('N');
  return n === says('P') ? undefined : n ? 'n' : 'p';
}

function roleOf(libId: string, value: string, pinCount: number, catalog: Catalog, prefix = '', about = ''): Role {
  const colon = libId.indexOf(':');
  const lib = colon >= 0 ? libId.slice(0, colon) : '';
  const name = colon >= 0 ? libId.slice(colon + 1) : libId;
  const n = name.toUpperCase();
  // A battery is a part the student sees and checks; it powers the rails when it is built (battery.ts).
  if (pinCount === 2 && /^BATTERY/.test(n)) return { is: 'part', kind: 'battery' };
  if (SOURCE.test(n) || /^BATTERY/.test(n)) return { is: 'source', current: false };
  if (CURRENT.test(n)) return { is: 'source', current: true };
  if (/^(MOUNTINGHOLE|FIDUCIAL|PWR_FLAG|NETTIE|LOGO|HOLE)/.test(n) || lib === 'Mechanical' || lib === 'Graphic') return { is: 'skip' };
  if (/^(CONN|SCREW_TERMINAL|TESTPOINT|JUMPER|SOLDERJUMPER|BARREL_JACK|USB_)/.test(n) || /^Connector/.test(lib)) return { is: 'connector' };

  // A part number the catalog knows says best what it is.
  const known = (p: string) => matchPart(p, catalog).entry ?? matchPart(partOf(p), catalog).entry;
  const printed = [value, name].find((p) => p && !isParams(p) && known(p));
  const entry = printed ? known(printed) : undefined;
  if (entry?.family && entry.family !== 'regulator' && entry.family !== 'sensor' && entry.family !== 'controller' && entry.family !== 'dipswitch' && entry.family !== 'module') {
    return { is: 'part', kind: entry.family, polarity: entry.polarity as ReadPart['polarity'], partNumber: printed };
  }
  if (entry) return { is: 'part', kind: 'ic', partNumber: printed };

  const two = pinCount === 2;
  // KiCad's R_Pot and R_Potentiometer, and names people give theirs: Poti (German), Trimmer, Trimpot.
  if (/^R_(POT|POTENTIOMETER)|^POT|POTENTIOMETER|(^|[^A-Z])POTI([^A-Z]|$)|TRIMMER|TRIMPOT/.test(n)) return { is: 'part', kind: 'potentiometer' };
  if (two && /^(R_PHOTO|LDR|PHOTORESISTOR)/.test(n)) return { is: 'part', kind: 'photoresistor' };
  if (two && /THERMISTOR|^R_NTC|^R_PTC/.test(n)) return { is: 'part', kind: 'thermistor' };
  // KiCad's Device library, then the simulation libraries' plainer names (pspice:CAP, Simulation_SPICE:NPN).
  if (two && /^(R|RES|RESISTOR)(_|$)/.test(n)) return { is: 'part', kind: 'resistor' };
  if (two && /^(C_POLARIZED|CP)(_|\d|$)/.test(n)) return { is: 'part', kind: 'capacitor-polarized' };
  if (two && /^(C|CAP|CAPACITOR)(_|$)/.test(n)) return { is: 'part', kind: 'capacitor' };
  if (two && /^(L|IND|INDUCTOR)(_|$)/.test(n)) return { is: 'part', kind: 'inductor' };
  if (two && (/^LED/.test(n) || lib === 'LED')) return { is: 'part', kind: 'led' };
  if (two && /^(D_PHOTO|PHOTODIODE)/.test(n)) return { is: 'part', kind: 'photodiode' };
  if (two && /^(Q_PHOTO|PHOTOTRANSISTOR)/.test(n)) return { is: 'part', kind: 'phototransistor' };
  if (two && /^(MICROPHONE|MIC)(_|$)/.test(n)) return { is: 'part', kind: 'microphone' };
  if (two && (/DIAC/.test(n) || /^DB[34](_|$)/.test(n))) return { is: 'part', kind: 'diac' };
  if (two && (/ZENER/.test(n) || /^BZ[XVT]/.test(n))) return { is: 'part', kind: 'zener' };
  if (two && (/^(D|DIODE)(_|$)/.test(n) || lib === 'Diode')) return { is: 'part', kind: 'diode' };
  const q = /^(?:Q_|Q|M)?(NPN|PNP|NMOS|PMOS|NJFET|PJFET)(_|$)/.exec(n);
  if (q && pinCount >= 3) {
    const p = q[1];
    if (p === 'NPN' || p === 'PNP') return { is: 'part', kind: 'transistor', polarity: p === 'NPN' ? 'npn' : 'pnp' };
    if (p.endsWith('JFET')) return { is: 'part', kind: 'jfet', polarity: p[0] === 'N' ? 'n' : 'p' };
    return { is: 'part', kind: 'mosfet', polarity: p[0] === 'N' ? 'n' : 'p' };
  }
  // KiCad's transistor libraries, and others named like them (PCM_Transistor_MOSFET_AKL). A symbol
  // from those others is taken for a transistor only when its description says N or P. KiCad's
  // own names its JFETs by part number (J310, 2N5457), so the name or the description says JFET.
  const family = /Transistor_(BJT|FET|MOSFET)/i.exec(lib)?.[1].toUpperCase();
  const own = lib === 'Transistor_BJT' || lib === 'Transistor_FET';
  const channel = family && pinCount >= 3 ? channelOf(about, family === 'BJT') : undefined;
  if (own || channel) {
    if (family === 'BJT') return { is: 'part', kind: 'transistor', ...(channel && { polarity: channel === 'n' ? 'npn' : 'pnp' }) };
    return { is: 'part', kind: /JFET/.test(n) || /JFET/i.test(about) ? 'jfet' : 'mosfet', ...(channel && { polarity: channel }) };
  }
  if (/^(SW_PUSH|PUSHBUTTON|BUTTON)|TACTILE/.test(n)) return { is: 'part', kind: 'button' };
  // A DIP switch of one is a switch that only opens and closes.
  if (/^SW_(SPST|SPDT|SLIDE|TOGGLE|DIP_X01$)/.test(n)) return { is: 'part', kind: 'switch' };
  if (/^BUZZER/.test(n)) return { is: 'part', kind: 'buzzer' };
  if (two && /^(SPEAKER|LOUDSPEAKER)(_|$)/.test(n)) return { is: 'part', kind: 'speaker' };
  if (two && /^LAMP(_|$)/.test(n)) return { is: 'part', kind: 'lamp' };
  if (/TRIAC/.test(n)) return { is: 'part', kind: 'triac' };
  if (/^(Q_)?PUT(_|$)/.test(n)) return { is: 'part', kind: 'put' };
  if (/UJT/.test(n)) return { is: 'part', kind: 'ujt' };
  if (/^(Q_)?SCR(_|$)|THYRISTOR/.test(n)) return { is: 'part', kind: 'scr' };
  if (lib === 'Relay' || /^RELAY(_|$)/.test(n)) return { is: 'part', kind: 'relay' };
  if (lib === 'Display_Character') return { is: 'part', kind: 'display' };
  // A symbol from someone's own library ("!Goody:ELKO", German for an electrolytic): the letters
  // its references start with say what a two-legged one is, unless it is named for one part.
  const byLetter: Record<string, Kind> = { R: 'resistor', C: /ELKO|ELYT|POLAR/.test(n) ? 'capacitor-polarized' : 'capacitor', L: 'inductor', BT: 'battery' };
  if (two && !namesAPart(name) && byLetter[prefix.toUpperCase()]) return { is: 'part', kind: byLetter[prefix.toUpperCase()] };
  return { is: 'part', kind: 'ic' };
}

// The ends of a symbol drawn as an op-amp, named as a reading names them: a "+" and a "-" input,
// one output, and the supply pins. Undefined when it isn't one, and when a pin that is wired to
// something would be lost (the gain input of an amplifier like the VCA810).
function opampEnds(pins: PlacedPin[], connected: (x: PlacedPin) => boolean): [PlacedPin, string][] | undefined {
  const name = (x: PlacedPin) => cleanName(x.pin.name).replace(/\s+/g, '').toUpperCase();
  const plus = pins.filter((x) => ['+', 'IN+', '+IN'].includes(name(x)));
  const minus = pins.filter((x) => ['-', 'IN-', '-IN'].includes(name(x)));
  const out = pins.filter((x) => x.pin.type === 'output' || ['OUT', 'OUTPUT', 'VOUT'].includes(name(x)));
  if (plus.length !== 1 || minus.length !== 1 || out.length !== 1 || pins.length > 8) return undefined;
  const power = pins.filter((x) => x.pin.type === 'power_in' || /^(V\+|V-|VCC|VEE|VDD|VSS|VS\+|VS-|\+VS|-VS)$/.test(name(x)));
  const ends: [PlacedPin, string][] = [[plus[0], '+'], [minus[0], '-'], [out[0], 'out']];
  // The supply drawn higher up is the positive one.
  const sorted = [...power].sort((a, b) => a.at.y - b.at.y);
  for (const x of power) {
    const n = name(x);
    const role = /^(V\+|VCC|VDD|VS\+|\+VS)$/.test(n) ? 'V+' : /^(V-|VEE|VSS|VS-|-VS)$/.test(n) ? 'V-' : power.length === 2 ? (x === sorted[0] ? 'V+' : 'V-') : undefined;
    if (role) ends.push([x, role]);
  }
  const kept = new Set(ends.map(([x]) => x));
  if (pins.some((x) => !kept.has(x) && x.pin.type !== 'no_connect' && connected(x))) return undefined;
  return ends;
}

// What each end of a relay is, when its pins carry only the maker's numbers (KiCad's G5LE-1,
// SANYOU_SRD): from its drawing, which KiCad's relays all share. The coil is on the left, top and
// bottom. Each pole has the contact that moves (COM) at the bottom and, on top, the one it rests on
// (NC, drawn filled, where the thick arm points) and the one the coil pulls it to (NO). Pins drawn
// on one place are one end. Undefined when the pins say it themselves (A1, 11, 14), and when the
// drawing is not that one.
function relayRoles(pins: PlacedPin[], lib: LibSymbol): Map<PlacedPin, string> | undefined {
  const says = (x: PlacedPin) => /^(A[12]|[1-9][124]|COIL\d?|COM\d?|NC\d?|NO\d?|[+-])$/i.test(cleanName(x.pin.name) || x.pin.number);
  if (pins.every(says)) return undefined;
  const places = new Map<string, PlacedPin>();
  for (const x of pins) if (!places.has(`${x.pin.x},${x.pin.y}`)) places.set(`${x.pin.x},${x.pin.y}`, x);
  const ends = [...places.values()];
  const left = Math.min(...ends.map((x) => x.pin.x));
  const coil = ends.filter((x) => x.pin.x === left);
  const coms = ends.filter((x) => x.pin.x !== left && x.pin.y < 0).sort((a, b) => a.pin.x - b.pin.x);
  const contacts = ends.filter((x) => x.pin.x !== left && x.pin.y > 0);
  if (coil.length !== 2 || coms.length < 1 || coms.length > 2 || ends.some((x) => x.pin.y === 0)) return undefined;
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  const roles = new Map<PlacedPin, string>(coil.map((x) => [x, 'COIL']));
  for (const [i, com] of coms.entries()) {
    const pole = contacts.filter((x) => coms.every((c) => Math.abs(com.pin.x - x.pin.x) <= Math.abs(c.pin.x - x.pin.x)));
    if (pole.length === 0 || pole.length > 2) return undefined;
    // The contact it rests on: drawn filled, or where its arm, a thick line from above it, ends.
    const marked = pole.filter((x) => lib.filled.some((line) => line.some((p) => near(p.x, x.pin.x) && p.y > 0 && p.y < x.pin.y)));
    const arm = lib.thick.find((line) => line.length === 2 && line.some((p) => near(p.x, com.pin.x) && p.y < 0) && line.some((p) => p.y > 0));
    const tip = arm?.find((p) => p.y > 0);
    const rest = marked.length === 1 ? marked[0] : marked.length === 0 && pole.length === 2 && tip ? [...pole].sort((a, b) => Math.abs(a.pin.x - tip.x) - Math.abs(b.pin.x - tip.x))[0] : undefined;
    if (marked.length > 1 || (pole.length === 2 && !rest)) return undefined;
    roles.set(com, `COM${i + 1}`);
    for (const x of pole) roles.set(x, `${x === rest ? 'NC' : 'NO'}${i + 1}`);
  }
  // Every end is the coil or in a pole.
  return roles.size === ends.length ? roles : undefined;
}

// "+5V" -> 5, "+3V3" -> 3.3, "-12V" -> -12, "+3.3V" -> 3.3. VCC and the like say no voltage.
export function voltsInName(name: string): number | undefined {
  const m = /^([+-]?)(\d+)(?:V(\d+)|[.,](\d+)V?|V)$/i.exec(name.trim());
  if (!m) return undefined;
  const v = Number(`${m[2]}.${m[3] ?? m[4] ?? '0'}`) * (m[1] === '-' ? -1 : 1);
  return Number.isFinite(v) ? v : undefined;
}
const isGround = (name: string) => /^(GND\w*|EARTH|0V|0)$/i.test(name);

// The voltage of a source: its Value, or the dc= of its simulation parameters.
function sourceVolts(props: Record<string, string>, name: string): number | undefined {
  const value = props.Value ?? '';
  // KiCad 6 keeps the source's SPICE line in Spice_Model: "dc 2.345".
  const direct = dcVolts(value) ?? dcVolts((fieldOf(props, 'Spice_Model') ?? '').trim());
  if (direct !== undefined) return direct;
  if (/^BATTERY/i.test(name)) return undefined;
  const params = props['Sim.Params'] ?? value;
  const fields = Object.fromEntries([...params.matchAll(/(\w+)\s*=\s*(\S+)/g)].map((m) => [m[1].toLowerCase(), m[2]]));
  // A sine or pulse source has a dc= too; it is a steady voltage only when nothing else is set.
  if (fields.dc !== undefined && (/^VDC$/i.test(name) || Object.keys(fields).every((k) => k === 'dc'))) return dcVolts(fields.dc);
  return undefined;
}

// --- reading ---

interface PlacedPin {
  pin: LibPin;
  at: Point;
}

interface Placed {
  ref: string;
  // The library and name that say what it is (libraryId()).
  libId: string;
  lib: LibSymbol;
  props: Record<string, string>;
  unit: number;
  at: Point;
  pins: PlacedPin[];
}

// R1 or U3B's U3; not "R?", nor the bare "U" KiCad 7 writes on a sheet that is part of another.
const annotated = (ref: string) => !!ref && !ref.endsWith('?') && /\d/.test(ref);

export function readKicad(text: string, title: string, catalog: Catalog = NO_CATALOG): FileReading {
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  if (trimmed.startsWith('EESchema')) throw new ImportError(KICAD5);
  if (!trimmed.startsWith('(kicad_sch')) throw new ImportError("This doesn't look like a KiCad schematic (.kicad_sch).");
  const root = parseSexpr(trimmed);
  if (!isList(root) || root[0] !== 'kicad_sch') throw new ImportError("This doesn't look like a KiCad schematic (.kicad_sch).");

  const libs = readLibSymbols(root);
  const flags: string[] = [];
  const notes: string[] = [];

  // Wires, dots and labels.
  const wires: Segment[] = [];
  for (const w of lists(root, 'wire')) {
    const xy = lists(list(w, 'pts') ?? [], 'xy').map((p) => ({ x: num(p[1]), y: num(p[2]) }));
    for (let i = 1; i < xy.length; i++) {
      if ([xy[i - 1].x, xy[i - 1].y, xy[i].x, xy[i].y].every(Number.isFinite)) wires.push({ a: xy[i - 1], b: xy[i] });
    }
  }
  const dots = lists(root, 'junction').flatMap((j) => {
    const at = atOf(j);
    return at ? [at] : [];
  });
  const labels: { name: string; at: Point }[] = [];
  for (const kind of ['label', 'global_label', 'hierarchical_label']) {
    for (const l of lists(root, kind)) {
      const at = atOf(l);
      const name = cleanLabel(str(l[1]));
      if (at && name) labels.push({ name, at });
    }
  }
  const sheets = lists(root, 'sheet').map((s) => str(lists(s, 'property').find((p) => p[1] === 'Sheetname' || p[1] === 'Sheet name')?.[2]));
  if (sheets.length) flags.push(`This schematic has ${sheets.length === 1 ? 'a sub-sheet' : 'sub-sheets'} (${sheets.filter(Boolean).join(', ') || 'unnamed'}). Only this sheet was read; open each sheet's file to see its parts.`);

  // KiCad 6 and 7 keep the references of a whole project in its top sheet, by symbol.
  const listed = new Map<string, { ref: string; value: string }>();
  for (const p of lists(list(root, 'symbol_instances') ?? [], 'path')) {
    listed.set(str(p[1]), { ref: str(list(p, 'reference')?.[1]), value: str(list(p, 'value')?.[1]) });
  }

  // Placed symbols, with every pin where it lands.
  const placed: Placed[] = [];
  const missing = new Set<string>();
  let unnumbered = false;
  for (const s of lists(root, 'symbol')) {
    const fileId = str(list(s, 'lib_id')?.[1]);
    const lib = libs.get(str(list(s, 'lib_name')?.[1]) || fileId);
    const at = atOf(s);
    if (!at || str(list(s, 'dnp')?.[1]) === 'yes') continue;
    if (!lib) {
      missing.add(fileId);
      continue;
    }
    const props: Record<string, string> = {};
    for (const p of lists(s, 'property')) props[str(p[1])] = str(p[2]);
    let ref = props.Reference ?? '';
    const top = listed.get(`/${str(list(s, 'uuid')?.[1])}`);
    if (!annotated(ref)) {
      // KiCad 8 and newer keep them in the symbol, KiCad 6 and 7 in the top sheet.
      const projects = lists(list(s, 'instances') ?? [], 'project');
      const inst = projects.flatMap((p) => lists(p, 'path')).map((p) => str(list(p, 'reference')?.[1])).find(annotated);
      if (inst) ref = inst;
      else if (top && annotated(top.ref)) ref = top.ref;
    }
    if (top?.value && (!props.Value || !annotated(props.Reference ?? ''))) props.Value = top.value;
    props.Value = expand(props.Value ?? '', props).trim();
    const unit = Number(str(list(s, 'unit')?.[1])) || 1;
    const style = Number(str(list(s, 'body_style')?.[1]) || str(list(s, 'convert')?.[1])) || 1;
    const mirror = str(list(s, 'mirror')?.[1]);
    const turn = ((Math.round(at.angle) % 360) + 360) % 360;
    const place = (p: { x: number; y: number }): Point => {
      let x = p.x;
      let y = -p.y;
      if (turn === 90) [x, y] = [y, -x];
      else if (turn === 180) [x, y] = [-x, -y];
      else if (turn === 270) [x, y] = [-y, x];
      if (mirror === 'x') y = -y;
      else if (mirror === 'y') x = -x;
      return { x: at.x + x, y: at.y + y };
    };
    const pins = lib.pins.filter((p) => (p.unit === 0 || p.unit === unit) && (p.style === 0 || p.style === style)).map((pin) => ({ pin, at: place(pin) }));
    if (!lib.power && !annotated(ref)) unnumbered = true;
    placed.push({ ref: annotated(ref) ? ref : '', libId: libraryId(fileId), lib, props, unit, at, pins });
  }
  // Two symbols with one reference are the units of one chip (U1A, U1B) only when they are the
  // same symbol and different units. Any other second one is numbered here.
  const seen = new Map<string, Placed[]>();
  let shared = false;
  for (const p of placed) {
    if (p.lib.power || !p.ref) continue;
    const before = seen.get(p.ref) ?? [];
    if (before.some((o) => o.libId !== p.libId || o.unit === p.unit)) {
      p.ref = '';
      shared = true;
    } else seen.set(p.ref, [...before, p]);
  }
  const left: string[] = [];
  if (missing.size) left.push(`The file has no copy of the symbol${missing.size === 1 ? '' : 's'} ${[...missing].join(', ')}, so ${missing.size === 1 ? 'that part was' : 'those parts were'} left out. Save the schematic again in KiCad and open it here.`);
  if (!placed.some((p) => !p.lib.power)) throw new ImportError('There are no parts in this schematic.');
  // A sheet of a KiCad 6 or 7 project keeps no names of its own: they are in the top sheet.
  const keepsNames = sheets.length > 0 || !!list(root, 'symbol_instances') || !!list(root, 'sheet_instances') || lists(root, 'symbol').some((s) => list(s, 'instances'));
  if (unnumbered && !keepsNames) flags.push("This looks like one sheet of a bigger schematic: KiCad 6 and 7 keep its parts' names and values in the top sheet. Open the top sheet's file to read them; here the parts were numbered without values.");
  else if (unnumbered) notes.push("The schematic isn't annotated yet (R?, U?), so the parts were numbered here.");
  if (shared) notes.push('Some parts in the file share a reference, so the second of each was numbered here.');

  // Power symbols name the net at their pin, and so do the hidden power pins of chips (as in
  // older 74xx symbols).
  const named: { name: string; at: Point; power: boolean }[] = labels.map((l) => ({ ...l, power: false }));
  for (const p of placed) {
    if (!p.lib.power) continue;
    const name = cleanLabel(p.props.Value || p.pins[0]?.pin.name || '');
    if (!name || /^PWR_FLAG$/i.test(name)) continue;
    for (const pin of p.pins) named.push({ name, at: pin.at, power: true });
  }
  for (const p of placed) {
    if (p.lib.power) continue;
    for (const pin of p.pins) if (pin.pin.hidden && pin.pin.type === 'power_in' && cleanLabel(pin.pin.name)) named.push({ name: cleanLabel(pin.pin.name), at: pin.at, power: true });
  }

  // Positions in the file are in millimetres; they are compared to a ten-thousandth.
  const SCALE = 10_000;
  const key = (p: Point) => keyOf(p, SCALE);
  const joins = joinWires(wires, [...placed.flatMap((p) => p.pins.map((x) => x.at)), ...named.map((x) => x.at), ...dots], SCALE);
  const byName = new Map<string, string>();
  for (const x of named) {
    if (byName.has(x.name)) joins.join(byName.get(x.name)!, key(x.at));
    else byName.set(x.name, key(x.at));
  }
  const netOf = (k: string) => joins.find(k);

  // References: the file's, or numbered here in KiCad's style.
  const taken = new Set(placed.map((p) => p.ref).filter(Boolean));
  for (const p of placed) {
    if (p.lib.power || p.ref) continue;
    const prefix = (p.lib.prefix || (p.props.Reference ?? '').replace(/[?\d]+$/, '') || p.libId.split(':').pop()!.slice(0, 1) || 'X').replace(/^#/, '') || 'X';
    let n = 1;
    while (taken.has(`${prefix}${n}`)) n++;
    p.ref = `${prefix}${n}`;
    taken.add(p.ref);
  }

  // Sources: steady ones become supplies, the others open ends.
  const dc: DcSource[] = [];
  const signals: { ref: string; plus: Point; minus: Point; what: string }[] = [];
  const roles = new Map<Placed, Role>();
  for (const p of placed) {
    if (p.lib.power) continue;
    const libName = p.libId.split(':').pop()!;
    const role = roleOf(p.libId, p.props.Value ?? '', p.pins.length, catalog, p.lib.prefix, `${p.lib.about} ${p.props.Description ?? ''}`);
    roles.set(p, role);
    if (role.is !== 'source') continue;
    // Which leg is +: as named, as the simulation model maps them, or as the simulator netlists a
    // source, its first node being + (KiCad 6's Spice_Node_Sequence, else pin 1 first).
    const simPins = Object.fromEntries([...(p.props['Sim.Pins'] ?? '').matchAll(/(\w+)\s*=\s*([+-])/g)].map((m) => [m[1], m[2]]));
    const sign = (x: PlacedPin) => (x.pin.name === '+' || x.pin.name === '-' ? x.pin.name : simPins[x.pin.number]);
    let plus = p.pins.find((x) => sign(x) === '+');
    let minus = p.pins.find((x) => sign(x) === '-');
    const simulated = /^(Simulation_SPICE|pspice|SPICE_\w+):/.test(p.libId) || /^[VI]$/i.test(fieldOf(p.props, 'Spice_Primitive') ?? fieldOf(p.props, 'Sim.Device') ?? '') || SOURCE.test(libName.toUpperCase()) || CURRENT.test(libName.toUpperCase());
    if ((!plus || !minus) && p.pins.length === 2 && simulated) {
      const order = (fieldOf(p.props, 'Spice_Node_Sequence') ?? '').trim().split(/[\s,]+/);
      const [first, second] = order.length === 2 && order.every((n) => p.pins.some((x) => x.pin.number === n)) ? order : ['1', '2'];
      plus = p.pins.find((x) => x.pin.number === first);
      minus = p.pins.find((x) => x.pin.number === second);
    }
    if (!plus || !minus) {
      flags.push(`Couldn't tell which leg of ${p.ref} is +, so it was left out. Add the supply on the next screen.`);
      continue;
    }
    const volts = role.current ? undefined : sourceVolts(p.props, libName);
    if (volts === 0) {
      joins.join(key(plus.at), key(minus.at));
      notes.push(`The 0 V source ${p.ref} is how simulations measure a current. On the board it is a plain wire.`);
    } else if (volts !== undefined) {
      dc.push({ ref: p.ref, plus: key(plus.at), minus: key(minus.at), volts });
    } else {
      const kind = { SIN: 'sine', PULSE: 'pulse', PWL: 'PWL', EXP: 'exponential', AM: 'AM', FM: 'FM', SFFM: 'FM' }[/^V(SIN|PULSE|PWL|EXP|AM|FM|SFFM)$/i.exec(libName)?.[1].toUpperCase() ?? ''];
      const what = role.current ? 'current source' : `${kind ?? 'signal'} source`;
      signals.push({ ref: p.ref, plus: plus.at, minus: minus.at, what });
      if (role.current) flags.push(`The current source ${p.ref} is shown as an open end: breadboards are powered by voltage.`);
      else if (/^BATTERY/i.test(libName)) flags.push(`The battery ${p.ref} has no voltage in the file, so it is shown as an open end. Set its voltage on the next screen.`);
    }
  }

  // Net names. Ground wins over any other name on the same wire.
  const labelOf = new Map<string, string>();
  const powered = new Set<string>();
  for (const x of named) {
    const r = netOf(key(x.at));
    if (x.power) powered.add(r);
    const had = labelOf.get(r);
    if (!had) labelOf.set(r, x.name);
    else if (had !== x.name) {
      if (isGround(x.name) && !isGround(had)) {
        notes.push(`The wire named ${had} is also ground, so it is read as GND.`);
        labelOf.set(r, x.name);
      } else if (!isGround(had)) notes.push(`The wire named ${had} is also named ${x.name}; it is read as ${had}.`);
    }
  }
  for (const [r, name] of labelOf) if (isGround(name)) labelOf.set(r, 'GND');

  // Voltages: from the sources, counted from ground; then from names such as +5V.
  const grounds = [...labelOf].filter(([, name]) => name === 'GND').map(([r]) => r);
  // Without a ground symbol, CMOS circuits count from VSS.
  const zero = grounds.length ? grounds : [...labelOf].filter(([, name]) => /^VSS$/i.test(name)).map(([r]) => r);
  const { volts, loose, clash } = voltagesFrom(zero, dc.map((s) => ({ ...s, plus: netOf(s.plus), minus: netOf(s.minus) })));
  if (dc.length && zero.length === 0) flags.push('The schematic has no ground symbol, so the supply voltages are not known. Set them on the next screen.');
  else if (loose.length) flags.push(`The source${loose.length === 1 ? '' : 's'} ${loose.join(', ')} ${loose.length === 1 ? "isn't" : "aren't"} tied to ground, so ${loose.length === 1 ? 'its' : 'their'} voltage is not known.`);
  if (clash.length) flags.push(`The source${clash.length === 1 ? '' : 's'} ${clash.join(', ')} ${clash.length === 1 ? 'disagrees' : 'disagree'} with another source on the same wires. Check the supplies.`);

  const supplies: ReadSupply[] = [];
  const noVolts: string[] = [];
  // Supplies of unknown voltage become open ends, under their name. Kept as a name, VSS would be
  // taken for ground, as a photo's VSS is.
  const open = new Map<string, string>();
  for (const r of new Set([...dc.flatMap((s) => [netOf(s.plus), netOf(s.minus)]), ...labelOf.keys()])) {
    const name = labelOf.get(r);
    if (name === 'GND' || zero.includes(r)) continue;
    const fromSource = volts.get(r);
    const fromName = name ? voltsInName(name) : undefined;
    if (fromSource !== undefined && fromName !== undefined && Math.abs(fromSource - fromName) > 1e-9) {
      flags.push(`The supply ${name} is ${fromSource} V from the sources in the file, not ${fromName} V as its name says. Check the supplies.`);
    }
    const v = fromSource ?? fromName;
    if (v === undefined) {
      if (name && (powered.has(r) || /^VSS$/i.test(name))) {
        noVolts.push(name);
        open.set(r, name);
        labelOf.delete(r);
      }
      continue;
    }
    if (v === 0 && !name) continue;
    let label = name;
    if (!label) {
      label = supplyName(v);
      let n = 2;
      while ([...labelOf.values()].includes(label)) label = `${supplyName(v)}_${n++}`;
      labelOf.set(r, label);
    }
    supplies.push({ label, volts: v });
  }
  if (noVolts.length) {
    const one = noVolts.length === 1;
    flags.push(`The file doesn't say what voltage ${noVolts.join(', ')} ${one ? 'is' : 'are'}, so ${one ? 'it is' : 'they are'} shown as an open end. Connect ${one ? 'it' : 'them'} to a supply on the next screen.`);
  }

  // Parts. The units of one chip (U1A, U1B) share a reference and become one part.
  const spread = spreadOver([...placed.map((p) => p.at), ...wires.flatMap((w) => [w.a, w.b])]);
  const parts = new Map<string, ReadPart>();
  const pinsOf = new Map<string, ReadPin[]>();
  const addPin = (net: string, pin: ReadPin) => pinsOf.set(net, [...(pinsOf.get(net) ?? []), pin]);
  const marks = new Map<string, string[]>();
  const addMark = (net: string, mark: string) => marks.set(net, [...(marks.get(net) ?? []), mark]);
  for (const [r, name] of open) addMark(r, name);
  const renamed = new Set<string>();
  // A pin is wired to something when another pin, a label or a power symbol is on its net.
  const onNet = new Map<string, number>();
  for (const at of [...placed.flatMap((p) => p.pins.map((x) => x.at)), ...named.map((x) => x.at)]) onNet.set(netOf(key(at)), (onNet.get(netOf(key(at))) ?? 0) + 1);
  const connected = (x: PlacedPin) => (onNet.get(netOf(key(x.at))) ?? 0) > 1;
  const connectors: string[] = [];
  for (const p of placed) {
    const role = roles.get(p);
    if (!role || role.is === 'source' || role.is === 'skip') continue;
    const libName = p.libId.split(':').pop()!;
    const shown = p.pins.filter((x) => !(x.pin.hidden && x.pin.type === 'power_in'));
    if (role.is === 'connector') {
      connectors.push(p.ref);
      for (const x of shown) {
        const r = netOf(key(x.at));
        if (!powered.has(r) && labelOf.get(r) !== 'GND') addMark(r, `${p.ref} pin ${x.pin.number || cleanName(x.pin.name)}`);
      }
      continue;
    }
    const { kind } = role;
    const value = (p.props.Value ?? '').trim();
    const hasValue = !!value && value.toUpperCase() !== libName.toUpperCase() && !DEFAULT_VALUE.test(value) && !isParams(value);
    // What the file calls a chip: its value, unless that is a word ("OR", "NOT") and the symbol is
    // named for one part (CD74AC32E).
    const chipName = hasValue && (/\d/.test(value) || !namesAPart(libName)) ? value : libName;

    const ends: { at: Point; pin: ReadPin; hiddenPower: boolean }[] = [];
    let gate = false;
    if (kind === 'ic') {
      const numbered = p.pins.map((x) => ({ x, number: /^\d+$/.test(x.pin.number) ? Number(x.pin.number) : undefined, label: cleanName(x.pin.name) }));
      // A generic symbol given a real part number numbers its pins its own way. A name that is
      // another pin of the catalog part, and not the one at its number, says so; when as many
      // names say so as agree, the numbers aren't used. Names that fit no pin (A, B, Y on a
      // gate) say nothing either way.
      const entry = matchPart(role.partNumber ?? chipName, catalog).entry;
      let agree = 0;
      let against = 0;
      for (const e of numbered) {
        if (!entry || !e.label || e.number === undefined || e.x.pin.hidden) continue;
        const here = entry.pins.find((c) => c.number === e.number);
        if (here && labelAgrees(e.label, here)) agree++;
        else if (entry.pins.some((c) => c.type !== 'nc' && labelAgrees(e.label, c))) against++;
      }
      // A module's pins have no numbers: only their names say which is which.
      const numbersFit = !entry?.module && (!entry || against === 0 || against < agree);
      const opamp = p.lib.units === 1 ? opampEnds(shown, connected) : undefined;
      if (opamp && (!entry || !numbersFit)) {
        // Drawn as an op-amp: its ends are named by what they do, as in a photo's reading.
        gate = true;
        for (const [x, label] of opamp) ends.push({ at: x.at, hiddenPower: false, pin: { ref: p.ref, label } });
      } else {
        if (!numbersFit && !entry?.module) notes.push(`The symbol of ${p.ref} numbers its pins differently from the ${entry!.id}, so its pins were matched by name.`);
        // Chips: the pin number and its name, which checkReading() checks against each other.
        for (const { x, number, label } of numbered) {
          const useNumber = numbersFit && number !== undefined;
          if (!useNumber && !label) continue;
          ends.push({ at: x.at, hiddenPower: x.pin.hidden && x.pin.type === 'power_in', pin: { ref: p.ref, ...(useNumber ? { number } : {}), ...(label ? { label } : {}) } });
        }
      }
    } else {
      const relay = kind === 'relay' ? relayRoles(shown, p.lib) : undefined;
      // The contact that moves in a switch of three legs is the one drawn alone on its side: KiCad's
      // SW_SPDT names it B and a throw C, which would read as the common.
      const lone = (pick: (x: PlacedPin) => number) => shown.filter((x) => shown.filter((o) => pick(o) === pick(x)).length === 1);
      const pole = kind === 'switch' && shown.length === 3 ? [lone((x) => x.pin.x), lone((x) => x.pin.y)].find((one) => one.length === 1)?.[0] : undefined;
      // So is a potentiometer's wiper, whatever its number: 2 in KiCad's own, 3 in some people's.
      const wiper = kind === 'potentiometer' && shown.length === 3 ? [lone((x) => x.pin.x), lone((x) => x.pin.y)].find((one) => one.length === 1)?.[0] : undefined;
      const ends13 = wiper ? shown.filter((x) => x !== wiper).sort((a, b) => Number(a.pin.number) - Number(b.pin.number)) : [];
      for (const x of shown) {
        // The legs of a four-legged button that nothing is wired to say nothing.
        if (kind === 'button' && shown.length > 2 && !connected(x)) continue;
        const name = x.pin.name.toUpperCase();
        let label: string | undefined;
        if (relay) {
          // A second pin on the same place is the same end.
          label = relay.get(x);
          if (!label) continue;
        } else if (pole) {
          label = x === pole ? 'COM' : x.pin.number || cleanName(x.pin.name) || undefined;
        } else if (wiper) {
          label = x === wiper ? 'W' : ends13.indexOf(x) === 0 ? '1' : '3';
        } else if (kind === 'capacitor-polarized') {
          // Named + and -, or KiCad's own C_Polarized, whose + mark is at pin 1.
          label = name === '+' || name === '-' ? name : /^C_Polarized/i.test(libName) ? { '1': '+', '2': '-' }[x.pin.number] : undefined;
        } else if (kind === 'led' || kind === 'diode' || kind === 'zener' || kind === 'photodiode') {
          label = name === 'A' || name === 'ANODE' ? 'A' : name === 'K' || name === 'CATHODE' ? 'K' : undefined;
        } else if (kind === 'phototransistor') {
          label = name === 'C' || name === 'COLLECTOR' ? 'C' : name === 'E' || name === 'EMITTER' ? 'E' : undefined;
        } else if (kind === 'microphone' || kind === 'battery') {
          // Only a printed + or -: which number a library gives the plus pin is not the same everywhere.
          label = name === '+' || name === '-' ? name : undefined;
        } else if (!['resistor', 'capacitor', 'inductor', 'photoresistor', 'thermistor', 'diac', 'lamp'].includes(kind)) {
          // Transistors, potentiometers, switches, displays, buzzers: by the names of their ends.
          // A transistor symbol's numbers are the symbol's own, not the part's legs.
          label = cleanName(x.pin.name) || (threeLegged(kind) ? undefined : x.pin.number) || undefined;
        }
        ends.push({ at: x.at, hiddenPower: false, pin: label ? { ref: p.ref, label } : { ref: p.ref } });
      }
    }
    if (ends.length === 0) continue;

    if (!parts.has(p.ref)) {
      const centre = shown.length ? { x: shown.reduce((s, x) => s + x.at.x, 0) / shown.length, y: shown.reduce((s, x) => s + x.at.y, 0) / shown.length } : p.at;
      const part: ReadPart = { ref: p.ref, kind: gate ? 'gate' : kind, ...spread.at(centre) };
      if (gate) {
        part.gate = 'opamp';
        const out = ends.find((e) => e.pin.label === 'out');
        const ins = ends.filter((e) => e.pin.label === '+' || e.pin.label === '-');
        if (out && ins.length) part.rotation = rotationOf({ x: ins.reduce((s, e) => s + e.at.x, 0) / ins.length, y: ins.reduce((s, e) => s + e.at.y, 0) / ins.length }, out.at, true);
      }
      if (role.polarity) part.polarity = role.polarity;
      // What the file calls the part: its value, or the name of a symbol made for that one part.
      const own = hasValue ? value : namesAPart(libName) ? libName : undefined;
      const number = (name: string) => {
        const part = partOf(name);
        if (part !== name) renamed.add(`${name} as ${part}`);
        return part;
      };
      if (role.partNumber) part.partNumber = number(role.partNumber);
      // One drawn as an op-amp keeps the name of a symbol made for that part (Amplifier_Audio:TDA2030).
      else if (kind === 'ic' && (hasValue || !gate || namesAPart(libName))) part.partNumber = number(chipName);
      else if (threeLegged(kind) && own && !/^Q_/i.test(own)) part.partNumber = number(own);
      if (kind === 'led') {
        if (/^(red|green|blue|yellow|white|orange|amber)$/i.test(value)) part.value = value;
      } else if (['resistor', 'capacitor', 'capacitor-polarized', 'inductor'].includes(kind)) {
        const typed = passiveValue(hasValue || isParams(value) ? value : '', p.props, kind);
        if (typed) part.value = typed;
      } else if (kind === 'battery' || kind === 'lamp') {
        // Its voltage, if the file gives one; "Battery_Cell" is the symbol's name, not a value.
        const v = batteryVolts(value) ?? (kind === 'battery' ? sourceVolts(p.props, libName) : undefined);
        if (v !== undefined && v > 0) part.value = `${v}V`;
      } else if (kind !== 'ic' && !threeLegged(kind) && own) part.value = own;
      if (ends.length === 2 && kind !== 'ic') {
        const first = ends.find((e) => e.pin.label === '+' || e.pin.label === 'A' || e.pin.label === 'C') ?? ends[0];
        const second = ends.find((e) => e !== first)!;
        part.rotation = rotationOf(first.at, second.at, !!first.pin.label);
      }
      if (kind === 'ic' && !gate && p.lib.units === 1) {
        const sides = sidesOf(ends.filter((e) => !e.hiddenPower).map((e) => ({ name: e.pin.number !== undefined ? String(e.pin.number) : (e.pin.label ?? ''), at: e.at })));
        if (sides) part.sides = sides;
      }
      parts.set(p.ref, part);
    }
    for (const e of ends) addPin(netOf(key(e.at)), e.pin);
  }
  if (renamed.size) notes.push(`Names in the file were read as the parts they stand for: ${[...renamed].join(', ')}.`);
  if (connectors.length) notes.push(`The pins of the connector${connectors.length === 1 ? '' : 's'} ${connectors.join(', ')} are shown as open ends.`);

  for (const s of signals) {
    const plus = netOf(key(s.plus));
    const minus = netOf(key(s.minus));
    if (plus === minus) continue;
    if (labelOf.get(plus) !== 'GND') addMark(plus, `${s.ref} ${s.what}`);
    if (labelOf.get(minus) !== 'GND') addMark(minus, `${s.ref} ${s.what} (-)`);
  }

  const nets: ReadNet[] = [];
  for (const [r, pins] of pinsOf) {
    const net: ReadNet = { pins };
    const label = labelOf.get(r);
    if (label) net.label = label;
    if (marks.has(r)) net.marks = marks.get(r);
    nets.push(net);
  }
  if (parts.size === 0) throw new ImportError(flags.length + left.length ? [...flags, ...left].join(' ') : 'None of the parts in this schematic can be built.');
  return { reading: { title, parts: [...parts.values()], nets, supplies }, flags, notes, left, size: spread.size, grounded: grounds.length > 0 };
}
