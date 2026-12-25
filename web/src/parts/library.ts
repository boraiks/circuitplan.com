// Everything on the parts page as one list: basic parts, then chips by what they do. A new
// part added to the catalog shows up here by itself. Made from whatever catalog it is given, so
// the static part pages (web/build-pages.ts) say what the app's pages say; the app's list is in
// list.ts.

import { atPage, checkedBy, drawnAs, FAMILIES, GATES, labelOn, limitsPage, pageUrl, rangeSaid } from '../../../core/src/catalog.ts';
import type { CatalogEntry, CatalogPin, FactSource, Family, PinType } from '../../../core/src/catalog.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { malePins, markOf } from '../../../core/src/beside.ts';
import { isThreeLegged } from '../../../core/src/devices.ts';
import { isBeside, isBoard } from '../../../core/src/packages.ts';
import type { BesidePack, BoardPackage, DevicePackage } from '../../../core/src/packages.ts';
import type { Basic } from '../data.ts';
import type { Model } from '../scene/PartScene.ts';

export interface LibraryLeg {
  number: number;
  // What the label says, and a word or two on it for the list.
  name: string;
  // What the datasheet calls it, where a board prints another name beside it: GPIO1 for TX. For a
  // module, what other boards of its name print there: GND for G.
  alias?: string;
  about: string;
  tone: PinType | 'plus' | 'minus';
}

export interface LibraryItem {
  id: string;
  name: string;
  group: string;
  // A few words for a card, and a sentence for the part's own page.
  short: string;
  about: string;
  // Something to know before using it.
  note?: string;
  // Other words people look for it with.
  also: string;
  // Who compared it with its datasheet: a person, or only AI so far. Basic parts work with any
  // maker's part.
  state: 'basic' | 'person' | 'ai';
  model: Model;
  legs: LibraryLeg[];
  chip?: CatalogEntry;
  basic?: Basic;
}

const TYPE_WORDS: Record<PinType, string> = {
  supply: 'Power (+)',
  'negative-supply': 'Power (-)',
  ground: 'Ground',
  input: 'Input',
  output: 'Output',
  'input-output': 'Input and output',
  terminal: 'Leg',
  nc: 'Not connected',
};

