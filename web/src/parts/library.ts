// Everything on the parts page as one list: basic parts, then chips by what they do. A new
// part added to the catalog shows up here by itself.

import { checkedBy, drawnAs, FAMILIES, GATES } from '../../../core/src/catalog.ts';
import type { CatalogEntry, CatalogPin, Family, PinType } from '../../../core/src/catalog.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { isThreeLegged } from '../../../core/src/devices.ts';
import type { DevicePackage } from '../../../core/src/packages.ts';
import { basics, everyChip } from '../data.ts';
import type { Basic } from '../data.ts';
import type { Model } from '../scene/PartScene.ts';

export interface LibraryLeg {
  number: number;
  // What the label says, and a word or two on it for the list.
  name: string;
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
  potentiometer: { 1: 'End on the side of the screw', W: 'the contact that moves', 3: 'Other end' },
  button: { 1: '1 and 2 are always joined', 2: '1 and 2 are always joined', 3: '3 and 4 are always joined', 4: '3 and 4 are always joined' },
  switch: { COM: 'the contact that moves', 1: 'joined to the middle at one end', 3: 'joined to the middle at the other end' },
  display: { dp: 'Decimal point', COM: 'Shared by all segments', COM2: 'Shared by all segments' },
  buzzer: { '+': 'the longer pin', '-': 'the shorter pin' },
};
// What its label says: a word instead of a letter or a bare number.
const LEG_NAME: Record<string, string> = { E: 'Emitter', B: 'Base', C: 'Collector', G: 'Gate', D: 'Drain', S: 'Source', W: 'Wiper', '+': 'Plus', '-': 'Minus' };
const legName = (e: CatalogEntry, name: string): string => {
  if (e.family === 'button') return name === '1' || name === '2' ? 'Left side' : 'Right side';
  if (e.family === 'potentiometer' && name !== 'W') return 'End';
  if (e.family === 'switch') return name === 'COM' ? 'Middle' : 'End';
  return e.family === 'display' ? (name === 'COM2' ? 'COM' : name) : (LEG_NAME[name] ?? name);
};
const legWords = (e: CatalogEntry, { name, type }: CatalogPin): string => {
  // Which way the current goes through a transistor.
  if (isThreeLegged(e.family) && 'CDES'.includes(name)) return 'CD'.includes(name) === (e.polarity === 'npn' || e.polarity === 'n') ? FROM : TO;
  return LEG_WORDS[e.family!]?.[name] ?? (e.family === 'display' ? `Segment ${name}` : TYPE_WORDS[type]);
};
const DEVICE: Record<Family, { group: string; name?: string; about: string }> = {
  potentiometer: { group: 'Basics', name: 'Potentiometer', about: 'A resistor you set with a screw. The middle leg moves along it.' },
  button: { group: 'Basics', name: 'Push button', about: 'Joins two wires while you press it.' },
  switch: { group: 'Basics', name: 'Slide switch', about: 'Joins its middle leg to one end or the other, and stays there.' },
  buzzer: { group: 'Basics', name: 'Buzzer', about: 'Sounds by itself when it gets power. It has a plus and a minus.' },
  transistor: { group: 'Transistors', about: 'A small current into the base lets a large one through. Every type has its own leg order.' },
  mosfet: { group: 'Transistors', about: 'A voltage on the gate lets a large current through. Every type has its own leg order.' },
  jfet: { group: 'Transistors', about: 'Lets current through until a voltage on the gate holds it back. Every type has its own leg order.' },
  regulator: { group: 'Regulators', about: 'Makes a steady voltage from a larger one.' },
  sensor: { group: 'Others', about: 'Turns the temperature into a voltage.' },
  display: { group: 'Displays', about: 'Seven LEDs that make a digit. Each needs its own resistor.' },
};

function fromDevice(e: CatalogEntry, family: Family): LibraryItem {
  const d = DEVICE[family];
  return {
    id: e.id,
    name: d.name ?? e.partNumber,
    group: d.group,
    short: d.name ? e.partNumber : e.description,
    about: `${d.about} This one is the ${e.partNumber} from ${e.manufacturer}.`,
    note: e.note,
    also: alsoOf(e),
    state: checkedBy(e),
    model: { type: 'device', marking: e.partNumber, pack: { ...e.package, type: e.package.type as DevicePackage }, names: [...e.pins].sort((a, b) => a.number - b.number).map((p) => p.name) },
    legs: e.pins.map((p) => ({ number: p.number, name: legName(e, p.name), about: legWords(e, p), tone: p.name === '+' ? 'plus' : p.name === '-' ? 'minus' : p.type })),
    chip: e,
  };
}

// What else people call a part, or look for it with.
const ALSO: Record<string, string> = {
  potentiometer: 'pot trimmer trimpot variable resistor knob',
  button: 'switch pushbutton',
  switch: 'toggle spdt spst on off',
  buzzer: 'beeper speaker sounder',
  transistor: 'bjt',
  mosfet: 'fet transistor nmos',
  jfet: 'fet transistor',
  regulator: 'voltage supply power 78xx',
  sensor: 'thermometer',
  display: 'seven segment digit led',
  opamp: 'operational amplifier',
  amplifier: 'speaker sound audio',
  not: 'not gate',
};
// "SN74LS00N" is also the 7400.
const alsoOf = (e: CatalogEntry): string =>
  [e.manufacturer, e.description, ALSO[e.family ?? ''], ALSO[e.gate ?? ''], ...(e.printedAs ?? []), e.partNumber.replace(/^(?:SN|DM)74(LS|HC)(\d+).*$/, '74$2 74$1$2')].filter(Boolean).join(' ');

// What a chip is for, as the groups of the page.
const OTHERS = /converter|optocoupler|analog switch|MOSFET/i;
function groupOf(e: CatalogEntry): string {
  if (e.gate === 'opamp' || e.gate === 'comparator' || e.gate === 'amplifier') return 'Op-amps';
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
  led: 'light lamp diode',
  diode: 'rectifier 1N4148 1N4007',
  zener: 'regulator',
  photoresistor: 'light sensor photocell cds',
  thermistor: 'ntc temperature sensor heat',
};

const PLUS = new Set(['A', '+']);
const MINUS = new Set(['K', '-']);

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

const GROUPS = ['Basics', 'Transistors', 'Regulators', 'Displays', 'Timers', 'Op-amps', 'Logic gates', 'More logic', 'Others'];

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

export const library: LibraryItem[] = [...basics.map(fromBasic), ...everyChip.map((e) => (e.family ? fromDevice(e, e.family) : fromChip(e)))].sort(inOrder);

export const groups = GROUPS.map((name) => ({ name, items: library.filter((i) => i.group === name) })).filter((g) => g.items.length > 0);
