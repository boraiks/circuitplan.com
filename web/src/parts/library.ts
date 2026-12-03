// Everything on the parts page as one list: basic parts, then chips by what they do. A new
// part added to the catalog shows up here by itself.

import { checkedBy } from '../../../core/src/catalog.ts';
import type { CatalogEntry, Family, PinType } from '../../../core/src/catalog.ts';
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
const LEG_WORDS: Record<string, string> = { E: 'where the current comes out', B: 'the small current that switches it', C: 'where the large current goes in', W: 'the contact that moves', '+': 'the longer pin', '-': 'the shorter pin', dp: 'Decimal point', COM: 'Shared by all segments', COM2: 'Shared by all segments' };
// What its label says: a word instead of a letter or a bare number.
const LEG_NAME: Record<string, string> = { E: 'Emitter', B: 'Base', C: 'Collector', W: 'Wiper', '+': 'Plus', '-': 'Minus' };
const legName = (e: CatalogEntry, name: string): string => {
  if (e.family === 'button') return name === '1' || name === '2' ? 'Left side' : 'Right side';
  if (e.family === 'potentiometer' && name !== 'W') return 'End';
  return e.family === 'display' ? (name === 'COM2' ? 'COM' : name) : (LEG_NAME[name] ?? name);
};
const legWords = (e: CatalogEntry, name: string): string => {
  if (e.family === 'button') return name === '1' || name === '2' ? '1 and 2 are always joined' : '3 and 4 are always joined';
  if (e.family === 'potentiometer' && name !== 'W') return name === '1' ? 'End on the side of the screw' : 'Other end';
  return LEG_WORDS[name] ?? `Segment ${name}`;
};
const DEVICE: Record<Family, { group: string; name?: string; about: string }> = {
  potentiometer: { group: 'Basics', name: 'Potentiometer', about: 'A resistor you set with a screw. The middle leg moves along it.' },
  button: { group: 'Basics', name: 'Push button', about: 'Joins two wires while you press it.' },
  buzzer: { group: 'Basics', name: 'Buzzer', about: 'Sounds by itself when it gets power. It has a plus and a minus.' },
  transistor: { group: 'Transistors', about: 'A small current into the base lets a large one through. Every type has its own leg order.' },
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
    state: checkedBy(e),
    model: { type: 'device', family, marking: e.partNumber, pack: e.package, names: [...e.pins].sort((a, b) => a.number - b.number).map((p) => p.name) },
    legs: e.pins.map((p) => ({ number: p.number, name: legName(e, p.name), about: legWords(e, p.name), tone: p.name === '+' ? 'plus' : p.name === '-' ? 'minus' : p.type })),
    chip: e,
  };
}

const fromChip = (e: CatalogEntry): LibraryItem => ({
  id: e.id,
  name: e.partNumber,
  group: e.partNumber.startsWith('SN74') ? 'Logic chips' : /timer/i.test(e.description) ? 'Timers' : 'Op-amps',
  short: e.description,
  about: `${e.description}. ${e.package.pins}-pin ${e.package.type} chip from ${e.manufacturer}.${e.package.type === 'SOIC' ? ' It is made for soldering, so on a breadboard it needs a small adapter board.' : ''}`,
  state: checkedBy(e),
  model: { type: 'chip', marking: e.partNumber, pack: e.package },
  legs: e.pins.map((p) => ({ number: p.number, name: p.name, about: TYPE_WORDS[p.type], tone: p.type })),
  chip: e,
});

const PLUS = new Set(['A', '+']);
const MINUS = new Set(['K', '-']);

const fromBasic = (b: Basic): LibraryItem => ({
  id: b.id,
  name: b.name,
  group: 'Basics',
  short: b.source ? 'Has a direction' : 'Either way round',
  about: b.about,
  state: 'basic',
  model: { type: 'basic', kind: b.kind, value: b.value, span: b.span, legs: b.legs.map((l) => l.pin) },
  legs: b.legs.map((l, i) => ({ number: i + 1, name: l.name, about: l.tell, tone: PLUS.has(l.pin) ? 'plus' : MINUS.has(l.pin) ? 'minus' : 'input' })),
  basic: b,
});

const GROUPS = ['Basics', 'Transistors', 'Displays', 'Timers', 'Op-amps', 'Logic chips'];

export const library: LibraryItem[] = [...basics.map(fromBasic), ...everyChip.map((e) => (e.family ? fromDevice(e, e.family) : fromChip(e)))].sort(
  (a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group),
);

export const groups = GROUPS.map((name) => ({ name, items: library.filter((i) => i.group === name) })).filter((g) => g.items.length > 0);