// What each leg of a part that isn't a chip is for.
const FROM = 'where the current goes in';
const TO = 'where the current comes out';
const LEG_WORDS: Partial<Record<Family, Record<string, string>>> = {
  transistor: { B: 'the small current that switches it' },
  mosfet: { G: 'the voltage that switches it' },
  jfet: { G: 'the voltage that holds the current back' },
  scr: { A: FROM, K: TO, G: 'a small current into it starts the current, which then goes on by itself' },
  triac: { MT1: 'Main terminal 1, one end of the switched current. The gate current is measured from here', MT2: 'Main terminal 2, the other end of the switched current, often to the load', G: 'a small current into or out of it starts the current, either way' },
  put: { A: FROM, K: TO, G: 'it fires once the anode rises a little above the voltage you set here' },
  ujt: { E: 'it fires once it rises to a set part of the voltage between the bases', B1: 'the base towards ground; the pulse comes out here', B2: 'the base towards plus' },
  relay: {
    COIL1: 'One end of the coil. Either way round is the same',
    COIL2: 'The other end of the coil',
    COM1: 'The contact that moves, in the first switch',
    NC1: 'Joined to COM1 while the coil is off',
    NO1: 'Joined to COM1 while the coil is on',
    COM2: 'The contact that moves, in the second switch',
    NC2: 'Joined to COM2 while the coil is off',
    NO2: 'Joined to COM2 while the coil is on',
  },
  speaker: { 1: 'Either way round is the same', 2: 'Either way round is the same' },
  potentiometer: { 1: 'End on the side of the screw', W: 'the contact that moves', 3: 'Other end' },
  button: { 1: '1 and 2 are always joined', 2: '1 and 2 are always joined', 3: '3 and 4 are always joined', 4: '3 and 4 are always joined' },
  switch: { COM: 'the contact that moves', 1: 'joined to the middle at one end', 3: 'joined to the middle at the other end' },
  display: { dp: 'Decimal point', COM: 'Shared by all segments', COM2: 'Shared by all segments' },
  buzzer: { '+': 'the longer pin', '-': 'the shorter pin' },
  controller: {
    D0: 'Serial in (RX), or a pin you program',
    D1: 'Serial out (TX), or a pin you program',
    '5V': '5 V out, from USB',
    '3V3': '3.3 V out, at most 50 mA',
    VIN: '7 to 12 V in, instead of USB',
    GND: 'Ground',
    GND2: 'Ground, the same as GND',
    GND3: 'Ground, the same as GND',
    NC: 'Not connected',
    IOREF: 'Tells a shield on top that the pins work at 5 V',
    SDA: 'The same pin as A4, for I2C data',
    SCL: 'The same pin as A5, for the I2C clock',
    RESET: 'Restarts the program when joined to ground',
    RESET2: 'The same as RESET',
    AREF: 'Top of the range of the analog inputs',
    A6: 'Analog input only',
    A7: 'Analog input only',
  },
};
// What its label says: a word instead of a letter or a bare number.
const LEG_NAME: Record<string, string> = { E: 'Emitter', B: 'Base', C: 'Collector', G: 'Gate', D: 'Drain', S: 'Source', W: 'Wiper', A: 'Anode', K: 'Cathode', B1: 'Base 1', B2: 'Base 2', '+': 'Plus', '-': 'Minus' };
const legName = (e: CatalogEntry, name: string): string => {
  if (e.family === 'button') return name === '1' || name === '2' ? 'Left side' : 'Right side';
  if (e.family === 'potentiometer' && name !== 'W') return 'End';
  if (e.family === 'switch') return name === 'COM' ? 'Middle' : 'End';
  if (e.family === 'speaker') return 'Pin';
  if (e.family === 'dipswitch') return `Pin ${name}`;
  if (e.family === 'relay') return name.startsWith('COIL') ? 'Coil' : name;
  return e.family === 'display' ? (name === 'COM2' ? 'COM' : name) : (LEG_NAME[name] ?? name);
};
// An ESP32 board prints its own names beside its pins: TX for GPIO1, 23 for GPIO23, D2 for GPIO2.
const printedBoard = (e: CatalogEntry): Exclude<BoardPackage, 'UNO'> | undefined =>
  isBoard(e.package.type) && malePins(e.package.type) ? (e.package.type as Exclude<BoardPackage, 'UNO'>) : undefined;
