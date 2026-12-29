// Which wire goes where, for a student who says which board and which modules they have. The answer is an
// ordinary circuit, so the checks, the breadboard, the steps and the links take it as they take a drawn one.
//
// No pin is ever worked out from its name. What a board's pin can do and what a module's signal needs are in
// their catalog entries, each read twice (catalog/README.md), and a signal nobody read stays without a wire.
//
// The parts are wired in the order they are given, each on pins that are free by then, so one more part at the
// end moves no signal wire. What a part runs from can change: a servo on the board's 5 V pin goes to a battery
// once it is not alone there, and a new supply can take the rail another one had. Each such change is told in
// `notices`, by what was kept: a student who built it before has to move those wires first.
// Within a part the scarcest signals go first: SDA and SCL, changing voltages, PWM and
// servos, serial, interrupts, plain signals. A board's plain pins are handed out in an order that keeps the
// scarce ones for last. Where that leaves a part out, a new search over all of them may still place it: that
// moves wires, so it is a call of its own (rearrange), and the result only says that it would help (canMove).

import { askJumpers } from './ask-jumpers.ts';
import type { JumperAsk } from './ask-jumpers.ts';
import { askLabels, labelsMissing } from './ask-labels.ts';
import type { LabelsAsk } from './ask-labels.ts';
import { markOf } from './beside.ts';
import { isController } from './boards.ts';
import { BOARD_AT, namesFor, partAt, signalsTooHigh, signalVolts, wireOf } from './called.ts';
import { afterRef, asksLabels, canWire, isMotor, isStepper, labelOn, labelsPicked, rangeSaid, SMALL_LOAD, withJumpers } from './catalog.ts';
import type { BoardConnect, Catalog, CatalogEntry, CatalogPin, PinCan, PinNeed } from './catalog.ts';
import { electricalChecks } from './checks.ts';
import { CIRCUIT_FORMAT } from './circuit.ts';
import type { Circuit, Net, Part } from './circuit.ts';
import { servoPlug } from './direct.ts';
import { few, labelNames } from './naming.ts';
import { isBoard } from './packages.ts';
import { placeCircuit, PlacementError } from './place.ts';
import type { Placement } from './place.ts';
import { femaleWires } from './steps.ts';
import { supplyIssues, validateCircuit } from './validate.ts';

export interface ConnectPart {
  // Its id in the catalog.
  part: string;
  // What it is called: U2, M1. Given a name of its own where it is left out: the next free one.
  ref?: string;
}
export interface ConnectAnswer {
  // The id of the set of labels on it, or "other", and where its jumpers are, as a circuit keeps them. What a
  // servo runs from is answered as a jumper is (POWER), but no circuit keeps that: its wires say it.
  labels?: string;
  jumpers?: Record<string, string>;
}
// What a result had, so that the next one leaves it where it is, whatever comes or goes: the pin of each
// signal, and the voltage each part runs from and each battery has. And what may change, to tell the student when it
// does: where each supply wire goes ("M1.VCC": "U1.5V"), and the supply each red rail carries ("top+": "5V 5").
export interface Kept {
  pins: Record<string, string>;
  volts: Record<string, number>;
  feeds?: Record<string, string>;
  rails?: Record<string, string>;
}
// A wire that may be built already and now goes elsewhere, or rails that now carry something else.
export interface ConnectNotice {
  // The part it is about and where its wire goes now, or "rails" and what those carry.
  about: string;
  to: string;
  message: string;
}
export interface ConnectAsk {
  board?: string;
  parts: readonly (string | ConnectPart)[];
  // By the name of the part.
  answers?: Readonly<Record<string, ConnectAnswer>>;
  // The student's own choice of a pin of the board: { "U2.Trig": "D9" }.
  pins?: Readonly<Record<string, string>>;
  kept?: Kept;
}

export interface WireRow {
  // The pin of the module by its name in the catalog, and as its board prints it.
  pin: string;
  label: string;
  // Where it goes: "U1.D9", "BT1.+", "U2.OUT1", and as it is said: "9", "L298N OUT1".
  to: string;
  at: string;
  is: 'signal' | 'supply' | 'ground' | 'motor';
  // A signal: what it needs, and the pin as a program names it.
  needs?: PinNeed | 'sda' | 'scl';
  code?: string;
  // The two resistors between, or the one.
  by?: string[];
}
export interface WireGroup {
  ref: string;
  part: string;
  name: string;
  // Empty while the part is asked about, waits for the one it goes on, or can't be wired.
  rows: WireRow[];
  asks?: true;
}
export interface ConnectReason {
  pin: string;
  text: string;
}
export type ConnectCode =
  | 'NO_BOARD' | 'UNKNOWN_PART' | 'NOT_A_MODULE' | 'OTHER_LABELS' | 'NO_PIN' | 'NO_PIN_FOR_ALL' | 'LEFT_FREE' | 'NO_SUPPLY' | 'TOO_MANY_VOLTS'
  | 'NOT_YET' | 'DATA_VOLTS' | 'SERVO_PWM' | 'NO_ROOM' | 'NO_DRIVER' | 'SAME_ADDRESS' | 'PIN_REFUSED' | 'CIRCUIT';
export interface ConnectProblem {
  code: ConnectCode;
  refs: string[];
  message: string;
}
export type ConnectQuestion = LabelsAsk | JumperAsk;

export interface ConnectResult {
  // What each part is called, in the order they were given, also one we don't know.
  refs: string[];
  // What each is called in everything that is said, also the batteries and resistors: "HC-SR04", "DC motor 2". By
  // its ref, which only the data has. And the parts themselves, for the names in a finding (namesFor in called.ts).
  names: Record<string, string>;
  all: Part[];
  // Without the parts that have no wires (yet).
  circuit: Circuit;
  // One for each part we know, in the order they were given.
  wires: WireGroup[];
  reasons: ConnectReason[];
  problems: ConnectProblem[];
  questions: ConnectQuestion[];
  // What is in the circuit besides what the student has: resistors, batteries.
  added: Part[];
  // How many female-to-male jumper wires the build takes, once it is known to fit.
  femaleWires?: number;
  kept: Kept;
  // What changed of what was kept, but for the pins of signals. Empty where nothing a student may have built moves.
  notices: ConnectNotice[];
  // The supply each red rail carries now, without what was kept of before: as in `kept`.
  rails?: Record<string, string>;
  // A new search over all the parts would leave out less, but moves wires.
  canMove?: true;
}

const NEEDS_A_BOARD = 'Connect needs a board, such as an Uno.';
// What a battery holder or a pack gives, the usual ones first. A stepper motor for 5 V gets a supply of 5 V.
const BATTERIES = [6, 7.4, 9, 12];
const OWN_FIVE = 5;
// What one micro servo runs from, where the board's 5 V pin will do: that pin or a battery.
export const POWER = 'power';
// What the other parts draw has to stay under this. USB gives 500 mA, and the board itself takes about 50. The servo is
// taken at 360 mA, more than the 100 to 250 it draws while it moves. That is not enough for a blocked one: 360 mA is
// the lowest figure for that, measured by ProtoSupplies, and most sources give 500 to 750. So a blocked servo can still
// reset the board, which the checks say (motors.ts).
const BESIDE_SERVO = 90;

interface Item {
  ref: string;
  id: string;
  // With every pin boards of its name have, and as it is on the student's table.
  whole: CatalogEntry;
  own: CatalogEntry;
  labels?: string;
  jumpers?: Record<string, string>;
  // Still asked about, or a board we can't wire: it keeps its pins, but has no wires.
  asks: boolean;
}
interface Signal {
  key: string;
  ref: string;
  pin: CatalogPin;
  need: PinNeed | 'sda' | 'scl';
}

const needOf = (p: CatalogPin): Signal['need'] | undefined => (p.i2c === 'data' ? 'sda' : p.i2c === 'clock' ? 'scl' : p.needs);
const RANK: Record<Signal['need'], number> = { sda: 0, scl: 0, analog: 1, pwm: 2, servo: 2, tx: 3, rx: 3, 'digital-in': 5, 'digital-out': 5, digital: 5, sck: 0, mosi: 0, miso: 0 };
const isSpi = (need: Signal['need']): boolean => need === 'sck' || need === 'mosi' || need === 'miso';
const rankOf = (s: Signal): number => (s.pin.prefers === 'interrupt' ? 4 : RANK[s.need]);
const byRank = (a: Signal, b: Signal): number => rankOf(a) - rankOf(b);
// What a module sends back as high as its own supply, or no guide says how high, with no divider known for it.
const tooHigh = ({ pin: p }: Signal): boolean => !!p.i2c || (p.type !== 'input' && (p.drive === 'unsaid' || (p.drive === 'supply' && !p.divider)));
const hasKey = (set: readonly Signal[], { key }: Signal): boolean => set.some((s) => s.key === key);

// Whether a pin of the board can do what a signal needs.
export function pinFits(board: CatalogEntry, pin: CatalogPin, need: PinNeed | 'sda' | 'scl', pullUp = false): boolean {
  const can = (c: PinCan) => !!pin.can?.includes(c);
  const { serial, servo } = board.connect!;
  switch (need) {
    case 'digital-in': return can('digital') || (can('digital-in') && !pullUp);
    case 'digital-out': case 'digital': return can('digital');
    case 'servo': return can(servo.on);
    case 'rx': case 'tx': return serial.how === 'software' ? can('digital') : can(need);
    default: return can(need);
  }
}

