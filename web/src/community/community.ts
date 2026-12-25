// The site's server keeps the circuits people post (server/links.ts). Here: posting one, reading
// them a page at a time, and what a circuit is about by its parts.

import type { Catalog, CatalogEntry } from '../../../core/src/catalog.ts';
import type { Circuit, Part } from '../../../core/src/circuit.ts';
import type { CommunityAnswer, LinkAnswer, MarkAnswer, MarkRequest, Sort, Topic } from '../../../server/protocol.ts';
import { MAX_TOPICS } from '../../../server/protocol.ts';

// In milliseconds.
const WAIT = 8000;

export async function postCircuit(code: string, title: string, topics: Topic[]): Promise<LinkAnswer> {
  try {
    const r = await fetch('/api/links', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, post: { title, topics } }),
      signal: AbortSignal.timeout(WAIT),
    });
    return (await r.json()) as LinkAnswer;
  } catch {
    return { error: 'off' };
  }
}

// The circuits about any of the topics, or all of them when none is chosen.
export async function communityPage(topics: readonly Topic[], q: string, sort: Sort, from: number): Promise<CommunityAnswer> {
  const query = new URLSearchParams({ ...(topics.length ? { topic: topics.join(',') } : {}), ...(q ? { q } : {}), ...(sort !== 'new' ? { sort } : {}), ...(from ? { from: String(from) } : {}) });
  try {
    const r = await fetch(`/api/community?${query}`, { signal: AbortSignal.timeout(WAIT) });
    return (await r.json()) as CommunityAnswer;
  } catch {
    return { error: 'off' };
  }
}

// What this browser marked already, so it marks each circuit once: "built 3fa9c2e01b7d44aa".
const MARKED = 'circuitplan:marked';
const markedHere = (): string[] => {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(MARKED) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
async function markOf(code: string, mark: MarkRequest['mark']): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
  return `${mark} ${[...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
export const isMarked = async (code: string, mark: MarkRequest['mark']): Promise<boolean> => markedHere().includes(await markOf(code, mark));
const keepMarked = (list: string[]) => {
  try {
    localStorage.setItem(MARKED, JSON.stringify(list.slice(-500)));
  } catch {
    // Then it may be asked again; the server counts it once a day.
  }
};

const sendMark = async (request: MarkRequest): Promise<MarkAnswer> => {
  try {
    const r = await fetch('/api/community/mark', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(WAIT),
    });
    return (await r.json()) as MarkAnswer;
  } catch {
    return { error: 'off' };
  }
};

// Says a circuit works, or reports it. Once from each browser: a second time answers as if it was
// asked before, without asking the server.
export async function markCircuit(code: string, mark: MarkRequest['mark']): Promise<MarkAnswer> {
  const key = await markOf(code, mark);
  if (markedHere().includes(key)) return { error: 'limit' };
  const answer = await sendMark({ code, mark });
  if (!('error' in answer) || answer.error === 'limit') keepMarked([...markedHere(), key]);
  return answer;
}

// Takes a mark back. The server takes back only one this network made today; this browser forgets
// it either way, unless the server can't be reached.
export async function unmarkCircuit(code: string, mark: MarkRequest['mark']): Promise<MarkAnswer> {
  const key = await markOf(code, mark);
  const answer = await sendMark({ code, mark, undo: true });
  if (!('error' in answer) || answer.error !== 'off') keepMarked(markedHere().filter((k) => k !== key));
  return answer;
}

// The topics ticked to begin with: what the parts say, the more telling first.
export function topicsFor(circuit: Circuit, catalog: Catalog): Topic[] {
  const entries = circuit.parts.flatMap((p) => (p.part ? (catalog.entry(p.part) ?? []) : []));
  const has = (test: (e: CatalogEntry) => boolean) => entries.some(test);
  const kinds = new Set(circuit.parts.map((p) => p.kind));
  const about: [Topic, boolean][] = [
    ['Microcontroller', has((e) => e.family === 'controller')],
    ['Timer', has((e) => /\btimer/i.test(e.description))],
    ['Counter', has((e) => /counter|divider/i.test(e.description))],
    ['Logic', has((e) => !!e.gate && /^(and|or|not|nand|nor|xor|xnor|buffer)$/.test(e.gate))],
    ['Amplifier', has((e) => e.gate === 'opamp' || e.gate === 'amplifier' || e.gate === 'comparator')],
    ['Sensor', has((e) => e.family === 'sensor' || /ultrasonic|sensor/i.test(e.module ? e.description : '')) || ['photoresistor', 'thermistor', 'photodiode', 'phototransistor'].some((k) => kinds.has(k as Part['kind']))],
    ['Sound', has((e) => e.family === 'buzzer' || e.family === 'speaker' || (!!e.module && /sound/i.test(e.description))) || kinds.has('microphone')],
    ['Power', has((e) => e.family === 'regulator')],
    ['LED', kinds.has('led') || has((e) => e.family === 'display')],
  ];
  return about.filter(([, yes]) => yes).map(([t]) => t).slice(0, MAX_TOPICS);
}

const NAMES: Partial<Record<Part['kind'], [string, string]>> = {
  resistor: ['resistor', 'resistors'],
  capacitor: ['capacitor', 'capacitors'],
  'capacitor-polarized': ['capacitor', 'capacitors'],
  inductor: ['inductor', 'inductors'],
  led: ['LED', 'LEDs'],
  diode: ['diode', 'diodes'],
  zener: ['Zener diode', 'Zener diodes'],
  battery: ['battery', 'batteries'],
};

// Parts in the catalog that are better said by what they are than by their number.
const PLAIN: Partial<Record<NonNullable<CatalogEntry['family']>, [string, string]>> = {
  switch: ['switch', 'switches'],
  dipswitch: ['DIP switch', 'DIP switches'],
  button: ['button', 'buttons'],
  potentiometer: ['potentiometer', 'potentiometers'],
  relay: ['relay', 'relays'],
  buzzer: ['buzzer', 'buzzers'],
  speaker: ['speaker', 'speakers'],
};

// "NE555P, 2 LEDs, 3 resistors": the chips first by their numbers, then the rest by kind, the most first.
export function partsLine(circuit: Circuit, catalog: Catalog): string {
  const counts = new Map<string, { n: number; one: string; many: string; chip: boolean }>();
  for (const p of circuit.parts) {
    const family = p.part ? catalog.entry(p.part)?.family : undefined;
    const plain = family && PLAIN[family];
    const chip = p.kind === 'ic' && !plain;
    const [one, many] = plain ? plain : chip ? [p.part ?? 'chip', p.part ?? 'chips'] : (NAMES[p.kind] ?? [p.kind, `${p.kind}s`]);
    counts.set(one, { n: (counts.get(one)?.n ?? 0) + 1, one, many, chip });
  }
  const all = [...counts.values()].sort((a, b) => Number(b.chip) - Number(a.chip) || b.n - a.n);
  const words = all.slice(0, 4).map(({ n, one, many }) => (n === 1 ? one : `${n} ${many}`));
  return words.join(', ') + (all.length > 4 ? ' and more' : '');
}