// What an ESP32 board's pins are for, from the header tables in Espressif's ESP32-DevKitC V4 user
// guide (EN is CHIP_PU and the reset; TX and RX are U0TXD and U0RXD, to the USB-to-UART bridge),
// the ESP32 datasheet v5.3 (GPIO34 to 39 are inputs only, with no output driver; GPIO16 and 17
// are U2RXD and U2TXD), and DOIT's schematic of the DevKit V1 (VIN goes to its 3.3 V regulator).
// Every other GPIO is a pin you program.
const ESP32_WORDS: Record<string, string> = {
  '3V3': "3.3 V out, from the board's regulator",
  '5V': '5 V out, from USB',
  VIN: "Power in instead of USB, for the board's 3.3 V regulator",
  EN: 'Restarts the board when joined to ground, as its EN button does',
  GPIO1: 'Serial out (TX) to the USB chip, or a pin you program',
  GPIO3: 'Serial in (RX) from the USB chip, or a pin you program',
};
const esp32Words = (board: Exclude<BoardPackage, 'UNO'>, p: CatalogPin): string => {
  if (p.reserved) return 'Used inside by the flash memory: leave it free';
  if (p.type === 'ground') return TYPE_WORDS.ground;
  if (ESP32_WORDS[p.name]) return ESP32_WORDS[p.name];
  if (p.type === 'input') return 'An input only: it reads a voltage but cannot drive one';
  const mark = markOf(board, p);
  if (mark === 'RX2') return 'Serial 2 in (RX2), or a pin you program';
  if (mark === 'TX2') return 'Serial 2 out (TX2), or a pin you program';
  return 'A pin you program, in or out';
};
// What a Raspberry Pi Pico's pins are for, from section 2.1 of its datasheet: VSYS feeds the
// board's own 3.3 V supply and 3V3_EN switches it, RUN resets the RP2040, AGND is the ground of
// the analog inputs, and GP26 to GP28 are ADC0 to ADC2.
const PICO_WORDS: Record<string, string> = {
  VBUS: '5 V from the USB cable, 0 V without it',
  VSYS: '1.8 to 5.5 V in, instead of USB',
  '3V3': '3.3 V out; keep the load under 300 mA',
  '3V3_EN': 'Turns the 3.3 V off when joined to ground',
  ADC_VREF: 'Top of the range of the analog inputs',
  AGND: 'Ground for the analog inputs GP26 to GP28',
  RUN: 'Restarts the board when joined to ground',
};
const picoWords = (p: CatalogPin): string => {
  if (PICO_WORDS[p.name]) return PICO_WORDS[p.name];
  if (p.type === 'ground') return p.joined ? 'Ground, the same as GND' : TYPE_WORDS.ground;
  const adc = ['GP26', 'GP27', 'GP28'].indexOf(p.name);
  return adc >= 0 ? `Analog input (ADC${adc}), or a pin you program` : 'A pin you program, in or out';
};
const legWords = (e: CatalogEntry, p: CatalogPin): string => {
  const { name, type } = p;
  const board = printedBoard(e);
  if (board) return esp32Words(board, p);
  if (e.package.type === 'PICO') return picoWords(p);
  // Which way the current goes through a transistor.
  if (isThreeLegged(e.family) && 'CDES'.includes(name)) return 'CD'.includes(name) === (e.polarity === 'npn' || e.polarity === 'n') ? FROM : TO;
  if (e.family === 'dipswitch') {
    const [n, last] = [Number(name), e.pins.length];
    return `Switch ${n <= last / 2 ? n : last + 1 - n}: joined to pin ${last + 1 - n} while it is at ON`;
  }
  if (e.family === 'controller' && !LEG_WORDS.controller![name]) return /^A\d$/.test(name) ? 'Analog input, or a pin you program' : 'A pin you program, in or out';
  if (p.pullUp) return 'A switch to ground. Turn on the pull-up in your code';
  if (p.leave) return p.leave === 'jumper' ? 'Its jumper stays on it' : 'Stays empty: use the screw terminal';
  if (p.end === 'column') return 'Three pins for the plug of a servo';
  if (p.end === 'plug') return 'A wire of its plug, which goes in as a whole';
  if (e.module?.wires === 'alike') return 'Either way round';
  const jumper = e.module?.jumpers?.find((j) => new Set(j.places.map((x) => x.pins[p.name]?.type)).size > 1);
  if (jumper) return `Power in or out: the ${jumper.name} jumper decides`;
  if (e.module) {
    const words = p.i2c ? `Goes to your board's ${p.i2c === 'data' ? 'SDA' : 'SCL'} pin` : p.maxVolts ? `${TYPE_WORDS[type]}, ${p.maxVolts} V at most` : p.end === 'screw' ? `${TYPE_WORDS[type]}, a screw terminal${p.takes ? `, ${rangeSaid(p.takes)}` : ''}` : p.takes ? `${TYPE_WORDS[type]}, ${rangeSaid(p.takes)}` : TYPE_WORDS[type];
    return p.labels && e.module.sets.some((s) => !(name in s.labels)) ? `${words}. Not on every board` : p.optional ? `${words}. It can stay open` : words;
  }
  return LEG_WORDS[e.family!]?.[name] ?? (e.family === 'display' ? `Segment ${name}` : TYPE_WORDS[type]);
};
const DEVICE: Record<Family, { group: string; name?: string; about: string }> = {
  potentiometer: { group: 'Basics', name: 'Potentiometer', about: 'A resistor you set with a screw. The middle leg moves along it.' },
  button: { group: 'Basics', name: 'Push button', about: 'Joins two wires while you press it.' },
  switch: { group: 'Basics', name: 'Slide switch', about: 'Joins its middle leg to one end or the other, and stays there.' },
  dipswitch: { group: 'Basics', name: 'DIP switch', about: 'A row of small slide switches in one body, over the channel like a chip. Slid to ON, each joins the two pins across the channel from each other. Labs use it to set the inputs of logic chips.' },
  buzzer: { group: 'Basics', name: 'Buzzer', about: 'Sounds by itself when it gets power. It has a plus and a minus.' },
  speaker: { group: 'Basics', name: 'Speaker', about: 'Makes the sound of the signal you give it: a tone, music or a voice. It needs an amplifier or a resistor in front, and either way round is the same.' },
  transistor: { group: 'Transistors', about: 'A small current into the base lets a large one through. Every type has its own leg order.' },
  mosfet: { group: 'Transistors', about: 'A voltage on the gate lets a large current through. Every type has its own leg order.' },
  jfet: { group: 'Transistors', about: 'Lets current through until a voltage on the gate holds it back. Every type has its own leg order.' },
  scr: { group: 'Others', about: 'A diode that only conducts once a small current goes into its gate, and then goes on conducting until the current through it stops. Every type has its own leg order.' },
  triac: { group: 'Others', about: 'Two SCRs back to back with one gate, so it switches AC: once a small current goes into or out of its gate, it conducts either way until the current through it stops. Every type has its own leg order.' },
  put: { group: 'Others', about: 'An SCR with its gate on the anode side: it fires once the anode rises above the gate, so two resistors set the voltage it fires at. Used in timers and pulse makers. Every type has its own leg order.' },
  ujt: { group: 'Others', about: 'A bar of silicon with a base at each end and an emitter in between: the emitter fires once it rises to a set part of the voltage across the bar. With a capacitor and a resistor it makes pulses.' },
  relay: { group: 'Others', about: 'A switch worked by a coil: current through the coil moves its contacts, and the circuit it switches stays apart from the one that drives it. The coil needs a diode across it.' },
  regulator: { group: 'Regulators', about: 'Makes a steady voltage from a larger one.' },
  sensor: { group: 'Others', about: 'Turns the temperature into a voltage.' },
  display: { group: 'Displays', about: 'Seven LEDs that make a digit. Each needs its own resistor.' },
  controller: { group: 'Boards', about: 'A small computer you program over USB. It powers the breadboard from the USB cable and turns its pins on and off as your program says.' },
  // Each module says itself what it does.
  module: { group: 'Modules', about: 'Its pins are the labels on your board.' },
};