// A strip of LEDs, which gets a supply of its own: no guide says how short one has to be for a board's 5 V pin.
const isStrip = (e: CatalogEntry): boolean => e.module!.fromBoard === 'short';
const isServo = (e: CatalogEntry): boolean => !!servoPlug(e);
const hasSocket = (e: CatalogEntry): boolean => e.pins.some((p) => p.end === 'socket');
// A driver with screw terminals for motors, one pair for each.
const unitsOf = (e: CatalogEntry): number[] => [...new Set(e.pins.filter((p) => p.type === 'output' && p.end === 'screw' && p.unit !== undefined).map((p) => p.unit!))].sort((a, b) => a - b);
const isDriver = (e: CatalogEntry): boolean => unitsOf(e).length > 0;
const columnsOf = (e: CatalogEntry): string[] => e.pins.filter((p) => p.end === 'column').map((p) => p.name);

const within = (v: number, range: { min?: number; max: number }): boolean => v >= (range.min ?? 0) && v <= range.max;
const said = (v: number): string => String(Math.round(v * 10) / 10);
// A VIN that is fed from USB gives nearly 5 V, but no guide gives it a voltage: "no steady 5 V" is true of that board too.
const noSupply = (ref: string, range: { min?: number; max: number }, at = ''): ConnectProblem => ({ code: 'NO_SUPPLY', refs: [ref], message: `${ref} needs ${rangeSaid(range)}${at}. This board has no steady ${within(5, range) ? '5 V' : rangeSaid(range)} pin.` });

// --- the pins of the board ---

// Who has which pin. `held`: kept free for a part that is asked about, for a motor that isn't there yet, or as
// the place a student moved a wire away from, so that nothing else has to move when it is needed.
class Pins {
  readonly board: CatalogEntry;
  readonly gives: BoardConnect;
  readonly taken = new Map<string, string>();
  readonly held = new Map<string, string>();
  // SDA and SCL, which every module that has them shares, and what they are pulled up to.
  bus?: { sda: string; scl: string; volts: number };
  readonly links = new Map<string, number | undefined>();
  readonly outputs = new Map<string, string>();
  servo = false;

  constructor(board: CatalogEntry, from?: Pins) {
    this.board = board;
    this.gives = board.connect!;
    if (!from) return;
    this.taken = new Map(from.taken);
    this.held = new Map(from.held);
    this.links = new Map(from.links);
    this.outputs = new Map(from.outputs);
    this.bus = from.bus;
    this.servo = from.servo;
  }

  at(name: string): CatalogPin | undefined {
    return this.board.pins.find((p) => p.name === name);
  }

  free(name: string): boolean {
    return !this.taken.has(name) && !this.held.has(name);
  }

  // The pins for a need, in the order they are handed out.
  order(need: Signal['need'], prefers: boolean): string[] {
    const { digital, analog, servo } = this.gives;
    const stops = servo.stopsPwm ?? [];
    if (need === 'analog') return analog;
    const fit = digital.filter((name) => pinFits(this.board, this.at(name)!, need));
    if (need === 'pwm') return [...fit.filter((n) => !stops.includes(n)), ...fit.filter((n) => stops.includes(n))];
    if (need === 'servo') return [...stops, ...fit.filter((n) => !stops.includes(n))];
    return prefers ? [...fit.filter((n) => this.at(n)!.can!.includes('interrupt')), ...fit] : fit;
  }

  // Whether what else is wired leaves the pin to this need: one signal to a PWM output, and no PWM where a
  // servo stops it.
  allows(name: string, need: Signal['need'], ref: string): boolean {
    const pin = this.at(name)!;
    if (need === 'pwm' || (need === 'servo' && this.gives.servo.on === 'pwm')) {
      const other = pin.pwmOut === undefined ? undefined : this.outputs.get(pin.pwmOut);
      if (other !== undefined && other !== name) return false;
      if (need === 'pwm' && this.servo && this.gives.servo.stopsPwm?.includes(name)) return false;
    }
    if ((need === 'rx' || need === 'tx') && this.gives.serial.how === 'pins') {
      const mine = this.links.get(ref);
      if (mine !== undefined ? pin.uart !== mine : [...this.links.values()].includes(pin.uart)) return false;
      // Its other wire needs a pin of the same link.
      const twin = need === 'rx' ? 'tx' : 'rx';
      if (mine === undefined && !this.gives.digital.some((n) => n !== name && (this.free(n) || this.taken.get(n)?.startsWith(`${ref}.`)) && this.at(n)!.uart === pin.uart && this.at(n)!.can!.includes(twin))) return false;
    }
    return true;
  }

  take(name: string, { need, ref, key }: Signal): void {
    const pin = this.at(name)!;
    this.taken.set(name, key);
    this.held.delete(name);
    if (pin.pwmOut !== undefined && (need === 'pwm' || (need === 'servo' && this.gives.servo.on === 'pwm'))) this.outputs.set(pin.pwmOut, name);
    if (need === 'rx' || need === 'tx') this.links.set(ref, pin.uart);
    if (need === 'servo') this.servo = true;
  }
}

// What a pin prints, as a sentence says it: "Pin 9", "A0".
const printed = (board: CatalogEntry, pin: CatalogPin): string => (isBoard(board.package.type) ? markOf(board.package.type, pin) : pin.name.replace(/^GND\d$/, 'GND'));
const spoken = (mark: string): string => (/^\d+$/.test(mark) ? `Pin ${mark}` : mark);
const inside = (mark: string): string => (/^\d+$/.test(mark) ? `pin ${mark}` : mark);
// The pin as a program for that board names it: 9, A0, 18.
const inCode = (name: string): string => /^(?:GPIO|GP|D)(\d+)$/.exec(name)?.[1] ?? name;

const CANT: Record<Signal['need'], string> = {
  'digital-in': "can't read a signal",
  'digital-out': "can't send a signal",
  digital: "can't send a signal",
  analog: "can't read a changing voltage",
  pwm: 'has no PWM',
  servo: "can't steer a servo",
  sda: 'is no SDA pin',
  scl: 'is no SCL pin',
  rx: "can't receive serial data",
  tx: "can't send serial data",
  sck: 'is no SCK pin',
  mosi: 'is no MOSI pin',
  miso: 'is no MISO pin',
};

// --- the search ---

class Search {
  readonly ask: ConnectAsk;
  readonly catalog: Catalog;
  readonly board: CatalogEntry;
  readonly items: Item[];
  // A search over all the parts, that leaves nothing where it was.
  readonly fresh: boolean;
  pins: Pins;
  readonly problems: ConnectProblem[] = [];
  // Each signal's pin on the board.
  readonly at = new Map<string, string>();
  readonly keep: Kept = { pins: {}, volts: {} };
  // The parts that can't be wired.
  readonly out = new Set<string>();
  // What each motor or servo goes on: a unit of a driver, a socket, a column.
  readonly on = new Map<string, { ref: string; unit?: number; column?: string }>();
  // The supply of its own each load has, in volts.
  readonly own = new Map<string, number>();
  readonly choices = new Map<string, string>();

  constructor(ask: ConnectAsk, catalog: Catalog, board: CatalogEntry, items: Item[], fresh: boolean) {
    this.ask = ask;
    this.catalog = catalog;
    this.board = board;
    this.items = items;
    this.fresh = fresh;
    this.pins = new Pins(board);
  }

  say(code: ConnectCode, refs: string[], message: string): void {
    this.problems.push({ code, refs, message });
  }

  readonly signalsOf = (item: Item): Signal[] => item.whole.pins.flatMap((pin) => {
    const need = needOf(pin);
    return need ? [{ key: `${item.ref}.${pin.name}`, ref: item.ref, pin, need }] : [];
  });

  // The voltages of the board's own pins.
  volts(): number[] {
    return [...new Set(this.board.pins.flatMap((p) => (p.volts !== undefined && !p.joined ? [p.volts] : [])))].sort((a, b) => b - a);
  }
  // The most a signal pin of it takes, and what one gives.
  get most(): number | undefined {
    return this.board.limits?.pinMaxVolts;
  }
  get signal(): number {
    return signalVolts(this.board);
  }

  // The student's choices that name a signal and a pin.
  readChoices(): void {
    for (const [key, name] of Object.entries(this.ask.pins ?? {})) {
      const dot = key.indexOf('.');
      const item = this.items.find((x) => x.ref === key.slice(0, dot));
      // Of a part that is gone.
      if (!item) continue;
      const wanted = key.slice(dot + 1);
      const signal = this.signalsOf(item).find((s) => s.pin.name === wanted) ?? this.signalsOf(item).find((s) => labelNames(wanted, s.pin));
      if (!signal) {
        this.say('PIN_REFUSED', [item.ref], `${item.ref} ${wanted.slice(0, 20)} is no signal we can move.`);
        continue;
      }
      const pin = this.board.pins.find((p) => p.name === name) ?? this.board.pins.find((p) => p.type !== 'nc' && printed(this.board, p) === name);
      const why = pin ? this.refusal(pin, signal) : `This board has no pin ${name.slice(0, 20)}.`;
      if (why) this.say('PIN_REFUSED', [item.ref], why);
      else this.choices.set(signal.key, pin!.name);
    }
  }

