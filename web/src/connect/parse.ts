// What a student types into Connect, "uno, hc-sr04 and a servo", as parts, without AI. Every word counts:
// one that names a part adds it, one that fits several asks which, and one we don't know is said to be so.

import { find } from '../parts/find.ts';
import type { Findable } from '../parts/find.ts';

export type Found =
  | { text: string; id: string; count: number }
  // It fits several, or only in part: the student says which.
  | { text: string; choices: string[]; count: number }
  | { text: string; unknown: true }
  // A part we know that is no board or module: a resistor.
  | { text: string; unknown: true; basic: true };

const bare = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const wordsOf = (s: string): string[] => s.split(/\s+/).filter((w) => bare(w));
// Words that name nothing by themselves.
const FILLERS = new Set(['a', 'an', 'the', 'my', 'i', 'have', 'got', 'some', 'and', 'with', 'plus', 'also', 'of', 'x']);
const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };
const MOST = 6;
// How many at once: "2 motors", "2x HC-SR04", "two servos".
const countOf = (w: string): number | undefined => COUNTS[w.toLowerCase()] ?? (/^[1-6]x?$/i.test(w) ? parseInt(w, 10) : undefined);

// What beginners call one part of them, though others have the word in their names.
const CALLED: Record<string, string> = { servo: 'SG90', 'servo motor': 'SG90', 'dc motor': 'TT-MOTOR', 'gear motor': 'TT-MOTOR', tt: 'TT-MOTOR', lcd: 'LCD1602-I2C', ultrasonic: 'HC-SR04', 'gas': 'MQ-2' };

// "servos" is "servo", and "DC motors" is "DC motor".
const single = (s: string): string => (/[a-z]{2}s$/.test(s) ? s.slice(0, -1) : s);
const tokens = (s: string): string[] => s.toLowerCase().match(/[a-z]+|\d+/g) ?? [];

// `items`: the boards and modules. `others`: names of parts that are neither.
export function parseHave(text: string, items: readonly Findable[], others: readonly Findable[] = []): Found[] {
  const names = new Map<string, Set<string>>();
  const name = (s: string, id: string) => {
    const key = bare(s);
    names.set(key, (names.get(key) ?? new Set()).add(id));
  };
  for (const i of items) for (const n of [i.name, i.id, ...(i.names ?? [])]) name(n, i.id);
  for (const [called, id] of Object.entries(CALLED)) if (items.some((i) => i.id === id)) names.set(bare(called), new Set([id]));
  const exact = (s: string): string[] => [...(names.get(bare(s)) ?? names.get(single(bare(s))) ?? [])];
  const known = new Set(others.flatMap((i) => [i.name, ...(i.names ?? [])]).map(bare));
  const longest = Math.max(1, ...items.flatMap((i) => [i.name, ...(i.names ?? [])]).map((n) => n.split(/\s+/).length));

  const said = (s: string, count: number): Found | undefined => {
    const ids = exact(s);
    return ids.length === 1 ? { text: s, id: ids[0], count } : ids.length ? { text: s, choices: ids, count } : undefined;
  };

  // A run of names with nothing between them but fillers and counts, the longest name first: all of it, or
  // nothing.
  const allNames = (words: string[]): Found[] | undefined => {
    const out: Found[] = [];
    let count = 1;
    for (let i = 0; i < words.length; ) {
      let hit: Found | undefined;
      let n = Math.min(longest, words.length - i);
      for (; n > 0 && !hit; n--) hit = said(words.slice(i, i + n).join(' '), count);
      if (hit) {
        out.push(hit);
        i += n + 1;
        count = 1;
        continue;
      }
      const c = countOf(words[i]);
      if (c === undefined && !FILLERS.has(words[i].toLowerCase())) return undefined;
      if (c !== undefined) count = c;
      i++;
    }
    return out;
  };

  // By what it is: every word of it a word of the part. One word of a name alone may fit others too, so only
  // the one part that has them all is taken.
  const byWords = (s: string, count: number): Found => {
    const typed = tokens(s).map(single);
    const has = (words: string) => {
      const its = tokens(words).map(single);
      return typed.every((w) => its.includes(w));
    };
    if (known.has(bare(s)) || known.has(single(bare(s)))) return { text: s, unknown: true, basic: true };
    const named = items.filter((i) => has([i.name, i.id, ...(i.names ?? [])].join(' ')));
    const all = [...named, ...items.filter((i) => !named.includes(i) && has(`${[i.name, i.id, ...(i.names ?? [])].join(' ')} ${i.words}`))];
    if (all.length === 1) return { text: s, id: all[0].id, count };
    if (all.length) return { text: s, choices: all.slice(0, MOST).map((i) => i.id), count };
    // The start of a word, or a part of one.
    const near = bare(s).length > 2 ? find([...items], s, (i) => i) : [];
    return near.length ? { text: s, choices: near.slice(0, MOST).map((i) => i.id), count } : { text: s, unknown: true };
  };

  // One piece between commas, or between "and" and "with".
  const piece = (words: string[]): Found[] => {
    const run = allNames(words);
    if (run) return run;
    const count = words.map(countOf).find((c) => c !== undefined && c > 0);
    const rest = words.filter((w, i) => !FILLERS.has(w.toLowerCase()) && !(i < words.length - 1 && countOf(w) !== undefined));
    const whole = byWords(rest.join(' '), count ?? 1);
    if (!('unknown' in whole) || rest.length < 2) return [whole];
    // No part has all of its words: the names in it are taken out, longest first, and the rest are said.
    for (let n = Math.min(longest, rest.length - 1); n > 0; n--) {
      for (let i = 0; i + n <= rest.length; i++) {
        const hit = said(rest.slice(i, i + n).join(' '), 1);
        if (hit) return [...(i ? piece(rest.slice(0, i)) : []), hit, ...(i + n < rest.length ? piece(rest.slice(i + n)) : [])];
      }
    }
    return [whole];
  };

  return text.split(/[,;\n+&]|\.\s|\.$/).flatMap((chunk): Found[] => {
    const words = wordsOf(chunk);
    if (!words.length) return [];
    const run = allNames(words);
    if (run) return run;
    const pieces: string[][] = [[]];
    for (const w of words) (/^(and|with|plus)$/i.test(w) ? pieces.push([]) : pieces.at(-1)!.push(w));
    return pieces.filter((p) => p.some((w) => !FILLERS.has(w.toLowerCase()))).flatMap(piece);
  });
}

// What is being typed now, which the pictures under the field are searched for.
export const typedNow = (text: string): string =>
  wordsOf(text.split(/[,;\n+&]/).at(-1)!.split(/\b(?:and|with|plus)\b/i).at(-1)!).filter((w) => !FILLERS.has(w.toLowerCase()) && !(w.length < 3 && countOf(w) !== undefined)).join(' ');