// What a module's page says of where its facts come from: never a maker's datasheet.
export const MODULE_STATE: Record<LibraryItem['state'], string> = {
  basic: '',
  person: 'A person and AI have compared its labels with photos.',
  ai: 'Only AI has compared its labels with photos so far.',
};
// What they are called: a servo or a motor has wires.
export const pinsCalled = (e: CatalogEntry): 'wires' | 'pins' => (e.module?.wires || e.pins.every((p) => p.end === 'plug') ? 'wires' : 'pins');
// What a module's pins go by.
export const pinsAre = (e: CatalogEntry): string =>
  e.module!.wires === 'colours' ? 'Its wires go by their colours.' : e.module!.wires === 'alike' ? 'Its two wires can go either way round.' : e.module!.wires === 'labels' ? 'Its wires go by the labels printed at them.' : e.pins.every((p) => p.end === 'plug') ? 'Its plug goes in as a whole.' : DEVICE.module.about;
// Its pins on its page: a wire by the colour the first kind of it has.
const pageLabel = (e: CatalogEntry, pin: string): string => (e.module?.wires === 'colours' ? e.module.sets[0].labels[pin] : e.module?.wires === 'alike' ? `wire ${pin}` : labelOn(e, pin));
export const noDatasheet = (e: CatalogEntry): string => `It has no maker's datasheet. ${pinsAre(e)}`;
const FROM_WHERE: Record<FactSource, string> = { 'seller-guide': "a seller's guide", 'web-guide': 'a guide on the web', 'board-maker': "the board's maker", 'chip-datasheet': 'the datasheet of its chip' };
// What was read there: its voltages, where the sources agree on them, or else what each pin does. And
// the document, with the page where it has pages.
export function factsOf(e: CatalogEntry): { said: string; url: string; document: string } {
  const page = limitsPage(e.source);
  return { said: `${e.limits?.supplyVolts || e.pins.some((p) => p.takes) || e.module!.sets.some((s) => s.limits) ? 'The voltages are' : `What its ${pinsCalled(e)} do is`} from ${FROM_WHERE[e.module!.facts]}`, url: pageUrl(e.source, page), document: `${e.source.document}${atPage(page)}` };
}
// The supply on a part's page: "3.3 to 5 V supply", "Up to 5 V supply".
export const supplySaid = (volts: { min?: number; max: number }): string => (volts.min === undefined ? `Up to ${volts.max} V` : rangeSaid(volts));
// The kinds of a module that have a supply of their own, by what is printed on them.
export const supplyOfKinds = (e: CatalogEntry | undefined): { volts: string; labels: string }[] =>
  (e?.module?.sets ?? []).flatMap((s) => (s.limits ? [{ volts: supplySaid(s.limits.supplyVolts), labels: Object.values(s.labels).join(' ') }] : []));