  // Why the student can't have that pin for the signal, whatever else is wired.
  refusal(pin: CatalogPin, { need, pin: { pullUp } }: Signal): string | undefined {
    const start = spoken(printed(this.board, pin));
    if (pin.avoid === 'twin') return `${start} is the same wire as ${pin.joined}. Pick ${pin.joined}.`;
    const why = { 'usb-serial': 'is for the USB cable', boot: 'can keep the board from starting', flash: "is for the board's own memory", disputed: 'is one we are not sure about' };
    if (pin.avoid) return `${start} ${why[pin.avoid]}. Pick another pin.`;
    if (!pin.can) return `${start} is no signal pin. Pick another pin.`;
    if (pinFits(this.board, pin, need, pullUp) || (need === 'analog' && pin.can.includes('analog-no-wifi'))) return undefined;
    return `${start} ${need === 'digital-in' && pullUp ? 'has no pull-up' : CANT[need]}. Pick another pin.`;
  }

  // The supply of a part from the board's own pins, or why there is none. `bus`: the voltage SDA and SCL are at.
  feed(item: Item, pin: CatalogPin, wired: Signal[], bus?: number): { volts: number } | { problem: ConnectProblem } {
    const { ref, whole } = item;
    const range = pin.takes ?? item.own.limits?.supplyVolts;
    const feed = whole.module!.feed;
    const takes = (v: number) => (range ? within(v, range) : v === feed);
    // On a board whose pins take less than it gives, its own voltage first: what comes back is then never too much.
    const all = this.most === undefined ? this.volts() : [...this.volts()].reverse();
    const order = [...new Set([...(feed !== undefined ? [feed] : []), ...all])].filter((v) => all.includes(v) && takes(v));
    if (!order.length) return { problem: noSupply(ref, range ?? { min: feed, max: feed ?? 0 }) };
    const shares = wired.some((s) => s.need === 'sda');
    const safe = order.filter((v) => this.most === undefined || v <= this.most || !wired.some(tooHigh));
    if (!safe.length) return { problem: { code: 'TOO_MANY_VOLTS', refs: [ref], message: `${ref} needs ${said(order[0])} V, and what it sends back may be too much for this board.` } };
    const kept = this.fresh ? undefined : this.ask.kept?.volts[ref];
    const pick = shares && bus !== undefined ? safe.find((v) => v === bus) : safe.find((v) => v === kept) ?? safe[0];
    if (pick === undefined) return { problem: { code: 'DATA_VOLTS', refs: [ref], message: `${ref} needs ${said(safe[0])} V, and SDA and SCL are at ${said(bus!)} V.` } };
    return { volts: pick };
  }

  // The voltage of the battery, or of the supply, a load has of its own: what its board, and every motor made to
  // go on that, takes.
  load({ own, ref }: Item, range: { min?: number; max: number } | undefined, on: (e: CatalogEntry) => boolean): number | undefined {
    const drop = own.module!.drop ?? 0;
    const motors = this.catalog.entries().filter((e) => e.module && on(e)).flatMap((e) => e.limits?.supplyVolts ?? []);
    const { absoluteMaxSupplyVolts: most, mostGuides } = own.limits ?? {};
    const fits = (v: number) => (!range || within(v, range)) && v <= (most ?? v) && (!mostGuides || within(v, mostGuides)) && motors.every((m) => within(v - drop, m));
    const kept = this.fresh ? undefined : this.ask.kept?.volts[`${ref} own`];
    return kept !== undefined && fits(kept) ? kept : BATTERIES.find(fits) ?? (fits(OWN_FIVE) ? OWN_FIVE : undefined);
  }

  // Whether it runs from a voltage of the board that its signal pins take too.
  canRunLow(item: Item): boolean {
    const main = this.boardSupply(item);
    const range = main && (main.takes ?? item.own.limits?.supplyVolts);
    return !range || this.most === undefined || this.volts().some((v) => v <= this.most! && within(v, range));
  }

  // Which sets of signals to try for a part, the fullest first. Those of every kind of board it comes as: which
  // one it is may only be said later, and nothing else moves then.
  sets(item: Item): Signal[][] {
    const all = this.signalsOf(item);
    const units = unitsOf(item.whole);
    const of = (names: string[]) => all.filter((s) => names.includes(s.pin.name)).sort(byRank);
    const every = (item.whole.module!.connect ?? []).map(of);
    // On a board that takes less than the module runs from, the sets without what is too high for it, if there are any.
    const low = this.canRunLow(item) ? every : every.filter((set) => !set.some(tooHigh));
    const sets = low.length ? low : every;
    // An optional signal the student gave a pin.
    const more = all.filter((s) => this.choices.has(s.key) && (sets === every || !tooHigh(s)));
    const full = sets.map((set) => [...set, ...more.filter((s) => !set.includes(s))].sort(byRank));
    if (!units.length) return full;
    // A driver for all its motors, or for the first alone. Pins are kept for one that may come later, but not
    // in a search anew.
    const live = this.fresh ? units.filter((u) => this.turns(item, u)) : units;
    return [live, live.slice(0, 1)].slice(0, live.length).map((us) => sets[0].filter((s) => s.pin.unit === undefined || us.includes(s.pin.unit)));
  }

  // One pin for a signal, on a copy of what is taken. The problem where there is none.
  one(pins: Pins, signal: Signal, volts: number | undefined, held: boolean): string | ConnectProblem {
    const { key, ref, need, pin } = signal;
    const none = (code: ConnectCode, message: string): ConnectProblem => ({ code, refs: [ref], message });
    const kept = this.fresh ? undefined : this.ask.kept?.pins[key];
    if (need === 'sda' || need === 'scl') {
      if (!pins.bus) {
        const bus = this.newBus(pins);
        if (!bus) return none('NO_PIN', `${ref} needs SDA and SCL, and a pin for them is in use.`);
        pins.bus = { ...bus, volts: volts! };
        for (const as of ['sda', 'scl'] as const) pins.take(bus[as], { key: as === 'sda' ? 'SDA' : 'SCL', ref, need: as, pin });
      }
      return pins.bus[need];
    }
    const { serial, servo } = pins.gives;
    if ((need === 'rx' || need === 'tx') && !pins.links.has(ref) && pins.links.size >= serial.most) return none('NO_PIN', `This board has no serial link left for ${ref}.`);
    const stopped = need === 'servo' && !pins.servo ? servo.stopsPwm?.find((n) => pins.taken.has(n) && this.needAt(n) === 'pwm') : undefined;
    if (stopped) return none('SERVO_PWM', `A servo stops the PWM of ${inside(printed(this.board, pins.at(stopped)!))}, which ${pins.taken.get(stopped)!.split('.')[0]} uses.`);
    const chosen = this.choices.get(key);
    const usable = (name: string | undefined): name is string => {
      const at = name === undefined ? undefined : pins.at(name);
      return !!at && !at.avoid && pinFits(this.board, at, need, pin.pullUp) && pins.allows(name!, need, ref);
    };
    const others = new Set([...this.choices].filter(([k]) => k !== key).map(([, name]) => name));
    // Where it was, or the first that is free and that no other signal was given by the student.
    const found = usable(kept) && (pins.free(kept) || pins.taken.get(kept) === key) ? kept : pins.order(need, !!pin.prefers).find((n) => pins.free(n) && !others.has(n) && usable(n));
    if (chosen !== undefined) {
      const by = pins.taken.get(chosen);
      if (by !== undefined && by !== key) this.refused.set(key, `${spoken(printed(this.board, pins.at(chosen)!))} is in use by ${this.called(by)}. Pick another pin.`);
      else if (!pins.allows(chosen, need, ref)) this.refused.set(key, `${spoken(printed(this.board, pins.at(chosen)!))} doesn't go with the other wires. Pick another pin.`);
      else {
        this.refused.delete(key);
        pins.take(chosen, signal);
        if (found !== undefined && found !== chosen && !this.fresh && kept === undefined) pins.held.set(found, `${key} was`);
        return chosen;
      }
    }
    if (found === undefined) return none('NO_PIN', `No free ${isSpi(need) ? 'SPI ' : need === 'analog' ? 'analog ' : need === 'pwm' || (need === 'servo' && servo.on === 'pwm') ? 'PWM ' : ''}pin on this board for ${ref}.`);
    pins.take(found, signal);
    if (held) {
      pins.taken.delete(found);
      pins.held.set(found, key);
    }
    return found;
  }
  readonly refused = new Map<string, string>();
  readonly needs = new Map<string, Signal['need']>();
  needAt(name: string): Signal['need'] | undefined {
    const key = this.pins.taken.get(name);
    return key === undefined ? undefined : this.needs.get(key);
  }
  // "U2 Trig", or what every module with those shares.
  called(key: string): string {
    const [ref, name] = [key.slice(0, key.indexOf('.')), key.slice(key.indexOf('.') + 1)];
    const item = this.items.find((x) => x.ref === ref);
    return item ? `${ref} ${afterRef(labelOn(item.own, name, item.labels))}` : key;
  }

