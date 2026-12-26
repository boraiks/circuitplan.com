// The verified parts catalog. Pin numbers, names and limits only ever come from here,
// and every entry must say exactly where in the manufacturer's datasheet they were read.
// A part becomes usable once enough people have checked it against that datasheet.
//
// A module (a little board from a starter kit) has no such datasheet, and boards of one name can have
// their pins in different orders. So its entry has no pin numbers: only what is printed at each pin,
// on which real boards that was seen, and what kind of document its voltages come from.

import { boardProblem, isLoose, PIN_ENDS, spotsOf } from './module-board.ts';
import type { ModuleBoard, PinEnd } from './module-board.ts';
import { isChip, isModule, PACKAGES, pinNumbers } from './packages.ts';
import type { Package, PackageType } from './packages.ts';
import type { PinCatalog } from './validate.ts';

// negative-supply is an op-amp's lower supply pin: -12 V, or ground on a single supply.
// terminal is a leg of a part that isn't a chip: a base, a wiper, a segment.
export type PinType = 'supply' | 'negative-supply' | 'ground' | 'input' | 'output' | 'input-output' | 'terminal' | 'nc';

// Parts with their own symbol. Everything else in the catalog is a chip. A controller is a
// microcontroller board such as an Arduino: it runs a program and is powered over USB. An SCR
// (thyristor) is a diode that only starts to conduct when its gate is given a current; a triac is
// two of them back to back, so it conducts either way. A PUT (programmable unijunction transistor)
// is an SCR with its gate on the anode side, and a UJT (unijunction transistor) a bar of silicon
// whose emitter fires once it rises to a set part of the voltage across the bar. A DIP switch is
// a row of small switches, each joining the two pins across the channel from each other. A module is
// a little board with a part, what that part needs, and a row of pins.
export const FAMILIES = ['transistor', 'mosfet', 'jfet', 'scr', 'triac', 'put', 'ujt', 'regulator', 'sensor', 'potentiometer', 'button', 'switch', 'dipswitch', 'relay', 'display', 'buzzer', 'speaker', 'controller', 'module'] as const;
export type Family = (typeof FAMILIES)[number];

// Drawn as a box with its pin numbers: chips, controller boards, DIP switches, modules (without the
// numbers), and the regulators and sensors that only look like a transistor. The other families have a symbol of their own.
export const isBox = (e: { family?: Family } | undefined): boolean => !e?.family || e.family === 'regulator' || e.family === 'sensor' || e.family === 'controller' || e.family === 'dipswitch' || e.family === 'module';

// How the pinout is seen in the source. Chips are always stored as the datasheet's top view.
// The others by the mark that tells their ends apart on the part itself.
const VIEWS: Record<PackageType, string> = {
  DIP: 'TOP_VIEW',
  SOIC: 'TOP_VIEW',
  DISPLAY: 'TOP_VIEW',
  BUTTON: 'TOP_VIEW',
  'TO-92': 'FLAT_SIDE_TOWARDS_YOU',
  'TO-220': 'MARKING_TOWARDS_YOU',
  'TO-225': 'MARKING_TOWARDS_YOU',
  'TO-18': 'TAB_ON_THE_LEFT',
  SLIDE: 'TOP_VIEW',
  TRIMMER: 'PIN_1_AT_THE_SCREW',
  ROUND: 'PIN_1_IS_THE_LONGER',
  RELAY: 'TOP_VIEW',
  SPEAKER: 'TOP_VIEW',
  DIPSW4: 'TOP_VIEW',
  DIPSW8: 'TOP_VIEW',
  NANO: 'TOP_VIEW',
  PICO: 'TOP_VIEW',
  UNO: 'TOP_VIEW',
  DEVKITC: 'TOP_VIEW',
  'DEVKIT-V1': 'TOP_VIEW',
  // No view tells a module's pins apart, only what is printed at them.
  MODULE: 'LABELS_ON_THE_BOARD',
};