export const seenOn = (e: CatalogEntry): { by: string; url: string }[] => (e.module?.sets ?? []).flatMap((s) => s.seen).filter((s, i, all) => all.findIndex((x) => x.url === s.url && x.by === s.by) === i);

function fromDevice(e: CatalogEntry, family: Family): LibraryItem {
  const d = DEVICE[family];
  return {
    id: e.id,
    name: d.name ?? e.partNumber,
    group: d.group,
    short: d.name ? e.partNumber : e.description,
    about: e.module ? `${e.module.does} ${pinsAre(e)}` : `${d.about} This one is the ${e.partNumber} from ${e.manufacturer}.`,
    note: e.note,
    also: alsoOf(e),
    state: checkedBy(e),
    model: isBeside(e.package.type)
      ? { type: 'board', pack: e.package as BesidePack, names: [...e.pins].sort((a, b) => a.number - b.number).map((p) => pageLabel(e, p.name)) }
      : { type: 'device', marking: e.partNumber, pack: { ...e.package, type: e.package.type as DevicePackage }, names: [...e.pins].sort((a, b) => a.number - b.number).map((p) => p.name) },
    // The contacts of a socket have no names of their own: a plug goes in as a whole.
    legs: e.pins.filter((p) => p.end !== 'socket').map((p) => {
      const board = printedBoard(e);
      return {
        number: p.number,
        name: board ? markOf(board, p) : e.module ? pageLabel(e, p.name) : legName(e, p.name),
        ...(board && p.name.startsWith('GPIO') ? { alias: p.name } : {}),
        ...((p.labels?.length ?? 0) > 1 ? { alias: p.labels!.filter((l) => l !== pageLabel(e, p.name)).join(', ') } : {}),
        about: legWords(e, p),
        tone: p.name === '+' ? 'plus' : p.name === '-' ? 'minus' : p.type,
      };
    }),
    chip: e,
  };
}

// What else people call a part, or look for it with.
const ALSO: Record<string, string> = {
  potentiometer: 'pot trimmer trimpot variable resistor knob',
  button: 'switch pushbutton',
  switch: 'toggle spdt spst on off',
  buzzer: 'beeper speaker sounder',
  speaker: 'loudspeaker sound audio 8 ohm',
  scr: 'thyristor silicon controlled rectifier',
  triac: 'thyristor ac switch dimmer bidirectional',
  put: 'programmable unijunction transistor thyristor oscillator',
  ujt: 'unijunction transistor oscillator relaxation pulse',
  relay: 'coil switch dpdt contact',
  transistor: 'bjt',
  mosfet: 'fet transistor nmos',
  jfet: 'fet transistor',
  regulator: 'voltage supply power 78xx',
  sensor: 'thermometer',
  module: 'module board sensor kit',
  display: 'seven segment digit led',
  controller: 'arduino microcontroller mcu board atmega',
  opamp: 'operational amplifier',
  amplifier: 'speaker sound audio',
  not: 'not gate',
};
// "SN74LS00N" is also the 7400.
const alsoOf = (e: CatalogEntry): string =>
  [e.manufacturer, e.description, e.module?.does, e.module?.words, ALSO[e.family ?? ''], ALSO[e.gate ?? ''], ...(e.printedAs ?? []), e.partNumber.replace(/^(?:SN|DM)74(LS|HC)(\d+).*$/, '74$2 74$1$2')].filter(Boolean).join(' ');

// What a chip is for, as the groups of the page.
const OTHERS = /converter|optocoupler|analog|MOSFET|motor driver|sink driver|source driver|Darlington|phase-locked|modulator|modulation|PWM|tone decoder|RS-232|EEPROM|static RAM|peripheral interface|function generator/i;
function groupOf(e: CatalogEntry): string {
  if (e.gate === 'opamp' || e.gate === 'comparator' || e.gate === 'amplifier' || /amplifier|op-amp/i.test(e.description)) return 'Op-amps';
  if (e.gate) return 'Logic gates';
  if (/timer/i.test(e.description)) return 'Timers';
  if (/regulator/i.test(e.description)) return 'Regulators';
  return OTHERS.test(e.description) ? 'Others' : 'More logic';
}