  // The two pins of SDA and SCL: those the student chose for one of the modules, those they were on, or the
  // board's own.
  newBus(pins: Pins): { sda: string; scl: string } | undefined {
    const modules = this.items.filter((x) => x.whole.pins.some((p) => p.i2c));
    const of = (as: 'data' | 'clock', from: (key: string) => string | undefined) => modules.map((x) => from(`${x.ref}.${x.whole.pins.find((p) => p.i2c === as)!.name}`)).find((x) => x !== undefined);
    const { i2c, digital } = pins.gives;
    const open = (name: string | undefined, as: PinCan): name is string => {
      const pin = name === undefined ? undefined : pins.at(name);
      return !!pin && !pin.avoid && !!pin.can?.includes(as) && pins.free(name!);
    };
    const kept = (as: 'data' | 'clock') => (this.fresh ? undefined : of(as, (key) => this.ask.kept?.pins[key]));
    const chosen = { data: of('data', (key) => this.choices.get(key)), clock: of('clock', (key) => this.choices.get(key)) };
    const together = (a: string, b: string) => a !== b && pins.at(a)!.bus === pins.at(b)!.bus;
    const tries: [string | undefined, string | undefined][] = [[chosen.data ?? kept('data') ?? i2c.data, chosen.clock ?? kept('clock') ?? i2c.clock]];
    if (chosen.data && !chosen.clock) tries.push(...digital.map((n): [string, string] => [chosen.data!, n]));
    if (chosen.clock && !chosen.data) tries.push(...digital.map((n): [string, string] => [n, chosen.clock!]));
    tries.push([kept('data'), kept('clock')], [i2c.data, i2c.clock]);
    const found = tries.find((pair): pair is [string, string] => open(pair[0], 'sda') && open(pair[1], 'scl') && together(pair[0], pair[1]));
    if (found) {
      for (const [as, name] of [['data', found[0]], ['clock', found[1]]] as const) {
        const [key, wish] = [...this.choices].find(([k, x]) => x === chosen[as] && modules.some((m) => k === `${m.ref}.${m.whole.pins.find((p) => p.i2c === as)!.name}`)) ?? [];
        if (key && wish !== name) this.refused.set(key, `${spoken(printed(this.board, pins.at(wish!)!))} can't be ${as === 'data' ? 'SDA' : 'SCL'} now. Pick another pin.`);
      }
    }
    return found && { sda: found[0], scl: found[1] };
  }

  // A part with its supply and pins, or why not. Nothing is taken where it fails.
  onto(item: Item): ConnectProblem | undefined {
    let first: ConnectProblem | undefined;
    const sets = this.sets(item);
    for (const set of sets) {
      const pins = new Pins(this.board, this.pins);
      const main = this.boardSupply(item);
      const got = main && this.feed(item, main, set, this.pins.bus?.volts);
      if (got && 'problem' in got) return got.problem;
      const found = new Map<string, string>();
      let problem: ConnectProblem | undefined;
      for (const s of set) {
        this.needs.set(s.key, s.need);
        const pin = this.one(pins, s, got?.volts, this.idle(item, s));
        if (typeof pin !== 'string') {
          problem = pin;
          break;
        }
        found.set(s.key, pin);
      }
      if (problem) {
        first ??= problem;
        continue;
      }
      this.pins = pins;
      if (got) this.keep.volts[item.ref] = got.volts;
      for (const [key, pin] of found) {
        this.at.set(key, pin);
        this.keep.pins[key] = pin;
      }
      this.lost(item, sets[0], set);
      return undefined;
    }
    return first;
  }
  // The signals a part goes without, as there was no pin for them. Nothing of a motor that isn't there.
  lost(item: Item, all: Signal[], got: Signal[]): void {
    if (item.asks || isDriver(item.whole)) return;
    const gone = all.filter((s) => !hasKey(got, s) && item.own.pins.some((p) => p.name === s.pin.name));
    if (gone.length) this.say('NO_PIN_FOR_ALL', [item.ref], `No pin is left for ${item.ref} ${few(gone.map((s) => labelOn(item.own, s.pin.name, item.labels)))}. The rest works without.`);
    // And those that are too high for this board (sets).
    const high = this.signalsOf(item).filter((s) => item.whole.module!.connect![0].includes(s.pin.name) && !hasKey(all, s));
    if (high.length) this.say('LEFT_FREE', [item.ref], `Leave ${few(high.map((s) => labelOn(item.own, s.pin.name, item.labels)))} on ${item.ref} free, as its ${said(this.keep.volts[item.ref])} V is too much for this board.`);
  }
  // A signal that has no wire yet, though its pin is kept for it.
  idle(item: Item, s: Signal): boolean {
    if (item.asks || !item.own.pins.some((p) => p.name === s.pin.name)) return !s.pin.i2c;
    return s.pin.unit !== undefined && unitsOf(item.whole).includes(s.pin.unit) && !this.turns(item, s.pin.unit);
  }
  // Whether a driver turns a motor with that pair of terminals. One with no motor yet has its first ready.
  turns(driver: Item, unit: number): boolean {
    const mine = [...this.motors.values()].filter((x) => x.ref === driver.ref).map((x) => x.unit);
    return mine.length ? mine.includes(unit) : unit === unitsOf(driver.whole)[0];
  }

  // Which driver each motor goes on, and which pair of its terminals: where it was, then the first that is free.
  readonly motors = new Map<string, { ref: string; unit?: number }>();
  pairMotors(): void {
    interface Place { ref: string; unit?: number; fits?: string }
    const places = this.items.flatMap((x): Place[] => (isDriver(x.whole) ? unitsOf(x.whole).map((unit) => ({ ref: x.ref, unit })) : hasSocket(x.whole) ? [{ ref: x.ref, fits: x.whole.module!.fits }] : []));
    const motors = this.items.filter((x) => isMotor(x.whole) || isStepper(x.whole));
    const name = (p: Place) => `${p.ref}.${p.unit ?? 'socket'}`;
    const kept = this.fresh ? {} : this.ask.kept?.pins ?? {};
    const put = (item: Item, at: number) => {
      const [p] = places.splice(at, 1);
      this.motors.set(item.ref, { ref: p.ref, unit: p.unit });
      this.keep.pins[item.ref] = name(p);
    };
    for (const again of [true, false]) {
      for (const item of motors.filter((x) => !this.motors.has(x.ref))) {
        const at = places.findIndex((p) => p.fits === item.whole.module!.fits && (!again || name(p) === kept[item.ref]));
        if (at >= 0) put(item, at);
      }
    }
  }

  // The supply pin the board's own voltage goes to: none for a part that runs from a supply of its own.
  boardSupply({ whole }: Item): CatalogPin | undefined {
    if (isServo(whole) || isDriver(whole) || hasSocket(whole) || isStrip(whole)) return undefined;
    return whole.pins.find((p) => p.type === 'supply' && p.name !== whole.module!.columns?.supply);
  }

  run(): void {
    this.readChoices();
    this.pairMotors();
    if (!this.fresh) this.lock();
    const wanted = this.items.filter((x) => !isMotor(x.whole) && !isStepper(x.whole));
    if (this.fresh) this.all(wanted);
    else for (const item of wanted) this.settle(item, this.wire(item));
    this.hang();
    for (const [key, why] of this.refused) if (this.at.has(key)) this.say('PIN_REFUSED', [key.slice(0, key.indexOf('.'))], why);
    this.addresses();
  }

  // What a result had stays where it was: no other part gets those pins.
  lock(): void {
    const { pins, volts }: Kept = this.ask.kept ?? { pins: {}, volts: {} };
    for (const { ref, whole } of this.items) {
      const [sda, scl] = (['data', 'clock'] as const).map((as) => `${ref}.${whole.pins.find((p) => p.i2c === as)?.name}`);
      const [data, clock] = [pins[sda], pins[scl]];
      if (this.pins.bus || data === undefined || clock === undefined || volts[ref] === undefined || !this.canBe(data, 'sda') || !this.canBe(clock, 'scl')) continue;
      // Unless the student moves them.
      if (this.items.some((x) => x.whole.pins.some((p) => p.i2c && this.choices.has(`${x.ref}.${p.name}`)))) break;
      this.pins.bus = { sda: data, scl: clock, volts: volts[ref] };
      this.pins.taken.set(data, 'SDA');
      this.pins.taken.set(clock, 'SCL');
    }
    for (const item of this.items) {
      for (const s of this.signalsOf(item)) {
        const name = pins[s.key];
        const pin = name === undefined ? undefined : this.pins.at(name);
        // SDA and SCL are shared: taken with the first module that has them.
        if (!pin || pin.avoid || s.pin.i2c || (this.choices.has(s.key) && this.choices.get(s.key) !== name)) continue;
        if (this.pins.free(name)) {
          this.pins.take(name, s);
          this.needs.set(s.key, s.need);
        }
      }
    }
  }

  canBe(name: string, as: PinCan): boolean {
    const pin = this.pins.at(name);
    return !!pin && !pin.avoid && !!pin.can?.includes(as);
  }

  settle(item: Item, problem: ConnectProblem | undefined): void {
    if (!problem) return;
    this.out.add(item.ref);
    if (!item.asks) this.problems.push(problem);
  }

  wire(item: Item): ConnectProblem | undefined {
    if (this.unread(item)) return this.unread(item);
    if (isServo(item.whole) && this.ontoDriver(item)) return undefined;
    return this.ownSupply(item) ?? this.onto(item);
  }

  unread(item: Item): ConnectProblem | undefined {
    const { whole, ref } = item;
    if (!canWire(whole)) return { code: 'NOT_YET', refs: [ref], message: `We can't pick the pins for ${ref} yet. Draw its wires instead.` };
    // What the board sends is more than it takes, and no reading has a divider for that.
    const low = whole.module!.connect?.length ? this.sets(item).at(-1)!.find(({ pin }) => pin.maxVolts !== undefined && pin.maxVolts < this.signal && !pin.divider) : undefined;
    return low && { code: 'TOO_MANY_VOLTS', refs: [ref], message: signalsTooHigh(ref, low.pin.maxVolts!, 'U1', this.signal, this.catalog) };
  }

