// Finding a part by a word or two of it.

import type { CatalogEntry } from '../../../core/src/catalog.ts';
import { BASIC_ALSO } from './library.ts';
import type { LibraryItem } from './library.ts';

export interface Findable {
  id: string;
  name: string;
  // What else it is found by: a few words about it, and other names people look for it with.
  words: string;
  // Other names it is printed with: 555 and NE555 for the NE555P.
  names?: string[];
  // In most kits and labs: it comes first of those that match as well.
  common?: boolean;
}

const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
// The number a part is known by: 555 in NE555P and TLC555CP, 5551 in 2N5551.
const numberOf = (s: string) => /^(?:\d[a-z]|[a-z]*)(\d+)/.exec(bare(s))?.[1];
// Words, with letters and numbers apart: 2N5551 is 2, n and 5551.
const tokens = (s: string): string[] => s.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
// A word and the words it may be the plural of: "batteries" is also "battery", "caps" is "cap".
const forms = (w: string): string[] => [w, ...(/[a-z]{2}s$/.test(w) ? [w.slice(0, -1), w.replace(/ies$/, 'y'), w.replace(/es$/, '')] : [])];
// The same word, one of them perhaps in the plural: "amp" and "amps".
const same = (a: string, b: string) => forms(a).some((f) => forms(b).includes(f));

// What beginners call a part, where its own words don't say it. Short names are as good as its
// name; the other words find it too. By the kind of part, or the family of a catalog part.
const SHORT: Record<string, string[]> = {
  capacitor: ['cap'],
  'capacitor-polarized': ['cap', 'elco'],
  microphone: ['mic'],
  potentiometer: ['pot'],
  relay: ['relay'],
};
const MORE: Record<string, string> = {
  resistor: 'resistance',
  led: 'lamp indicator',
  photoresistor: 'light dependent',
  thermistor: 'resistor thermometer',
  lamp: 'bulb light',
  button: 'tactile tact press key momentary',
  potentiometer: 'dial volume variable',
  buzzer: 'piezo alarm beep',
  speaker: 'piezo',
  display: 'seven segment number digits',
  timer: 'blink blinker blinking flasher flash flashing astable oscillator pulse clock delay',
};
// A 555 or a 556: the timer that blinks an LED.
const whatOf = (i: LibraryItem): string | undefined => i.basic?.kind ?? i.chip?.family ?? (i.group === 'Timers' && /555|556/.test(i.id) ? 'timer' : undefined);

// Parts that are not marked usual in the catalog but are the ones a beginner means.
const KNOWN = new Set(['NE555P', 'LM35DZ', 'SA56-11EWA', 'SC56-11EWA', 'TT-MOTOR', 'HC-05']);

// A catalog part is also found by its part number and the names schematics print for it.
const printedNames = (e: CatalogEntry | undefined): string[] | undefined => e && [e.partNumber, ...(e.printedAs ?? [])];

// A part of the parts page as it is searched, on that page and in the list to add a part from.
export const libraryFindable = (i: LibraryItem): Findable => {
  const what = whatOf(i) ?? '';
  const names = [...(printedNames(i.chip) ?? []), ...(SHORT[what] ?? [])];
  return {
    id: i.id,
    name: i.name,
    words: `${i.short} ${i.also} ${MORE[what] ?? ''}`,
    ...(names.length ? { names } : {}),
    common: i.group === 'Basics' || !!i.chip?.usual || KNOWN.has(i.id),
  };
};

// A part that isn't in the catalog, by its kind: a resistor, an LED.
export const basicFindable = (kind: string, name: string): Findable => ({
  id: kind,
  name,
  words: `${BASIC_ALSO[kind as keyof typeof BASIC_ALSO] ?? ''} ${MORE[kind] ?? ''}`,
  ...(SHORT[kind] ? { names: SHORT[kind] } : {}),
  common: true,
});

// A supply, found by what people call it: ground is also GND and 0 V, plus is also VCC. Without
// volts, a supply of another voltage.
export const supplyFindable = (volts: number | undefined, name: string): Findable =>
  volts === 0
    ? { id: 'ground', name, words: 'earth minus negative zero supply power', names: ['gnd', '0v'], common: true }
    : volts === undefined
      ? { id: 'supply', name, words: 'voltage volts volt supply power plus minus', common: true }
      : { id: `v${volts}`, name, words: `${volts > 0 ? 'plus positive vcc vdd' : 'minus negative vee vss'} supply power volts volt`, names: [`${volts}v`, `${volts} volt`], common: true };

// How well a part matches, best first: its name, its number, the start of its name, a whole
// word of it, the start of a word, and last anywhere in a word.
function rankOf(i: Findable, text: string): number {
  const all = bare(text);
  const names = [i.name, i.id, ...(i.names ?? [])];
  if (names.some((n) => same(bare(n), all))) return 0;
  if (names.some((n) => numberOf(n) === all)) return 1;
  if (bare(i.name).startsWith(all)) return 2;
  if (names.some((n) => bare(n).startsWith(all))) return 3;
  const typed = tokens(text);
  const its = tokens(`${names.join(' ')} ${i.words}`);
  if (typed.every((w) => its.some((x) => same(w, x)))) return 4;
  if (typed.every((w) => its.some((x) => forms(w).some((f) => x.startsWith(f))))) return 5;
  return 6;
}

// Whether all of it is in its words, one word after the other: "opamp" in "op-amp", "7seg" in
// "7-segment". It starts where a word does, so "lamp" is not in "operational amplifier".
function runsOn(its: string[], all: string): boolean {
  const joined = its.join('');
  let at = 0;
  return its.some((w) => {
    const found = joined.startsWith(all, at);
    at += w.length;
    return found;
  });
}

// Every word has to be in it somewhere: "op amp", "opamp" and "OP-AMP" find the same parts.
// The part meant comes first: 555 finds the NE555P before the 2N5551, and OR comes before NOR.
// Of those that match as well, common parts come first, then the order of the list.
export function find<T>(items: T[], text: string, of: (item: T) => Findable): T[] {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return [];
  const all = bare(text);
  return items
    .flatMap((item) => {
      const i = of(item);
      const its = tokens(`${i.name} ${i.id} ${(i.names ?? []).join(' ')} ${i.words}`);
      if (!runsOn(its, all) && !words.every((w) => its.some((x) => forms(w).some((f) => x.includes(f))))) return [];
      return [{ item, rank: rankOf(i, text) * 2 + (i.common ? 0 : 1) }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.item);
}

// When nothing is found: those with a word that starts the way it does, with the end of each word
// taken off until some do. "resistance" finds the resistor.
export function closest<T>(items: T[], text: string, of: (item: T) => Findable, most = 4): T[] {
  let words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  while (words.some((w) => w.length > 5)) {
    words = words.map((w) => (w.length > 5 ? w.slice(0, -1) : w));
    const shorter = words.join(' ');
    const found = find(items, shorter, of).filter((item) => rankOf(of(item), shorter) < 6);
    if (found.length) return found.slice(0, most);
  }
  return [];
}

// Words for a wire: there is none in the list, a wire is made by joining two legs.
export const meansWire = (text: string): boolean => /^(wires?|jumpers?|jumper wires?|cables?|connect|connections?|join|links?)$/.test(text.trim().toLowerCase().replace(/\s+/g, ' '));