const fromChip = (e: CatalogEntry): LibraryItem => ({
  id: e.id,
  name: e.partNumber,
  group: groupOf(e),
  short: e.description,
  about: `${e.description}. ${e.package.pins}-pin ${e.package.type} chip from ${e.manufacturer}.${e.package.type === 'SOIC' ? ' It is made for soldering, so on a breadboard it needs a small adapter board.' : ''}`,
  note: e.note,
  also: alsoOf(e),
  state: checkedBy(e),
  model: { type: 'chip', marking: e.partNumber, pack: e.package },
  legs: e.pins.map((p) => ({ number: p.number, name: p.name, about: TYPE_WORDS[p.type], tone: p.type })),
  chip: e,
});

export const BASIC_ALSO: Partial<Record<PartKind, string>> = {
  resistor: 'ohm',
  capacitor: 'cap condenser',
  'capacitor-polarized': 'cap condenser polarized',
  inductor: 'coil choke henry',
  led: 'light diode',
  diode: 'rectifier 1N4148 1N4007',
  zener: 'regulator',
  photoresistor: 'light sensor photocell cds',
  thermistor: 'ntc temperature sensor heat',
  diac: 'trigger diode db3 triac dimmer',
  photodiode: 'light sensor infrared ir receiver bpw34',
  phototransistor: 'light sensor infrared ir receiver',
  microphone: 'mic electret condenser sound audio',
  lamp: 'light bulb incandescent filament',
};

// A phototransistor's collector goes towards plus, its emitter towards minus.
const PLUS = new Set(['A', '+', 'C']);
const MINUS = new Set(['K', '-', 'E']);

const fromBasic = (b: Basic): LibraryItem => ({
  id: b.id,
  name: b.name,
  group: 'Basics',
  short: b.legs[0].name === b.legs[1].name ? 'Either way round' : 'Has a direction',
  about: b.about,
  also: BASIC_ALSO[b.kind] ?? '',
  state: 'basic',
  model: { type: 'basic', kind: b.kind, value: b.value, span: b.span, legs: b.legs.map((l) => l.pin) },
  legs: b.legs.map((l, i) => ({ number: i + 1, name: l.name, about: l.tell, tone: PLUS.has(l.pin) ? 'plus' : MINUS.has(l.pin) ? 'minus' : 'input' })),
  basic: b,
});

const GROUPS = ['Basics', 'Boards', 'Modules', 'Transistors', 'Regulators', 'Displays', 'Timers', 'Op-amps', 'Logic gates', 'More logic', 'Others'];

// In a group: one kind after the other, what labs use most first, then by number.
const KINDS: (string | undefined)[] = [...FAMILIES, ...GATES, 'comparator', 'amplifier'];
const order = (e: CatalogEntry): [number, number, number] => [
  e.family || (e.gate && drawnAs(e.gate) === 'opamp') ? KINDS.indexOf(e.family ?? e.gate) : KINDS.length,
  /^(CD4|SN74HC)/.test(e.partNumber) ? (e.partNumber.startsWith('CD') ? 2 : 1) : 0,
  e.usual ? 0 : 1,
];
function inOrder(a: LibraryItem, b: LibraryItem): number {
  const groups = GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group);
  if (groups || !a.chip || !b.chip) return groups;
  const [p, q] = [order(a.chip), order(b.chip)];
  const at = p.findIndex((n, i) => n !== q[i]);
  const bare = (e: CatalogEntry) => e.partNumber.replace(/^(SN|DM)/, '');
  return at >= 0 ? p[at] - q[at] : bare(a.chip).localeCompare(bare(b.chip), 'en', { numeric: true });
}

export const libraryOf = (basics: Basic[], chips: CatalogEntry[]): LibraryItem[] => [...basics.map(fromBasic), ...chips.map((e) => (e.family ? fromDevice(e, e.family) : fromChip(e)))].sort(inOrder);

// How many parts there are, the modules told apart: "472 parts and 1 module".
export const countOf = (library: LibraryItem[]): string => {
  const modules = library.filter((i) => i.chip?.module).length;
  const parts = library.length - modules;
  return [...(parts || !modules ? [`${parts} parts`] : []), ...(modules ? [`${modules} ${modules === 1 ? 'module' : 'modules'}`] : [])].join(' and ');
};

export const groupsOf = (library: LibraryItem[]) => GROUPS.map((name) => ({ name, items: library.filter((i) => i.group === name) })).filter((g) => g.items.length > 0);