  // The 5 V pin a servo can run from, on a board where that was read.
  servoPin(item: Item): CatalogPin | undefined {
    return isServo(item.whole) && this.board.connect!.servo.feedsOne ? this.board.pins.find((p) => p.volts === OWN_FIVE && !p.joined) : undefined;
  }
  // Why it can't be that one now: only for one servo alone, with no motor or driver there and nothing else that draws
  // much. A strip has a supply of its own, and a part we can't wire draws nothing.
  crowded(item: Item, pin: CatalogPin): string | undefined {
    const at = `The ${printed(this.board, pin)} pin`;
    const others = this.items.filter((x) => x !== item);
    if (others.some((x) => isServo(x.whole))) return `${at} can run one servo only.`;
    if (others.some(({ whole: e }) => isMotor(e) || isStepper(e) || isDriver(e) || hasSocket(e) || e.module!.columns)) return `${at} can't run a servo next to a motor or a driver.`;
    const draws = others.reduce((n, x) => n + (isStrip(x.whole) || this.unread(x) ? 0 : x.whole.module!.milliamps ?? SMALL_LOAD), 0);
    return draws < BESIDE_SERVO ? undefined : `The other parts leave too little on the ${printed(this.board, pin)} pin for a servo.`;
  }
  // From that pin, unless it can't, the student says battery, or it had one before.
  fromBoard(item: Item): boolean {
    const pin = this.servoPin(item);
    if (!pin || this.crowded(item, pin)) return false;
    const said = item.jumpers?.[POWER];
    return said === 'battery' ? false : said === 'board' || this.fresh || this.ask.kept?.volts[`${item.ref} own`] === undefined;
  }
  // Always there to be changed where either will do, and where the student said the pin and it can't be that now.
  powerAsks(): JumperAsk[] {
    return this.items.flatMap((item) => {
      const pin = item.asks || this.out.has(item.ref) || this.on.has(item.ref) ? undefined : this.servoPin(item);
      if (!pin) return [];
      const said = item.jumpers?.[POWER];
      const forced = this.crowded(item, pin);
      if (forced && said !== 'board') return [];
      const places = [{ id: 'board', says: `${printed(this.board, pin)} pin` }, { id: 'battery', says: 'Battery' }];
      return [{ ref: item.ref, name: item.whole.partNumber, jumper: POWER, printed: POWER, ask: `What does ${item.ref} run from?`, places, optional: true as const, picked: this.fromBoard(item) ? 'board' : 'battery', ...(forced ? { forced } : said === 'board' || said === 'battery' ? { answered: true as const } : {}) }];
    });
  }
  // Why a servo is on a battery.
  onBattery(item: Item): string {
    const pin = this.servoPin(item);
    if (!pin || this.crowded(item, pin)) return 'Servos need their own battery.';
    return item.jumpers?.[POWER] === 'battery' ? 'You picked a battery for it.' : 'It stays on the battery it had.';
  }

  // The supply of its own that a servo, a driver or the servos of a servo driver run from.
  ownSupply(item: Item): ConnectProblem | undefined {
    const { whole, own, ref } = item;
    const columns = whole.module!.columns;
    let volts: number | undefined;
    if (this.fromBoard(item)) {
      this.keep.volts[ref] = OWN_FIVE;
      return undefined;
    }
    if (isServo(whole)) volts = this.load(item, own.limits?.supplyVolts, () => false);
    else if (columns) volts = this.load(item, own.pins.find((p) => p.name === columns.supply)?.takes, () => false);
    else if (isDriver(whole)) volts = this.load(item, own.pins.find((p) => p.type === 'supply')?.takes ?? own.limits?.supplyVolts, isMotor);
    else if (hasSocket(whole)) volts = this.load(item, own.limits?.supplyVolts, (e) => isStepper(e) && e.module!.fits === whole.module!.fits);
    else if (isStrip(whole)) volts = this.load(item, own.limits?.supplyVolts, () => false);
    else return undefined;
    if (volts === undefined) return { code: 'NO_SUPPLY', refs: [ref], message: `We know no battery that suits ${ref} and its motors.` };
    this.own.set(ref, volts);
    this.keep.volts[`${ref} own`] = volts;
    // Its logic, where that has a terminal of its own and the jumper of its regulator is said to be off.
    for (const p of isDriver(whole) ? own.pins.filter((x) => x.type === 'supply' && x.takes).slice(1) : []) {
      const logic = this.volts().find((v) => within(v, p.takes!));
      if (logic === undefined) return noSupply(ref, p.takes!, ` at ${labelOn(own, p.name, item.labels)}`);
      this.logic.set(`${ref}.${p.name}`, logic);
    }
    return undefined;
  }
  readonly logic = new Map<string, number>();

  // The batteries, one for all that run from the same voltage, in the order they come: also of a part that is
  // still asked about, so that its answer names none of them anew.
  packs(): Map<number, string> {
    const packs = new Map<number, string>();
    const known = Object.entries(this.fresh ? {} : this.ask.kept?.volts ?? {}).filter(([name]) => /^BT\d+$/.test(name));
    for (const v of new Set(this.items.filter((x) => !this.out.has(x.ref)).flatMap((x) => this.own.get(x.ref) ?? []))) {
      if (v === OWN_FIVE) continue;
      let i = 1;
      while ([...packs.values()].includes(`BT${i}`) || known.some(([name]) => name === `BT${i}`)) i++;
      const ref = known.find(([, volts]) => volts === v)?.[0] ?? `BT${i}`;
      packs.set(v, ref);
      this.keep.volts[ref] = v;
    }
    return packs;
  }

  // A servo onto a servo driver that was there before it, unless the student gave it a pin of the board.
  ontoDriver(item: Item): boolean {
    const signal = this.signalsOf(item)[0];
    const kept = this.fresh ? undefined : this.ask.kept?.pins[signal.key];
    if (this.choices.has(signal.key) || (kept !== undefined && this.pins.at(kept))) return false;
    const drivers = this.items.filter((x) => x.whole.module!.columns && !this.out.has(x.ref) && (this.fresh || this.items.indexOf(x) < this.items.indexOf(item)));
    for (const d of drivers) {
      const used = new Set([...this.on.values()].filter((x) => x.ref === d.ref).map((x) => x.column));
      const wanted = kept?.startsWith(`${d.ref}.`) ? kept.slice(d.ref.length + 1) : undefined;
      const column = wanted !== undefined && !used.has(wanted) && columnsOf(d.whole).includes(wanted) ? wanted : columnsOf(d.whole).find((c) => !used.has(c) && !this.keptColumn(d.ref, c, signal.key));
      if (column === undefined) continue;
      this.on.set(item.ref, { ref: d.ref, column });
      this.keep.pins[signal.key] = `${d.ref}.${column}`;
      return true;
    }
    return false;
  }
  keptColumn(ref: string, column: string, not: string): boolean {
    return !this.fresh && this.items.some((x) => isServo(x.whole) && this.signalsOf(x).some((s) => s.key !== not && this.ask.kept?.pins[s.key] === `${ref}.${column}`));
  }

  // All of them anew, the scarcest signals of any part first. Where a part doesn't fit in full, it gets fewer
  // signals; where that is not enough, the last part that can do with fewer does.
  all(items: Item[]): void {
    const servos = items.filter((x) => isServo(x.whole));
    const drivers = items.filter((x) => !isServo(x.whole));
    const ready = [...drivers, ...servos].filter((item) => {
      if (isServo(item.whole) && this.ontoDriver(item)) return false;
      const own = this.unread(item) ?? this.ownSupply(item);
      this.settle(item, own);
      return !own;
    }).sort((a, b) => this.items.indexOf(a) - this.items.indexOf(b));
    const levels = new Map(ready.map((x) => [x.ref, 0]));
    const start = this.pins;
    for (;;) {
      const live = ready.filter((x) => !this.out.has(x.ref));
      const failed = this.pass(live, levels, this.busVolts(live), start);
      if (!failed) return;
      const { item, problem, need } = failed;
      // Whether a part can do with fewer signals, and whether that gives back a pin of the kind that is short.
      const can = (x: Item) => levels.get(x.ref)! + 1 < this.sets(x).length;
      const frees = (x: Item) => {
        const [now, next] = [0, 1].map((n) => this.sets(x)[levels.get(x.ref)! + n]);
        return now.some((s) => !hasKey(next, s) && (RANK[s.need] === RANK[need!] || RANK[need!] > RANK.analog));
      };
      const less = need === undefined ? undefined : can(item) ? item : [...live].reverse().find((x) => can(x) && frees(x));
      if (less) levels.set(less.ref, levels.get(less.ref)! + 1);
      else this.settle(item, problem);
    }
  }
  pass(items: Item[], levels: Map<string, number>, bus: number | undefined, start: Pins): { item: Item; problem: ConnectProblem; need?: Signal['need'] } | undefined {
    const pins = new Pins(this.board, start);
    pins.servo = items.some((x) => isServo(x.whole));
    const volts = new Map<string, number>();
    const rows = items.map((item) => ({ item, set: this.sets(item)[levels.get(item.ref)!] }));
    for (const { item, set } of rows) {
      const main = this.boardSupply(item);
      const got = main && this.feed(item, main, set, bus);
      if (got && 'problem' in got) return { item, problem: got.problem };
      if (got) volts.set(item.ref, got.volts);
    }
    const found = new Map<string, string>();
    for (const { item, s } of rows.flatMap(({ item, set }) => set.map((s) => ({ item, s }))).sort((a, b) => byRank(a.s, b.s))) {
      this.needs.set(s.key, s.need);
      const pin = this.one(pins, s, volts.get(item.ref), this.idle(item, s));
      if (typeof pin !== 'string') return { item, problem: pin, ...(pin.code === 'NO_PIN' ? { need: s.need } : {}) };
      found.set(s.key, pin);
    }
    this.pins = pins;
    for (const [key, pin] of found) {
      this.at.set(key, pin);
      this.keep.pins[key] = pin;
    }
    for (const [ref, v] of volts) this.keep.volts[ref] = v;
    for (const { item, set } of rows) this.lost(item, this.sets(item)[0], set);
    return undefined;
  }
  // The voltage of SDA and SCL that all the modules on them take.
  busVolts(items: Item[]): number | undefined {
    const shared = items.filter((x) => x.whole.pins.some((p) => p.i2c));
    const takes = (x: Item, v: number) => {
      const range = this.boardSupply(x)?.takes ?? x.own.limits?.supplyVolts;
      return (range ? within(v, range) : v === x.whole.module!.feed) && (this.most === undefined || v <= this.most);
    };
    // The lower one where each is known to run from it.
    const low = shared.every((x) => x.whole.module!.feed !== undefined);
    const order = low ? [...this.volts()].reverse() : this.volts();
    // Where none suits all, the first of them has its way.
    return shared.length ? order.find((v) => shared.every((x) => takes(x, v))) ?? order.find((v) => takes(shared[0], v)) : undefined;
  }

