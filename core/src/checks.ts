// Electrical sanity checks: not a simulator, just the mistakes that burn parts or leave a
// lab circuit dead, caught from the netlist and the verified catalog alone.
//
// danger:  likely to damage a part the moment power goes on
// warning: likely not to work, or worth a second look

import { batteriesOf, entryOf as onBoard, givesTwice, jumperPlaces, twoWires, withBoardPower } from './boards.ts';
import { GENERIC_PINS, leftOpen } from './circuit.ts';
import type { Circuit, PartKind } from './circuit.ts';
import { isLoose } from './module-board.ts';
import { afterRef, labelOn, pinSaid, rangeSaid } from './catalog.ts';
import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { unnamedFamily } from './devices.ts';
import { mainsWire, powerOf, powerWarning } from './mains.ts';
import { directJoins } from './direct.ts';
import { namesOf, signalsTooHigh } from './called.ts';
import type { Names } from './called.ts';
import { motorChecks, plugVolts } from './motors.ts';
import { few } from './naming.ts';
import { formatOhms, parseValue } from './values.ts';

export interface CheckResult {
  severity: 'danger' | 'warning';
  code:
    | 'LED_NO_RESISTOR'
    | 'LED_ACROSS_SUPPLY'
    | 'LED_REVERSED'
    | 'CAP_REVERSED'
    | 'RESISTOR_HOT'
    | 'CHIP_UNPOWERED'
    | 'CHIP_OVERVOLTAGE'
    | 'CHIP_UNDERVOLTAGE'
    | 'CHIP_SUPPLY_REVERSED'
    | 'INPUT_FLOATING'
    | 'BASE_NO_RESISTOR'
    | 'TRANSISTOR_UPSIDE_DOWN'
    | 'TRANSISTOR_LEG_OPEN'
    | 'DISPLAY_NO_RESISTOR'
    | 'BUZZER_VOLTAGE'
    | 'BUZZER_REVERSED'
    | 'REGULATORS_JOINED'
    | 'ZENER_NO_RESISTOR'
    | 'DIODE_ACROSS_SUPPLY'
    | 'REGULATOR_REVERSED'
    | 'SUPPLY_ON_OUTPUT'
    | 'PULLUP_MISSING'
    | 'PIN_OPEN'
    | 'LEG_OPEN'
    | 'BOARD_POWER_SHORT'
    | 'BOARD_NO_GROUND'
    | 'BOARD_VIN'
    | 'BOARD_RESERVED_PIN'
    | 'BOARD_PIN_VOLTAGE'
    | 'NO_COMMON_GROUND'
    | 'JUMPER_CLASH'
    | 'MODULE_PIN_VOLTAGE'
    | 'MODULE_SIGNAL_LOW'
    | 'MODULE_SUPPLY_LOW'
    | 'MODULE_NO_RESISTOR'
    | 'INPUT_ONLY_PIN'
    | 'OWN_SUPPLY'
    | 'MOTOR_ON_PIN'
    | 'MOTOR_VOLTAGE'
    | 'MOTOR_STALL'
    | 'SDA_SCL_PINS'
    | 'SDA_SCL_SWAPPED'
    | 'RELAY_COIL_VOLTAGE'
    | 'RELAY_NO_DIODE'
    | 'TRANSISTOR_ACROSS_SUPPLY'
    | 'INDUCTOR_ACROSS_SUPPLY'
    | 'LED_TOO_LITTLE_VOLTAGE'
    | 'LED_TOO_MUCH_CURRENT'
    | 'LED_TOO_LITTLE_CURRENT'
    | 'OUTPUT_ON_SUPPLY'
    | 'OUTPUTS_JOINED'
    | 'RELAY_DIODE_REVERSED'
    | 'TIMER_RESET_LOW'
    | 'DISCHARGE_ON_SUPPLY'
    | 'SWITCH_INPUT_FLOATING'
    // It runs from the wall socket, or from a voltage too high to touch (mains.ts).
    | 'MAINS'
    | 'HIGH_VOLTAGE';
  // What is wrong, then what to do, in the fewest plain words: 60 characters or so, never over 90.
  // Why it is wrong is said here beside each check, not to the student.
  message: string;
  refs: string[];
  // False where the mistake may not be there: what decides it, such as a transistor that may be
  // wired to set the current, can't be told from the drawing. Such a result is never a danger.
  sure?: false;
}

// Parts a steady current flows through, from one leg to the other.
const PASSES = new Set<PartKind>(['resistor', 'photoresistor', 'thermistor', 'inductor', 'lamp']);
const THROUGH = new Set<Family>(['switch', 'button', 'dipswitch', 'potentiometer']);
// Those of them that can be open.
const SWITCHES = new Set<Family>(['switch', 'button', 'dipswitch']);

// The size of resistor found in lab kits, and the bigger ones sold for a breadboard.
const LAB_RESISTOR_WATTS = 0.25;
const BIGGER_RESISTOR_WATTS = [0.5, 1, 2, 3, 5];

// The voltage across a standard 5 mm LED of each colour: `low` the least it has, at a fraction of
// a milliamp; `typ` about what it has at the 10 to 20 mA it is made for; `high` the most its
// datasheet allows at 20 mA. A green LED is an older 2 V kind or a newer 3 V kind, and one of no
// known colour may be any of them, infrared too. The highest are from Kingbright's 5 mm LED
// datasheets, maximum forward voltage at 20 mA: super-bright red 2.5 V (WP7113SRD), true green
// 4.1 V (WP7113ZGC), blue 4.0 V with 3.3 V typical (WP7113QBC); white and UV LEDs are the same
// kind of chip as blue.
interface Drop {
  low: number;
  typ: number;
  high: number;
}
const RED_DROP: Drop = { low: 1.6, typ: 1.8, high: 2.5 };
const AMBER_DROP: Drop = { low: 1.7, typ: 2, high: 2.5 };
const BLUE_DROP: Drop = { low: 2.5, typ: 3.2, high: 4 };
const IR_DROP: Drop = { low: 1, typ: 1.2, high: 1.7 };
const LED_DROPS: Record<string, Drop> = {
  red: RED_DROP,
  orange: AMBER_DROP,
  amber: AMBER_DROP,
  yellow: AMBER_DROP,
  green: { low: 1.7, typ: 2.1, high: 4.1 },
  blue: BLUE_DROP,
  white: BLUE_DROP,
  'warm white': BLUE_DROP,
  uv: BLUE_DROP,
  violet: BLUE_DROP,
  purple: BLUE_DROP,
  pink: BLUE_DROP,
  ir: IR_DROP,
  infrared: IR_DROP,
};
const ANY_LED: Drop = { low: 1, typ: 2, high: 4.1 };
// The colour of an LED from its value: "red", or a colour word in a longer value ("white led",
// "5mm blue", "green (pure)"). Undefined for no colour word, and for words of colours with
// different voltages ("rgb", "red/green"), which may be any of them.
const COLOUR_WORDS = new RegExp(`\\b(${Object.keys(LED_DROPS).sort((a, b) => b.length - a.length).join('|')})\\b`, 'g');
function colourOf(value: string | undefined): string | undefined {
  // "Infra-red" is infrared, not red.
  const text = (value ?? '').trim().toLowerCase().replace(/\binfra[\s-]?red\b/g, 'infrared');
  if (Object.hasOwn(LED_DROPS, text)) return text;
  const words = [...text.matchAll(COLOUR_WORDS)].map((m) => m[1]);
  return words.length && words.every((w) => LED_DROPS[w] === LED_DROPS[words[0]]) ? words[0] : undefined;
}
const ledDrop = (value: string | undefined): Drop => LED_DROPS[colourOf(value) ?? ''] ?? ANY_LED;

// A standard 5 mm LED is made for about 20 mA, and its datasheet allows 25 to 30 mA at most for a
// steady current (absolute maximum rating). Below about 0.1 mA it looks off in a lit room, or
// glows only very faintly.
const LED_MILLIAMPS = 20;
const LED_MOST_MILLIAMPS = 30;
const LED_LEAST_MILLIAMPS = 0.1;
// For the least current an LED can get: resistors up to 5 % above their value, and the LED's own
// resistance, which at high currents adds up to about 20 ohms for a 5 mm LED. Above the 20 mA its
// voltage is given for, that resistance is what makes the voltage grow with the current.
const RESISTOR_TOLERANCE = 0.05;
const LED_OHMS = 20;
// A resistor is only worked out for an LED with at least this much of the supply left across it:
// with less, the current hangs on how far the LED's own voltage is from its typical one.
const SPARE_VOLTS = 1;
// The current the resistor named for a dim LED gives it; named only for an output that can give that
// much.
const BRIGHT_MILLIAMPS = 10;
// The most a controller board's pin gives way under load, as a resistance in series: an ATmega328P's
// pin falls at most 0.8 V short of 5 V giving 20 mA, and at most 0.9 V above ground taking 20 mA
// (40 and 45 Ω; Microchip ATmega328P datasheet, DC characteristics); an ESP32's falls less.
const BOARD_PIN_OHMS = 50;

// The resistor values sold in every kit (the E12 series), in one decade.
const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2, 10];
// A number as the messages say it: to a hundredth at most, so that 5 V less 3.3 V reads 1.7 and not
// 1.7000000000000002, and never -0. Every voltage, current and power said goes through it.
const volts = (v: number): string => String(Math.round(v * 100) / 100 || 0);
const signed = (v: number): string => (v === 0 ? '0 V' : `${v > 0 ? '+' : ''}${volts(v)} V`);
// The kit value at or above these ohms (`up`), or nearest to them.
function kitOhms(ohms: number, up: boolean): number {
  const decade = 10 ** Math.floor(Math.log10(ohms));
  const values = E12.map((x) => Number((x * decade).toPrecision(2)));
  if (up) return values.find((x) => x >= ohms * 0.999)!;
  return values.reduce((a, b) => (Math.abs(Math.log(b / ohms)) < Math.abs(Math.log(a / ohms)) ? b : a));
}
// The kit resistor that lets about `milliamps` through with `spare` volts across it, where that can
// be said: with at least SPARE_VOLTS across it, and 10 Ω or more. Otherwise undefined.
function resistorFor(spare: number, milliamps: number, up: boolean): number | undefined {
  if (!(Math.round(spare * 1000) >= SPARE_VOLTS * 1000) || !(milliamps > 0)) return undefined;
  const ohms = spare / (milliamps / 1000);
  return Number.isFinite(ohms) && ohms >= 10 ? kitOhms(ohms, up) : undefined;
}

// The coil voltages relays are sold with, and the voltages buzzers are sold for. Another one is
// named only when it is one of these, give or take a tenth.
const USUAL_VOLTS = [3, 5, 6, 9, 12, 24];
const usualVolts = (v: number): number | undefined => USUAL_VOLTS.find((x) => Math.abs(v - x) <= x * 0.1);
// Names in the order a person reads them: U2 before U10, pin 3 before pin 11.
const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

// The 555 timers in a chip, each by the start of its pin names: '' for a 555, '1' and '2' (or '1 '
// and '2 ') for the two in a 556.
const timersOf = (entry: CatalogEntry): string[] =>
  entry.family
    ? []
    : entry.pins.flatMap((p) => {
        const m = /^(\d ?)?DISCH$/.exec(p.name);
        return m && entry.pins.some((x) => x.name === `${m[1] ?? ''}THRES`) ? [m[1] ?? ''] : [];
      });
// Bipolar 555s. At the 100 to 200 mA their output can give, its voltage falls up to about 2.5 V
// short of the supply or of ground (TI NE555 and NE556 datasheets, high- and low-level output
// voltage); 3 V leaves room. A CMOS 555's output gives much less current, which can't be told.
const BIPOLAR_TIMERS = new Set(['NE555P', 'NE556N']);
const TIMER_DROP = 3;
// Typically, high, at the tens of milliamps an LED takes, it gives about 1.5 V less than its supply;
// low, next to nothing above ground. The TI NE555 datasheet's high-level output voltage table gives
// only a typical 1.7 V less at 100 mA (13.3 V on 15 V); that it is a little less at tens of
// milliamps is read off its typical curve (figure 5-4), not a table value.
const TIMER_HIGH_DROP = 1.5;