// What each piece of a chip is, for chips drawn one symbol at a time.
export const GATES = ['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'buffer', 'opamp'] as const;
export type Gate = (typeof GATES)[number];

// On a schematic a comparator and an audio amplifier are drawn like an op-amp, so that is how
// they are read. They are not op-amps, so they never stand in for one.
const INSIDE = [...GATES, 'comparator', 'amplifier'] as const;
export type Inside = (typeof INSIDE)[number];
export const drawnAs = (gate: Inside): Gate => (gate === 'comparator' || gate === 'amplifier' ? 'opamp' : gate);

// What a signal pin of a controller can do, as far as two readings of its documents agree. `digital` is in
// and out, with a pull-up inside that a program can turn on; `digital-in` in alone, without one.
// `analog-no-wifi` reads a changing voltage only while Wi-Fi is off. The others are what they are called:
// data and clock of I2C, the two wires of a serial link, and the three wires of SPI.
export const PIN_CAN = ['digital', 'digital-in', 'analog', 'analog-no-wifi', 'pwm', 'interrupt', 'sda', 'scl', 'rx', 'tx', 'sck', 'mosi', 'miso'] as const;
export type PinCan = (typeof PIN_CAN)[number];
// Why a pin of a controller is never handed out: it is the USB link that uploads the program, it can keep the
// board from starting, it is its flash memory's, its documents disagree on it, or it is another pin again.
export const PIN_AVOID = ['usb-serial', 'boot', 'flash', 'disputed', 'twin'] as const;
export type PinAvoid = (typeof PIN_AVOID)[number];
// What a signal pin of a module needs of the board's pin it goes to, from the board's side: `digital` is in
// and out on one wire, `rx` a pin that receives and `tx` one that sends, `sck`, `mosi` and `miso` the wires of
// SPI. SDA and SCL have `i2c` instead.
export const PIN_NEEDS = ['digital-in', 'digital-out', 'digital', 'analog', 'pwm', 'servo', 'rx', 'tx', 'sck', 'mosi', 'miso'] as const;
export type PinNeed = (typeof PIN_NEEDS)[number];

export interface CatalogPin {
  // A module's pins have none in its file. They are counted here in the order they are listed, only
  // to tell them apart in the code: never shown, and never where a pin is.
  number: number;
  name: string;
  type: PinType;
  // Chips with several gates, op-amps or flip-flops inside: which one this pin belongs to.
  unit?: number;
  // May be left open, so an open pin is no reason for a warning. source.openPinsReference
  // says where the datasheet shows that.
  optional?: true;
  // A controller's power pin that gives a fixed voltage out (its 5 V and 3.3 V pins), or a module's
  // output that does.
  volts?: number;
  // Another pin this one is joined to inside the part, so both are one wire: a board's second GND,
  // or the SDA socket that is A4 again.
  joined?: string;
  // Wired to something on the board itself, so a wire to it can stop the board working: the pins
  // of an ESP32's flash memory. source.reservedReference says where the source shows that.
  reserved?: true;
  // Other names other makers print for this pin (I0 for D0, STROBE for G'), so a schematic drawn
  // from their datasheet is read right. source.alsoReference says which datasheets print them.
  also?: string[];
  // A module's pin: everything boards of its name print at it, its name first.
  labels?: string[];
  // An output whose voltage goes by the one on the part's own supply pin, as an HC-SR04's Echo does,
  // so that supply has to suit the board the output is wired to. A module's data and clock pins are
  // held up to its supply the same way. `unsaid`: no guide of the module says how high it goes.
  drive?: 'supply' | 'unsaid';
  // A module's output that a reading gives a level of its own, whatever its supply: how high it goes.
  gives?: number;
  // A module's input: the most it takes. Less than a 5 V board gives at an HC-05's RXD. `disputed`: some of
  // its guides allow more, so that is said as a warning and not as a certainty.
  maxVolts?: number;
  disputed?: true;
  // A module's input: how many volts some guides want there for a high signal, or that none says whether 3.3 V
  // is enough.
  wants?: number | 'unsaid';
  // A module's input that needs a resistor in its wire, as some boards of its name have none of their own: the
  // one that suits every guide.
  series?: string;
  // A module's switch to ground: the program has to turn on the pull-up of the pin it is wired to.
  pullUp?: true;
  // A module's pin that goes to one pin alone of a microcontroller board: the one for its data (SDA), or
  // for its clock (SCL). Which those are, the board's own entry says or nothing does (boards.ts).
  i2c?: 'data' | 'clock';
  // How a module's pin takes its wire, where it is no pin of a header: a screw terminal, a wire of the
  // part's own, or one contact of a socket or a plug (module-board.ts).
  end?: PinEnd;
  // Which contact of its socket or plug it is, from 1: contact 1 of a plug meets contact 1 of the socket.
  slot?: number;
  // A module's supply pin, where it has several: the voltage this one takes.
  takes?: { min?: number; max: number };
  // A pin the app never wires: its `jumper` stays on it, or it stays `free`.
  leave?: 'jumper' | 'free';
  // One of two screw terminals with one label between them: which of the two is which does not matter.
  pair?: true;
  // A screw terminal that holds two thin wires: a battery's and a jumper wire.
  holds?: 2;
  // A controller's pin (connect.ts): what it can do, why it is never handed out, and where both are read:
  // the key of one of its documents and the page or the place there ("pinout 3").
  can?: PinCan[];
  avoid?: PinAvoid;
  canFrom?: string[];
  // Which of the chip's I2C buses, serial links and PWM outputs it is, where that is fixed: two pins with one
  // `pwmOut` always carry the same signal.
  bus?: number;
  uart?: number;
  pwmOut?: string;
  // The most a controller's supply pin gives.
  maxMilliamps?: number;
  // A module's signal: what it needs, and what is better still. None where no reading says: it is then never
  // wired by itself.
  needs?: PinNeed;
  prefers?: 'interrupt';
  // The two resistors that keep 5 V off the other end, from the end that gives it and to ground, where the pin
  // has a source for that.
  divider?: [string, string];
}

// A jumper on a module that changes what some of its pins are: an L298N's 5 V terminal gives 5 V while one
// is in place, and takes it when that is off. `name` is what is printed at it, or what it is for where
// boards print nothing there.
export interface ModuleJumper {
  // What a circuit keeps the student's answer by (Part.jumpers). Links hold it, so it never changes.
  id: string;
  name: string;
  // Where it can be, each with the two words of its button, and what those pins are then. In place and
  // off have the ids `on` and `off`.
  places: { id: string; says: string; pins: Record<string, Partial<Pick<CatalogPin, 'type' | 'volts' | 'takes' | 'optional'>>> }[];
}

// What a module's voltages were read in. Never called a maker's datasheet: there is none.
export const FACT_SOURCES = ['seller-guide', 'web-guide', 'board-maker', 'chip-datasheet'] as const;
export type FactSource = (typeof FACT_SOURCES)[number];

// The labels one kind of board prints, by the pins' names, and the boards it was seen on: who
// published the picture, where, and what it shows. The labels are listed as they are shown together,
// which says nothing of their order on a board.
export interface LabelSet {
  // What a circuit keeps of the student's answer (Part.labels), where a module is asked about. Links
  // hold it, so it never changes.
  id?: string;
  labels: Record<string, string>;
  // The labels that tell this kind apart, for its button, where there are too many for one. All if left
  // out.
  shows?: string[];
  seen: { by: string; url: string; seen: string }[];
  // A kind of board with fewer pins than the first set has: its own size and looks. And what holds for
  // this kind alone: its supply, where the kinds differ, and lines for the step that lays it down.
  board?: ModuleBoard;
  limits?: { supplyVolts: { min?: number; max: number } };
  tell?: string[];
}

export interface CatalogModule {
  // What it does, in one short sentence.
  does: string;
  // Other words people look for it with.
  words?: string;
  // More for the step that lays it down, each one short line, such as where to look for its labels.
  tell?: string[];
  facts: FactSource;
  // Where to look for its labels, said with the question which ones are there.
  look?: string;
  // Every set of labels seen on boards of this name. No order: the student goes by the labels.
  sets: LabelSet[];
  // Boards of this kind with other labels, or with a pin that has none, are known to exist: the student
  // is asked which labels theirs has even where there is one set (asksLabels).
  others?: true;
  // The part has wires of its own instead of pins. `colours`: its labels are the colours of those wires,
  // each a plain word. `alike`: there are two, and either way round is the same, as with a motor's.
  // `labels`: they are told by what is printed where each comes out, as on a strip of LEDs.
  wires?: 'colours' | 'alike' | 'labels';
  // Which plugs its socket takes, or which sockets its plug goes into: those with the same word.
  fits?: string;
  jumpers?: ModuleJumper[];
  // What the two other pins of each of its columns are joined to, by the names of those pins.
  columns?: { supply: string; ground: string };
  // What needs more than a microcontroller board's own 5 V pin may give: how many of it some guides let that
  // pin feed, where others want a supply of its own even then. 0: none does. `short`: a short strip, and no
  // guide says how short. Left out where guides say nothing of it.
  fromBoard?: number | 'short';
  // A sensor that takes so little that a guide feeds it from a signal pin, only while it is read.
  fromSignal?: true;
  // One of its pins has nothing printed at it, and is told as the pin with no label (SHOW_BLANK_PINS).
  blank?: true;
  // A motor driver: about how many volts its motors get less than it does.
  drop?: number;
  // The signals that make it useful, the fullest set first: each set is enough by itself.
  connect?: string[][];
  // The board supply it gets where it can, for a module on the data and clock wires others share.
  feed?: number;
  // Every address its boards can have on those wires, where two readings give the same.
  addresses?: string[];
  // The most it draws from the board, where a guide gives more than 30 mA: a servo on its 5 V pin leaves little.
  milliamps?: number;
}

// What a module counts as where its entry gives no current: the most a guide gives for one of those (an HC-05 that
// looks for a phone, 30 mA; a buzzer 25, an HC-SR04 20).
export const SMALL_LOAD = 30;

// What a controller gives a circuit put together from modules (connect.ts). Every `from` names documents here.
export interface BoardConnect {
  documents: Record<string, { title: string; revision: string; url: string }>;
  // Its pins for plain signals and for changing voltages, in the order they are handed out: the ones that can
  // do nothing scarcer first.
  digital: string[];
  analog: string[];
  // Its data and clock pins: the only ones (`fixed`), or those its software takes unless told otherwise
  // (`usual`).
  i2c: { data: string; clock: string; how: 'fixed' | 'usual'; from: string[] };
  // Serial links besides USB: made by software on any digital pin, by the chip on any pin, or on the pins that
  // say so. `most`: how many work at once.
  serial: { how: 'software' | 'any' | 'pins'; most: number; from: string[] };
  // Its SPI pins, those its software takes unless told otherwise. Left out where no module goes there.
  spi?: { sck: string; mosi: string; miso: string; from: string[] };
  // What a servo's signal needs, and the pins whose PWM stops once a program has a servo. `feedsOne`: where two
  // publishers or more, in both readings, let one micro servo run from this board's 5 V pin.
  servo: { on: 'digital' | 'pwm'; stopsPwm?: string[]; from: string[]; feedsOne?: string[] };
}

export interface CatalogSource {
  title: string;
  document: string;
  revision: string;
  url: string;
  // Only a module's may have none: its guide can be a web page.
  pinoutPage?: number;
  // Bottom-view mix-ups are the classic way a pinout gets mirrored, so each package has one
  // view (VIEWS above) and any other is rejected.
  pinoutView: string;
  pinoutReference: string;
  openPinsReference?: string;
  reservedReference?: string;
  alsoReference?: string;
  needsReference?: string;
  limitsPage?: number;
  limitsReference?: string;
  packagePage?: number;
  packageReference?: string;
}

export interface CatalogReview {
  by: string;
  date: string;
  method: string;
}

export interface CatalogEntry {
  id: string;
  kind: 'ic';
  description: string;
  manufacturer: string;
  partNumber: string;
  // Other names schematics print for this chip ("7400", "74LS00" for the SN74LS00N).
  printedAs?: string[];
  // Something to know before using it, for the student.
  note?: string;
  gate?: Inside;
  // The chip to use for a gate drawn without a part number.
  usual?: true;
  // Its outputs only pull down, so a wire they drive needs a resistor to the supply.
  openOutput?: true;
  family?: Family;
  // Transistors: npn or pnp. FETs: n or p channel. Displays: which side all segments share.
  polarity?: 'npn' | 'pnp' | 'n' | 'p';
  common?: 'anode' | 'cathode';
  // Regulators: what comes out. An adjustable one has none.
  outputVolts?: number;
  // Controllers: the USB socket it is powered and programmed through ("Mini-B").
  usb?: string;
  // Modules, and only they.
  module?: CatalogModule;
  // Controllers: which of their pins do what.
  connect?: BoardConnect;
  package: Package;
  pins: CatalogPin[];
  limits?: {
    // Between the supply pin and ground, or between the two supplies of an op-amp. For a negative
    // regulator the numbers are how far below ground its input is. Only a module's may have no least
    // one, where its guides agree on the most alone.
    supplyVolts?: { min?: number; max: number };
    // For a module: the most any of its guides allows. Needed where they agree on no range.
    absoluteMaxSupplyVolts?: number;
    // For a module whose guides agree on no range: what most of them allow.
    mostGuides?: { min?: number; max: number };
    // For a motor driver: what one motor can draw from it all the time, the least any guide gives.
    outputMilliamps?: number;
    // A motor: what it draws when it is held still.
    stallMilliamps?: number;
    // Controllers: the most a signal pin takes. An ESP32's pins work at 3.3 V, and 5 V on one
    // can damage it.
    pinMaxVolts?: number;
  };
  source: CatalogSource;
  reviews: CatalogReview[];
}

// Reviewers that are not people.
const AI = new Set(['claude']);

// How often the part was read off its datasheet: once by each person, and every separate
// reading by AI.
const readings = (e: CatalogEntry): number => new Set(people(e)).size + e.reviews.filter((r) => AI.has(r.by)).length;
const people = (e: CatalogEntry): string[] => e.reviews.map((r) => r.by).filter((by) => !AI.has(by));

// Whether a person has compared the part with its datasheet, or only AI has. The app says
// which wherever it matters.
export const checkedBy = (e: CatalogEntry): 'person' | 'ai' => (people(e).length > 0 ? 'person' : 'ai');

export class CatalogError extends Error {}

const PIN_TYPES = new Set<PinType>(['supply', 'negative-supply', 'ground', 'input', 'output', 'input-output', 'terminal', 'nc']);

const fail = (id: string, why: string): never => {
  throw new CatalogError(`Catalog entry ${id}: ${why}`);
};

// The document at that page, or the web page it is.
export const pageUrl = (s: CatalogSource, page = s.pinoutPage): string => (page === undefined ? s.url : `${s.url}#page=${page}`);
// The page a module's voltages are on, in words after the name of the document: ", page 6".
export const limitsPage = (s: CatalogSource): number | undefined => s.limitsPage ?? s.pinoutPage;
export const atPage = (page: number | undefined): string => (page === undefined ? '' : `, page ${page}`);

// The answer of a student whose board has none of a module's sets of labels.
export const OTHER_LABELS = 'other';
// Whether the student has to say which labels are on their board: there are several sets, or boards with
// other labels than the one set.
export const asksLabels = (e: CatalogEntry | undefined): boolean => !!e?.module && (e.module.sets.length > 1 || e.module.others === true);
// What a set has at a pin with nothing printed at it, and at one with the symbol for ground, a line over
// shorter ones. Said as "the pin with no label" and "the pin with the ground symbol". Such a pin is named by
// what it does.
export const NO_LABEL = 'no label';
export const GROUND_SYMBOL = 'ground symbol';
const DRAWN: Record<string, string> = { [NO_LABEL]: 'pin with no label', [GROUND_SYMBOL]: 'pin with the ground symbol' };
const isDrawn = (label: string): boolean => Object.hasOwn(DRAWN, label);
// A pin by its label: "pin S"; after the name of its module, "U2 VCC"; and as a step points at it.
export const pinLabelled = (label: string): string => DRAWN[label] ?? `pin ${label}`;
export const afterRef = (label: string): string => DRAWN[label] ?? label;
export const markedPin = (label: string): string => `the ${DRAWN[label] ?? `pin marked ${label}`}`;
// The labels of a set in one line: "VCC GND OUT", "S - and one blank".
export const labelsInLine = (labels: readonly string[]): string => {
  const more = labels.filter(isDrawn).map((l) => (l === NO_LABEL ? 'one blank' : 'a ground symbol'));
  return [labels.filter((l) => !isDrawn(l)).join(' '), ...more].join(' and ');
};
// THE ONE SWITCH for modules with a pin that has no label (module.blank): off, the app, its pages and the MCP
// server have none of them. Each has one such pin alone, seen so on three publishers or more in both readings,
// and every page that says what that pin is agrees.
export const SHOW_BLANK_PINS = true;

// The set of labels on the student's board: the one they picked, or the only one there is where they
// are not asked. None until they have, nor where it has other ones.
export const labelsPicked = (e: CatalogEntry, picked?: string): LabelSet | undefined => {
  const sets = e.module?.sets ?? [];
  return asksLabels(e) ? sets.find((s) => s.id === picked) : sets[0];
};
// What a module's board prints at a pin, by the labels the student picked (Part.labels). Before that
// it is called as the first set has it; no wire is ever told by that (validate.ts stops the build).
// The wires of a part are called by what they do until their colours are known: a schematic names them so.
export const labelOn = (e: CatalogEntry, pin: string, picked?: string): string => e.module?.wires === 'alike' ? 'wire' : (labelsPicked(e, picked) ?? (e.module?.wires === 'colours' ? undefined : e.module?.sets[0]))?.labels[pin] ?? pin;

// The package with where its pins are, for a module with more than a header.
const spotted = (e: CatalogEntry): CatalogEntry => {
  const spots = e.package.board && spotsOf(e.package.board, e.pins);
  return spots ? { ...e, package: { ...e.package, spots } } : e;
};

// A module as the student's board is, once they have said which labels it has: with the pins that kind
// has, its looks and its supply. Any other part, and a module whose kinds are alike, is itself.
function asPicked(e: CatalogEntry, picked: string): CatalogEntry {
  const set = labelsPicked(e, picked);
  if (!set || !(set.board || set.limits || set.tell)) return e;
  const pins = e.pins.filter((p) => p.name in set.labels || !hasLabel(e, p)).map((p, i) => ({ ...p, number: i + 1 }));
  return spotted({
    ...e,
    pins,
    package: { ...e.package, pins: pins.length, ...(set.board ? { board: set.board } : {}) },
    ...(set.limits ? { limits: { ...e.limits, ...set.limits } } : {}),
    ...(set.tell ? { module: { ...e.module!, tell: [...(e.module!.tell ?? []), ...set.tell] } } : {}),
  });
}

// A module with its jumpers where they are, by their ids: its pins as they are then.
export function withJumpers(e: CatalogEntry, places: Record<string, string> | undefined): CatalogEntry {
  const now = (e.module?.jumpers ?? []).flatMap((j) => j.places.filter((x) => x.id === places?.[j.id]).map((x) => x.pins));
  if (!now.length) return e;
  // A cap that is off is not on its board.
  const { board } = e.package;
  const off = (id?: string) => id !== undefined && places?.[id] === 'off';
  const holds = board?.holds?.some((t) => off(t.jumper)) ? board.holds.filter((t) => !off(t.jumper)) : undefined;
  return {
    ...e,
    pins: e.pins.map((p) => Object.assign({}, p, ...now.map((x) => x[p.name] ?? {}))),
    ...(holds ? { package: { ...e.package, board: { ...board!, holds } } } : {}),
  };
}

// The contacts of a socket and a plug go in as a whole, so nothing is said of what is printed at each.
// Nor of two wires that are alike: there is nothing to tell them apart by.
const hasLabel = (e: CatalogEntry, p: CatalogPin): boolean => p.end !== 'socket' && p.end !== 'plug' && e.module?.wires !== 'alike';

// A pin as a sentence says it: "pin 8 (VCC)", or "pin Trig" where no number is printed that a
// student could count to.
// A screw terminal is "terminal OUT1", a wire of the part's own "red wire", and one of two that are alike
// "one wire" or "other wire".
export function pinSaid(e: CatalogEntry, p: CatalogPin, picked?: string): string {
  if (!e.module) return `pin ${p.number} (${p.name})`;
  const label = labelOn(e, p.name, picked);
  if (p.end === 'screw') return `terminal ${label}`;
  if (p.end === 'column') return `number ${label}`;
  if (p.end !== 'female' && p.end !== 'bare') return pinLabelled(label);
  return e.module.wires === 'alike' ? (p === e.pins[0] ? 'one wire' : 'other wire') : `${label} wire`;
}

// The supply a part takes, as it is said: "5 to 12 V", "5 V", or "5 V or less" where only the most is
// known.
// A motor with two wires that are alike, and one with a plug: they go on a driver, not on the board.
export const isMotor = (e: CatalogEntry): boolean => e.module?.wires === 'alike';
export const isStepper = (e: CatalogEntry): boolean => !!e.module && e.pins.some((p) => p.end === 'plug');
// Whether Connect can pick the pins of a module. Not where its signals need what no board's entry says yet.
export const canWire = (e: CatalogEntry): boolean => !!e.module && (!!e.module.connect?.length || isMotor(e) || isStepper(e));

export const rangeSaid = ({ min, max }: { min?: number; max: number }): string => (min === undefined ? `${max} V or less` : min === max ? `${max} V` : `${min} to ${max} V`);

// Two printed names that a student would take for the same: "Vcc" and "VCC".
const plain = (n: string) => n.toUpperCase().replace(/[\s_']/g, '');
// On a board the letter O and the digit 0 look the same too, AO and A0, and so do I and 1: some boards
// print 1N1 for IN1.
export const alikeInPrint = (n: string) => n.replaceAll('O', '0').replaceAll('I', '1');
const printed = (n: string) => alikeInPrint(plain(n));

const supplyRange = (range: { min?: number; max: number }): boolean => Number.isFinite(range.max) && (range.min === undefined || (Number.isFinite(range.min) && range.min <= range.max));
const lines = (tell: unknown): boolean => Array.isArray(tell) && tell.length > 0 && tell.every((t) => typeof t === 'string' && t);

// A module: its labels, each meaning one pin only, the boards they were seen on, and its size.
function checkModule(id: string, e: CatalogEntry): void {
  const m = e.module!;
  if (typeof m.does !== 'string' || !m.does) fail(id, 'a module says what it does');
  if (m.words !== undefined && (typeof m.words !== 'string' || !m.words)) fail(id, "a module's words must be text");
  if (m.tell !== undefined && !lines(m.tell)) fail(id, "a module's tell must be a list of lines");
  if (!FACT_SOURCES.includes(m.facts)) fail(id, `unknown kind of source "${String(m.facts)}" for a module's facts`);
  const wrong = boardProblem(e.package.board, e.package.pins, e.pins);
  if (wrong) fail(id, wrong);
  checkEnds(id, e);
  const means = new Map<string, string>();
  // The names of a part whose wires are known by their colour are what the wires do, as schematics print them.
  const labelled = e.pins.filter((p) => hasLabel(e, p));
  for (const p of labelled) {
    if (p.type === 'nc' || !Array.isArray(p.labels) || !p.labels.length || !p.labels.every((l) => typeof l === 'string' && l)) fail(id, `pin ${p.name ?? p.number} has no printed label`);
    if (m.wires === 'colours' && !p.labels!.every((l) => /^[a-z]+$/.test(l))) fail(id, `the colours of ${p.name} are plain words`);
    // The same label can be at a pin and at a screw terminal, which are never taken for each other, and at
    // the two terminals of a pair. Their names tell them apart: "GND" and "GND terminal", "MOTOR A 1" and
    // "MOTOR A 2".
    const more = p.name.startsWith(`${p.labels![0]} `) ? p.name.slice(p.labels![0].length + 1) : undefined;
    const shared = labelled.some((x) => x !== p && x.labels?.[0] === p.labels![0]);
    if (m.wires !== 'colours' && !isDrawn(p.labels![0]) && p.labels![0] !== p.name && !(shared && (p.pair ? /^[12]$/.test(more ?? '') : more === (p.end === 'screw' ? 'terminal' : 'pin')))) fail(id, `pin ${p.name} is not named by its first label`);
    for (const l of p.labels!) {
      const other = means.get(`${p.end === 'screw' ? 'screw ' : ''}${printed(l)}`);
      const twin = other !== undefined && p.pair && e.pins.find((x) => x.name === other);
      if (other && !(twin && twin.pair && twin.unit === p.unit)) fail(id, other === p.name ? `pin ${p.name} lists the label ${l} twice` : `the label ${l} could mean ${other} or ${p.name}`);
      means.set(`${p.end === 'screw' ? 'screw ' : ''}${printed(l)}`, p.name);
    }
  }
  if (m.look !== undefined && (typeof m.look !== 'string' || !m.look)) fail(id, 'where to look for its labels is a line');
  if (m.fromBoard !== undefined && m.fromBoard !== 'short' && !(Number.isInteger(m.fromBoard) && m.fromBoard >= 0)) fail(id, 'how many of it a board can feed is a number, or "short"');
  if (m.fromSignal !== undefined && m.fromSignal !== true) fail(id, 'whether a signal pin can feed it is true or left out');
  // One pin alone may have nothing printed at it, or it could not be told apart, and the student is asked.
  const blanks = m.sets?.map((s) => Object.values(s.labels ?? {}).filter((l) => l === NO_LABEL).length) ?? [];
  if (m.blank !== undefined && m.blank !== true) fail(id, 'whether it has a pin with no label is true or left out');
  if (blanks.some((n) => n > 1) || blanks.some((n) => n === 1) !== !!m.blank || (m.blank && (m.others !== true || m.sets.some((s, i) => blanks[i] && new Set(s.seen?.map((x) => x.by)).size < 3)))) fail(id, 'a pin with no label is the only one, is said in module.blank, was seen on three publishers, and the student is asked');
  checkVolts(id, e);
  if (m.drop !== undefined && !(m.drop > 0)) fail(id, 'what a driver keeps for itself is a voltage');
  for (const p of e.pins) {
    const other = p.also?.map((n) => means.get(printed(n))).find((x) => x && x !== p.name);
    if (other) fail(id, `another name of pin ${p.name} could mean ${other}`);
  }
  if (m.others !== undefined && m.others !== true) fail(id, "a module's others is true or left out");
  if (!Array.isArray(m.sets) || !m.sets.length) fail(id, 'a module needs the labels seen on a real board');
  const seen = new Set<string>();
  const known = new Set<string>();
  const ids = new Set<string>();
  for (const [i, set] of m.sets.entries()) {
    // The first kind of board has every pin. Another can have fewer, and then is another board.
    const pins = labelled.filter((p) => p.name in (set.labels ?? {}));
    const fewer = i > 0 && pins.length < labelled.length;
    if (Object.keys(set.labels ?? {}).length !== pins.length || (pins.length < labelled.length && !fewer)) fail(id, 'a set of labels has one for each pin');
    if (fewer && !['supply', 'ground'].every((type) => pins.some((p) => p.type === type))) fail(id, 'a kind of board with fewer pins still has its power pins');
    if (fewer || set.board !== undefined) {
      const has = e.pins.filter((p) => pins.includes(p) || !hasLabel(e, p));
      const wrong = boardProblem(set.board, has.length, has);
      if (wrong) fail(id, wrong);
    }
    if (set.limits !== undefined && !(set.limits.supplyVolts && supplyRange(set.limits.supplyVolts))) fail(id, 'supplyVolts goes from a least to a most, and only a module may have the most alone');
    if (set.tell !== undefined && !lines(set.tell)) fail(id, "a module's tell must be a list of lines");
    for (const p of pins) {
      if (!p.labels!.includes(set.labels[p.name])) fail(id, `${set.labels[p.name]} is not a label of pin ${p.name}`);
      seen.add(set.labels[p.name]);
    }
    if (set.shows !== undefined && !(Array.isArray(set.shows) && set.shows.length && set.shows.every((l) => Object.values(set.labels).includes(l)))) fail(id, 'what a set shows on its button are labels of it');
    const key = e.pins.map((p) => set.labels[p.name]).join('|');
    if (known.has(key)) fail(id, 'the same set of labels is listed twice');
    known.add(key);
    // Where the student is asked which one theirs is (ask-labels.ts), a circuit keeps the answer by its
    // id.
    if (asksLabels(e) || set.id !== undefined) {
      if (typeof set.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(set.id) || set.id === OTHER_LABELS || ids.has(set.id)) fail(id, 'a set of labels the student is asked about needs an id of its own');
      ids.add(set.id!);
    }
    if (!Array.isArray(set.seen) || !set.seen.length) fail(id, 'a set of labels needs a board it was seen on');
    for (const s of set.seen) if (!s.by || !s.seen || !/^https:\/\//.test(s.url)) fail(id, 'a board says who published it, an https address and what was seen');
    if (new Set(set.seen.map((s) => s.by)).size < 2) fail(id, 'a set of labels needs two publishers who show it');
  }
  for (const l of labelled.flatMap((p) => p.labels!)) if (!seen.has(l)) fail(id, `the label ${l} was seen on no board`);
  const bus = e.pins.filter((p) => p.i2c !== undefined);
  if (bus.length && (bus.length !== 2 || new Set(bus.map((p) => p.i2c)).size !== 2 || bus.some((p) => (p.i2c !== 'data' && p.i2c !== 'clock') || (p.type !== 'input' && p.type !== 'input-output')))) fail(id, 'a module has one pin for data and one for the clock, or neither');
}

// What the app must know before it can be silent about a module's voltages: the most each supply pin takes, by
// one guide at least; how high each output goes, or that no guide says; and the most each input takes.
function checkVolts(id: string, e: CatalogEntry): void {
  const { supplyVolts, absoluteMaxSupplyVolts: most, mostGuides } = e.limits ?? {};
  if (most !== undefined && !(most > 0 && most >= (supplyVolts ?? mostGuides ?? { max: 0 }).max)) fail(id, 'the most any guide allows is no less than what all or most of them do');
  if (mostGuides !== undefined && (!supplyRange(mostGuides) || supplyVolts !== undefined)) fail(id, 'what most guides allow is a range, given where there is none that suits all');
  for (const p of e.pins) {
    const known = supplyVolts || most !== undefined || p.takes || e.module!.jumpers?.some((j) => j.places.some((x) => p.name in x.pins)) || e.module!.sets.some((s) => s.limits);
    if (p.type === 'supply' && !known) fail(id, `pin ${p.name}: no guide's most is given for its supply`);
    if (p.end !== undefined && p.end !== 'female') continue;
    if (p.type === 'output' && !p.drive && p.gives === undefined && !p.pullUp && p.volts === undefined) fail(id, `pin ${p.name}: an output says how high it goes, or that no guide says`);
    if (p.type === 'input' && !p.i2c && p.maxVolts === undefined) fail(id, `pin ${p.name}: an input says the most it takes`);
  }
}

// A module's screw terminals, its own wires, its socket or plug, what each of its supply pins takes, and its
// jumpers.
function checkEnds(id: string, e: CatalogEntry): void {
  const m = e.module!;
  for (const p of e.pins) {
    if (p.end !== undefined && !PIN_ENDS.includes(p.end)) fail(id, `unknown end "${String(p.end)}" of pin ${p.name}`);
    const contact = p.end === 'socket' || p.end === 'plug';
    if (!contact ? p.slot !== undefined : !Number.isInteger(p.slot) || p.slot! < 1) fail(id, `pin ${p.name}: the contacts of a socket or a plug, and only they, have a slot`);
    if (!hasLabel(e, p) && p.labels !== undefined) fail(id, `pin ${p.name} has no label: ${contact ? 'a socket or a plug goes in as a whole' : 'two wires that are alike have none'}`);
    if (p.takes !== undefined && (p.type !== 'supply' || !supplyRange(p.takes))) fail(id, `pin ${p.name}: only a supply pin takes a voltage, from a least to a most`);
    if (p.maxVolts !== undefined && (p.type !== 'input' || !(p.maxVolts > 0))) fail(id, `pin ${p.name}: only an input has a most it takes`);
    if (p.disputed !== undefined && (p.disputed !== true || p.maxVolts === undefined)) fail(id, `pin ${p.name}: only the most an input takes is disputed`);
    if (p.wants !== undefined && (p.type !== 'input' || (p.wants !== 'unsaid' && !(p.wants > 0)))) fail(id, `pin ${p.name}: only an input wants a high signal`);
    if (p.series !== undefined && (p.type !== 'input' || !/^\d+(\.\d+)?k?$/.test(p.series))) fail(id, `pin ${p.name}: only an input has a resistor in its wire`);
    if (p.gives !== undefined && (p.type !== 'output' || p.drive !== undefined || !(p.gives > 0))) fail(id, `pin ${p.name}: only an output that does not go by its supply has a level of its own`);
    if (p.leave !== undefined && ((p.leave !== 'jumper' && p.leave !== 'free') || !p.optional || p.type !== 'terminal')) fail(id, `pin ${p.name}: one that is never wired is a terminal that may stay open`);
    if (p.pair !== undefined && (p.pair !== true || p.end !== 'screw' || e.pins.filter((x) => x.pair && x.unit === p.unit && x.labels?.[0] === p.labels?.[0]).length !== 2)) fail(id, `pin ${p.name}: two screw terminals of one label are a pair`);
    if (p.holds !== undefined && (p.holds !== 2 || p.end !== 'screw')) fail(id, `pin ${p.name}: only a screw terminal holds two wires`);
  }
  const [plus, minus] = [m.columns?.supply, m.columns?.ground].map((name) => e.pins.find((p) => p.name === name)?.type);
  if (e.pins.some((p) => p.end === 'column') !== !!m.columns || (m.columns && (plus !== 'supply' || minus !== 'ground'))) fail(id, 'columns of pins say which supply and which ground they are joined to');
  const contacts = e.pins.filter((p) => p.end === 'socket' || p.end === 'plug');
  if (new Set(contacts.map((p) => p.end)).size > 1 || new Set(contacts.map((p) => p.slot)).size !== contacts.length) fail(id, 'a module has one socket or one plug, its slots each once');
  if (!contacts.length !== !m.fits || (m.fits !== undefined && typeof m.fits !== 'string')) fail(id, 'a socket and a plug say what fits, and only they');
  const wires = e.pins.filter((p) => p.end === 'female' || p.end === 'bare');
  if (e.pins.some((p) => isLoose(p.end)) && !e.pins.every((p) => isLoose(p.end))) fail(id, 'a part has wires of its own or pins, not both');
  if (!wires.length !== !m.wires || (m.wires !== undefined && !['colours', 'alike', 'labels'].includes(m.wires))) fail(id, 'a part with wires of its own says how they are told apart');
  if (m.wires === 'alike' && (wires.length !== 2 || wires.some((p) => p.end !== 'bare' || p.type !== 'terminal'))) fail(id, 'two bare wires can be alike, and no others');
  if (e.package.board?.holds?.some((t) => t.jumper !== undefined && !m.jumpers?.some((j) => j.id === t.jumper))) fail(id, 'a jumper cap on its board is one of its jumpers');
  const ids = new Set<string>();
  for (const j of m.jumpers ?? []) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(j.id ?? '') || ids.has(j.id) || typeof j.name !== 'string' || !j.name) fail(id, 'a jumper has a name, and an id of its own');
    ids.add(j.id);
    if (!Array.isArray(j.places) || j.places.length < 2 || new Set(j.places.map((x) => x.id)).size !== j.places.length || !j.places.every((x) => /^[a-z0-9-]+$/.test(x.id ?? '') && typeof x.says === 'string' && x.says.split(' ').length <= 2)) fail(id, `the jumper ${j.name} can be in two places or more, each said in two words`);
    for (const x of j.places) {
      for (const [name, is] of Object.entries(x.pins ?? {})) {
        if (!e.pins.some((p) => p.name === name) || (is.type !== undefined && !PIN_TYPES.has(is.type)) || (is.takes !== undefined && !supplyRange(is.takes)) || (is.volts !== undefined && !(is.volts > 0 && is.type === 'output'))) fail(id, `the jumper ${j.name} says what a pin of its module is`);
      }
    }
  }
}

// What a controller's pins can do: each says where that was read, and the orders hold only pins that may be
// handed out for that.
function checkBoard(id: string, e: CatalogEntry): void {
  const b = e.connect;
  const said = e.pins.some((p) => p.can || p.avoid || p.canFrom || p.bus !== undefined || p.uart !== undefined || p.pwmOut !== undefined || p.maxMilliamps !== undefined);
  if (!b) return void (said && fail(id, 'only a controller that says what it gives has pins that do'));
  if (e.family !== 'controller') fail(id, 'only a controller says what its pins can do');
  const documents = Object.entries(b.documents ?? {});
  if (!documents.length || !documents.every(([key, d]) => /^[a-z0-9]+$/.test(key) && d.title && d.revision && /^https:\/\//.test(d.url ?? ''))) fail(id, 'what its pins can do needs the documents it was read in');
  const read = (from: unknown, what: string) => {
    if (!Array.isArray(from) || !from.length || !from.every((x) => typeof x === 'string' && Object.hasOwn(b.documents, x.split(' ')[0]))) fail(id, `${what} needs where it was read`);
  };
  for (const p of e.pins) {
    if (p.maxMilliamps !== undefined && (p.volts === undefined || !(p.maxMilliamps > 0))) fail(id, `pin ${p.name}: only a pin that gives a voltage has a most it gives`);
    if (p.can !== undefined && (!Array.isArray(p.can) || !p.can.length || new Set(p.can).size !== p.can.length || !p.can.every((c) => PIN_CAN.includes(c)))) fail(id, `pin ${p.name}: unknown thing it can do`);
    if (p.avoid !== undefined && !PIN_AVOID.includes(p.avoid)) fail(id, `pin ${p.name}: unknown reason to avoid it`);
    if (p.can || p.avoid || p.maxMilliamps !== undefined) read(p.canFrom, `what pin ${p.name} can do`);
    if (!p.can) {
      if (p.bus !== undefined || p.uart !== undefined || p.pwmOut !== undefined) fail(id, `pin ${p.name} is on a bus, but can do nothing`);
      continue;
    }
    const has = (...of: PinCan[]) => of.some((c) => p.can!.includes(c));
    if (has('digital') && has('digital-in')) fail(id, `pin ${p.name} is in and out, or in alone`);
    // An input has no way to send.
    if (p.type === 'input' ? has('digital', 'pwm', 'sda', 'scl', 'tx', 'sck', 'mosi') : p.type !== 'input-output') fail(id, `pin ${p.name} can't do that: it is ${p.type === 'input' ? 'an input' : 'no signal pin'}`);
    if ((p.bus !== undefined && !has('sda', 'scl')) || (p.uart !== undefined && !has('rx', 'tx')) || (p.pwmOut !== undefined && !has('pwm'))) fail(id, `pin ${p.name} is on a bus it can't use`);
  }
  const can = (name: string, c: PinCan) => e.pins.some((p) => p.name === name && p.can?.includes(c) && !p.avoid);
  for (const kind of ['digital', 'analog'] as const) {
    if (!Array.isArray(b[kind]) || new Set(b[kind]).size !== b[kind].length || !b[kind].every((name) => can(name, kind))) fail(id, `the order of its ${kind} pins has only pins that may be used so`);
  }
  if (!b.i2c || !can(b.i2c.data, 'sda') || !can(b.i2c.clock, 'scl') || (b.i2c.how !== 'fixed' && b.i2c.how !== 'usual')) fail(id, 'its data and clock pins are pins that can be those');
  read(b.i2c.from, 'which its data and clock pins are');
  if (!b.serial || !['software', 'any', 'pins'].includes(b.serial.how) || !Number.isInteger(b.serial.most) || b.serial.most < 1) fail(id, 'its serial links say how they are made, and how many there are');
  read(b.serial.from, 'how its serial links are made');
  if (!b.servo || (b.servo.on !== 'digital' && b.servo.on !== 'pwm') || (b.servo.stopsPwm && !b.servo.stopsPwm.every((name) => can(name, 'pwm')))) fail(id, 'what a servo needs of it is a digital or a PWM pin');
  read(b.servo.from, 'what a servo needs of it');
  if (b.servo.feedsOne !== undefined) {
    read(b.servo.feedsOne, 'that it feeds a servo');
    if (!e.pins.some((p) => p.volts === 5)) fail(id, 'only a 5 V pin feeds a servo');
    if (new Set(b.servo.feedsOne.map((x) => x.split(' ')[0])).size < 2) fail(id, 'that it feeds a servo needs two publishers');
  }
  if (b.spi) {
    if (!(['sck', 'mosi', 'miso'] as const).every((c) => can(b.spi![c], c))) fail(id, 'its SPI pins are pins that can be those');
    read(b.spi.from, 'which its SPI pins are');
  }
}

// What each signal of a module needs, and which of them make it useful.
function checkNeeds(id: string, e: CatalogEntry): void {
  const m = e.module!;
  const fits: Record<string, readonly PinNeed[]> = { input: ['digital-out', 'digital', 'pwm', 'servo', 'tx', 'sck', 'mosi'], output: ['digital-in', 'digital', 'analog', 'rx', 'miso'], 'input-output': ['digital'] };
  for (const p of e.pins) {
    if (p.needs !== undefined && (!PIN_NEEDS.includes(p.needs) || !fits[p.type]?.includes(p.needs) || p.i2c || (p.end && p.end !== 'female'))) fail(id, `pin ${p.name} can't need that of a board`);
    if (p.prefers !== undefined && (p.prefers !== 'interrupt' || p.needs !== 'digital-in')) fail(id, `pin ${p.name}: only a signal that is read prefers an interrupt pin`);
    if (p.divider !== undefined && !(Array.isArray(p.divider) && p.divider.length === 2 && p.divider.every((r) => /^\d+(\.\d+)?k?$/.test(r)) && ((p.maxVolts ?? 5) < 5 || p.drive === 'supply'))) fail(id, `pin ${p.name}: a divider is two resistors, at a pin where 5 V is too much`);
  }
  const signals = e.pins.filter((p) => p.needs || p.i2c);
  if ((m.connect || e.pins.some((p) => p.needs)) && !e.source.needsReference) fail(id, 'what its signals need of a board needs needsReference');
  if ((!m.connect && e.pins.some((p) => p.needs)) || (m.connect && !(Array.isArray(m.connect) && m.connect.every((set) => Array.isArray(set) && set.length && new Set(set).size === set.length && set.every((name) => signals.some((p) => p.name === name)))))) fail(id, 'the signals that make a module useful are signals of it that say what they need');
  if (m.feed !== undefined && !(m.feed > 0 && (!e.limits?.supplyVolts || (m.feed >= (e.limits.supplyVolts.min ?? 0) && m.feed <= e.limits.supplyVolts.max)))) fail(id, 'the supply it gets is one it takes');
  if (m.milliamps !== undefined && !(m.milliamps > SMALL_LOAD)) fail(id, `what it draws is given above ${SMALL_LOAD} mA`);
  if (m.addresses !== undefined && !(Array.isArray(m.addresses) && m.addresses.length && m.addresses.every((a) => /^0x[0-9A-F]{2}$/.test(a)) && e.pins.some((p) => p.i2c))) fail(id, 'an address is written as 0x3C, and only of a module with a data and a clock pin');
}

// A module's pins have no numbers in its file: they get them here, in the order they are listed.
const counted = (e: CatalogEntry): CatalogEntry => ({ ...e, pins: e.pins.map((p, i) => ({ ...p, number: i + 1 })) });

// Checks one entry's shape. Throws on the first problem: a half-valid pinout is worse than none.
export function checkEntry(raw: unknown): CatalogEntry {
  let e = raw as CatalogEntry;
  const id = typeof e?.id === 'string' && e.id ? e.id : '(no id)';
  if (e?.module && Array.isArray(e.pins)) {
    // One that was checked before has them already.
    if (e.pins.some((p, i) => p.number !== undefined && p.number !== i + 1)) fail(id, "a module's pins have labels, not numbers");
    e = counted(e);
  }

  if (e.kind !== 'ic') fail(id, `unsupported kind "${String(e.kind)}"`);
  for (const key of ['description', 'manufacturer', 'partNumber'] as const) {
    if (typeof e[key] !== 'string' || !e[key]) fail(id, `missing ${key}`);
  }

  if (!e.package || !(e.package.type in PACKAGES)) fail(id, `unknown package "${String(e.package?.type)}"`);
  const count = e.package.pins;
  const fixed = PACKAGES[e.package.type].pins;
  if (fixed !== undefined && count !== fixed) fail(id, `a ${e.package.type} has ${fixed} pins, got ${count}`);
  const module = isModule(e.package.type);
  if (module && (!Number.isInteger(count) || count < 2)) fail(id, `a module has two pins or more, got ${count}`);
  if (fixed === undefined && !module && (!Number.isInteger(count) || count < 4 || count % 2 !== 0)) fail(id, `a DIP needs an even pin count, got ${count}`);
  if ((e.family === 'module') !== module || !!e.module !== module) fail(id, 'a module has the family, the package and the labels of one');
  if (e.package.board !== undefined && !module) fail(id, 'only a module says how big its board is');
  if (e.package.wide !== undefined && (e.package.wide !== true || e.package.type !== 'DIP')) fail(id, 'only a DIP can be wide');
  if (e.family !== undefined && !FAMILIES.includes(e.family)) fail(id, `unknown family "${String(e.family)}"`);
  if ((e.family === undefined) !== isChip(e.package)) fail(id, 'a chip is a DIP or a SOIC, and the other packages need a family');
  if (e.family === 'transistor' && e.polarity !== 'npn' && e.polarity !== 'pnp') fail(id, 'a transistor is npn or pnp');
  if ((e.family === 'mosfet' || e.family === 'jfet') && e.polarity !== 'n' && e.polarity !== 'p') fail(id, 'a FET has an n or p channel');
  if (e.outputVolts !== undefined && (e.family !== 'regulator' || !Number.isFinite(e.outputVolts))) fail(id, 'only a regulator has outputVolts');
  if (e.family === 'display' && e.common !== 'anode' && e.common !== 'cathode') fail(id, 'a display has a common anode or cathode');
  if ((e.family === 'controller') !== (typeof e.usb === 'string' && e.usb !== '')) fail(id, 'a controller, and only a controller, says which USB socket it has');
  if (!Array.isArray(e.pins) || e.pins.length !== count) {
    fail(id, `package has ${count} pins but ${e.pins?.length ?? 0} are listed`);
  }

  if (e.printedAs !== undefined && !(Array.isArray(e.printedAs) && e.printedAs.every((p) => typeof p === 'string' && p))) {
    fail(id, 'printedAs must be a list of names');
  }

  if (e.gate !== undefined && !INSIDE.includes(e.gate)) fail(id, `unknown gate "${String(e.gate)}"`);

  const numbers = new Set<number>();
  const names = new Set<string>();
  for (const pin of e.pins) {
    if (!pinNumbers(e.package).includes(pin.number)) fail(id, `pin number ${pin.number} is out of range`);
    if (numbers.has(pin.number)) fail(id, `pin ${pin.number} is listed twice`);
    numbers.add(pin.number);
    if (!PIN_TYPES.has(pin.type)) fail(id, `pin ${pin.number} has unknown type "${String(pin.type)}"`);
    if (pin.unit !== undefined && (!Number.isInteger(pin.unit) || pin.unit < 1)) fail(id, `pin ${pin.number} has a bad unit number`);
    if (pin.volts !== undefined && (!(e.family === 'controller' ? pin.type === 'supply' : module && pin.type === 'output') || !Number.isFinite(pin.volts) || pin.volts <= 0)) {
      fail(id, `pin ${pin.number}: only a controller's supply pin gives out volts, or an output of a module`);
    }
    if (pin.type !== 'nc') {
      if (typeof pin.name !== 'string' || !pin.name) fail(id, `pin ${pin.number} has no name`);
      if (names.has(pin.name)) fail(id, `pin name ${pin.name} is used twice`);
      names.add(pin.name);
    }
  }

  // Another maker's name for a pin must mean that pin and no other, with or without its bar.
  const taken = new Map<string, number>();
  for (const pin of e.pins) if (pin.type !== 'nc') taken.set(plain(pin.name), pin.number);
  for (const pin of e.pins) {
    if (pin.also === undefined) continue;
    if (pin.type === 'nc' || !Array.isArray(pin.also) || !pin.also.length || !pin.also.every((n) => typeof n === 'string' && n)) fail(id, `pin ${pin.number}: also must be a list of names`);
    for (const n of pin.also) {
      if (taken.has(plain(n))) fail(id, `pin ${pin.number}: also name ${n} is already pin ${taken.get(plain(n))}'s name`);
      taken.set(plain(n), pin.number);
    }
  }

  for (const pin of e.pins) {
    if (pin.joined !== undefined && (pin.joined === pin.name || !e.pins.some((p) => p.type !== 'nc' && p.name === pin.joined))) fail(id, `pin ${pin.number} is joined to a pin that isn't there`);
  }

  const s = e.source;
  if (!s) fail(id, 'no datasheet source');
  for (const key of ['title', 'document', 'revision', 'url', 'pinoutReference'] as const) {
    if (typeof s[key] !== 'string' || !s[key]) fail(id, `source is missing ${key}`);
  }
  if (!/^https:\/\//.test(s.url)) fail(id, 'source url must be https');
  if (s.pinoutPage === undefined ? !module : !Number.isInteger(s.pinoutPage) || s.pinoutPage < 1) fail(id, 'source needs the pinout page number');
  if (s.pinoutView !== VIEWS[e.package.type]) fail(id, `pinout must be stored as ${VIEWS[e.package.type]}, got "${String(s.pinoutView)}"`);

  if (e.pins.some((p) => p.optional) && !s.openPinsReference) fail(id, 'pins that may be left open need openPinsReference');
  if (e.pins.some((p) => p.also) && !s.alsoReference) fail(id, 'pins with other names need alsoReference');
  if (e.pins.some((p) => p.reserved) && (e.family !== 'controller' || !s.reservedReference)) fail(id, "only a controller's pins are reserved, and they need reservedReference");
  for (const p of e.pins) {
    if (p.labels !== undefined && !module) fail(id, `pin ${p.number}: only a module's pins have labels`);
    if ((p.end !== undefined || p.slot !== undefined || p.takes !== undefined || p.leave !== undefined || p.maxVolts !== undefined || p.gives !== undefined || p.wants !== undefined || p.series !== undefined) && !module) fail(id, `pin ${p.number}: only a module's pins are anything but legs`);
    if (p.i2c !== undefined && !module) fail(id, `pin ${p.name}: only a module says which of its pins are for data and clock`);
    if (p.drive !== undefined && ((p.drive !== 'supply' && !(p.drive === 'unsaid' && module)) || (p.type !== 'output' && p.type !== 'input-output' && !p.i2c) || !e.pins.some((x) => x.type === 'supply'))) fail(id, `pin ${p.name}: only an output of a part with a supply pin drives to its supply`);
    if (p.pullUp !== undefined && (p.pullUp !== true || !module || p.type !== 'output')) fail(id, `pin ${p.name}: only an output of a module needs a pull-up`);
  }
  if (module) {
    checkModule(id, e);
    checkNeeds(id, e);
  } else if (e.pins.some((p) => p.needs !== undefined || p.prefers !== undefined || p.divider !== undefined)) fail(id, 'only a module says what its signals need');
  checkBoard(id, e);
  const range = e.limits?.supplyVolts;
  if (range && (!supplyRange(range) || (range.min === undefined && !module))) fail(id, 'supplyVolts goes from a least to a most, and only a module may have the most alone');
  if (e.limits?.pinMaxVolts !== undefined && (e.family !== 'controller' || !Number.isFinite(e.limits.pinMaxVolts) || e.limits.pinMaxVolts <= 0)) fail(id, 'only a controller has pinMaxVolts');

  if (!Array.isArray(e.reviews)) fail(id, 'no reviews list');
  for (const r of e.reviews) {
    if (!r.by || !r.date || !r.method) fail(id, 'every review needs by, date and method');
  }

  return spotted(e);
}

export interface Catalog extends PinCatalog {
  // With the labels a student picked, a module is as their board is.
  entry(id: string, labels?: string): CatalogEntry | undefined;
  // Every entry the app may use (well-formed and reviewed enough).
  entries(): CatalogEntry[];
  // Entries that are well-formed but don't have enough independent reviews yet.
  awaitingReview(): string[];
  // Those too: every well-formed entry there is.
  every(): CatalogEntry[];
}

// minReviews is how many separate readings of the datasheet a part needs before the app may
// use it. A reading by AI counts, but the app never calls it a person. For a module it is the photos of
// its boards and its guides that are read.
const taken = (e: CatalogEntry): CatalogEntry => spotted(e.module ? counted(e) : e);
const readEnough = (e: CatalogEntry, least: number): boolean => readings(e) >= least;
// `checked`: the entries passed these same checks when the site was built (server/catalog-files.ts), so a
// visitor's browser doesn't go through all of them again before anything shows.
export function createCatalog(rawEntries: unknown[], options: { minReviews: number; blankPins?: boolean; checked?: boolean }): Catalog {
  const all = new Map<string, CatalogEntry>();
  const printed = new Map<string, string>();
  for (const raw of rawEntries) {
    const entry = options.checked ? taken(raw as CatalogEntry) : checkEntry(raw);
    if (entry.module?.blank && !(options.blankPins ?? SHOW_BLANK_PINS)) continue;
    if (all.has(entry.id)) throw new CatalogError(`Catalog entry ${entry.id} is defined twice`);
    all.set(entry.id, entry);
    if (options.checked) continue;
    // One printed name must never mean two chips.
    for (const name of new Set([entry.id, entry.partNumber, ...(entry.printedAs ?? [])])) {
      const key = name.toUpperCase();
      const other = printed.get(key);
      if (other) throw new CatalogError(`Catalog entries ${other} and ${entry.id} both use the name ${name}`);
      printed.set(key, entry.id);
    }
  }

  const usable = (e: CatalogEntry | undefined) => (e && readEnough(e, options.minReviews) ? e : undefined);
  // Made once, so that the same board is the same entry.
  const picked = new Map<string, CatalogEntry>();
  const entry = (id: string, labels?: string) => {
    const e = usable(all.get(id));
    if (!e?.module || labels === undefined) return e;
    const key = `${id} ${labels}`;
    return picked.get(key) ?? picked.set(key, asPicked(e, labels)).get(key);
  };

  return {
    entry,
    entries: () => [...all.values()].filter((e) => usable(e)),
    pins: (id) => entry(id)?.pins.filter((p) => p.type !== 'nc').map((p) => p.name),
    awaitingReview: () => [...all.values()].filter((e) => !readEnough(e, options.minReviews)).map((e) => e.id),
    every: () => [...all.values()],
  };
}