  // Motors onto their drivers, where those have their wires.
  hang(): void {
    for (const item of this.items.filter((x) => isMotor(x.whole) || isStepper(x.whole))) {
      const on = this.motors.get(item.ref);
      if (!on) this.say('NO_DRIVER', [item.ref], isMotor(item.whole) ? `${item.ref} needs a motor driver, such as an L9110S.` : `${item.ref} needs its own driver board, such as a ULN2003.`);
      // What is wrong with the driver is said of that.
      if (!on || this.out.has(on.ref)) continue;
      const driver = this.items.find((x) => x.ref === on.ref)!;
      if (this.signalsOf(driver).some((s) => s.pin.unit === on.unit && !this.at.has(s.key))) this.say('NO_PIN', [item.ref], `No free pin on this board for ${item.ref}.`);
      else this.on.set(item.ref, on);
    }
  }

  // Modules on SDA and SCL that answer to one address can't be told apart.
  addresses(): void {
    const on = this.items.filter((x) => !x.asks && !this.out.has(x.ref) && x.whole.pins.some((p) => p.i2c));
    const clash = (a: Item, b: Item) => {
      const [x, y] = [a.whole.module!.addresses, b.whole.module!.addresses];
      return !x || !y || x.some((n) => y.includes(n));
    };
    const refs = on.filter((a) => on.some((b) => b !== a && clash(a, b))).map((x) => x.ref);
    if (refs.length) this.say('SAME_ADDRESS', refs, `${refs.length > 2 ? 'Some' : 'Both'} may have the same address. Check first.`);
  }
}

// --- the parts ---

function itemsOf(ask: ConnectAsk, catalog: Catalog, problems: ConnectProblem[], refs: string[]): Item[] {
  const given = ask.parts.map((p) => (typeof p === 'string' ? { part: p } : p)) as ConnectPart[];
  const names = new Set(['U1', ...given.flatMap((p) => (p.ref ? [p.ref] : []))]);
  const seen = new Set<string>(['U1']);
  return given.flatMap(({ part, ref: wanted }): Item[] => {
    const whole = catalog.entry(part);
    let ref = wanted !== undefined && /^[A-Za-z]+\d+$/.test(wanted) && !seen.has(wanted) ? wanted : undefined;
    if (ref === undefined) {
      const letter = whole?.module && (isServo(whole) || isMotor(whole) || isStepper(whole)) ? 'M' : 'U';
      let i = 1;
      while (names.has(`${letter}${i}`)) i++;
      ref = `${letter}${i}`;
    }
    names.add(ref);
    seen.add(ref);
    refs.push(ref);
    if (!whole) problems.push({ code: 'UNKNOWN_PART', refs: [ref], message: `We don't know "${part.slice(0, 40)}" yet.` });
    else if (!whole.module) problems.push({ code: 'NOT_A_MODULE', refs: [ref], message: isController(whole) ? 'Connect takes one board only.' : `Connect wires modules only, not ${whole.partNumber.slice(0, 40)}.` });
    if (!whole?.module) return [];
    const { labels, jumpers } = ask.answers?.[ref] ?? {};
    const asks = asksLabels(whole) && !labelsPicked(whole, labels);
    return [{ ref, id: whole.id, whole, own: withJumpers(asks ? whole : catalog.entry(part, labels)!, jumpers), labels: asksLabels(whole) ? labels : undefined, jumpers, asks }];
  });
}

function partOf({ ref, id, labels, jumpers }: Item): Part {
  const { [POWER]: _, ...own } = jumpers ?? {};
  return { ref, kind: 'ic', part: id, ...(labels !== undefined ? { labels } : {}), ...(Object.keys(own).length ? { jumpers: own } : {}) };
}

// --- the circuit ---

interface Made {
  circuit: Circuit;
  wires: WireGroup[];
  reasons: ConnectReason[];
  added: Part[];
}