// Logic chips, 74 and 4000 series, whose outputs drive their wire high and low. Not those whose
// outputs can be switched off (3-state) or only pull down, which their description says, nor these,
// where only the datasheet does: the outputs of a 74HC595 are 3-state, those of a 74LS48 have
// pull-up resistors inside, and phase comparator II of a 4046 is 3-state. Of a 74HC595, QA to QH
// are switched off only while OE' is high: with OE' on ground, as it usually is, they drive both
// ways, and QH' always does (TI SCLS041), which driveOf tells.
const LOGIC_GATES = new Set<string>(['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'buffer']);
const NOT_PUSH_PULL = new Set(['SN74HC595N', 'SN74LS48N', 'CD4046BE', 'CD74HC4046AE']);
const SHIFT_REGISTER_595 = 'SN74HC595N';
const isLogic = (e: CatalogEntry): boolean =>
  !e.family &&
  !e.openOutput &&
  !NOT_PUSH_PULL.has(e.id) &&
  (LOGIC_GATES.has(e.gate ?? '') || /^(SN74|CD74|DM74|CD4\d)/.test(e.partNumber)) &&
  !/3-state|tri-state|open[- ](collector|drain)/i.test(e.description);
// 4000-series outputs give only a few milliamps, so one shorted wears the chip rather than burning
// it at once. Not from 10 V up: there a shorted output takes tens of milliamps typically (TI
// CD4000B-series output drive figures) at most of the supply voltage, far more than the 100 mW each
// output transistor may turn into heat.
const isWeakLogic = (e: CatalogEntry): boolean => /^CD4\d/.test(e.partNumber);
const WEAK_LOGIC_BELOW_VOLTS = 10;
// 4000-series chips made to light LEDs straight from their outputs, which are not weak there: the
// CD4511, a decoder for common cathode LED displays (its catalog description), whose segment
// outputs are bipolar transistors that give up to 25 mA each (TI CD4511B datasheet). The other
// decoders and counters with 7-segment outputs (CD4026, CD4033) have ordinary CMOS outputs, and the
// CD4543 is made for LCDs.
const LED_DRIVERS = new Set(['CD4511BE']);

// Drivers with a diode inside for each output, from its output to the COM pin: with COM on the
// supply of a relay coil the driver switches, the coil needs no diode of its own. The catalog says
// so only in words ("with clamp diodes"), so the parts are listed here, by catalog id, with the
// name of that pin.
const CLAMPED: Record<string, string> = { ULN2003AN: 'COM', ULN2004AN: 'COM', ULN2803A: 'COMMON', TBD62083APG: 'COMMON' };
// Half-H drivers with a diode inside from each output up to their motor supply pin and one down to
// ground (L293D: "with clamp diodes" in its catalog description; the L293 without a D and the
// SN754410 are not listed). A coil between an output and that supply pin, ground or another output
// of the chip needs no diode of its own.
const CLAMPED_BOTH: Record<string, string> = { L293DNE: 'VCC2' };

// Chips with more than one supply pin, and the pin their catalog limits are for, from their
// datasheets: an IR2110's 10 to 20 V is for VCC to COM, not its logic supply VDD; an SG3525's 8 to
// 35 V for VCC, not VC, the supply of its output stage; each op-amp of an LM747 has a V+ pin of its
// own, and both share the same limit. Any other chip with several supply pins, such as an L293D
// (logic and motor supply), has its supply voltage checked on none of them.
const RATED_SUPPLY: Record<string, { pins: string[]; ground?: string }> = {
  IR2110PBF: { pins: ['VCC'], ground: 'COM' },
  SG3525AN: { pins: ['VCC'], ground: 'Ground' },
  LM747CN: { pins: ['V+ A', 'V+ B'] },
};

// Chips whose rated supply is from their supply pin to their negative supply pin, not to their
// ground pin: a CD4051B's 20 V most is from VDD to VEE (TI SCHS047, absolute maximum ratings). Any
// other chip with both a ground and a negative supply pin, such as a 74HC4051, is rated from its
// supply pin to its ground pin, and what its negative supply may be isn't in the catalog.
const RATED_TO_NEGATIVE = new Set(['CD4051BE', 'CD4052BE', 'CD4053BE']);

// The voltages of the 1N4728A to 1N4764A (1 W) zeners, in the order of their numbers: the standard
// part numbering of that series, which every maker of it uses.
const ZENER_1N47 = [3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1, 10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91, 100];
// And those of the 1N5221B to 1N5257B (500 mW) zeners.
const ZENER_1N52 = [2.4, 2.5, 2.7, 2.8, 3, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6, 6.2, 6.8, 7.5, 8.2, 8.7, 9.1, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 25, 27, 28, 30, 33];

// How far a zener's voltage may be from the one it is sold as: 5 % for the 1N47xxA (Vishay 85816),
// 1N52xxB (onsemi 1N5221B/D) and BZX..C series kept in a lab.
const ZENER_TOLERANCE = 0.05;

// A zener's voltage as written: "12V", "5.1 V", "5V1", "BZX55C5V1", "BZX79-C12", just "12", or a
// part number of the 1N47xx or 1N52xx series ("1N4742A" is 12 V). Undefined for anything else.
export function zenerVolts(value: string | undefined): number | undefined {
  const text = (value ?? '').trim().replace(',', '.');
  const series = /^1N(47|52)(\d\d)[A-D]?$/i.exec(text);
  if (series) return series[1] === '47' ? ZENER_1N47[Number(series[2]) - 28] : ZENER_1N52[Number(series[2]) - 21];
  // BZX55, BZX79, BZX85 and BZV55: the tolerance letter, then the voltage.
  const bz = /^BZ[XV]\d\d-?[A-D](\d+)(?:V(\d+))?$/i.exec(text);
  if (bz) return Number(bz[2] ? `${bz[1]}.${bz[2]}` : bz[1]);
  const split = /(\d+)V(\d+)$/i.exec(text);
  if (split) return Number(`${split[1]}.${split[2]}`);
  const m = /^(\d+(?:\.\d+)?)\s*V?$/i.exec(text);
  return m ? Number(m[1]) : undefined;
}

// The two legs a switching transistor passes current between.
const SWITCHED: Partial<Record<Family, Record<string, string>>> = { transistor: { C: 'E', E: 'C' }, mosfet: { D: 'S', S: 'D' } };

type Net = Circuit['nets'][number];
type NetOf = (pin: string) => Net | undefined;

type Parts = Map<string, Circuit['parts'][number]>;

// The parts of a circuit by their names, and the wire of each pin: the first part or wire of a name
// or pin, as a search in the order they are listed finds it, without searching each time.
function partsByRef(c: Circuit): Parts {
  const parts: Parts = new Map();
  for (const p of c.parts) if (!parts.has(p.ref)) parts.set(p.ref, p);
  return parts;
}
function netsByPin(c: Circuit): NetOf {
  const nets = new Map<string, Net>();
  for (const n of c.nets) for (const p of n.pins) if (!nets.has(p)) nets.set(p, n);
  return (pin) => nets.get(pin);
}

// The supply voltages a leg reaches through resistors, switches and pots, or undefined when
// anything else is on the way (a chip, a transistor, a board pin). `besides`: one leg of a part
// whose other leg is followed, for asking which way round the part goes. Then a relay's coil passes
// current too, an output that only pulls down (an open collector) leads to its chip's ground pin,
// and the wire of that leg is not followed: what reaches it there is the part's own other side.
//
// Switches and buttons count as closed, which is the most a leg can reach: opened, it reaches some
// of the same supplies or none. `open`: they count as open, and a leg reaches nothing through them.
function reachFrom(parts: Parts, catalog: Catalog, netOf: NetOf, voltsOf: (pin: string) => number | undefined, start: string, besides?: string, open = false): number[] | undefined {
  const seen = new Set<string>();
  const volts = new Set<number>();
  const other = besides ? netOf(besides) : undefined;
  if (other) seen.add(other.name);
  const walk = (from: string): boolean => {
    const net = netOf(from);
    if (!net || seen.has(net.name)) return true;
    seen.add(net.name);
    const v = voltsOf(from);
    if (v !== undefined) {
      volts.add(v);
      return true;
    }
    return net.pins.every((p) => {
      if (p === from) return true;
      const part = parts.get(p.slice(0, p.indexOf('.')));
      // A capacitor passes no steady current.
      if (part?.kind === 'capacitor' || part?.kind === 'capacitor-polarized') return true;
      const entry = part?.part ? catalog.entry(part.part) : undefined;
      if (open && entry?.family && SWITCHES.has(entry.family)) return true;
      const leg = p.slice(p.indexOf('.') + 1);
      if (besides && entry) {
        const pin = entry.pins.find((x) => x.name === leg);
        const ground = entry.pins.find((x) => x.type === 'ground');
        if (entry.openOutput && pin?.type === 'output') return !!ground && walk(`${part!.ref}.${ground.name}`);
        if (entry.family === 'relay' && /^COIL[12]$/.test(leg)) return walk(`${part!.ref}.${leg === 'COIL1' ? 'COIL2' : 'COIL1'}`);
      }
      const legs = part && PASSES.has(part.kind) ? GENERIC_PINS[part.kind]! : entry?.family && THROUGH.has(entry.family) ? entry.pins.map((x) => x.name) : undefined;
      return !!legs && legs.every((l) => `${part!.ref}.${l}` === p || walk(`${part!.ref}.${l}`));
    });
  };
  return walk(start) && volts.size ? [...volts] : undefined;
}

// LEDs that can never light as they are drawn and could turned round: whatever their anode leads to
// is never higher than what their cathode leads to, and the other way round it can be (cw1-13: an
// LED whose anode goes through a resistor to an open-collector output, and its cathode to a relay
// coil on +12 V, read the wrong way round). A plain diode is left alone: one across a relay coil is
// meant to stand the other way.
export function unlitLeds(drawn: Circuit, catalog: Catalog): { ref: string; anode: number; cathode: number }[] {
  const c = withBoardPower(finiteSupplies(drawn), catalog);
  const netOf = netsByPin(c);
  const parts = partsByRef(c);
  const voltsOf = (pin: string) => {
    const net = netOf(pin);
    return net ? c.supplies.find((s) => s.net === net.name)?.volts : undefined;
  };
  return c.parts.flatMap((p) => {
    if (p.kind !== 'led') return [];
    const [a, k] = [`${p.ref}.A`, `${p.ref}.K`];
    const up = reachFrom(parts, catalog, netOf, voltsOf, a, k);
    const down = reachFrom(parts, catalog, netOf, voltsOf, k, a);
    if (!up || !down || Math.max(...up) > Math.min(...down) || Math.max(...down) <= Math.min(...up)) return [];
    return [{ ref: p.ref, anode: Math.max(...up), cathode: Math.min(...down) }];
  });
}

// What regulators put on their output wires that are not supplies: volts, or undefined for one
// that can be set. Where two or more share a wire, the voltage they agree on, or undefined where
// they don't; `joined` has those with different voltages, each named with what it makes, in the
// order of their names, so that nothing hangs on the order the parts are listed in.
interface Joined {
  net: string;
  regulators: { ref: string; partNumber: string; volts?: number }[];
}
function regulatorOutputs(c: Circuit, catalog: Catalog, netOf: NetOf): { made: Map<string, number | undefined>; joined: Joined[] } {
  const on = new Map<string, Joined['regulators']>();
  for (const p of [...c.parts].sort((x, y) => byName(x.ref, y.ref))) {
    const entry = p.part ? catalog.entry(p.part) : undefined;
    const net = entry?.family === 'regulator' ? netOf(`${p.ref}.${entry.pins.find((x) => x.type === 'output')?.name}`) : undefined;
    if (!net || c.supplies.some((s) => s.net === net.name)) continue;
    on.set(net.name, [...(on.get(net.name) ?? []), { ref: p.ref, partNumber: entry!.partNumber, volts: entry!.outputVolts }]);
  }
  const made = new Map<string, number | undefined>();
  const joined: Joined[] = [];
  for (const [net, regulators] of on) {
    const all = new Set(regulators.map((r) => r.volts));
    made.set(net, all.size === 1 ? regulators[0].volts : undefined);
    if (new Set(regulators.flatMap((r) => (r.volts === undefined ? [] : [r.volts]))).size > 1) joined.push({ net, regulators });
  }
  return { made, joined };
}

// Supplies whose voltage is a number. One of Infinity or NaN volts, which only a program can give,
// says nothing that can be checked, and is left out.
const finiteSupplies = (c: Circuit): Circuit => (c.supplies.every((s) => Number.isFinite(s.volts)) ? c : { ...c, supplies: c.supplies.filter((s) => Number.isFinite(s.volts)) });

// Zeners straight across a supply the way they break down, whose voltage can't be read from their
// value: whether they take too much current there can't be checked (ZENER_NO_RESISTOR leaves them
// alone), so the list of what was not checked names them.
export function unreadZeners(drawn: Circuit, catalog: Catalog): string[] {
  const c = withBoardPower(finiteSupplies(drawn), catalog);
  const netOf = netsByPin(c);
  const { made } = regulatorOutputs(c, catalog, netOf);
  const voltsOf = (pin: string) => {
    const net = netOf(pin);
    return net ? (c.supplies.find((s) => s.net === net.name)?.volts ?? made.get(net.name)) : undefined;
  };
  return c.parts.flatMap((p) => {
    const [va, vk] = [voltsOf(`${p.ref}.A`), voltsOf(`${p.ref}.K`)];
    return p.kind === 'zener' && zenerVolts(p.value) === undefined && va !== undefined && vk !== undefined && vk > va ? [p.ref] : [];
  });
}

// Names: what the parts are called in the findings, which the circuit itself says.
export function electricalChecks(given: Circuit, catalog: Catalog, names: Names = namesOf(given, catalog)): CheckResult[] {
  const found = checksOf(given, catalog, names);
  return names.on ? found.map((x) => ({ ...x, message: names.in(x.message) })) : found;
}

function checksOf(given: Circuit, catalog: Catalog, names: Names): CheckResult[] {
  const drawn = finiteSupplies(given);
  // A wire joined to a controller board's 5 V or ground pin is a supply, drawn as one or not.
  const c = withBoardPower(drawn, catalog);
  // A module's pins are what its jumpers make them.
  const places = jumperPlaces(drawn, catalog);
  const out: CheckResult[] = [];
  const onDriver = new Set(directJoins(drawn, catalog).filter((d) => d.joins.some((j) => j.row)).map((d) => d.joins[0].from.split('.')[0]));
  // Modules told to go to a board's lower supply, which is all their guides allow: that they get too much
  // is said by that.
  const movedDown = new Set<string>();
  // Said first: a danger to the student, not to a part.
  const power = powerOf(drawn) ?? mainsAtRelay();
  if (power) out.push({ severity: 'danger', code: power.is === 'mains' ? 'MAINS' : 'HIGH_VOLTAGE', message: powerWarning(power), refs: [] });
  const netOf = netsByPin(c);
  const parts = partsByRef(c);
  const { made, joined } = regulatorOutputs(c, catalog, netOf);
  const voltsOf = (pin: string) => {
    const net = netOf(pin);
    return net ? (c.supplies.find((s) => s.net === net.name)?.volts ?? made.get(net.name)) : undefined;
  };
  // On a supply itself, not on a regulator's output.
  const supplyAt = (pin: string) => {
    const net = netOf(pin);
    return net ? c.supplies.find((s) => s.net === net.name)?.volts : undefined;
  };
  const hasResistor = (pin: string) => {
    const net = netOf(pin);
    if (!net) return false;
    return net.pins.some((p) => {
      const ref = p.split('.')[0];
      return parts.get(ref)?.kind === 'resistor';
    });
  };
  const partOf = (pin: string) => parts.get(pin.slice(0, pin.indexOf('.')));
  const legOf = (pin: string) => pin.slice(pin.indexOf('.') + 1);
  // The LEDs in a row with this one, from the anode end: joined cathode to anode by wires with
  // nothing else on them.
  const inRow = (ref: string): string[] => {
    const leds = [ref];
    for (const [from, to] of [['A', 'K'], ['K', 'A']] as const) {
      for (let at = ref; ; ) {
        const net = netOf(`${at}.${from}`);
        const next = net && net.pins.length === 2 && voltsOf(net.pins[0]) === undefined ? net.pins.find((p) => p !== `${at}.${from}`) : undefined;
        const part = next ? partOf(next) : undefined;
        if (!part || part.kind !== 'led' || legOf(next!) !== to || leds.includes(part.ref)) break;
        at = part.ref;
        if (from === 'A') leds.unshift(at);
        else leds.push(at);
      }
    }
    return leds;
  };
  // A 555 timer of a chip (`t`, as timersOf gives it) is in use when its output, discharge, trigger
  // or threshold pin is wired: a 556 whose other timer isn't needed may have its RESET on ground and
  // nothing else. Held: its RESET is on the chip's ground, so it never runs.
  const timerPin = (entry: CatalogEntry, t: string, name: string) => entry.pins.find((x) => x.name === `${t}${name}`);
  const timerUsed = (ref: string, entry: CatalogEntry, t: string): boolean =>
    ['OUT', 'DISCH', 'TRIG', 'THRES'].some((n) => {
      const p = timerPin(entry, t, n);
      return !!p && (!!netOf(`${ref}.${p.name}`) || openEnds.has(`${ref}.${p.name}`));
    });
  const timerHeld = (ref: string, entry: CatalogEntry, t: string): boolean => {
    const [reset, ground] = [timerPin(entry, t, 'RESET'), entry.pins.find((x) => x.type === 'ground')];
    const vg = ground && voltsOf(`${ref}.${ground.name}`);
    return !!reset && !!netOf(`${ref}.${reset.name}`) && vg !== undefined && voltsOf(`${ref}.${reset.name}`) === vg;
  };
  // A light sensor in the circuit: an LED of no colour beside it may be an infrared one.
  const sensesLight = c.parts.some((p) => p.kind === 'photodiode' || p.kind === 'phototransistor' || /infrared|\bIR\b|photo|light/i.test((p.part && catalog.entry(p.part)?.description) || ''));
  // The least voltage at which an LED of this colour lights at all. One of no colour is taken to be
  // one that is seen, red the lowest of those, unless it may be an infrared one.
  const lightsFrom = (value: string | undefined): number => LED_DROPS[colourOf(value) ?? '']?.low ?? (sensesLight ? IR_DROP.low : RED_DROP.low);
  const mayBeInfrared = (ref: string): boolean => {
    const colour = colourOf(parts.get(ref)?.value);
    return colour === 'ir' || colour === 'infrared' || (!colour && sensesLight);
  };
  const openEnds = new Set(c.terminals?.map((t) => t.pin));
  // The supplies drawn, batteries among them, not the wires a board's power pins make supplies.
  const drawnSupplies = new Set(batteriesOf(drawn, catalog).circuit.supplies.map((s) => s.net));
  // A power pin with no wire at all, with only a name (V+, and nothing there gives it a voltage), or
  // with a wire only to other pins of its own part: "none", "name" or "self". A pin on a wire that
  // goes on somewhere is wired, whatever its voltage: a rail named V+ or VCC with none printed, a
  // battery without its voltage yet, a part we don't know or a transistor feeding it. Only the
  // voltage isn't known there, and that is not a mistake in the circuit.
  const unwired = (pin: string): Loose | undefined => {
    if (voltsOf(pin) !== undefined) return undefined;
    const net = netOf(pin);
    if (!net) return openEnds.has(pin) ? 'name' : 'none';
    if (openEnds.has(pin)) return undefined;
    const ref = pin.slice(0, pin.indexOf('.'));
    return net.pins.every((p) => p.slice(0, p.indexOf('.')) === ref && !openEnds.has(p)) ? 'self' : undefined;
  };
  // A pin that pushes current into its wire by itself: a chip's output that drives both ways, or a
  // controller board's pin. An output that only pulls down (a comparator's, a 555's discharge pin)
  // passes on what a resistor lets through.
  const drives = (pin: string): boolean => {
    const entry = partOf(pin)?.part ? catalog.entry(partOf(pin)!.part!) : undefined;
    const type = entry?.pins.find((x) => x.name === legOf(pin))?.type;
    if (entry?.family === 'controller') return type === 'input-output' || type === 'output';
    return !!entry && !entry.family && !entry.openOutput && type === 'output' && !/^DIS(CH)?\d*$/i.test(legOf(pin));
  };
  // The legs at the far end of a part the same current flows through: another LED or diode in a
  // row, a switch, or a transistor between its collector and emitter.
  const farLegs = (pin: string): string[] => {
    const part = partOf(pin);
    if (!part) return [];
    const leg = legOf(pin);
    if (part.kind === 'led' || part.kind === 'diode' || part.kind === 'zener' || part.kind === 'photodiode' || part.kind === 'lamp' || part.kind === 'inductor') {
      return GENERIC_PINS[part.kind]!.filter((x) => x !== leg).map((x) => `${part.ref}.${x}`);
    }
    const entry = part.part ? catalog.entry(part.part) : undefined;
    if (entry?.family && THROUGH.has(entry.family)) return entry.pins.filter((x) => x.name !== leg).map((x) => `${part.ref}.${x.name}`);
    // A transistor drawn without a part number still has its legs by name.
    const family = entry?.family ?? unnamedFamily(part.part);
    const other = family ? SWITCHED[family]?.[leg] : undefined;
    return other ? [`${part.ref}.${other}`] : [];
  };
  // Does the current through this leg have to go through a resistor? Its wire has one (a
  // photoresistor or thermistor too), and nothing there drives the wire straight, or the wire
  // leads on through parts in a row to one that has. A leg on a named open end can't be told, so
  // it counts as limited.
  const RESISTORS = new Set<PartKind | undefined>(['resistor', 'photoresistor', 'thermistor']);
  // A part that may well limit the current, which can't be told: a JFET, which with its gate on its
  // source lets through a set current, or a part that isn't in the catalog.
  const unknownLimit = (pin: string): boolean => {
    const part = partOf(pin);
    if (part?.kind !== 'ic') return false;
    const entry = part.part ? catalog.entry(part.part) : undefined;
    const family = entry?.family ?? unnamedFamily(part.part);
    return family === 'jfet' || (!entry && family === undefined);
  };
  // The family of a transistor-like part, with a part number or without.
  const familyOf = (pin: string): Family | undefined => {
    const part = partOf(pin);
    return part?.part ? (catalog.entry(part.part)?.family ?? unnamedFamily(part.part)) : undefined;
  };
  // The collector or drain of the output transistor of a current mirror, which sets the current
  // through it by itself: its base or gate is on the wire of another transistor of its kind wired
  // as a diode (base or gate on its own collector or drain), and both emitters or sources are on
  // one wire.
  const mirrorOut = (pin: string): boolean => {
    const part = partOf(pin);
    const family = familyOf(pin);
    const legs = family === 'transistor' ? ['C', 'B', 'E'] : family === 'mosfet' ? ['D', 'G', 'S'] : undefined;
    if (!part || !legs || legOf(pin) !== legs[0]) return false;
    const [control, end] = [netOf(`${part.ref}.${legs[1]}`), netOf(`${part.ref}.${legs[2]}`)];
    const polarity = part.part ? catalog.entry(part.part)?.polarity : undefined;
    if (!control || !end || control === netOf(pin)) return false;
    return control.pins.some((p) => {
      const other = partOf(p);
      if (!other || other.ref === part.ref || legOf(p) !== legs[1] || familyOf(p) !== family) return false;
      const theirs = other.part ? catalog.entry(other.part)?.polarity : undefined;
      return theirs === polarity && netOf(`${other.ref}.${legs[0]}`) === control && netOf(`${other.ref}.${legs[2]}`) === end;
    });
  };
  // `via`: the transistors the current is followed through, where it isn't limited.
  const limited = (pin: string, seen = new Set<string>(), via?: Set<string>): boolean => {
    const net = netOf(pin);
    if (openEnds.has(pin) || net?.pins.some((p) => openEnds.has(p))) return true;
    if (!net || seen.has(net.name) || voltsOf(pin) !== undefined) return false;
    seen.add(net.name);
    const others = net.pins.filter((p) => p !== pin);
    if (others.some(drives)) return false;
    if (others.some((p) => RESISTORS.has(partOf(p)?.kind) || unknownLimit(p) || mirrorOut(p))) return true;
    return others.some((p) => {
      const far = farLegs(p);
      const family = familyOf(p);
      if (far.length && family && SWITCHED[family]) via?.add(partOf(p)!.ref);
      return far.some((q) => limited(q, seen, via));
    });
  };

  // The supply voltages a leg reaches through resistors, switches and pots, or undefined when
  // anything else is on the way (a chip, a transistor, a board pin): then it can't be told.
  // `open`: with every switch and button open.
  const reach = (start: string, open = false): number[] | undefined => reachFrom(parts, catalog, netOf, voltsOf, start, undefined, open);

  const entryOf = (pin: string): CatalogEntry | undefined => onBoard(partOf(pin), catalog, places);
  const pinOf = (pin: string) => entryOf(pin)?.pins.find((x) => x.name === legOf(pin));
  // A chip's pin as the messages name it: "U1 pin 3 (OUT)". A board's pins by their name alone.
  const chipPin = (pin: string): string => {
    const p = pinOf(pin);
    if (!p) return pin;
    const ref = pin.slice(0, pin.indexOf('.'));
    return entryOf(pin)?.family === 'controller' ? `${ref} pin ${p.name}` : `${ref} ${pinSaid(entryOf(pin)!, p, partOf(pin)?.labels)}`;
  };
  // An input of a chip, which takes no current worth counting.
  const chipInput = (pin: string): boolean => !entryOf(pin)?.family && pinOf(pin)?.type === 'input';
  // Every supply voltage there is. With a battery whose voltage isn't known yet, no wire can be
  // said to stay between the lowest and the highest.
  const rails = [...c.supplies.map((s) => s.volts), ...[...made.values()].filter((v): v is number => v !== undefined)];
  const [lowest, highest] = [Math.min(...rails), Math.max(...rails)];
  const bounded = rails.length > 0 && !c.parts.some((p) => p.kind === 'battery');

  // An output that holds its wire high or low by itself, and the voltages it goes between: a logic
  // chip's output, a 555's, an op-amp's, or a pin of a controller board. `strong`: it gives enough
  // current to burn itself out against a supply or another output. `drop`: how far short of its
  // supply or ground it may fall at a hundred milliamps or more, where that is known. `highDrop`:
  // how far short of its supply it typically is when high, at the current of an LED. `most`: the
  // most current the catalog says it gives. `weak`: it gives only a few milliamps.
  interface Drive {
    pin: string;
    label: string;
    low?: number;
    high?: number;
    strong: boolean;
    drop?: number;
    highDrop?: number;
    most?: number;
    weak?: boolean;
    // A controller board's pin.
    board?: boolean;
  }
  // An output of a 74HC595 that drives both ways: QH' always, QA to QH while OE' is on the chip's
  // ground.
  const pushPull595 = (ref: string, entry: CatalogEntry, name: string): boolean => {
    if (entry.id !== SHIFT_REGISTER_595) return false;
    if (name === "QH'") return true;
    const [oe, ground] = [netOf(`${ref}.OE'`), netOf(`${ref}.GND`)];
    const vg = voltsOf(`${ref}.GND`);
    return /^Q[A-H]$/.test(name) && !!oe && (oe === ground || (vg !== undefined && voltsOf(`${ref}.OE'`) === vg));
  };
  const driveOf = (pin: string): Drive | undefined => {
    const entry = entryOf(pin);
    const p = pinOf(pin);
    if (!entry || !p) return undefined;
    const ref = pin.slice(0, pin.indexOf('.'));
    if (entry.family === 'controller') {
      // Its signal pins go between ground and the voltage it works at: 3.3 V on a board whose pins
      // take no more, else the highest it gives out.
      if ((p.type !== 'output' && p.type !== 'input-output') || p.volts !== undefined || p.reserved) return undefined;
      const ground = entry.pins.find((x) => x.type === 'ground');
      const top = entry.limits?.pinMaxVolts;
      const levels = entry.pins.flatMap((x) => (x.volts !== undefined && (top === undefined || x.volts <= top) ? [x.volts] : []));
      if (!ground || voltsOf(`${ref}.${ground.name}`) !== 0 || !levels.length) return undefined;
      const most = entry.limits?.outputMilliamps;
      return { pin, label: chipPin(pin), low: 0, high: Math.max(...levels), strong: false, most, weak: most !== undefined && most < BRIGHT_MILLIAMPS, board: true };
    }
    if (entry.family || entry.openOutput || p.type !== 'output') return undefined;
    const timer = timersOf(entry).some((t) => p.name === `${t}OUT`);
    const opamp = entry.gate === 'opamp';
    if (!timer && !opamp && !pushPull595(ref, entry, p.name) && (!isLogic(entry) || /φ|OSC/i.test(p.name))) return undefined;
    const at = (types: string[]) => entry.pins.filter((x) => types.includes(x.type)).map((x) => voltsOf(`${ref}.${x.name}`));
    const [tops, bottoms] = [at(['supply']), at(['ground', 'negative-supply'])];
    const known = (vs: (number | undefined)[]) => vs.length > 0 && vs.every((v) => v !== undefined);
    const [high, low] = known(tops) && known(bottoms) ? [Math.max(...(tops as number[])), Math.min(...(bottoms as number[]))] : [undefined, undefined];
    const ranged = high !== undefined && low !== undefined && high > low;
    // A 4000-series chip's outputs are weak below 10 V, and where its supply isn't known.
    const weakHere = isWeakLogic(entry) && !(ranged && high - low >= WEAK_LOGIC_BELOW_VOLTS);
    return {
      pin,
      label: chipPin(pin),
      ...(ranged ? { low, high } : {}),
      strong: timer ? BIPOLAR_TIMERS.has(entry.id) : !opamp && !weakHere,
      ...(timer && BIPOLAR_TIMERS.has(entry.id) ? { drop: TIMER_DROP, highDrop: TIMER_HIGH_DROP } : {}),
      ...(entry.limits?.outputMilliamps !== undefined ? { most: entry.limits.outputMilliamps } : {}),
      weak: !timer && !opamp && isWeakLogic(entry) && !LED_DRIVERS.has(entry.id),
    };
  };

  // Where a leg of an LED leads through resistors and other LEDs in a row with it, with nothing
  // else on the wires between them: to a supply, to an output that drives its wire, or into the
  // collector or drain of a transistor whose emitter or source is on a supply. Undefined for
  // anything else. `up`: from an anode, so another LED in the row is met at its cathode. `alone`:
  // nothing else but chip inputs takes current from the output at the end.
  interface End {
    low: number;
    high: number;
    volts?: number;
    drive?: Drive;
    // The transistor at the end: "the collector of Q1".
    by?: string;
  }
  interface Row {
    end: End;
    ohms: number;
    resistors: string[];
    leds: string[];
    alone: boolean;
  }
  // `beside`: legs of other LEDs side by side with this one, left out on its wire.
  const row = (pin: string, up: boolean, beside = new Set<string>()): Row | undefined => {
    const resistors: string[] = [];
    const leds: string[] = [];
    let ohms = 0;
    let from = pin;
    const done = (end: End, alone = true): Row => ({ end, ohms, resistors, leds, alone });
    for (let step = 0; step < 8; step++) {
      const net = netOf(from);
      if (!net) return undefined;
      const v = voltsOf(from);
      if (v !== undefined) return done({ low: v, high: v, volts: v });
      if (net.pins.some((p) => openEnds.has(p))) return undefined;
      const others = net.pins.filter((p) => p !== from && !beside.has(p));
      const drivers = others.flatMap((p) => driveOf(p) ?? []);
      if (drivers.length > 1) return undefined;
      if (drivers.length === 1) {
        const d = drivers[0];
        if (d.low === undefined || d.high === undefined) return undefined;
        return done({ low: d.low, high: d.high, drive: d }, others.every((p) => p === d.pin || chipInput(p)));
      }
      if (others.length !== 1) return undefined;
      const [next] = others;
      const part = partOf(next);
      const entry = entryOf(next);
      if (part && entry && (entry.family === 'transistor' || entry.family === 'mosfet')) {
        // Its collector or drain only goes down to its emitter or source (an NPN, an N-channel),
        // or up to it, and no further than the supplies reach.
        const [main, end, control, word] = entry.family === 'transistor' ? ['C', 'E', 'B', 'collector'] : ['D', 'S', 'G', 'drain'];
        const ve = voltsOf(`${part.ref}.${end}`);
        if (!bounded || legOf(next) !== main || ve === undefined || !netOf(`${part.ref}.${control}`)) return undefined;
        const sinks = entry.polarity === 'npn' || entry.polarity === 'n';
        return done({ low: sinks ? ve : lowest, high: sinks ? highest : ve, by: `the ${word} of ${part.ref}` });
      }
      if (part?.kind === 'resistor') {
        const r = parseValue(part.value ?? '');
        if (!r || r < 1) return undefined;
        ohms += r;
        resistors.push(part.ref);
        from = `${part.ref}.${legOf(next) === '1' ? '2' : '1'}`;
        continue;
      }
      if (part?.kind === 'led' && legOf(next) === (up ? 'K' : 'A')) {
        leds.push(part.ref);
        from = `${part.ref}.${up ? 'A' : 'K'}`;
        continue;
      }
      return undefined;
    }
    return undefined;
  };

  // LEDs in a row straight from one supply to another, with no resistor in the row. A resistor on a
  // wire between two of them, going on to another part, doesn't limit what flows through the row.
  interface Chain {
    leds: string[];
    top: number;
    bottom: number;
    aside: string[];
  }
  const chains = new Map<string, Chain>();
  {
    // Each LED is a step from the wire of its anode to the wire of its cathode; one with both legs
    // on one wire is none. From all the supplies at once, a search finds for each wire the row of
    // LEDs down to it from a supply that leaves the most voltage there, and against the steps, the
    // row on from it to a supply that needs the least: as a shortest-path search does, it settles
    // each wire once, so the time grows with wires and LEDs, not with the number of rows, which in
    // a charlieplexed display grows faster than any power of its LEDs. A row never goes on through
    // a supply. Through each LED, the best row above and the best row below make the row that
    // takes the most current, and that is the row judged: if it is fine, every other row through
    // that LED is too. Past MAX_LEDS LEDs, far beyond a breadboard, nothing is said.
    const MAX_LEDS = 1000;
    type Step = { ref: string; from: Net; to: Net; mv: number };
    const railOf = (net: Net): number | undefined => c.supplies.find((s) => s.net === net.name)?.volts ?? made.get(net.name);
    const steps: Step[] = [];
    for (const p of c.parts.filter((x) => x.kind === 'led').sort((x, y) => byName(x.ref, y.ref))) {
      const [a, k] = [netOf(`${p.ref}.A`), netOf(`${p.ref}.K`)];
      if (a && k && a !== k) steps.push({ ref: p.ref, from: a, to: k, mv: Math.round(ledDrop(p.value).typ * 1000) });
    }
    // `down`: along the steps, the most millivolts left at each wire; else against them, the
    // least needed. `via`: the LED the best row reaches each wire through.
    const search = (down: boolean) => {
      const best = new Map<Net, number>();
      const via = new Map<Net, Step>();
      const done = new Set<Net>();
      const leaving = new Map<Net, Step[]>();
      for (const s of steps) {
        const at = down ? s.from : s.to;
        leaving.set(at, [...(leaving.get(at) ?? []), s]);
        for (const n of [s.from, s.to]) {
          const v = railOf(n);
          if (v !== undefined) best.set(n, Math.round(v * 1000));
        }
      }
      const better = (x: number, y: number) => (down ? x > y : x < y);
      for (;;) {
        let next: Net | undefined;
        for (const [n, v] of best) {
          if (done.has(n)) continue;
          const w = next && best.get(next)!;
          if (!next || better(v, w!) || (v === w && byName(n.name, next.name) < 0)) next = n;
        }
        if (!next) break;
        done.add(next);
        for (const s of leaving.get(next) ?? []) {
          const to = down ? s.to : s.from;
          if (done.has(to) || railOf(to) !== undefined) continue;
          const v = best.get(next)! + (down ? -s.mv : s.mv);
          if (!best.has(to) || better(v, best.get(to)!)) {
            best.set(to, v);
            via.set(to, s);
          }
        }
      }
      return via;
    };
    if (steps.length <= MAX_LEDS) {
      const [above, below] = [search(true), search(false)];
      // The best row from a wire to a supply: its LEDs from that wire on, and the wires it passes.
      const rowFrom = (net: Net, down: boolean) => {
        const leds: string[] = [];
        const nets: Net[] = [];
        for (let at = net; nets.length <= steps.length; ) {
          const v = railOf(at);
          if (v !== undefined) return { volts: v, rail: at, leds, nets };
          nets.push(at);
          const s = (down ? above : below).get(at);
          if (!s) return undefined;
          leds.push(s.ref);
          at = down ? s.from : s.to;
        }
        return undefined;
      };
      for (const step of steps) {
        const [top, bottom] = [rowFrom(step.from, true), rowFrom(step.to, false)];
        if (!top || !bottom || top.volts <= bottom.volts) continue;
        // A row that meets a wire twice goes round in a loop, which takes no current from a supply.
        const nets = [top.rail, ...top.nets, ...bottom.nets, bottom.rail];
        if (new Set(nets).size < nets.length) continue;
        const leds = [...[...top.leds].reverse(), step.ref, ...bottom.leds];
        const key = [...leds].sort().join(' ');
        if (chains.has(key)) continue;
        const aside = [...top.nets, ...bottom.nets].flatMap((n) => n.pins.flatMap((p) => (RESISTORS.has(partOf(p)?.kind) ? [p.slice(0, p.indexOf('.'))] : [])));
        chains.set(key, { leds, top: top.volts, bottom: bottom.volts, aside: [...new Set(aside)].sort(byName) });
      }
    }
  }
  // Said for an LED, or a row of them, that takes far too much current for certain (more than an
  // LED's absolute maximum through each LED's own resistance, past the most voltage the LEDs can
  // need), or that likely does (more than they typically need). Below that nothing is said here: up
  // to what they typically need, LEDs straight on a supply take a usual current or less, and below
  // the least they need they stay dark, which LED_TOO_LITTLE_VOLTAGE says.
  const chainResults: CheckResult[] = [];
  for (const { leds, top, bottom, aside } of chains.values()) {
    const drops = leds.map((ref) => ledDrop(parts.get(ref)?.value));
    const [typ, high] = [drops.reduce((s, d) => s + d.typ, 0), drops.reduce((s, d) => s + d.high, 0)];
    // In millivolts, so that 3 V less 2.4 V is not a hair over 0.6 V.
    const spare = Math.round((top - bottom) * 1000);
    const sure = spare - Math.round(high * 1000) > leds.length * LED_OHMS * LED_MOST_MILLIAMPS;
    if (!sure && spare <= Math.round(typ * 1000)) continue;
    const who = few(leds);
    const [have, row] = leds.length > 1 ? ['have', 'their row'] : ['has', 'its row'];
    // A resistor on a wire between two of them, which the student may take for the one they need.
    const message = aside.length
      ? `${few(aside)} ${aside.length > 1 ? "don't" : "doesn't"} limit ${who}. Add a resistor in ${row}.`
      : sure
        ? `${who} ${have} no resistor. Add one in series.`
        : `${who} ${have} no resistor and may get too much current. Add one.`;
    chainResults.push({
      severity: sure ? 'danger' : 'warning',
      code: 'LED_ACROSS_SUPPLY',
      message,
      refs: leds,
    });
  }
  const chained = new Set(chainResults.flatMap((x) => x.refs));

  // A transistor leg with no wire can't be meant: on a read schematic it is a wire the read
  // missed. An open end that is named, for a switch or a meter, is wired.
  function openLegs(ref: string, entry: CatalogEntry, pin: (name: string) => string, legs: [string, string][]): void {
    for (const [name, word] of legs) {
      if (!entry.pins.some((p) => p.name === name) || c.terminals?.some((t) => t.pin === pin(name))) continue;
      const net = netOf(pin(name));
      if (net && (net.pins.length > 1 || voltsOf(pin(name)) !== undefined)) continue;
      // A few circuits leave a base open on purpose (a flasher or a noise source that runs on the
      // breakdown of a transistor), so for a base only what is sure is said.
      const message = `The ${word} of ${ref} has no wire. ${name === 'B' ? 'Most circuits need one.' : 'Check your schematic.'}`;
      out.push({ severity: 'warning', code: 'TRANSISTOR_LEG_OPEN', message, refs: [ref] });
    }
  }

  // A transistor that switches straight from one supply to another, with nothing to take the
  // voltage, shorts them when it turns on. One whose base or gate is open, or tied to its emitter
  // or source, stays off. Only where its emitter or source is on the lowest voltage of the circuit
  // (an NPN, an N-channel) or the highest (a PNP, a P-channel), and its collector or drain on a
  // supply on the other side: an emitter on a supply between the two may be the supply it makes,
  // as in a follower that splits a supply into two rails, or one that regulates a supply.
  function acrossSupply(ref: string, entry: CatalogEntry, pin: (name: string) => string, [top, end, control]: [string, string, string]): void {
    if (out.some((x) => x.code === 'TRANSISTOR_UPSIDE_DOWN' && x.refs.includes(ref))) return;
    const [vt, ve] = [supplyAt(pin(top)), supplyAt(pin(end))];
    const held = netOf(pin(control));
    if (vt === undefined || ve === undefined || vt === ve || (!held && !openEnds.has(pin(control))) || held === netOf(pin(end))) return;
    const sinks = entry.polarity === 'npn' || entry.polarity === 'n';
    const sources = entry.polarity === 'pnp' || entry.polarity === 'p';
    if (!bounded || !((sinks && ve === lowest && vt > ve) || (sources && ve === highest && vt < ve))) return;
    // Its collector or drain on a supply between the two, on the same side of ground as its emitter
    // or source, may be the supply it makes: a PNP from +12 V to +5 V passes current to a +5 V rail
    // as the pass transistor of a regulator built from parts does (an NPN from -12 V to -5 V for a
    // negative one). One that switches a supply straight to ground still shorts it.
    if (vt !== 0 && ve !== 0 && Math.sign(vt) === Math.sign(ve) && lowest < vt && vt < highest) return;
    out.push({
      severity: 'danger',
      code: 'TRANSISTOR_ACROSS_SUPPLY',
      message: `${ref} shorts the supply when it turns on. Put its load in between.`,
      refs: [ref],
    });
  }

  function deviceChecks(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    if (entry.family === 'mosfet') {
      const vs = voltsOf(pin('S'));
      const all = c.supplies.map((s) => s.volts);
      const [high, low] = [Math.max(...all), Math.min(...all)];
      const n = entry.polarity === 'n';
      if (vs !== undefined && high > low && vs === (n ? high : low)) {
        out.push({
          severity: 'danger',
          code: 'TRANSISTOR_UPSIDE_DOWN',
          message: `${ref} looks upside down, as its source is on ${signed(vs)}. Check its legs.`,
          refs: [ref],
        });
      }
      if (!netOf(pin('G')) && !c.terminals?.some((t) => t.pin === pin('G'))) {
        out.push({ severity: 'warning', code: 'INPUT_FLOATING', message: `The gate of ${ref} has no wire. Check your schematic.`, refs: [ref] });
      }
      openLegs(ref, entry, pin, [['D', 'drain'], ['S', 'source']]);
      acrossSupply(ref, entry, pin, ['D', 'S', 'G']);
    }
    if (entry.family === 'regulator') regulatorChecks(ref, entry, pin);
    if (entry.family === 'controller') boardChecks(ref, entry, pin);
    if (entry.family === 'transistor') {
      openLegs(ref, entry, pin, [['C', 'collector'], ['B', 'base'], ['E', 'emitter']]);
      const [vb, ve] = [voltsOf(pin('B')), voltsOf(pin('E'))];
      if (vb !== undefined && ve !== undefined && Math.abs(vb - ve) > 1) {
        out.push({ severity: 'danger', code: 'BASE_NO_RESISTOR', message: `The base of ${ref} goes straight to the supply. Add a resistor.`, refs: [ref] });
      }
      // A PNP's emitter is on the higher side and an NPN's on the lower side. Straight on the
      // supply at the other end, it was drawn upside down.
      const all = c.supplies.map((s) => s.volts);
      const [high, low] = [Math.max(...all), Math.min(...all)];
      const npn = entry.polarity === 'npn';
      if (ve !== undefined && high > low && ve === (npn ? high : low)) {
        out.push({
          severity: 'danger',
          code: 'TRANSISTOR_UPSIDE_DOWN',
          message: `${ref} looks upside down, as its emitter is on ${signed(ve)}. Check its legs.`,
          refs: [ref],
        });
      }
      acrossSupply(ref, entry, pin, ['C', 'E', 'B']);
    }
    if (entry.family === 'display') {
      // A resistor on a pin's wire is in series with it, unless that wire is a supply: then the
      // pin is straight on the supply, whatever else the supply feeds. As for an LED, a part that
      // may limit the current (a resistor network or another part we don't know, a JFET, the
      // output of a current mirror) or an open end, which can't be told, counts as one.
      const inSeries = (p: string) => voltsOf(p) === undefined && (hasResistor(p) || !!netOf(p)?.pins.some((q) => q !== p && (openEnds.has(q) || unknownLimit(q) || mirrorOut(q))) || openEnds.has(p));
      const shared = inSeries(pin('COM')) || inSeries(pin('COM2'));
      const bare = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].filter((s) => netOf(pin(s)) && !inSeries(pin(s)));
      if (!shared && bare.length) {
        // Segments driven through a transistor may have their current set by it, as in a current
        // source, which can't be told for sure: then it is said as a question.
        const transistors = [...new Set(bare.flatMap((s) => netOf(pin(s))!.pins.filter((q) => q !== pin(s) && !!SWITCHED[familyOf(q)!]?.[legOf(q)]).map((q) => partOf(q)!.ref)))].sort(byName);
        out.push({
          severity: 'warning',
          code: 'DISPLAY_NO_RESISTOR',
          message: transistors.length
            ? `${ref} may need ${bare.length > 1 ? `resistors on ${bare.length > 3 ? `${bare.length} segments` : `segments ${few(bare)}`}` : `a resistor on segment ${bare[0]}`}. ${transistors.length > 1 ? 'Its transistors' : transistors[0]} may not limit ${bare.length > 1 ? 'them' : 'it'}.`
            : `${ref} has no resistor on ${bare.length > 1 ? 'segments' : 'segment'} ${few(bare)}. Add one ${bare.length > 1 ? 'to each' : 'there'}.`,
          refs: [ref],
          ...(transistors.length ? { sure: false as const } : {}),
        });
      }
    }
    if (entry.family === 'relay') relayChecks(ref, entry, pin);
    if (entry.family === 'buzzer') {
      const [vp, vm] = [voltsOf(pin('+')), voltsOf(pin('-'))];
      const range = entry.limits?.supplyVolts;
      if (vp === undefined || vm === undefined || !range) return;
      const v = vp - vm;
      // Named with its part, which may be the one we build with where the schematic only says
      // "buzzer": the voltage is what decides which buzzer to get.
      const which = `${ref} (${entry.partNumber})`;
      const get = usualVolts(v) !== undefined ? `Use a ${volts(usualVolts(v)!)} V buzzer.` : 'Check the supply.';
      // Which way round it goes holds for any buzzer with a plus leg, the one picked or not.
      if (v < 0) out.push({ severity: 'danger', code: 'BUZZER_REVERSED', message: `${ref} is the wrong way round. Turn it round.`, refs: [ref] });
      else if (v > range.max) out.push({ severity: 'danger', code: 'BUZZER_VOLTAGE', message: `${which} takes at most ${volts(range.max)} V and gets ${volts(v)} V. ${get}`, refs: [ref] });
      else if (v > 0 && range.min !== undefined && v < range.min) out.push({ severity: 'warning', code: 'BUZZER_VOLTAGE', message: `${which} needs at least ${volts(range.min)} V and gets ${volts(v)} V. ${get}`, refs: [ref] });
    }
  }

  // The supply a transistor or MOSFET on this wire switches it to when it turns on, and that part:
  // one whose collector or drain is on the wire and whose emitter or source is on a supply on the
  // side it switches to, below the other end of the load (`from`) for an NPN or N-channel one, above
  // it for a PNP or P-channel one. A load on its emitter or source follows its base or gate instead,
  // so what it gets can't be told.
  const switchedTo = (pin: string, from: number): { volts: number; by: string } | undefined => {
    for (const p of netOf(pin)?.pins ?? []) {
      const part = partOf(p);
      const entry = part?.part ? catalog.entry(part.part) : undefined;
      const legs = entry?.family === 'transistor' ? ['C', 'E'] : entry?.family === 'mosfet' ? ['D', 'S'] : undefined;
      if (!legs || legOf(p) !== legs[0]) continue;
      const v = voltsOf(`${part!.ref}.${legs[1]}`);
      const sinks = entry!.polarity === 'npn' || entry!.polarity === 'n';
      const sources = entry!.polarity === 'pnp' || entry!.polarity === 'p';
      if (v !== undefined && ((sinks && v < from) || (sources && v > from))) return { volts: v, by: part!.ref };
    }
    return undefined;
  };

  // The coil: its voltage, and the diode that takes the spike it makes when it turns off.
  function relayChecks(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    const [a, b] = [netOf(pin('COIL1')), netOf(pin('COIL2'))];
    const [direct1, direct2] = [voltsOf(pin('COIL1')), voltsOf(pin('COIL2'))];
    // One end on the supply and the other switched to another one: what the coil gets when it is on.
    const [s1, s2] = [direct1 === undefined && direct2 !== undefined ? switchedTo(pin('COIL1'), direct2) : undefined, direct2 === undefined && direct1 !== undefined ? switchedTo(pin('COIL2'), direct1) : undefined];
    const [va, vb] = [direct1 ?? s1?.volts, direct2 ?? s2?.volts];
    const by = s1?.by ?? s2?.by;
    const range = entry.limits?.supplyVolts;
    if (va !== undefined && vb !== undefined && range) {
      // Named with its part, which may be the one we build with where the schematic only says
      // "relay": the voltage the coil gets is what decides which relay to get.
      const v = Math.abs(va - vb);
      const coil = `${ref} (${entry.partNumber})`;
      const usual = usualVolts(v);
      const get = usual !== undefined ? `Use a ${volts(usual)} V relay.` : 'Check the supply.';
      if (v > range.max) out.push({ severity: 'danger', code: 'RELAY_COIL_VOLTAGE', message: `${coil} takes at most ${volts(range.max)} V and gets ${volts(v)} V. ${get}`, refs: [ref] });
      else if (v > 0 && range.min !== undefined && v < range.min) out.push({ severity: 'warning', code: 'RELAY_COIL_VOLTAGE', message: `${coil} needs at least ${volts(range.min)} V and gets ${volts(v)} V. ${get}`, refs: [ref] });
    }
    if (!a || !b || a === b) return;
    // A diode that takes the spike: across the coil, or in a row across it with resistors, zeners,
    // other diodes or other coils (a resistor or a zener in the row lets the relay let go sooner;
    // one diode can take the spike of two coils in a row). Straight across the coil, which way
    // round it goes is told below, where it can be. In a row, it counts only where it faces the
    // way the coil's current goes on through it when the coil turns off, or where that way can't
    // be told.
    const diodes = c.parts.filter((p) => p.kind === 'diode' || p.kind === 'zener');
    // The wires a wire leads to through parts in a row, never through a supply or this coil.
    const legsOf = (p: Circuit['parts'][number]): [string, string] | undefined => {
      if (p.kind === 'resistor' || p.kind === 'inductor') return [`${p.ref}.1`, `${p.ref}.2`];
      if (p.kind === 'diode' || p.kind === 'zener') return [`${p.ref}.A`, `${p.ref}.K`];
      if (p.ref !== ref && p.part && catalog.entry(p.part)?.family === 'relay') return [`${p.ref}.COIL1`, `${p.ref}.COIL2`];
      return undefined;
    };
    // From a supply, only through another coil: the second of two coils in a row.
    const joins = (from: Net, to: Net, skip: string): boolean => {
      const seen = new Set<Net>([from]);
      for (let wave = [from], depth = 0; wave.length && depth < 4; depth++) {
        const next: Net[] = [];
        for (const net of wave) {
          const supply = voltsOf(net.pins[0]) !== undefined;
          if (supply && net !== from) continue;
          for (const p of net.pins) {
            const part = partOf(p);
            const legs = part && part.ref !== skip && (!supply || part.kind === 'inductor' || part.kind === 'ic') ? legsOf(part) : undefined;
            if (!legs || !legs.includes(p)) continue;
            const far = netOf(legs[0] === p ? legs[1] : legs[0]);
            if (far === to) return true;
            if (far && !seen.has(far)) {
              seen.add(far);
              next.push(far);
            }
          }
        }
        wave = next;
      }
      return false;
    };
    // `backwards`: diodes in a row across the coil that face the other way, and so take no spike.
    const backwards = new Set<string>();
    const across = () =>
      diodes.some((part) => {
        const [x, y] = [netOf(`${part.ref}.A`), netOf(`${part.ref}.K`)];
        if (!x || !y || x === y) return false;
        if ((x === a && y === b) || (x === b && y === a)) return true;
        // The end of the coil that is higher while it is on, where that is known.
        const higher = va !== undefined && vb !== undefined && va !== vb ? (va > vb ? a : b) : onEnds?.high;
        return [a, b].some((end) => {
          if (x !== end && y !== end) return false;
          const other = end === a ? b : a;
          // Its cathode on this end: the coil's current, going on through the diode, comes out
          // of the coil at the other end, so this end is the higher one.
          const high = y === end ? end : other;
          if (!joins(x === end ? y : x, other, part.ref)) return false;
          if (higher === undefined || higher === high) return true;
          backwards.add(part.ref);
          return false;
        });
      });
    // Or each end of the coil has a diode up to a supply and one down from a supply, as in an
    // H-bridge: the spike goes back into the supply.
    const railed = (end: Net) =>
      diodes.some((d) => netOf(`${d.ref}.A`) === end && voltsOf(`${d.ref}.K`) !== undefined) && diodes.some((d) => netOf(`${d.ref}.K`) === end && voltsOf(`${d.ref}.A`) !== undefined);
    const bridged = railed(a) && railed(b);
    // The diode across the coil only takes the spike while the coil is off. Facing the other way, it
    // goes forward from the end that is higher while the coil is on, and shorts the supply through
    // what turns the coil on. Told only where both ends are known: one on a supply, the other
    // switched by a transistor or driven by an output that goes high and low.
    const onEnds = ((): { high: typeof a; low: typeof a } | undefined => {
      if (va !== undefined && vb !== undefined && va !== vb && by) return { high: va > vb ? a : b, low: va > vb ? b : a };
      for (const [end, other, fixed] of [[a, b, direct2], [b, a, direct1]] as const) {
        if (fixed === undefined || voltsOf(end.pins[0]) !== undefined) continue;
        const drive = end.pins.flatMap((p) => driveOf(p) ?? []).find((d) => d.low !== undefined && d.high !== undefined);
        if (!drive || (fixed !== drive.low && fixed !== drive.high)) continue;
        const up = fixed === drive.low;
        return { high: up ? end : other, low: up ? other : end };
      }
      return undefined;
    })();
    for (const d of onEnds ? c.parts.filter((p) => p.kind === 'diode' || p.kind === 'zener') : []) {
      if (netOf(`${d.ref}.A`) !== onEnds!.high || netOf(`${d.ref}.K`) !== onEnds!.low) continue;
      const plus = voltsOf(onEnds!.high.pins[0]);
      out.push({
        severity: 'danger',
        code: 'RELAY_DIODE_REVERSED',
        message: `${d.ref} across ${ref} is the wrong way round. Its stripe goes to ${plus !== undefined ? signed(plus) : 'plus'}.`,
        refs: [d.ref, ref],
      });
    }
    // A driver with its diodes inside, on one end of the coil, and its COM pin on the other end.
    const drivers = [a, b].flatMap((end) =>
      end.pins.flatMap((p) => {
        const part = partOf(p);
        const com = part?.part ? CLAMPED[part.part] : undefined;
        const output = com && catalog.entry(part!.part!)?.pins.find((x) => x.name === legOf(p))?.type === 'output';
        return output ? [{ ref: part!.ref, com: `${part!.ref}.${com}`, end }] : [];
      }),
    );
    // Or a half-H driver with its diodes inside to its motor supply and ground, on one end of the
    // coil, with the other end on that supply, on ground or on another output of the driver.
    const clampedBoth = [a, b].some((end) =>
      end.pins.some((p) => {
        const part = partOf(p);
        const top = part?.part ? CLAMPED_BOTH[part.part] : undefined;
        const e = top ? catalog.entry(part!.part!) : undefined;
        if (!e || e.pins.find((x) => x.name === legOf(p))?.type !== 'output') return false;
        const other = end === a ? b : a;
        return e.pins.some((x) => (x.name === top || x.type === 'ground' || (x.type === 'output' && x.name !== legOf(p))) && netOf(`${part!.ref}.${x.name}`) === other);
      }),
    );
    const clamped = clampedBoth || drivers.some((d) => netOf(d.com) === (d.end === a ? b : a));
    // What turns the coil on and off, which the spike can break: on an end of the coil that isn't a
    // supply, a transistor's collector or drain (or its emitter or source, which the spike pulls
    // below its base or gate), a chip's output, or a board's pin. A coil switched only by a switch or
    // a button breaks nothing: its contacts spark a little, which is how such a switch is used.
    // Where nothing on its wires is known to switch it, nothing is said.
    const switcher = [a, b]
      .filter((end) => voltsOf(end.pins[0]) === undefined)
      .flatMap((end) => end.pins)
      .flatMap((p) => {
        const part = partOf(p);
        const e = entryOf(p);
        if (!part || part.ref === ref) return [];
        const family = e?.family ?? unnamedFamily(part.part);
        if (family === 'transistor' || family === 'mosfet') return /^[CDES]$/.test(legOf(p)) ? [part.ref] : [];
        if (!e) return [];
        const type = pinOf(p)?.type;
        if (family === 'controller') return type === 'output' || type === 'input-output' ? [part.ref] : [];
        return !family && type === 'output' ? [part.ref] : [];
      })
      .sort(byName)[0];
    if (!bridged && !clamped && switcher && !across()) {
      const driver = drivers[0] && catalog.entry(partOf(drivers[0].com)!.part!)?.pins.find((x) => `${drivers[0].ref}.${x.name}` === drivers[0].com);
      // What is there, where a diode is across the coil but faces the wrong way.
      const wrong = [...backwards].sort(byName);
      const one = wrong.length === 1;
      out.push({
        severity: 'warning',
        code: 'RELAY_NO_DIODE',
        // The spike the coil gives when it turns off, with no diode to take it.
        message: driver
          ? `The coil of ${ref} can break ${switcher}. Wire ${drivers[0].ref} pin ${driver.number} (${driver.name}) to the coil's supply.`
          : wrong.length
            ? `${few(wrong)} across ${ref} ${one ? 'faces' : 'face'} the wrong way. Turn ${one ? 'it' : 'them'} round.`
            : `The coil of ${ref} can break ${switcher}. Add a diode across it, stripe to plus.`,
        refs: [ref, ...wrong],
      });
    }
  }

  // What a pin of a module is called after the name of its part: "VCC", "pin with no label".
  function labelAt(pin: string): string {
    return afterRef(labelOn(entryOf(pin)!, legOf(pin), partOf(pin)?.labels));
  }

  // The live or neutral wire of a wall socket on what a relay module switches, named so on one of them alone.
  function mainsAtRelay(): ReturnType<typeof powerOf> {
    for (const part of drawn.parts) {
      const entry = part.part ? catalog.entry(part.part) : undefined;
      for (const p of entry?.module ? entry.pins.filter((x) => x.end === 'screw' && x.type === 'terminal') : []) {
        const net = drawn.nets.find((n) => n.pins.includes(`${part.ref}.${p.name}`));
        const name = [...(net ? [net.name] : []), ...(drawn.terminals ?? []).filter((t) => t.pin === `${part.ref}.${p.name}` || net?.pins.includes(t.pin)).map((t) => t.name)].find(mainsWire);
        if (name) return { is: 'mains', words: name };
      }
    }
    return undefined;
  }

  // Too much, too little or the wrong way round between a part's supply pins. Of a module only what its guides
  // say: where they disagree, what some or most of them allow.
  function supplyCheck(ref: string, entry: CatalogEntry, exact: number, what: string, range = entry.limits?.supplyVolts): void {
    // 5 V less 3.3 V is 1.7, not 1.7000000000000002.
    const v = Math.round(exact * 1000) / 1000;
    const { absoluteMaxSupplyVolts: most, mostGuides } = entry.limits ?? {};
    const gets = `${ref} gets ${volts(v)} V${what}`;
    const over = most !== undefined && v > most;
    if (over || (range && v > range.max)) {
      out.push({
        severity: over ? 'danger' : 'warning',
        code: 'CHIP_OVERVOLTAGE',
        message: !entry.module
          ? `${gets}. Give it ${rangeSaid(range ?? { max: most! })}.`
          : over
            ? `${gets}, more than any guide allows. ${range ? `Give it ${rangeSaid(range)}` : 'Use a lower supply'}.`
            : most !== undefined
              ? `${gets}, more than some guides allow. ${rangeSaid(range!)} suits them all.`
              : `${gets}. Give it ${rangeSaid(range!)}.`,
        refs: [ref],
      });
    } else if (mostGuides && v > mostGuides.max) {
      out.push({ severity: 'warning', code: 'CHIP_OVERVOLTAGE', message: `${gets}, more than most guides allow. Use a lower supply.`, refs: [ref] });
    } else if (mostGuides?.min !== undefined && v > 0 && v < mostGuides.min) {
      out.push({ severity: 'warning', code: 'CHIP_UNDERVOLTAGE', message: `${gets}, less than most guides allow. Use a higher supply.`, refs: [ref] });
    } else if ((range || mostGuides || most !== undefined) && v === 0) {
      out.push({ severity: 'warning', code: 'CHIP_UNDERVOLTAGE', message: `${ref} gets 0 V${what}. Check its power pins.`, refs: [ref] });
    } else if (range?.min !== undefined && v < range.min) {
      // The datasheet's range is what it recommends, not where it stops: a 741 on one 9 V battery
      // is below it and still works in a lab.
      out.push({ severity: 'warning', code: 'CHIP_UNDERVOLTAGE', message: `${ref} gets ${volts(v)} V${what}. ${entry.module ? 'Its guides agree on' : 'Its datasheet recommends'} ${volts(range.min)} V${range.min === range.max ? '' : ' or more'}.`, refs: [ref] });
    } else if (v > 0 && v <= 3.3 && entry.module && entry.package.board?.holds?.some((x) => x.shape === 'lcd')) {
      // Its guides agree on no least, as the adapter works at 3.3 V but only some LCDs do.
      out.push({ severity: 'warning', code: 'MODULE_SUPPLY_LOW', message: `${ref} gets ${volts(v)} V${what}. Some of these screens stay blank at ${volts(v)} V.`, refs: [ref] });
    }
  }

  // A controller board makes its own 5 V and 3.3 V from USB. Its power pins must not meet another
  // supply, its ground has to be the circuit's ground, and VIN takes only what its regulator can.
  function boardChecks(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    // The pin that takes power in, without a voltage of its own: VIN, or a Pico's VSYS.
    const vin = entry.pins.find((x) => x.type === 'supply' && x.volts === undefined);
    const range = entry.limits?.supplyVolts as { min: number; max: number } | undefined;
    // A supply drawn on the wire of a pin, or a battery there, not one a board's pin makes.
    const drawnOn = (name: string) => {
      const net = netOf(pin(name));
      return !!net && drawnSupplies.has(net.name);
    };
    for (const p of entry.pins.filter((x) => x.volts !== undefined || x.type === 'ground')) {
      const own = p.volts ?? 0;
      const v = voltsOf(pin(p.name));
      if (v === undefined || v === own) continue;
      // A little less than its own voltage, from a supply or batteries, runs the board in place of
      // USB, as long as nothing else powers it: a supply on VIN, or on a pin it makes this one from,
      // makes the board's own voltage there, and that pushes against the supply.
      const fed = entry.pins.some((x) => x.type === 'supply' && x !== p && (x.volts === undefined || x.volts > own) && (voltsOf(pin(x.name)) ?? 0) > 0 && drawnOn(x.name));
      if (own > 0 && v > 0 && v < own && drawnOn(p.name) && !fed) {
        out.push({
          severity: 'warning',
          code: 'BOARD_POWER_SHORT',
          message: `${ref} pin ${p.name} gets ${volts(v)} V, not ${volts(own)} V. Unplug USB while this supply is on.`,
          refs: [ref],
        });
        continue;
      }
      const at = `${ref} pin ${p.name}`;
      const message =
        own === 0
          ? `${at} is ground and is on ${signed(v)}. Join it to ground instead.`
          : v === 0
            ? `${at} is ${volts(own)} V and goes to ground. Take it off ground.`
            : `${at} gives ${volts(own)} V and is on ${signed(v)}. ${vin && range && v > own && v >= range.min && v <= range.max ? `Use pin ${vin.name} for ${signed(v)}` : 'Take it off this wire'}.`;
      out.push({
        severity: 'danger',
        code: 'BOARD_POWER_SHORT',
        message,
        refs: [ref],
      });
    }
    // Two pins the board joins inside on two wires can't be built at all: a problem that stops the
    // build (boardIssues in validate.ts), not a danger to build anyway.
    // A pin the board itself uses, such as an ESP32's flash memory pins.
    for (const p of entry.pins.filter((x) => x.reserved && netOf(pin(x.name)))) {
      out.push({
        severity: 'danger',
        code: 'BOARD_RESERVED_PIN',
        message: `${ref} pin ${p.name} is for the board's own memory. Use another pin.`,
        refs: [ref],
      });
    }
    // More than its signal pins take: 5 V on a pin of a 3.3 V board.
    const most = entry.limits?.pinMaxVolts;
    for (const p of most === undefined ? [] : entry.pins.filter((x) => x.type === 'input' || x.type === 'output' || x.type === 'input-output')) {
      const v = voltsOf(pin(p.name));
      if (v === undefined || v <= most!) continue;
      out.push({
        severity: 'danger',
        code: 'BOARD_PIN_VOLTAGE',
        message: `${ref} pin ${p.name} takes at most ${volts(most!)} V and is on ${signed(v)}. Use 3.3 V.`,
        refs: [ref],
      });
    }
    // An output whose voltage goes by its own part's supply, as a module's Echo does: 5 V straight into
    // a pin that takes 3.3 V. Through a divider the pin is on another wire. A module that runs from the
    // board's own lower supply goes there instead, which is said once however many outputs it has. Where
    // its guides don't agree on the least it runs from, only what its outputs must not do is certain: not
    // how to keep them from it, as a divider can be too much for the resistors behind some of them. Nor
    // does one go on a data or clock wire.
    const low = Math.max(...entry.pins.flatMap((x) => (x.volts !== undefined && most !== undefined && x.volts <= most ? [x.volts] : [])));
    const moved = new Set<string>();
    // The other way round: more than an input of a module takes, as at an HC-05's RXD. Through a divider that
    // is on another wire. Where guides disagree on it, Connect doesn't wire it, and the same is said here, once for
    // all of a module's inputs. And less
    // than some guides want there, or no guide says that it is enough: not where the module itself runs from no
    // more than that.
    const told = new Set<string>();
    const once = (key: string, found: CheckResult) => void (told.has(key) || (told.add(key), out.push(found)));
    const signal = Math.max(...entry.pins.flatMap((x) => (x.volts !== undefined && (most === undefined || x.volts <= most) ? [x.volts] : [])));
    for (const p of entry.pins.filter((x) => x.type === 'output' || x.type === 'input-output')) {
      for (const q of netOf(pin(p.name))?.pins ?? []) {
        const is = pinOf(q);
        const takes = is?.maxVolts;
        if (takes === undefined || !Number.isFinite(signal)) continue;
        const to = q.slice(0, q.indexOf('.'));
        if (signal > takes) {
          if (is!.disputed) once(`${to} most`, { severity: 'danger', code: 'MODULE_PIN_VOLTAGE', message: signalsTooHigh(to, takes, ref, signal, catalog), refs: [to, ref] });
          else out.push({ severity: 'danger', code: 'MODULE_PIN_VOLTAGE', message: `${ref} pin ${p.name} gives ${volts(signal)} V and ${to} ${labelAt(q)} takes ${volts(takes)} V. Put a divider between them.`, refs: [to, ref] });
        }
        const runs = entryOf(q)!.pins.find((x) => x.type === 'supply');
        const own = runs && voltsOf(`${to}.${runs.name}`);
        if (is!.wants === undefined || signal >= (is!.wants === 'unsaid' ? 5 : is!.wants) || (own !== undefined && own <= signal)) continue;
        once(`${to} least`, {
          severity: 'warning',
          code: 'MODULE_SIGNAL_LOW',
          message: is!.wants === 'unsaid' ? `No guide says if the ${volts(signal)} V of ${ref} is enough for ${to}. Test it first.` : names.fit(90, `Some guides want more than the ${volts(signal)} V that ${ref} sends to ${to}. Test it first.`, `Some guides want more than the ${volts(signal)} V of ${ref} for ${to}. Test it first.`),
          refs: [to, ref],
        });
      }
    }
    // A pin that can only read, for what a module has to be sent; and one without a pull-up inside, for a switch
    // to ground.
    for (const p of entry.pins) {
      const deaf = p.type === 'input';
      const bare = !!p.can && !p.can.includes('digital');
      if (!deaf && !bare) continue;
      const net = netOf(pin(p.name));
      for (const q of net?.pins ?? []) {
        const is = pinOf(q);
        if (!entryOf(q)?.module || !is || is.i2c) continue;
        const to = q.slice(0, q.indexOf('.'));
        if (deaf && (is.type === 'input' || is.type === 'input-output')) out.push({ severity: 'warning', code: 'INPUT_ONLY_PIN', message: `${to} ${labelAt(q)} is on ${ref} pin ${p.name}, an input only. Move it to another pin.`, refs: [to, ref] });
        else if (bare && is.pullUp && !net!.pins.some((x) => RESISTORS.has(partOf(x)?.kind))) out.push({ severity: 'warning', code: 'INPUT_ONLY_PIN', message: `${to} ${labelAt(q)} needs a pull-up, and ${ref} pin ${p.name} has none. Move it to another pin.`, refs: [to, ref] });
      }
    }
    for (const p of most === undefined ? [] : entry.pins.filter((x) => x.type === 'input' || x.type === 'input-output')) {
      if (voltsOf(pin(p.name)) !== undefined) continue;
      for (const q of netOf(pin(p.name))?.pins ?? []) {
        const other = entryOf(q);
        const supply = pinOf(q)?.drive ? supplyOf(other!) : undefined;
        const from = q.slice(0, q.indexOf('.'));
        const high = supply && voltsOf(`${from}.${supply.name}`);
        if (high === undefined || high <= most!) continue;
        if (pinOf(q)!.drive === 'unsaid') {
          out.push({ severity: 'warning', code: 'BOARD_PIN_VOLTAGE', message: `No guide says how high ${from} ${labelAt(q)} goes. Keep it at ${volts(low)} V or less for ${ref}.`, refs: [from, ref] });
          continue;
        }
        const range = supply!.takes ?? other!.limits?.supplyVolts;
        const least = range?.min;
        const lower = least !== undefined && low >= least;
        if (other!.module && low > 0 && (lower || least === undefined || pinOf(q)!.i2c)) {
          if (moved.has(from)) continue;
          moved.add(from);
          if (lower && range!.max <= low) movedDown.add(from);
          out.push({
            severity: 'danger',
            code: 'BOARD_PIN_VOLTAGE',
            message:
              !lower
                ? `${from} on ${volts(high)} V can send ${ref} too much. Keep its outputs at ${volts(low)} V or less.`
                : supply!.takes
                ? `${from} ${labelAt(`${from}.${supply!.name}`)} is on ${volts(high)} V, and ${ref} takes ${volts(low)} V. Put it on ${volts(low)} V.`
                : `${from} is on ${volts(high)} V, and ${ref} takes ${volts(low)} V. Put ${from} on ${volts(low)} V.`,
            refs: [from, ref],
          });
          continue;
        }
        out.push({
          severity: 'danger',
          code: 'BOARD_PIN_VOLTAGE',
          message: `${from} ${labelAt(q)} gives ${volts(high)} V, too much for ${ref} pin ${p.name}. Add a divider.`,
          refs: [from, ref],
        });
      }
    }
    const grounds = entry.pins.filter((x) => x.type === 'ground');
    const wired = entry.pins.some((x) => x.type !== 'ground' && netOf(pin(x.name)));
    if (wired && !grounds.some((x) => voltsOf(pin(x.name)) === 0)) {
      // A module it sends signals to that has its ground from another supply, as a motor driver has from its
      // battery: those signals mean nothing to it until the two grounds are one.
      const other = entry.pins.filter((x) => x.type !== 'supply' && x.type !== 'ground').flatMap((x) => netOf(pin(x.name))?.pins ?? []).flatMap((q) => {
        const module = entryOf(q)?.module ? q.slice(0, q.indexOf('.')) : undefined;
        const at = module && entryOf(q)!.pins.find((x) => x.type === 'ground' && voltsOf(`${module}.${x.name}`) === 0);
        return at ? [{ ref: module, at }] : [];
      }).sort((x, y) => byName(x.ref, y.ref))[0];
      if (other) {
        const label = labelAt(`${other.ref}.${other.at.name}`);
        out.push({ severity: 'warning', code: 'NO_COMMON_GROUND', message: names.on ? `${ref} and ${other.ref} share no ground. Join them at ground.` : `${ref} and ${other.ref} share no ground. Join ${ref} GND to ${isLoose(other.at.end) ? `the ${label} wire of ${other.ref}` : `${other.ref} ${label}`}.`, refs: [ref, other.ref] });
      } else out.push({ severity: 'warning', code: 'BOARD_NO_GROUND', message: `${ref} pin GND isn't joined to the circuit's ground. Join it.`, refs: [ref] });
    }
    const v = vin && voltsOf(pin(vin.name));
    if (vin && range && v !== undefined && v !== 0 && (v < range.min || v > range.max)) {
      const five = v > 0 && v < range.min && entry.pins.some((x) => x.name === '5V');
      out.push({
        severity: 'warning',
        code: 'BOARD_VIN',
        message: `${ref} pin ${vin.name} takes ${volts(range.min)} to ${volts(range.max)} V and gets ${volts(v)} V. ${five ? 'Use the 5V pin.' : 'Change the supply.'}`,
        refs: [ref],
      });
    }
  }

  function regulatorChecks(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    const input = entry.pins.find((p) => p.type === 'supply' || p.type === 'negative-supply')!;
    const ground = entry.pins.find((p) => p.type === 'ground');
    const output = entry.pins.find((p) => p.type === 'output')!;
    const loose = unwired(pin(input.name));
    if (loose) {
      out.push({
        severity: 'warning',
        code: 'CHIP_UNPOWERED',
        message: noPower(`${ref} pin ${input.number} (${input.name})`, loose, 'the supply'),
        refs: [ref],
      });
    }
    for (const p of entry.pins.filter((x) => x.type === 'ground' || x.type === 'terminal')) {
      if (!netOf(pin(p.name))) out.push({ severity: 'warning', code: 'PIN_OPEN', message: `${ref} pin ${p.number} (${p.name}) has no wire. ${p.type === 'ground' ? 'Join it to ground.' : 'Join it, as it sets the output voltage.'}`, refs: [ref] });
    }
    const net = netOf(pin(output.name));
    const supply = c.supplies.find((s) => s.net === net?.name);
    // A board's 5V pin also takes 5 V in: a regulator that makes 5 V on it is a way to power the
    // board, as long as nothing else feeds that wire. One whose voltage is set by resistors can't be
    // told.
    const boardPins = net?.pins.filter((p) => entryOf(p)?.family === 'controller' && (pinOf(p)?.volts !== undefined || pinOf(p)?.type === 'ground')) ?? [];
    const fedByBoardOnly =
      !!net && boardPins.length === 1 && !drawn.supplies.some((s) => s.net === net.name) && !net.pins.some((p) => partOf(p)?.kind === 'battery');
    const boardVolts = boardPins.length ? (pinOf(boardPins[0])?.volts ?? 0) : undefined;
    const powers = fedByBoardOnly && boardVolts! > 0 && (entry.outputVolts === undefined || Math.abs(entry.outputVolts - boardVolts!) <= 0.25);
    if (supply && !powers) {
      out.push({ severity: 'danger', code: 'SUPPLY_ON_OUTPUT', message: `${ref} pin ${output.number} (${output.name}) is an output. Take it off ${supply.volts === 0 ? 'ground' : `the ${signed(supply.volts)} supply`}.`, refs: [ref] });
    }
    const [vin, vgnd] = [voltsOf(pin(input.name)), ground && voltsOf(pin(ground.name))];
    if (vin === undefined || vgnd === undefined) return;
    const v = input.type === 'negative-supply' ? vgnd - vin : vin - vgnd;
    if (v < 0) {
      out.push({ severity: 'danger', code: 'REGULATOR_REVERSED', message: `${ref} takes a ${input.type === 'negative-supply' ? 'negative' : 'positive'} voltage, not ${signed(vin)}. Check its pins and its type.`, refs: [ref] });
    } else supplyCheck(ref, entry, v, ' at its input');
  }

  // LEDs with nothing in series to limit their current, told once for each row of them. One
  // straight across the supply is told with the rows above, from how far the supply is over what it
  // needs.
  // `through`: the transistors each one's current goes through, which may be wired to set it.
  const through = new Map<string, Set<string>>();
  const bare = new Set(
    c.parts
      .filter((p) => {
        const [a, k] = [`${p.ref}.A`, `${p.ref}.K`];
        const [va, vk] = [voltsOf(a), voltsOf(k)];
        const straight = va !== undefined && vk !== undefined && va > vk;
        if (p.kind !== 'led' || straight || chained.has(p.ref)) return false;
        const via = new Set<string>();
        if (limited(a, new Set(), via) || limited(k, new Set(), via)) return false;
        through.set(p.ref, via);
        return true;
      })
      .map((p) => p.ref),
  );
  const told = new Set<string>();
  // The row an LED is in from one supply to another, where it is certain: wires with two legs each,
  // joined by resistors and LEDs either way round, from a supply at one end to another at the
  // other. Then current can only flow from the higher end to the lower one, and an LED whose anode
  // is on the side of the lower end stops it: none of the LEDs in the row light. Undefined for
  // anything else, or where no LED in the row is the wrong way round.
  const rowAcross = (ref: string) => {
    // Out from a leg of the LED: the supply at the end, and the parts on the way, with the leg of
    // each LED that is further from where the walk started.
    const walk = (pin: string) => {
      const leds: { ref: string; far: string }[] = [];
      const resistors: string[] = [];
      const seen = new Set([ref]);
      for (let at = pin; seen.size <= c.parts.length; ) {
        const net = netOf(at);
        if (!net || net.pins.some((p) => openEnds.has(p))) return undefined;
        const v = voltsOf(at);
        if (v !== undefined) return { volts: v, leds, resistors };
        const next = net.pins.length === 2 ? net.pins.find((p) => p !== at) : undefined;
        const part = next ? partOf(next) : undefined;
        if (!part || seen.has(part.ref)) return undefined;
        seen.add(part.ref);
        if (part.kind === 'resistor' && (legOf(next!) === '1' || legOf(next!) === '2')) {
          resistors.push(part.ref);
          at = `${part.ref}.${legOf(next!) === '1' ? '2' : '1'}`;
        } else if (part.kind === 'led' && (legOf(next!) === 'A' || legOf(next!) === 'K')) {
          const far = legOf(next!) === 'A' ? 'K' : 'A';
          leds.push({ ref: part.ref, far });
          at = `${part.ref}.${far}`;
        } else return undefined;
      }
      return undefined;
    };
    const [toA, toK] = [walk(`${ref}.A`), walk(`${ref}.K`)];
    if (!toA || !toK || toA.volts === toK.volts) return undefined;
    // Whether each LED's anode is on the side of the end the walk from this LED's anode reached.
    const anodeToA = [{ ref, yes: true }, ...toA.leds.map((x) => ({ ref: x.ref, yes: x.far === 'A' })), ...toK.leds.map((x) => ({ ref: x.ref, yes: x.far === 'K' }))];
    const highAtA = toA.volts > toK.volts;
    const reversed = anodeToA.filter((x) => x.yes !== highAtA).map((x) => x.ref).sort(byName);
    if (!reversed.length) return undefined;
    return { low: Math.min(toA.volts, toK.volts), reversed };
  };
  for (const part of c.parts) {
    if (part.kind === 'zener' || part.kind === 'diode' || part.kind === 'photodiode') {
      const [va, vk] = [voltsOf(`${part.ref}.A`), voltsOf(`${part.ref}.K`)];
      // Backwards, a zener only conducts above its own voltage: one whose voltage isn't known may
      // be a clamp made for more than the supply, and is left alone.
      const zener = part.kind === 'zener' ? zenerVolts(part.value) : undefined;
      // Its voltage is that give or take 5 % (the 1N47xxA, 1N52xxB and BZX..C series): it surely
      // takes far too much with a volt or more across it past the most it can be, and may take too
      // much with any more than the least it can be. In millivolts, so that 1.05 × 4.7 V is not a
      // hair over 4.935 V.
      const across = va !== undefined && vk !== undefined && vk > va ? Math.round((vk - va) * 1000) : undefined;
      const breaks = part.kind === 'zener' && across !== undefined && zener !== undefined && across - Math.round(zener * (1 + ZENER_TOLERANCE) * 1000) >= 1000;
      const mayBreak = part.kind === 'zener' && across !== undefined && zener !== undefined && !breaks && across > Math.round(zener * (1 - ZENER_TOLERANCE) * 1000);
      // Forward, any diode conducts. With a volt or more across it, a silicon diode takes amps; with
      // less, as between two supplies a little apart, it may take little, which can't be told.
      const forward = va !== undefined && vk !== undefined && Math.round((va - vk) * 1000) >= 1000;
      if (breaks) {
        out.push({ severity: 'danger', code: 'ZENER_NO_RESISTOR', message: `${part.ref} goes straight across the supply. Add a resistor in series.`, refs: [part.ref] });
      } else if (mayBreak) {
        out.push({
          severity: 'warning',
          code: 'ZENER_NO_RESISTOR',
          message: `${part.ref} (${volts(zener!)} V) is across ${volts(across! / 1000)} V and may conduct. Add a resistor in series.`,
          refs: [part.ref],
        });
      } else if (forward) {
        const fix = part.kind === 'zener' ? 'Turn it round and add a resistor.' : 'Turn it round, or check its wires.';
        out.push({
          severity: 'danger',
          code: 'DIODE_ACROSS_SUPPLY',
          message: `${part.ref} shorts ${signed(va!)} to ${signed(vk!)}. ${fix}`,
          refs: [part.ref],
        });
      }
    }
    if (part.kind === 'inductor') {
      const [va, vb] = [voltsOf(`${part.ref}.1`), voltsOf(`${part.ref}.2`)];
      if (va !== undefined && vb !== undefined && va !== vb) {
        out.push({
          severity: 'danger',
          code: 'INDUCTOR_ACROSS_SUPPLY',
          message: `${part.ref} shorts the supply. Put a resistor or a load in series.`,
          refs: [part.ref],
        });
      }
    }
    if (part.kind === 'led') {
      const a = `${part.ref}.A`;
      const k = `${part.ref}.K`;
      if (bare.has(part.ref) && !told.has(part.ref)) {
        const leds = inRow(part.ref).filter((r) => bare.has(r)).sort(byName);
        for (const r of leds) told.add(r);
        // Through a transistor, the current may be set by how it is wired, as in a current
        // source, which can't be told for sure: then it is said as a question.
        const via = [...new Set(leds.flatMap((r) => [...(through.get(r) ?? [])]))].sort(byName);
        const many = leds.length > 1;
        out.push({
          severity: 'warning',
          code: 'LED_NO_RESISTOR',
          message: via.length
            ? `${few(leds)} may need a resistor. ${few(via)} may not limit ${many ? 'their' : 'its'} current.`
            : `${few(leds)} ${many ? 'are in a row with' : 'has'} no resistor. Most LEDs need one.`,
          refs: leds,
          ...(via.length ? { sure: false as const } : {}),
        });
      }
      // Followed out to the supply, its anode ends up lower than its cathode.
      const [up, down] = [reach(a), reach(k)];
      if (up && down && Math.max(...up) < Math.min(...down)) {
        out.push({
          severity: 'warning',
          code: 'LED_REVERSED',
          message: turned([part.ref], 'anode', Math.max(...up)),
          refs: [part.ref],
        });
      } else if (!up || !down) {
        const row = rowAcross(part.ref);
        const key = row ? `reversed ${row.reversed.join(' ')}` : '';
        if (row && row.reversed.includes(part.ref) && !told.has(key)) {
          told.add(key);
          out.push({
            severity: 'warning',
            code: 'LED_REVERSED',
            message: turned(row.reversed, 'anode', row.low),
            refs: row.reversed,
          });
        }
      } else if (up && down) {
        // The most it can get is less than the least its colour needs before it lights at all. Not
        // where that is only because a closed switch or button shorts it: with them open its legs
        // must still reach the supply, or what lights it then (a lamp or a meter at an open end, say)
        // can't be told.
        const most = Math.round((Math.max(...up) - Math.min(...down)) * 100) / 100;
        const need = lightsFrom(part.value);
        if (most < need && reach(a, true) && reach(k, true)) {
          out.push({
            severity: 'warning',
            code: 'LED_TOO_LITTLE_VOLTAGE',
            message: `${part.ref} gets ${volts(most)} V at most and needs about ${volts(need)} V. Check its supply.`,
            refs: [part.ref],
          });
        }
      }
    }

    if (part.kind === 'resistor') {
      const [va, vb] = [voltsOf(`${part.ref}.1`), voltsOf(`${part.ref}.2`)];
      const ohms = parseValue(part.value ?? '');
      const watts = va !== undefined && vb !== undefined && ohms ? (va - vb) ** 2 / ohms : 0;
      if (watts > LAB_RESISTOR_WATTS && Number.isFinite(watts)) {
        // 0.36 W, 1.44 W, 144 W.
        const said = watts < 10 ? volts(watts) : String(Math.round(watts));
        const bigger = BIGGER_RESISTOR_WATTS.find((w) => w >= watts);
        // Up to twice what it is made for, it gets hot and may change colour, but lasts a while.
        out.push(
          watts <= 2 * LAB_RESISTOR_WATTS
            ? {
                severity: 'warning',
                code: 'RESISTOR_HOT',
                message: `${part.ref} turns about ${said} W into heat. Use a higher value or a ${bigger} W one.`,
                refs: [part.ref],
              }
            : {
                severity: 'danger',
                code: 'RESISTOR_HOT',
                message: `${part.ref} would turn ${said} W into heat. ${bigger ? `Use a higher value or a ${bigger} W one.` : 'Check its value and its wires.'}`,
                refs: [part.ref],
              },
        );
      }
    }

    if (part.kind === 'capacitor-polarized') {
      const vp = voltsOf(`${part.ref}.+`);
      const vm = voltsOf(`${part.ref}.-`);
      if (vp !== undefined && vm !== undefined && vp < vm) {
        out.push({
          severity: 'danger',
          code: 'CAP_REVERSED',
          message: `${part.ref} is the wrong way round and can burst. Turn it round.`,
          refs: [part.ref],
        });
      } else {
        // Followed out to the supply through resistors, its plus leg ends up lower than its minus leg.
        const [up, down] = [reach(`${part.ref}.+`), reach(`${part.ref}.-`)];
        if (up && down && Math.max(...up) < Math.min(...down)) {
          out.push({
            severity: 'warning',
            code: 'CAP_REVERSED',
            message: turned([part.ref], 'plus leg', Math.max(...up)),
            refs: [part.ref],
          });
        }
      }
    }

    if (part.kind === 'ic' && part.part) {
      const entry = onBoard(part, catalog, places);
      if (!entry) continue;
      const pin = (name: string) => `${part.ref}.${name}`;
      if (entry.family && entry.family !== 'sensor' && entry.family !== 'module') {
        deviceChecks(part.ref, entry, pin);
        continue;
      }
      const supplies = entry.pins.filter((p) => p.type === 'supply');
      const grounds = entry.pins.filter((p) => p.type === 'ground' || p.type === 'negative-supply');
      // Ground pins of one name but for a number (GND, GND2, GND3 on an L293D) are all ground: with
      // one of them wired, the chip has its ground, and the rest are told together, as a hint.
      // Grounds of other names (A GND and D GND on an ADC0804) are told one by one.
      const groundName = (name: string) => name.replace(/[\s_-]*\d+$/, '');
      const extra = grounds.filter(
        (p) => p.type === 'ground' && unwired(pin(p.name)) && grounds.some((x) => x !== p && x.type === 'ground' && groundName(x.name) === groundName(p.name) && !unwired(pin(x.name))),
      );
      if (extra.length) {
        const wired = grounds.find((x) => x.type === 'ground' && groundName(x.name) === groundName(extra[0].name) && !unwired(pin(x.name)))!;
        const many = extra.length > 1;
        out.push({
          severity: 'warning',
          code: 'PIN_OPEN',
          message: `${part.ref} ${many ? 'pins' : 'pin'} ${few(extra.map((p) => (entry.module ? labelOn(entry, p.name, part.labels) : String(p.number))))} ${many ? 'have' : 'has'} no wire. Join ${many ? 'them' : 'it'} to ground too, like pin ${entry.module ? labelOn(entry, wired.name, part.labels) : wired.number}.`,
          refs: [part.ref],
        });
      }
      for (const p of [...supplies, ...grounds]) {
        const loose = unwired(pin(p.name));
        if (!loose || extra.includes(p)) continue;
        const where = p.type === 'ground' ? 'ground' : p.type === 'negative-supply' ? 'the minus supply, or to ground' : 'the supply';
        out.push({
          severity: 'warning',
          code: 'CHIP_UNPOWERED',
          message: isLoose(p.end) ? `${noWire(part.ref, entry, p, part.labels)} Join it to ${where}.` : noPower(`${part.ref} ${pinSaid(entry, p, part.labels)}`, loose, where),
          refs: [part.ref],
        });
      }
      // A chip with a ground pin and a negative supply pin as well, such as an analog multiplexer, is
      // rated from its supply pin to its ground pin, or to its negative supply pin where it says so.
      const split = grounds.some((p) => p.type === 'ground') && grounds.some((p) => p.type === 'negative-supply');
      const ratedTo = split ? grounds.filter((p) => p.type === (RATED_TO_NEGATIVE.has(entry.id) ? 'negative-supply' : 'ground')) : grounds;
      // With several supply pins, the limits are checked only on the one they are for
      // (RATED_SUPPLY), and against its own ground pin where the datasheet names one.
      const rated = supplies.length > 1 ? RATED_SUPPLY[entry.id] : undefined;
      const known = (p: CatalogEntry['pins'][number]) => voltsOf(pin(p.name)) !== undefined;
      const bottom = (rated?.ground ? ratedTo.filter((p) => p.name === rated.ground) : ratedTo).find(known);
      const vBottom = bottom && voltsOf(pin(bottom.name))!;
      // Any supply pin below the ground is the wrong way round, whichever supply it is.
      const reversed = bottom && supplies.find((p) => known(p) && voltsOf(pin(p.name))! < vBottom!);
      if (reversed) {
        out.push({
          severity: 'danger',
          code: 'CHIP_SUPPLY_REVERSED',
          message: `${part.ref} ${pinSaid(entry, reversed, part.labels)} is on ${signed(voltsOf(pin(reversed.name))!)} and ${pinSaid(entry, bottom, part.labels)} on ${signed(vBottom!)}. Swap them.`,
          refs: [part.ref],
        });
      } else if (bottom) {
        const tops = (supplies.length > 1 ? supplies.filter((p) => rated?.pins.includes(p.name)) : supplies).filter(known);
        // The highest of them, as the most any of its parts gets.
        const top = tops.sort((x, y) => voltsOf(pin(y.name))! - voltsOf(pin(x.name))!)[0];
        // A servo on a servo driver gets what that does, which is said of the driver.
        if (top && !onDriver.has(part.ref)) supplyCheck(part.ref, entry, voltsOf(pin(top.name))! - vBottom!, split || supplies.length > 1 ? ` from ${top.name} to ${bottom.name}` : '');
        // A module with several supplies says what each takes: a motor driver's motors, and its logic.
        for (const p of supplies.filter((x) => x.takes && known(x))) supplyCheck(part.ref, entry, voltsOf(pin(p.name))! - vBottom!, ` at ${labelOn(entry, p.name, part.labels)}`, p.takes);
      }
      if (entry.module) moduleInputs(part.ref, entry, pin);
      // A gate or op-amp nothing is wired to is simply spare; only its used neighbours count. On a
      // chip drawn gate by gate, only the gates drawn count: the others are spare however it is wired.
      // A 555 timer is spare unless its output, discharge, trigger or threshold pin is wired, and
      // stopped while its RESET is on ground, which TIMER_RESET_LOW tells: its other inputs then
      // need nothing.
      const named = new Set(c.terminals?.map((t) => t.pin));
      const inUse = (unit: number) => entry.pins.some((x) => x.unit === unit && (netOf(pin(x.name)) || named.has(pin(x.name))));
      const pieces = c.layout?.units?.[part.ref];
      const gates = pieces?.some((u) => u.gate) ? pieces : undefined;
      const timers = timersOf(entry);
      const timerOf = (name: string) => timers.find((t) => /^(DISCH|THRES|TRIG|RESET|CONT|OUT)$/.test(name.slice(t.length)) && name.startsWith(t));
      const idle = (t: string) => !timerUsed(part.ref, entry, t) || timerHeld(part.ref, entry, t);
      // Nor does a module do without its data pin, in and out as it is.
      for (const p of entry.pins.filter((x) => (x.type === 'input' || (entry.module && x.type === 'input-output')) && !x.optional)) {
        if (p.unit !== undefined && (!inUse(p.unit) || (gates && !gates.some((u) => u.unit === p.unit)))) continue;
        if (netOf(pin(p.name)) || named.has(pin(p.name))) continue;
        const t = timerOf(p.name);
        if (t !== undefined && idle(t)) continue;
        out.push({ severity: 'warning', code: 'INPUT_FLOATING', message: isLoose(p.end) ? `${noWire(part.ref, entry, p, part.labels)} Join it to ${goesTo()}.` : entry.module ? `${part.ref} ${pinSaid(entry, p, part.labels)} has no wire. Join it to ${goesTo(p.i2c)}.` : floating(part.ref, entry, p, !!gates, part.labels), refs: [part.ref] });
      }
      // Legs that are no inputs but do nothing without a wire: an emitter, a compensation pin. Not
      // the COM pin of a driver with diodes inside, which only a coil on its outputs needs: a relay's
      // is told with the relay (RELAY_NO_DIODE), and a motor's here.
      const used = entry.pins.some((p) => p.type !== 'nc' && netOf(pin(p.name)));
      const coilOn = entry.pins.some((x) => x.type === 'output' && netOf(pin(x.name))?.pins.some((q) => partOf(q)?.kind === 'inductor'));
      // A plug that is not wired whole is told on its own (plugsAstray).
      for (const p of entry.pins.filter((x) => x.type === 'terminal' && !x.optional && x.end !== 'plug')) {
        if (!used || netOf(pin(p.name)) || named.has(pin(p.name))) continue;
        if (CLAMPED[entry.id] === p.name && !coilOn) continue;
        out.push({ severity: 'warning', code: 'PIN_OPEN', message: `${noWire(part.ref, entry, p, part.labels)} Check your schematic.`, refs: [part.ref] });
      }
      // An output that only pulls down leaves its wire in the air when it is off.
      if (entry.openOutput) {
        for (const p of entry.pins.filter((x) => x.type === 'output')) {
          const net = netOf(pin(p.name));
          if (!net || voltsOf(pin(p.name)) !== undefined) continue;
          const others = net.pins.filter((x) => x !== pin(p.name));
          const onlyInputs = others.every((x) => {
            const other = parts.get(x.slice(0, x.indexOf('.')));
            const e = other?.part ? catalog.entry(other.part) : undefined;
            const t = e && !e.family ? e.pins.find((y) => y.name === x.slice(x.indexOf('.') + 1))?.type : undefined;
            return t === 'input' || t === 'output';
          });
          if (others.length && onlyInputs) {
            out.push({ severity: 'warning', code: 'PULLUP_MISSING', message: `${part.ref} pin ${p.number} (${p.name}) can't go high by itself. Add a resistor to the supply.`, refs: [part.ref] });
          }
        }
      }
    }
  }
  out.push(...chainResults);
  // A leg the student left open stops the build no more, but it may still be a wire the reading missed.
  for (const pin of leftOpen(drawn)) {
    const ref = pin.slice(0, pin.indexOf('.'));
    out.push({ severity: 'warning', code: 'LEG_OPEN', message: `${ref} has an open leg. No current goes through it.`, refs: [ref] });
  }
  // Regulators that make different voltages, their outputs on one wire: each holds the wire at its
  // own voltage, so they work against each other, and the wire is at neither one for certain.
  for (const { regulators } of joined) {
    const each = regulators.map((r) => `${r.ref}${r.volts !== undefined ? ` (${signed(r.volts)})` : ''}`);
    out.push({
      severity: 'warning',
      code: 'REGULATORS_JOINED',
      message: `${few(each)} share one output wire. Give each its own.`,
      refs: regulators.map((r) => r.ref),
    });
  }
  ledRowChecks();
  outputChecks();
  timerChecks();
  switchInputChecks();
  collectorChecks();
  twoWireChecks();
  out.push(...motorChecks(c, catalog, places, voltsOf, onDriver, names));
  for (const { joins } of directJoins(drawn, catalog).filter((d) => d.plug && d.joins[0].row === undefined && entryOf(d.joins[0].from)?.limits)) {
    const [ref, host] = [joins[0].from, joins[0].to].map((x) => x.slice(0, x.indexOf('.')));
    // The contact its driver joins to its own supply.
    const v = joins.map((j) => voltsOf(`${host}.${pinOf(j.to)?.joined ?? legOf(j.to)}`)).find((x) => x !== undefined && x > 0);
    const wrong = v !== undefined && plugVolts(ref, entryOf(joins[0].from)!, host, v);
    if (wrong) out.push(wrong);
  }
  // A module that gives a voltage onto a wire that has one from elsewhere: a motor driver's 5 V, made by its
  // own regulator, on an Arduino's.
  for (const { ref, pin, volts: v, by } of givesTwice(drawn, catalog)) {
    const entry = entryOf(`${ref}.${pin}`)!;
    const label = labelAt(`${ref}.${pin}`);
    const jumper = entry.module!.jumpers?.find((j) => j.places.some((x) => x.pins[pin]?.volts !== undefined));
    const fix = !jumper ? 'Take one of them off.' : jumper.places.some((x) => x.id === 'off') ? `Take the ${jumper.name} jumper off.` : `Move the ${jumper.name} jumper.`;
    out.push({ severity: 'danger', code: 'JUMPER_CLASH', message: by ? `${ref} ${label} and ${by} both feed one wire. ${fix}` : `${ref} ${label} gives ${volts(v)} V onto a supply. ${fix}`, refs: [ref, ...(by ? [by.split(' ')[0]] : [])] });
  }
  // Dangers first; then by the first part named (U2 before U10), and by what is said, so that the
  // order never hangs on the order the circuit lists its parts and wires in.
  const rank = (r: CheckResult) => (r.severity === 'danger' ? 0 : 1);
  // A motor board on a board's 3.3 V pin is told to have a supply of its own, which says it all. So does what is
  // said of the motor in its socket.
  const ownSupply = new Set(out.filter((r) => r.code === 'OWN_SUPPLY').flatMap((r) => r.refs));
  const byPlug = new Set(out.filter((r) => r.code === 'MOTOR_VOLTAGE' && entryOf(`${r.refs[0]}.`)?.pins[0].end === 'plug').map((r) => r.refs[1]));
  const again = (r: CheckResult) =>
    (r.code === 'CHIP_OVERVOLTAGE' && r.severity !== 'danger' && (movedDown.has(r.refs[0]) || byPlug.has(r.refs[0]))) ||
    (r.code === 'CHIP_UNDERVOLTAGE' && ((entryOf(`${r.refs[0]}.`)?.module?.fromBoard !== undefined && ownSupply.has(r.refs[0])) || byPlug.has(r.refs[0])));
  return out.filter((r) => !again(r)).sort((x, y) => rank(x) - rank(y) || byName(x.refs[0] ?? '', y.refs[0] ?? '') || x.code.localeCompare(y.code) || byName(x.message, y.message));

  // The pin whose voltage a module's outputs go by: its supply, or that of its logic where it has several.
  function supplyOf(entry: CatalogEntry): CatalogEntry['pins'][number] | undefined {
    return entry.pins.find((x) => x.type === 'supply');
  }

  // The inputs of a module on more than they take, straight on a supply or on the output of a chip or another
  // module: what a board's pins give them is told with the board. Inputs with no resistor, where some boards of
  // that name have none. And its supply on a pin that sends signals.
  function moduleInputs(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    const held = new Map<string, { v: number; takes: number; disputed: boolean; pins: string[] }>();
    const bare: string[] = [];
    for (const p of entry.pins.filter((x) => x.type === 'input')) {
      const [net, v] = [netOf(pin(p.name)), voltsOf(pin(p.name))];
      if (!net) continue;
      const boards = net.pins.filter((q) => entryOf(q)?.family === 'controller');
      if (p.series && (v !== undefined ? v !== 0 : boards.length > 0) && !net.pins.some((q) => RESISTORS.has(partOf(q)?.kind))) bare.push(afterRef(labelOn(entry, p.name, parts.get(ref)?.labels)));
      if (p.maxVolts === undefined) continue;
      if (v !== undefined) {
        if (v <= p.maxVolts) continue;
        const key = `${v} ${p.maxVolts}`;
        const at = held.get(key) ?? { v, takes: p.maxVolts, disputed: !!p.disputed, pins: [] };
        at.pins.push(afterRef(labelOn(entry, p.name, parts.get(ref)?.labels)));
        held.set(key, at);
        continue;
      }
      for (const q of net.pins) {
        const [other, is, from] = [entryOf(q), pinOf(q), q.slice(0, q.indexOf('.'))];
        if (from === ref || !other || !is || (is.type !== 'output' && is.type !== 'input-output') || (other.family && other.family !== 'module') || other.openOutput || is.pullUp) continue;
        const own = supplyOf(other);
        const high = is.gives ?? (own && voltsOf(`${from}.${own.name}`));
        if (high === undefined || high <= p.maxVolts) continue;
        out.push({ severity: p.disputed ? 'warning' : 'danger', code: 'MODULE_PIN_VOLTAGE', message: `${from} can send ${volts(high)} V to ${ref} ${labelAt(pin(p.name))}, which takes ${volts(p.maxVolts)} V. Put a divider between.`, refs: [ref, from] });
      }
    }
    for (const { v, takes, disputed, pins } of held.values()) {
      const many = pins.length > 1;
      out.push({
        severity: disputed ? 'warning' : 'danger',
        code: 'MODULE_PIN_VOLTAGE',
        message: disputed ? `Guides disagree on ${volts(v)} V at ${ref} ${few(pins)}. Keep ${many ? 'them' : 'it'} at ${volts(takes)} V or less.` : `${ref} ${few(pins)} ${many ? 'are' : 'is'} on ${signed(v)} and ${many ? 'take' : 'takes'} ${volts(takes)} V. Take ${many ? 'them' : 'it'} off that supply.`,
        refs: [ref],
      });
    }
    if (bare.length) out.push({ severity: 'warning', code: 'MODULE_NO_RESISTOR', message: `Put a resistor on ${ref} ${few(bare)}, as some of these boards have none.`, refs: [ref] });
    if (entry.module!.fromSignal) return;
    for (const p of entry.pins.filter((x) => x.type === 'supply')) {
      if (voltsOf(pin(p.name)) !== undefined) continue;
      const q = netOf(pin(p.name))?.pins.find((x) => entryOf(x)?.family === 'controller' && ['input-output', 'output', 'input'].includes(pinOf(x)?.type ?? ''));
      if (q) out.push({ severity: 'warning', code: 'CHIP_UNPOWERED', message: `${ref} ${labelAt(pin(p.name))} is on ${q.replace('.', ' pin ')}, which sends signals. Join it to a supply pin.`, refs: [ref, q.slice(0, q.indexOf('.'))] });
    }
  }

  // The pin a board has for a module's data or clock, as it prints it: an Uno has a socket marked SDA
  // too, which is its A4 again.
  function boardPin(entry: CatalogEntry, name: string): string {
    const twin = entry.pins.find((p) => p.joined === name);
    return twin ? `${twin.name} (${name})` : name;
  }

  // Where a pin of a module that has no wire goes, on the one board there is.
  function goesTo(as?: 'data' | 'clock'): string {
    const boards = c.parts.flatMap((p) => {
      const entry = p.part ? catalog.entry(p.part) : undefined;
      return entry?.family === 'controller' ? [{ ref: p.ref, entry }] : [];
    });
    const wires = as && boards.length === 1 ? twoWires(boards[0].entry) : undefined;
    return wires ? `${boardPin(boards[0].entry, wires[as!][0])} on ${boards[0].ref}` : as ? `your board's ${as === 'data' ? 'SDA' : 'SCL'} pin` : 'a pin of your board';
  }

  // The data and clock wires of modules: each on the pin of the board that is made for it, and not the
  // other way round, where the board's entry says which those are (twoWires). On any other board only a pin
  // it can't send on is surely wrong: an input only, as four of an ESP32's. Many modules can share the two
  // wires, which is then said once for all of them. A wire without a pin of a board on it is not looked at.
  function twoWireChecks(): void {
    const said = new Map<string, CheckResult>();
    const modules = [...c.parts].sort((a, b) => byName(a.ref, b.ref)).flatMap((part) => {
      const entry = onBoard(part, catalog, places);
      const [data, clock] = (['data', 'clock'] as const).map((as) => entry?.pins.find((p) => p.i2c === as));
      if (!entry || !data || !clock) return [];
      const label = (p: { name: string }) => labelOn(entry, p.name, part.labels);
      return [{ ref: part.ref, data: label(data), clock: label(clock), dataNet: netOf(`${part.ref}.${data.name}`), clockNet: netOf(`${part.ref}.${clock.name}`) }];
    });
    const say = (m: (typeof modules)[number], code: 'SDA_SCL_PINS' | 'SDA_SCL_SWAPPED', messages: string[], refs: string[] = []) => {
      const key = `${m.dataNet?.name}|${m.clockNet?.name}`;
      const before = said.get(key);
      if (before) return void (before.refs.includes(m.ref) || before.refs.push(m.ref));
      const found: CheckResult = { severity: 'warning', code, message: names.fit(90, ...messages), refs: [m.ref, ...refs] };
      said.set(key, found);
      out.push(found);
    };
    for (const m of modules) {
      const both = `${m.ref} ${m.data} and ${m.clock}`;
      if (m.dataNet && m.dataNet === m.clockNet) {
        say(m, 'SDA_SCL_PINS', [`${both} are on one wire. Give each a wire of its own.`]);
        continue;
      }
      const all = [...(m.dataNet?.pins ?? []), ...(m.clockNet?.pins ?? [])];
      const board = all.find((p) => twoWires(entryOf(p))) ?? all.find((p) => entryOf(p)?.family === 'controller');
      if (!board) continue;
      const [entry, ref] = [entryOf(board)!, board.slice(0, board.indexOf('.'))];
      const wires = twoWires(entry);
      const on = (net: typeof m.dataNet) => (net?.pins ?? []).filter((p) => p.startsWith(`${ref}.`)).map(legOf);
      const [data, clock] = [on(m.dataNet), on(m.clockNet)];
      if (!wires) {
        const deaf = (pins: string[]) => (pins.every((name) => entry.pins.find((p) => p.name === name)?.type === 'input') ? pins[0] : undefined);
        const [d, k] = [deaf(data), deaf(clock)];
        if (d && k) say(m, 'SDA_SCL_PINS', [`${both} are on ${ref} pins ${d} and ${k}, inputs only. Move them to other pins.`], [ref]);
        else if (d || k) say(m, 'SDA_SCL_PINS', [`${m.ref} ${d ? m.data : m.clock} is on ${ref} pin ${d ?? k}, an input only. Move it to another pin.`], [ref]);
        continue;
      }
      const [dataPin, clockPin] = [wires.data[0], wires.clock[0]];
      const [dataRight, clockRight] = [data.some((p) => wires.data.includes(p)), clock.some((p) => wires.clock.includes(p))];
      if (!dataRight && !clockRight && data.some((p) => wires.clock.includes(p)) && clock.some((p) => wires.data.includes(p))) {
        say(m, 'SDA_SCL_SWAPPED', [`${both} are swapped. Put ${m.data} on ${dataPin} and ${m.clock} on ${clockPin}.`], [ref]);
        continue;
      }
      const [dataWrong, clockWrong] = [data.length > 0 && !dataRight, clock.length > 0 && !clockRight];
      if (dataWrong && clockWrong) {
        say(m, 'SDA_SCL_PINS', [[boardPin(entry, dataPin), boardPin(entry, clockPin)], [dataPin, clockPin]].map(([x, y]) => `${both} are on ${ref} pins ${data[0]} and ${clock[0]}. Move them to ${x} and ${y}.`), [ref]);
      } else if (dataWrong || clockWrong) {
        say(m, 'SDA_SCL_PINS', [`${m.ref} ${dataWrong ? m.data : m.clock} is on ${ref} pin ${(dataWrong ? data : clock)[0]}. Move it to ${boardPin(entry, dataWrong ? dataPin : clockPin)}.`], [ref]);
      }
    }
    // Without a board to tell which wire is which: the data pin of one on the clock pin of another.
    for (const m of modules) {
      const other = modules.find((x) => x !== m && m.dataNet && x.clockNet === m.dataNet);
      if (!other || [...said.values()].some((r) => r.refs.includes(m.ref) || r.refs.includes(other.ref))) continue;
      say(m, 'SDA_SCL_SWAPPED', [`${m.ref} ${m.data} and ${other.ref} ${other.clock} are on one wire. Join ${m.data} to ${other.data}, ${m.clock} to ${other.clock}.`, `${m.ref} ${m.data} is on ${other.ref} ${other.clock}. Join each to its own kind.`], [other.ref]);
    }
  }

  // The current through an LED with its resistor, where it can be worked out: between two supplies,
  // or between a supply and an output, and the LED that can never light because of where it goes.
  function ledRowChecks(): void {
    const said = new Set<string>();
    for (const led of c.parts.filter((p) => p.kind === 'led')) {
      const [up, down] = [row(`${led.ref}.A`, true), row(`${led.ref}.K`, false)];
      if (!up || !down) continue;
      const leds = [...[...up.leds].reverse(), led.ref, ...down.leds];
      const drops = leds.map((ref) => ledDrop(parts.get(ref)?.value));
      const sum = (key: keyof Drop) => drops.reduce((s, d) => s + d[key], 0);
      const key = [...leds].sort().join(' ');
      if (said.has(key)) continue;
      said.add(key);
      const before = (code: CheckResult['code']) => out.some((x) => x.code === code && leds.some((r) => x.refs.includes(r)));

      // Wherever its outputs go, its anode is never above its cathode, and turned round it would
      // light. Between two supplies the reversed LED is told above.
      if (up.end.volts === undefined || down.end.volts === undefined) {
        if (up.end.high <= down.end.low && down.end.high - up.end.low > sum('low') && !before('LED_REVERSED')) {
          // An end on a supply says where it goes; an output or a transistor at an end is only known
          // never to go past its own.
          out.push({
            severity: 'warning',
            code: 'LED_REVERSED',
            message: up.end.volts !== undefined ? turned(leds, 'anode', up.end.volts) : down.end.volts !== undefined ? turned(leds, 'cathode', down.end.volts) : turned(leds),
            refs: leds,
          });
          continue;
        }
      }

      // The current, from the resistance in the row. Not through a transistor, and not between two
      // outputs, where it depends on both. Not for an infrared LED, which is made for much more
      // current and is never seen to light, nor for an LED of no colour beside a light sensor, which
      // may be one.
      if (!up.resistors.length && !down.resistors.length) continue;
      if (leds.some(mayBeInfrared)) continue;
      if (up.end.by || down.end.by || (up.end.drive && down.end.drive) || !up.alone || !down.alone) continue;
      const drive = up.end.drive ?? down.end.drive;
      const high = !!drive && drive === up.end.drive;
      const n = leds.length;
      const ohms = up.ohms + down.ohms;
      const resistors = [...[...up.resistors].reverse(), ...down.resistors];
      const most = up.end.high - down.end.low;
      // What an output typically gives: a bipolar 555's falls short of its supply when high.
      const level = most - (high ? (drive!.highDrop ?? 0) : 0);
      // An output that can fall short of its level by a known amount; any other may fall short by
      // what can't be told, so the least current isn't known.
      const least = drive && drive.drop === undefined ? undefined : most - (drive?.drop ?? 0);
      // Left across the resistors at the current the LEDs are made for.
      const spare = Math.round((level - sum('typ')) * 1000) / 1000;
      // Above that current, each LED's voltage grows by its own resistance times the extra current.
      const typical = ((spare + (n * LED_OHMS * LED_MILLIAMPS) / 1000) / (ohms + n * LED_OHMS)) * 1000;
      const highest = ((most - sum('low')) / (ohms * (1 - RESISTOR_TOLERANCE))) * 1000;
      const lowest = least === undefined ? 0 : ((least - sum('high')) / (ohms * (1 + RESISTOR_TOLERANCE) + n * LED_OHMS)) * 1000;
      if (highest <= 0 || before('LED_TOO_LITTLE_VOLTAGE') || before('LED_ACROSS_SUPPLY')) continue;
      const pinMost = drive?.most;
      const limit = Math.min(LED_MOST_MILLIAMPS, pinMost ?? Infinity);
      const who = few(leds);
      // From an output it is the most it gets, while the output is high or low.
      const gets = drive ? 'can get' : n > 1 ? 'get' : 'gets';
      const use = (o: number, word: 'or more' | 'about') => {
        const value = word === 'about' ? `about ${formatOhms(o)}` : `${formatOhms(o)} or more`;
        return resistors.length === 1 ? `Make ${resistors[0]} ${value}.` : `Use ${value} in all.`;
      };
      // Too much for certain, or likely: only where the LEDs leave enough of the supply for the
      // current to be worked out, and the number said is the one compared. And only where the output
      // can give that much: a chip's or a board's output whose voltage falls by what can't be told at
      // high current may give far less than its resistor lets through.
      const burns = Math.round(lowest * 1000) > LED_MOST_MILLIAMPS * 1000;
      const likely = spare >= SPARE_VOLTS && Math.round(typical) > limit;
      if ((burns || likely) && least !== undefined) {
        const amount = typical > 100 ? 'well over 100 mA' : `about ${Math.round(typical)} mA`;
        const enough = resistorFor(spare, LED_MILLIAMPS, true);
        out.push({
          severity: burns ? 'danger' : 'warning',
          code: 'LED_TOO_MUCH_CURRENT',
          message: `${who} ${gets} ${amount}${burns ? ' and can burn out' : ''}. ${enough ? use(enough, 'or more') : 'Use a bigger resistor.'}`,
          refs: [...leds, ...resistors],
        });
      } else if (drive?.board && pinMost !== undefined && Math.round(((most - sum('high')) / (ohms * (1 + RESISTOR_TOLERANCE) + n * LED_OHMS + BOARD_PIN_OHMS)) * 1e6) > pinMost * 1000) {
        // More than a board's pin is made for (in microamps), even with the most voltage the LEDs
        // can need and a pin that gives way as much as any board's does.
        const enough = resistorFor(spare, pinMost, true);
        const board = drive.label.slice(0, drive.label.indexOf(' '));
        out.push({
          severity: 'warning',
          code: 'LED_TOO_MUCH_CURRENT',
          message: `${who} ${n > 1 ? 'take' : 'takes'} over ${volts(pinMost)} mA, too much for a pin of ${board}. ${enough ? use(enough, 'or more') : 'Use a bigger resistor.'}`,
          refs: [...leds, ...resistors],
        });
      } else if (Math.round(highest * 1000) < LED_LEAST_MILLIAMPS * 1000) {
        let fix: string;
        if (spare < SPARE_VOLTS) {
          // So little is left for a resistor that no value can be worked out.
          fix = drive ? 'Use a transistor and a higher supply.' : n > 1 ? 'Use fewer LEDs or a higher supply.' : 'Use a higher supply.';
        } else {
          // A value is named only for a supply, or an output that can give that current.
          const bright = !drive || (drive.most ?? 0) >= BRIGHT_MILLIAMPS ? resistorFor(spare, BRIGHT_MILLIAMPS, false) : undefined;
          fix = bright ? use(bright, 'about') : drive?.weak ? 'Use a transistor to light it well.' : 'Use a smaller resistor.';
        }
        const message = `${who} ${n > 1 ? 'get' : 'gets'} less than ${volts(LED_LEAST_MILLIAMPS)} mA. ${fix}`;
        out.push({ severity: 'warning', code: 'LED_TOO_LITTLE_CURRENT', message, refs: [...leds, ...resistors] });
      }
    }

    // LEDs side by side, their anodes on one wire and their cathodes on another, with the resistors
    // in a row with them all. How the current splits between them can't be told, as the LED with the
    // least voltage takes the most. What can: together they get at least what the supply gives past
    // the most voltage any of them may need, and the one that gets the most gets at least its share
    // of that. Only that, a sure danger, is said.
    for (const net of c.nets) {
      const byCathode = new Map<string, string[]>();
      for (const p of net.pins) {
        const led = partOf(p);
        const k = led?.kind === 'led' && legOf(p) === 'A' ? netOf(`${led.ref}.K`) : undefined;
        if (k && k !== net) byCathode.set(k.name, [...(byCathode.get(k.name) ?? []), led!.ref]);
      }
      for (const leds of [...byCathode.values()].map((x) => x.sort(byName))) {
        if (leds.length < 2 || leds.some(mayBeInfrared)) continue;
        const up = row(`${leds[0]}.A`, true, new Set(leds.map((r) => `${r}.A`)));
        const down = row(`${leds[0]}.K`, false, new Set(leds.map((r) => `${r}.K`)));
        if (!up || !down || up.leds.length || down.leds.length || (!up.resistors.length && !down.resistors.length)) continue;
        if (up.end.by || down.end.by || (up.end.drive && down.end.drive) || !up.alone || !down.alone) continue;
        if (out.some((x) => (x.code === 'LED_ACROSS_SUPPLY' || x.code === 'LED_TOO_LITTLE_VOLTAGE') && leds.some((r) => x.refs.includes(r)))) continue;
        const drive = up.end.drive ?? down.end.drive;
        const most = up.end.high - down.end.low;
        const least = drive && drive.drop === undefined ? undefined : most - (drive?.drop ?? 0);
        if (least === undefined) continue;
        const n = leds.length;
        const drops = leds.map((ref) => ledDrop(parts.get(ref)?.value));
        const ohms = up.ohms + down.ohms;
        const together = ((least - Math.max(...drops.map((d) => d.high))) / (ohms * (1 + RESISTOR_TOLERANCE) + LED_OHMS / n)) * 1000;
        if (!(Math.round((together / n) * 1000) > LED_MOST_MILLIAMPS * 1000)) continue;
        const resistors = [...[...up.resistors].reverse(), ...down.resistors];
        const level = most - (drive && drive === up.end.drive ? (drive.highDrop ?? 0) : 0);
        const own = resistorFor(level - Math.min(...drops.map((d) => d.typ)), LED_MILLIAMPS, true);
        out.push({
          severity: 'danger',
          code: 'LED_TOO_MUCH_CURRENT',
          message: `${few(leds)} share ${few(resistors)} and get over ${Math.floor(together / 10) * 10} mA. Give each ${own ? `its own ${formatOhms(own)} or more` : 'a resistor'}.`,
          refs: [...leds, ...resistors],
        });
      }
    }
  }

  // A push-pull output straight on a supply, and two of them on one wire: each time the output goes
  // the other way it shorts the supply through the chip. Outputs that only pull down, or can switch
  // themselves off, are left out: joining those is how they are used. So are a board's pins, which
  // can be inputs. Outputs of the same kind of gate whose inputs are all on the same wires always
  // agree: that is how gates are put side by side for more current.
  function outputChecks(): void {
    const drives = c.parts.flatMap((part) => {
      const entry = part.part ? catalog.entry(part.part) : undefined;
      if (!entry || entry.family) return [];
      return entry.pins.flatMap((p) => {
        const d = driveOf(`${part.ref}.${p.name}`);
        return d && netOf(d.pin) ? [{ ...d, entry, unit: p.unit }] : [];
      });
    });
    // An op-amp whose output is fed back to its own inverting input, straight or through resistors
    // (a follower, or an amplifier with gain), sets the voltage of its output wire: on a supply, it
    // is what makes that supply, as one that splits a battery into two rails, or buffers a reference
    // voltage, does. Its non-inverting input then sets that voltage, so it is on a wire of its own,
    // not the output's and not a supply: an inverting amplifier whose output is shorted to the
    // ground its non-inverting input is on makes nothing. It can only make a voltage strictly
    // between its own supply rails; where those aren't known, any wire but one of its own power
    // pins'. On its own supply or ground it is an output shorted to them, as any other.
    const makes = (d: (typeof drives)[number], v: number) => {
      if (d.entry.gate !== 'opamp') return false;
      const ref = d.pin.slice(0, d.pin.indexOf('.'));
      const net = netOf(d.pin);
      const minus = d.entry.pins.find((p) => p.type === 'input' && p.unit === d.unit && /[-−]/.test(p.name));
      const fed = minus && netOf(`${ref}.${minus.name}`);
      const plus = d.entry.pins.find((p) => p.type === 'input' && p.unit === d.unit && /\+/.test(p.name));
      const set = plus && netOf(`${ref}.${plus.name}`);
      if (!net || !fed || !set || set === net || voltsOf(set.pins[0]) !== undefined) return false;
      // From the output's wire through resistors to the inverting input, never through a supply.
      let back = fed === net;
      const seen = new Set<Net>([net]);
      for (let wave = [net], depth = 0; !back && wave.length && depth < 4; depth++) {
        const next: Net[] = [];
        for (const w of wave) {
          if (w !== net && voltsOf(w.pins[0]) !== undefined) continue;
          for (const p of w.pins) {
            if (partOf(p)?.kind !== 'resistor') continue;
            const far = netOf(`${p.slice(0, p.indexOf('.'))}.${legOf(p) === '1' ? '2' : '1'}`);
            if (far === fed) back = true;
            if (far && !seen.has(far)) {
              seen.add(far);
              next.push(far);
            }
          }
        }
        wave = next;
      }
      if (!back) return false;
      if (d.low !== undefined && d.high !== undefined) return d.low < v && v < d.high;
      return !d.entry.pins.some((p) => (p.type === 'supply' || p.type === 'ground' || p.type === 'negative-supply') && netOf(`${ref}.${p.name}`) === net);
    };
    // The level a logic gate's output stays at when every input of its gate is on its chip's supply
    // or ground, as on a spare gate tied off: true for high, false for low. Undefined for anything
    // else, or where the chip's supply isn't known.
    const steady = (d: (typeof drives)[number]): boolean | undefined => {
      const gate = d.entry.gate;
      if (!gate || !LOGIC_GATES.has(gate) || d.unit === undefined || d.low === undefined || d.high === undefined) return undefined;
      const ref = d.pin.slice(0, d.pin.indexOf('.'));
      const inputs = d.entry.pins.filter((p) => p.unit === d.unit && p.type === 'input').map((p) => voltsOf(`${ref}.${p.name}`));
      if (!inputs.length || inputs.some((v) => v !== d.low && v !== d.high)) return undefined;
      const levels = inputs.map((v) => v === d.high);
      const ones = levels.filter(Boolean).length;
      const level: Record<string, boolean> = {
        and: ones === levels.length,
        nand: ones !== levels.length,
        or: ones > 0,
        nor: ones === 0,
        xor: ones % 2 === 1,
        xnor: ones % 2 === 0,
        buffer: levels[0],
        not: !levels[0],
      };
      return levels.length === 1 || (gate !== 'buffer' && gate !== 'not') ? level[gate] : undefined;
    };
    for (const d of drives) {
      const v = voltsOf(d.pin);
      if (v === undefined || makes(d, v)) continue;
      const ref = d.pin.slice(0, d.pin.indexOf('.'));
      // A spare gate whose inputs are tied to the supply or ground: its output never leaves the
      // level they give it. On the wire of that level, it never works against anything.
      const stays = steady(d);
      if (stays !== undefined && v === (stays ? d.high : d.low)) continue;
      out.push({
        severity: d.strong ? 'danger' : 'warning',
        code: 'OUTPUT_ON_SUPPLY',
        // A spare gate whose inputs are tied off holds the other level all the time; any other output
        // shorts the supply each time it goes the other way.
        message: `${d.label} is an output on ${v === 0 ? 'ground' : signed(v)}. ${stays !== undefined ? 'Leave it with no wire.' : 'Give it its own wire.'}`,
        refs: [ref],
      });
    }
    const inputsOf = (d: (typeof drives)[number]) => {
      const ref = d.pin.slice(0, d.pin.indexOf('.'));
      return d.entry.pins
        .filter((p) => p.unit === d.unit && p.type === 'input')
        .map((p) => netOf(`${ref}.${p.name}`)?.name ?? `${ref}.${p.name}`)
        .sort()
        .join(' ');
    };
    const side = (x: (typeof drives)[number], y: (typeof drives)[number]) =>
      x.entry.id === y.entry.id && !!x.entry.gate && x.unit !== undefined && y.unit !== undefined && inputsOf(x) === inputsOf(y) && inputsOf(x) !== '';
    for (const net of c.nets) {
      if (voltsOf(net.pins[0]) !== undefined) continue;
      const on = drives.filter((d) => net.pins.includes(d.pin));
      if (on.length < 2 || on.every((d) => side(d, on[0]))) continue;
      const strong = on.every((d) => d.strong);
      const refs = [...new Set(on.map((d) => d.pin.slice(0, d.pin.indexOf('.'))))].sort(byName);
      out.push({
        severity: strong ? 'danger' : 'warning',
        code: 'OUTPUTS_JOINED',
        message: `${few(on.map((d) => d.label).sort(byName), 2)} are outputs on one wire. Separate them.`,
        refs,
      });
    }
  }

  // Mistakes certain from how a 555 works: held in reset by its RESET pin on ground, its discharge
  // pin straight on the supply, which it joins to ground inside each time the timing capacitor
  // discharges, and an electrolytic the wrong way round on a pin that sits between ground and the
  // supply while it runs.
  function timerChecks(): void {
    for (const part of c.parts) {
      const entry = part.part ? catalog.entry(part.part) : undefined;
      if (!entry) continue;
      const pin = (name: string) => `${part.ref}.${name}`;
      const ground = entry.pins.find((x) => x.type === 'ground');
      const supply = entry.pins.find((x) => x.type === 'supply');
      if (!ground || !supply) continue;
      const [gnd, vcc] = [netOf(pin(ground.name)), netOf(pin(supply.name))];
      const [vg, vs] = [voltsOf(pin(ground.name)), voltsOf(pin(supply.name))];
      // With its supply the wrong way round, that is what is said (CHIP_SUPPLY_REVERSED).
      if (vg !== undefined && vs !== undefined && vs <= vg) continue;
      for (const t of timersOf(entry)) {
        const p = (name: string) => entry.pins.find((x) => x.name === `${t}${name}`)!;
        const [reset, disch] = [p('RESET'), p('DISCH')];
        // A 556's other timer may be stopped on purpose with nothing else wired.
        if (reset && timerUsed(part.ref, entry, t) && timerHeld(part.ref, entry, t)) {
          out.push({
            severity: 'warning',
            code: 'TIMER_RESET_LOW',
            message: `${chipPin(pin(reset.name))} is on ground and stops ${t ? `timer ${t.trim()}` : part.ref}. Join it to the supply.`,
            refs: [part.ref],
          });
        }
        const vd = voltsOf(pin(disch.name));
        if (netOf(pin(disch.name)) && (netOf(pin(disch.name)) === vcc || (vd !== undefined && vg !== undefined && vd > vg))) {
          out.push({
            severity: 'danger',
            code: 'DISCHARGE_ON_SUPPLY',
            message: `${chipPin(pin(disch.name))} goes straight to ${vd !== undefined ? signed(vd) : 'the supply'}. Add a resistor there.`,
            refs: [part.ref],
          });
        }
        if (vg === undefined || vs === undefined || vs <= vg) continue;
        for (const name of ['TRIG', 'THRES', 'CONT']) {
          const at = entry.pins.find((x) => x.name === `${t}${name}`);
          const net = at && netOf(pin(at.name));
          if (!net || net === gnd || net === vcc || voltsOf(pin(at.name)) !== undefined) continue;
          for (const cap of c.parts.filter((x) => x.kind === 'capacitor-polarized')) {
            const [plus, minus] = [netOf(`${cap.ref}.+`), netOf(`${cap.ref}.-`)];
            const low = minus === net && (plus === gnd || voltsOf(`${cap.ref}.+`) === vg);
            const high = plus === net && (minus === vcc || voltsOf(`${cap.ref}.-`) === vs);
            if ((!low && !high) || out.some((x) => x.code === 'CAP_REVERSED' && x.refs.includes(cap.ref))) continue;
            out.push({
              severity: 'warning',
              code: 'CAP_REVERSED',
              // Its other leg is on a pin that is between ground and the supply while the timer runs.
              message: low ? turned([cap.ref], 'plus leg', vg) : turned([cap.ref], 'minus leg', vs),
              refs: [cap.ref],
            });
          }
        }
      }
    }
  }

  // A logic input whose only wire goes to a switch or button on a supply: while the switch is open
  // the input is joined to nothing, and an input left like that may read high or low (a TTL one
  // reads high, but weakly). Chips only:
  // a board's pins have a pull-up resistor inside that its program can turn on.
  function switchInputChecks(): void {
    const logicInput = (p: string) => {
      const entry = entryOf(p);
      return !!entry && chipInput(p) && (isLogic(entry) || timersOf(entry).length > 0);
    };
    for (const net of c.nets) {
      if (voltsOf(net.pins[0]) !== undefined || net.pins.some((p) => openEnds.has(p))) continue;
      const inputs = net.pins.filter(logicInput);
      const rest = net.pins.filter((p) => !inputs.includes(p));
      const sw = rest.length ? partOf(rest[0]) : undefined;
      const entry = sw?.part ? catalog.entry(sw.part) : undefined;
      if (!inputs.length || !sw || !entry?.family || !SWITCHES.has(entry.family) || rest.some((p) => partOf(p) !== sw)) continue;
      // The groups of its pins it joins in each position.
      const names = entry.pins.map((p) => p.name);
      const positions: string[][][] =
        entry.family === 'button'
          ? [[['1', '2'], ['3', '4']], [['1', '2', '3', '4']]]
          : entry.family === 'switch'
            ? [[['COM', '1'], ['3']], [['COM', '3'], ['1']]]
            : [names.map((n) => [n]), names.slice(0, names.length / 2).map((n, i) => [n, names[names.length - 1 - i]])];
      if (!positions.flat(2).every((n) => names.includes(n))) continue;
      const mine = new Set(rest.map(legOf));
      // What the input's wire is joined to through the switch in each position.
      const reached = positions.map((groups) => groups.filter((g) => g.some((n) => mine.has(n))).flatMap((g) => g.filter((n) => !mine.has(n)).map((n) => netOf(`${sw.ref}.${n}`))));
      const elsewhere = reached.map((r) => [...new Set(r.filter((n) => n && n !== net))]);
      const open = elsewhere.findIndex((r) => r.length === 0);
      const closed = elsewhere.find((r) => r.length > 0);
      const rail = closed?.length === 1 ? voltsOf(closed[0]!.pins[0]) : undefined;
      if (open < 0 || rail === undefined) continue;
      const chipGround = (p: string) => {
        const g = entryOf(p)!.pins.find((x) => x.type === 'ground');
        return g && voltsOf(`${p.slice(0, p.indexOf('.'))}.${g.name}`);
      };
      const toGround = inputs.every((p) => chipGround(p) === rail);
      const opened = entry.family === 'switch' ? 'switched over' : 'open';
      out.push({
        severity: 'warning',
        code: 'SWITCH_INPUT_FLOATING',
        message: `${few(inputs.map(chipPin).sort(byName), 1)} ${inputs.length > 1 ? 'join' : 'joins'} nothing while ${sw.ref} is ${opened}. Add 10 kΩ to ${toGround ? 'the supply' : 'ground'}.`,
        refs: [sw.ref, ...new Set(inputs.map((p) => p.slice(0, p.indexOf('.'))))],
      });
    }
  }

  // A transistor whose collector is on the lowest supply (an NPN) or the highest (a PNP): its
  // emitter can never be on the other side of it, so it can't work as drawn. Not one wired as a
  // diode (its base on its collector or emitter), with its base open, or with a capacitor on its
  // emitter, as a transistor that oscillates with its legs reversed on purpose is.
  function collectorChecks(): void {
    if (new Set(rails).size < 2 || !bounded) return;
    for (const part of c.parts) {
      const entry = part.part ? catalog.entry(part.part) : undefined;
      if (entry?.family !== 'transistor' || out.some((x) => x.code === 'TRANSISTOR_UPSIDE_DOWN' && x.refs.includes(part.ref))) continue;
      const pin = (name: string) => `${part.ref}.${name}`;
      const npn = entry.polarity === 'npn';
      const [vc, ve] = [voltsOf(pin('C')), voltsOf(pin('E'))];
      const [b, e, col] = [netOf(pin('B')), netOf(pin('E')), netOf(pin('C'))];
      if (vc !== (npn ? lowest : highest) || ve !== undefined || !b || !e || b === col || b === e || e.pins.length < 2) continue;
      if (e.pins.some((p) => partOf(p)?.kind === 'capacitor' || partOf(p)?.kind === 'capacitor-polarized')) continue;
      out.push({
        severity: 'warning',
        code: 'TRANSISTOR_UPSIDE_DOWN',
        message: `${part.ref} looks upside down (collector on ${signed(vc!)}), or is ${npn ? 'a PNP' : 'an NPN'}. Check it.`,
        refs: [part.ref],
      });
    }
  }
}

// Said of a part that has to be turned round, or looks as if it has: the leg that shows it, and the
// voltage that leg leads to. Always as something that looks so: what is sure is said by its own check.
function turned(refs: string[], leg?: string, at?: number): string {
  const many = refs.length > 1;
  const why = leg && at !== undefined ? `, as ${many ? `their ${leg}s lead` : `its ${leg} leads`} to ${signed(at)}` : '';
  return `${few(refs)} ${many ? 'look' : 'looks'} the wrong way round${why}. Turn ${many ? 'them' : 'it'}${why ? '' : ' round'}.`;
}

// Said of a power pin that nothing feeds: with no wire, only a name, or a wire only to other pins of
// its part.
type Loose = 'none' | 'name' | 'self';
const noPower = (at: string, loose: Loose, to: string): string => `${at} ${{ none: 'has no wire', name: 'has only a name', self: 'only joins its own pins' }[loose]}. Join it to ${to}.`;

// A pin that goes nowhere. A wire of the part's own is there, but in nothing.
function noWire(ref: string, entry: CatalogEntry, p: CatalogEntry['pins'][number], labels?: string): string {
  if (!isLoose(p.end)) return `${ref} ${pinSaid(entry, p, labels)} has no wire.`;
  if (p.end === 'plug') return `The plug of ${ref} goes nowhere.`;
  return entry.module!.wires === 'alike' ? `A wire of ${ref} goes nowhere.` : `The ${labelOn(entry, p.name, labels)} wire of ${ref} goes nowhere.`;
}

// What to say about a chip's input with no wire, and what to do with it. `drawn`: the chip was drawn
// gate by gate, so the gate is named as the Check screen draws it (U1A).
function floating(ref: string, entry: CatalogEntry, pin: CatalogEntry['pins'][number], drawn: boolean, labels?: string): string {
  const at = `${pinSaid(entry, pin, labels)} has no wire.`;
  // A 555's RESET stops it while it is low.
  if (/^\d?RESET$/.test(pin.name) && entry.pins.some((p) => /^\d?DISCH$/.test(p.name))) return `${ref} ${at} Join it to the supply.`;
  const gate = drawn && entry.gate && pin.unit !== undefined;
  // An op-amp's or a comparator's input that is drawn is used: it has a place to go.
  if (gate && (entry.gate === 'opamp' || entry.gate === 'comparator' || entry.gate === 'amplifier')) return `${ref}${String.fromCharCode(64 + pin.unit!)} ${at} Check your schematic.`;
  return `${ref}${gate ? String.fromCharCode(64 + pin.unit!) : ''} ${at} Wire it, to supply or ground if unused.`;
}

// Would joining these two pins short one supply straight to another?
export function wouldShortSupplies(c: Circuit, a: string, b: string): boolean {
  const na = c.nets.find((n) => n.pins.includes(a))?.name;
  const nb = c.nets.find((n) => n.pins.includes(b))?.name;
  if (!na || !nb || na === nb) return false;
  const isSupply = (n: string) => c.supplies.some((s) => s.net === n);
  return isSupply(na) && isSupply(nb);
}