function build(search: Search, waits: ReadonlySet<string>): Made {
  const { board, items } = search;
  const ready = (item: Item): boolean => {
    if (item.asks || search.out.has(item.ref) || waits.has(item.ref)) return false;
    const on = search.on.get(item.ref);
    if (on) return ready(items.find((x) => x.ref === on.ref)!);
    return !isMotor(item.whole) && !isStepper(item.whole);
  };
  const nets: Net[] = [];
  const parts: Part[] = [];
  const added: Part[] = [];
  const reasons: ConnectReason[] = [];
  const join = (name: string, ...pins: string[]) => {
    const net = nets.find((n) => n.name === name);
    if (net) net.pins.push(...pins);
    else nets.push({ name, pins });
  };
  const supplyPin = (v: number) => board.pins.find((p) => p.volts === v && !p.joined)!;
  const ground = board.pins.find((p) => p.type === 'ground' && !p.joined)!;
  const fed = (v: number): string => {
    const name = v === 3.3 ? '3V3' : `${said(v)}V`;
    if (!nets.some((n) => n.name === name)) join(name, `U1.${supplyPin(v).name}`);
    return name;
  };
  const packs = search.packs();
  const pack = (v: number): { net: string; ref?: string } => {
    const ref = packs.get(v);
    const net = ref ? ref.replace('BT', 'VM') : 'VM';
    if (!nets.some((n) => n.name === net)) {
      join(net, ...(ref ? [`${ref}.+`] : []));
      if (ref) {
        added.push({ ref, kind: 'battery', value: `${said(v)}V` });
        join('GND', `${ref}.-`);
      }
    }
    return { net, ...(ref ? { ref } : {}) };
  };
  let resistors = 0;
  const groups: WireGroup[] = items.map((item) => ({ ref: item.ref, part: item.id, name: item.whole.partNumber, rows: [], ...(item.asks || waits.has(item.ref) ? { asks: true as const } : {}) }));
  if (items.some(ready)) join('GND', `U1.${ground.name}`);
  for (const [i, item] of items.entries()) {
    if (!ready(item)) continue;
    const { ref, own, labels } = item;
    const rows = groups[i].rows;
    const pinOf = (p: CatalogPin) => `${ref}.${p.name}`;
    const row = (p: CatalogPin, rest: Omit<WireRow, 'pin' | 'label'>) => void rows.push({ pin: p.name, label: labelOn(own, p.name, labels), ...rest });
    const why = (p: CatalogPin, text: string) => void reasons.push({ pin: pinOf(p), text });
    const onto = search.on.get(ref);
    const host = onto && items.find((x) => x.ref === onto.ref)!;
    parts.push(partOf(item));
    // A motor: its two wires, or its plug.
    if (onto && host && isMotor(own)) {
      const ends = host.own.pins.filter((p) => p.type === 'output' && p.unit === onto.unit);
      for (const [n, p] of own.pins.entries()) {
        join(wireOf(ref, p.name), pinOf(p), `${host.ref}.${ends[n].name}`);
        row(p, { to: `${host.ref}.${ends[n].name}`, at: `${host.ref} ${labelOn(host.own, ends[n].name, host.labels)}`, is: 'motor' });
      }
      why(own.pins[0], `${host.ref} drives it, as a pin of the board can't.`);
      continue;
    }
    if (onto && host && isStepper(own)) {
      for (const p of own.pins) {
        const slot = host.own.pins.find((x) => x.end === 'socket' && x.slot === p.slot)!;
        if (slot.joined) join(nets.find((n) => n.pins.includes(`${host.ref}.${slot.joined}`))?.name ?? `${host.ref}_${slot.joined}`, pinOf(p), `${host.ref}.${slot.name}`);
        else join(wireOf(ref, p.name), pinOf(p), `${host.ref}.${slot.name}`);
      }
      rows.push({ pin: own.pins[0].name, label: 'plug', to: `${host.ref}.${host.own.pins.find((x) => x.end === 'socket')!.name}`, at: `${host.ref} socket`, is: 'motor' });
      why(own.pins[0], 'Its plug goes into the socket one way only.');
      continue;
    }
    // Its supplies.
    const mains = search.boardSupply(item);
    const loadPin = own.module!.columns?.supply ?? (mains ? undefined : own.pins.find((p) => p.type === 'supply')?.name);
    for (const p of own.pins.filter((x) => x.type === 'supply')) {
      if (p.name === mains?.name) {
        const v = search.keep.volts[ref];
        join(fed(v), pinOf(p));
        row(p, { to: `U1.${supplyPin(v).name}`, at: printed(board, supplyPin(v)), is: 'supply' });
        why(p, `The ${printed(board, supplyPin(v))} pin gives it ${said(v)} V.`);
      } else if (p.name === loadPin && !host && search.fromBoard(item)) {
        join(fed(OWN_FIVE), pinOf(p));
        row(p, { to: `U1.${supplyPin(OWN_FIVE).name}`, at: printed(board, supplyPin(OWN_FIVE)), is: 'supply' });
        why(p, 'One small servo may run from 5V. Use a battery for more.');
      } else if (p.name === loadPin) {
        // A servo on a driver runs from what that does.
        const { net, ref: battery } = pack(search.own.get(host?.ref ?? ref)!);
        join(net, pinOf(p));
        if (host) row(p, { to: `${host.ref}.${host.own.module!.columns!.supply}`, at: `${host.ref} V+ row`, is: 'supply' });
        else row(p, battery ? { to: `${battery}.+`, at: `${battery} +`, is: 'supply' } : { to: net, at: '5 V supply', is: 'supply' });
        why(p, battery ? (isServo(own) ? search.onBattery(host ?? item) : `${own.module!.columns ? 'Servos' : 'Motors'} need their own battery.`) : isStrip(own) ? 'A long strip needs its own 5 V supply.' : 'This motor needs a 5 V supply of its own.');
      } else {
        const v = search.logic.get(pinOf(p));
        if (v === undefined) continue;
        join(fed(v), pinOf(p));
        row(p, { to: `U1.${supplyPin(v).name}`, at: printed(board, supplyPin(v)), is: 'supply' });
        why(p, `With its jumper off it needs ${said(v)} V here.`);
      }
    }
    for (const p of own.pins.filter((x) => x.type === 'ground')) {
      join('GND', pinOf(p));
      if (host) row(p, { to: `${host.ref}.${host.own.module!.columns!.ground}`, at: `${host.ref} GND row`, is: 'ground' });
      else row(p, { to: `U1.${ground.name}`, at: printed(board, ground), is: 'ground' });
    }
    // Its signals.
    if (onto?.column !== undefined && host) {
      const p = own.pins.find((x) => x.needs)!;
      join(wireOf(ref, p.name), pinOf(p), `${host.ref}.${onto.column}`);
      row(p, { to: `${host.ref}.${onto.column}`, at: `${host.ref} number ${onto.column}`, is: 'signal', needs: 'servo' });
      why(p, `${host.ref} steers it.`);
      continue;
    }
    for (const s of search.signalsOf(item)) {
      const p = own.pins.find((x) => x.name === s.pin.name);
      const name = search.at.get(s.key);
      if (!p || name === undefined || search.idle(item, s)) continue;
      const at = board.pins.find((x) => x.name === name)!;
      const mark = printed(board, at);
      const wire = { to: `U1.${name}`, at: mark, is: 'signal' as const, needs: s.need, code: inCode(name) };
      const high = search.keep.volts[ref];
      const low = search.most !== undefined && s.pin.type !== 'input' && s.pin.drive === 'supply' && high > search.most;
      const down = s.pin.maxVolts !== undefined && search.signal > s.pin.maxVolts;
      if (s.pin.divider && (low || down)) {
        const [r1, r2] = [`R${++resistors}`, `R${++resistors}`];
        added.push(...[r1, r2].map((r, n): Part => ({ ref: r, kind: 'resistor', value: s.pin.divider![n] })));
        const [from, to] = low ? [pinOf(p), `U1.${name}`] : [`U1.${name}`, pinOf(p)];
        join(wireOf(ref, p.name), from, `${r1}.1`);
        join(`${ref}_${p.name}_LOW`, `${r1}.2`, `${r2}.1`, to);
        join('GND', `${r2}.2`);
        row(p, { ...wire, by: [r1, r2] });
        why(p, `${r1} and ${r2} bring 5 V down to 3.3 V.`);
      } else if (s.pin.series) {
        const r = `R${++resistors}`;
        added.push({ ref: r, kind: 'resistor', value: s.pin.series });
        join(wireOf(ref, p.name), pinOf(p), `${r}.1`);
        join(`${ref}_${p.name}_PIN`, `${r}.2`, `U1.${name}`);
        row(p, { ...wire, by: [r] });
        why(p, `${r} keeps the current low, as some of these have no resistors.`);
      } else {
        join(s.need === 'sda' || s.need === 'scl' ? s.need.toUpperCase() : wireOf(ref, p.name), pinOf(p), ...(nets.some((n) => n.pins.includes(`U1.${name}`)) ? [] : [`U1.${name}`]));
        row(p, wire);
      }
      why(p, s.need === 'analog' && !at.can!.includes('analog') ? `${spoken(mark)} can't read this while Wi-Fi is on.` : search.choices.get(s.key) === name ? 'You picked this pin.' : reasonFor(search, s, at, mark));
    }
  }
  const all: Part[] = parts.length ? [{ ref: 'U1', kind: 'ic', part: board.id }, ...parts, ...added] : [{ ref: 'U1', kind: 'ic', part: board.id }];
  const five = nets.find((n) => n.name === 'VM');
  const names = parts.map((p) => items.find((x) => x.ref === p.ref)!.whole.partNumber);
  const circuit: Circuit = {
    format: CIRCUIT_FORMAT,
    title: names.length ? `${board.partNumber} with ${few([...new Set(names)])}` : board.partNumber,
    supplies: five ? [{ net: five.name, volts: OWN_FIVE }, { net: 'GND', volts: 0 }] : [],
    parts: all,
    nets,
    layout: { parts: layoutOf(all) },
  };
  return { circuit, wires: groups, reasons, added };
}

function reasonFor(search: Search, { need }: Signal, pin: CatalogPin, mark: string): string {
  const { i2c, serial } = search.board.connect!;
  const name = spoken(mark);
  switch (need) {
    case 'analog': return `${name} can read a changing voltage.`;
    case 'pwm': return `${name} can send PWM.`;
    case 'servo': return `${name} can steer a servo.`;
    case 'digital-in': return `${name} can read a signal.`;
    case 'digital-out': return `${name} can send a signal.`;
    case 'digital': return `${name} can send and read a signal.`;
    case 'rx': return `${name} can receive serial data${serial.how === 'software' ? ' by software' : ''}.`;
    case 'tx': return `${name} can send serial data${serial.how === 'software' ? ' by software' : ''}.`;
    case 'sck': case 'mosi': case 'miso': return `${name} is the usual ${need.toUpperCase()} pin of this board.`;
    default: {
      const as = need.toUpperCase();
      const own = pin.name === (need === 'sda' ? i2c.data : i2c.clock);
      return !own ? `${name} can be ${as}.` : i2c.how === 'fixed' ? `${name} is the ${as} pin of this board.` : `${name} is the usual ${as} pin of this board.`;
    }
  }
}

// Where each part is on the drawing: the board at the left, the others in columns beside it.
function layoutOf(parts: Part[]): NonNullable<Circuit['layout']>['parts'] {
  const at: NonNullable<Circuit['layout']>['parts'] = { U1: { ...BOARD_AT } };
  const boxes = parts.filter((p) => p.ref !== 'U1' && p.kind !== 'resistor');
  for (const [i, p] of boxes.entries()) at[p.ref] = partAt(i);
  const resistors = parts.filter((p) => p.kind === 'resistor');
  for (const [i, p] of resistors.entries()) at[p.ref] = { x: 440 + 60 * (i % 2), y: 60 + 60 * i, ...(i % 2 ? { rot: 90 as const } : {}) };
  return at;
}

// --- what is asked, and the answer ---

function work(ask: ConnectAsk, catalog: Catalog, fresh: boolean): ConnectResult {
  const problems: ConnectProblem[] = [];
  const refs: string[] = [];
  const items = itemsOf(ask, catalog, problems, refs);
  const unnamed: Circuit = { format: CIRCUIT_FORMAT, title: 'Connect', supplies: [], nets: [], parts: items.map(partOf) };
  const labels = askLabels(unnamed, catalog);
  for (const x of labels) if (x.other) problems.push({ code: 'OTHER_LABELS', refs: [x.ref], message: labelsMissing(x) });
  const board = ask.board === undefined ? undefined : catalog.entry(ask.board);
  if (!isController(board) || !board!.connect) {
    problems.unshift({ code: 'NO_BOARD', refs: [], message: NEEDS_A_BOARD });
    return withNames({ refs, names: {}, all: unnamed.parts, circuit: { ...unnamed, parts: [], layout: { parts: {} } }, wires: items.map((x) => ({ ref: x.ref, part: x.id, name: x.whole.partNumber, rows: [], ...(x.asks ? { asks: true as const } : {}) })), reasons: [], problems, questions: labels, added: [], kept: ask.kept ?? { pins: {}, volts: {} }, notices: [] }, catalog);
  }
  const search = new Search(ask, catalog, board!, items, fresh);
  search.run();
  problems.push(...search.problems);
  // A jumper whose place the wiring doesn't settle: that module waits for the answer.
  let made = build(search, new Set());
  const jumpers = askJumpers(made.circuit, catalog);
  if (jumpers.length) made = build(search, new Set(jumpers.map((x) => x.ref)));
  const all: Part[] = [{ ref: 'U1', kind: 'ic', part: board!.id }, ...unnamed.parts, ...made.added];
  // Nothing here should be wrong by the checks. If something is, it is said, not built.
  if (made.circuit.nets.length) {
    const wrong = [...validateCircuit(made.circuit, catalog), ...supplyIssues(made.circuit, catalog)].map((x) => ({ refs: x.ref ? [x.ref] : [], message: x.message }));
    const danger = wrong.length ? [] : electricalChecks(made.circuit, catalog, namesFor(all, catalog)).filter((x) => x.severity === 'danger');
    for (const x of [...wrong, ...danger]) problems.push({ code: 'CIRCUIT', refs: x.refs, message: x.message });
  }
  return withNames({ refs, names: {}, all, ...made, problems, questions: [...labels, ...jumpers, ...search.powerAsks()], kept: search.keep, notices: [] }, catalog);
}

// All that a student reads of it, with the names of the parts: also of those with no wires yet, so that a second
// motor is "DC motor 2" before it has any.
function withNames(r: ConnectResult, catalog: Catalog): ConnectResult {
  const names = namesFor(r.all, catalog);
  return {
    ...r,
    names: Object.fromEntries(r.all.map((p) => [p.ref, names.of(p.ref)])),
    wires: r.wires.map((g) => ({ ...g, name: names.of(g.ref), rows: g.rows.map((row) => ({ ...row, at: names.in(row.at) })) })),
    reasons: r.reasons.map((x) => ({ ...x, text: names.in(x.text) })),
    problems: r.problems.map((x) => ({ ...x, message: names.in(x.message) })),
    questions: r.questions.map((q) => ({ ...q, name: names.of(q.ref), ...('jumper' in q ? { ask: names.in(q.ask) } : {}) })),
  };
}

// --- what a student may have built already ---

// The supply each red rail has a wire on: a rail nothing goes to carries nothing.
function railsOf({ rails, jumpers, supplies }: Placement): Record<string, string> {
  const used = new Set([...jumpers.flatMap((j) => [j.from, j.to]), ...supplies.filter((s) => !s.by).map((s) => ({ kind: 'rail' as const, rail: s.rail }))].flatMap((p) => (p.kind === 'rail' ? [p.rail] : [])));
  return Object.fromEntries((['top+', 'bottom+'] as const).flatMap((r) => (used.has(r) && rails[r] ? [[r, `${rails[r]} ${supplies.find((s) => s.net === rails[r])?.volts}`] as const] : [])));
}

const RAILS_CHANGED = 'The rails changed. Take the old wires off first.';
// What of a circuit that was built is no longer so: each supply wire that goes elsewhere, and rails that now carry
// another supply.
export function movedSince(was: Pick<Kept, 'feeds' | 'rails'> | undefined, now: ConnectResult, catalog: Catalog): ConnectNotice[] {
  const names = namesFor(now.all, catalog);
  const told = (about: string, to: string, text: string): ConnectNotice => ({ about, to, message: names.in(text) });
  const notices = now.wires.flatMap(({ ref, rows }) => rows.filter((r) => r.is === 'supply').flatMap((r) => {
    const before = was?.feeds?.[`${ref}.${r.pin}`];
    if (before === undefined || before === r.to) return [];
    const from = r.to.startsWith('U1.') ? `the ${r.at} pin` : r.to === 'VM' ? 'a 5 V supply' : r.to.slice(0, r.to.indexOf('.'));
    return [told(ref, r.to, `${ref} now runs from ${from}. Its ${r.label} wire moves.`)];
  }));
  const rails = Object.entries(now.rails ?? {});
  if (rails.some(([rail, net]) => was?.rails?.[rail] !== undefined && was.rails[rail] !== net)) notices.push(told('rails', rails.flat().join(' '), RAILS_CHANGED));
  return notices;
}

// The result with where its supply wires go and what its rails carry, and with what of that is no longer as it was
// kept. A part that is asked about again, and a rail nothing is on now, keep what they had until then: the student's
// wires are still there.
function withMoves(result: ConnectResult, ask: ConnectAsk, catalog: Catalog, placement?: Placement): ConnectResult {
  const was = ask.kept;
  const rows = result.wires.flatMap((g) => g.rows.filter((r) => r.is === 'supply').map((r) => ({ ref: g.ref, r, key: `${g.ref}.${r.pin}` })));
  const waiting = new Set(result.wires.filter((g) => !g.rows.length).map((g) => g.ref));
  const feeds = { ...Object.fromEntries(Object.entries(was?.feeds ?? {}).filter(([key]) => waiting.has(key.slice(0, key.indexOf('.'))))), ...Object.fromEntries(rows.map(({ key, r }) => [key, r.to])) };
  const rails: Record<string, string> = { ...(result.wires.length ? was?.rails : {}), ...(placement ? railsOf(placement) : {}) };
  return { ...result, kept: { ...result.kept, feeds, rails }, notices: movedSince(was, { ...result, rails }, catalog), ...(placement ? { rails: railsOf(placement) } : {}) };
}

// How much is left out for want of a pin: a whole part counts far more than one signal of it.
const LEFT_OUT: Partial<Record<ConnectCode, number>> = { NO_PIN: 100, DATA_VOLTS: 100, SERVO_PWM: 100, NO_PIN_FOR_ALL: 1 };
const stuck = (r: ConnectResult): number => r.problems.reduce((n, p) => n + (LEFT_OUT[p.code] ?? 0), 0);

// With what one breadboard can't hold said too: a wire that finds no hole there. That is only known once it is
// laid out.
function withRoom(result: ConnectResult, ask: ConnectAsk, catalog: Catalog): ConnectResult {
  if (!result.circuit.nets.length || result.problems.some((p) => p.code === 'CIRCUIT')) return withMoves(result, ask, catalog);
  try {
    const placement = placeCircuit(result.circuit, catalog);
    return withMoves({ ...result, femaleWires: femaleWires(placement) }, ask, catalog, placement);
  } catch (e) {
    if (!(e instanceof PlacementError)) throw e;
    const full = withMoves(result, ask, catalog);
    return { ...full, problems: [...result.problems, { code: 'NO_ROOM', refs: [], message: "One breadboard can't hold all these wires. Take a part off." }] };
  }
}

export function connect(ask: ConnectAsk, catalog: Catalog): ConnectResult {
  const result = withRoom(work(ask, catalog, false), ask, catalog);
  return stuck(result) && stuck(work(ask, catalog, true)) < stuck(result) ? { ...result, canMove: true } : result;
}

// The same parts with every wire looked at anew, but for the pins the student chose. Only ever on their word:
// wires they may have built already can move.
export const rearrange = (ask: ConnectAsk, catalog: Catalog): ConnectResult => withRoom(work(ask, catalog, true), ask, catalog);

// The pins of the board the student can move a signal to ("U2.Trig"): those that can do it and are free, or its
// own. Each by its name, and as it is printed.
export function freePins(ask: ConnectAsk, signal: string, catalog: Catalog): { name: string; at: string }[] {
  const now = work(ask, catalog, false);
  const board = ask.board === undefined ? undefined : catalog.entry(ask.board);
  const mine = now.wires.flatMap((g) => g.rows.filter((r) => `${g.ref}.${r.pin}` === signal && r.is === 'signal'))[0];
  if (!board?.connect || !mine) return [];
  const same = (r: ConnectResult) => r.wires.flatMap((g) => g.rows.map((x) => `${g.ref}.${x.pin} ${x.to}`)).filter((x) => !x.startsWith(`${signal} `));
  const others = same(now);
  const shared = mine.needs === 'sda' || mine.needs === 'scl';
  return board.pins.flatMap((p) => {
    if (!p.can || p.avoid) return [];
    const next = work({ ...ask, pins: { ...ask.pins, [signal]: p.name }, kept: now.kept }, catalog, false);
    const row = next.wires.flatMap((g) => g.rows.filter((r) => `${g.ref}.${r.pin}` === signal))[0];
    if (row?.to !== `U1.${p.name}` || next.problems.length > now.problems.length) return [];
    return shared || same(next).join() === others.join() ? [{ name: p.name, at: printed(board, p) }] : [];
  });
}

// --- for the student's program ---

// A name of a constant out of a label: "I/O" is IO, "B-1A" B_1A.
const constant = (label: string): string => label.toUpperCase().replace(/\//g, '').replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'SIGNAL';

// The lines the Copy button gives: which pin is which, for the student's own program. The colour of a servo's
// wire is no name, so that is SERVO.
export function pinBlock(result: Pick<ConnectResult, 'wires' | 'names'>): string {
  const rows = result.wires.flatMap((g) => g.rows.filter((r) => r.is === 'signal' && r.code !== undefined).map((r) => ({ ref: g.ref, r })));
  const named = rows.filter(({ r }) => r.needs !== 'sda' && r.needs !== 'scl').map(({ ref, r }) => ({ ref, r, name: r.needs === 'servo' ? 'SERVO' : constant(r.label) }));
  // Never "SDA" alone for a pin that isn't the board's, such as the chip select of an RFID reader.
  const twice = (name: string) => name === 'SDA' || name === 'SCL' || named.filter((x) => x.name === name).length > 1;
  // With the name of its part where a name comes twice: HC_SR04_VCC_PIN, MICRO_SERVO_1_PIN. None starts with a digit.
  const its = (ref: string) => constant(result.names[ref]).replace(/^\d+_?(?=[A-Z])/, '');
  const lines = named.map(({ ref, r, name }) => `const int ${twice(name) && r.needs === 'servo' ? its(ref) : twice(name) || /^\d/.test(name) ? `${its(ref)}_${name}` : name}_PIN = ${r.code};`);
  const [sda, scl] = (['sda', 'scl'] as const).map((as) => rows.find(({ r }) => r.needs === as)?.r.at);
  return [...lines, ...(sda && scl ? [`// SDA is ${inside(sda)}, SCL is ${inside(scl)}`] : [])].join('\n');
}
