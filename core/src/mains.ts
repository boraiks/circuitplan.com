// A circuit that runs from the wall socket, or from a voltage too high to touch. The app warns about
// it, on every way in: a photo, a drawing, a file, a link. It is told from what the schematic says:
// the names at its wires, its supplies and batteries, what its parts are called, its title.

import { batteryPower } from './battery.ts';
import { SAFE_VOLTS } from './circuit.ts';
import type { Circuit, Power } from './circuit.ts';
import { mainsNote } from './files.ts';

// An AC voltage from here on is that of a wall socket (100 V in Japan, less 10 %).
const MAINS_VOLTS = 90;

// --- one piece of text ---

// "230V", "0,5 kV", "+300 V", "12VAC", "9 volts": a sign, a number, a unit and what follows it. Not the
// V of a name (VDD), nor of a peak to peak voltage (Vpp).
const VOLTS = /(?<![\w.,])([+-]?)\s?(\d+(?:[.,]\d+)?)\s?(k?)v(?:olts?)?(?:\s?(dc)|\s?(?:ac|rms|eff))?(?![a-z0-9])/gi;
const IS_AC = /\bac\b|a\.c\.|\d\s?k?v?\s?ac\b|\bvac\b|[~∿]|\d\s?v?\s?(?:rms|eff)\b|\b[56]0\s?hz\b/i;
// The voltages of the wall socket, as they are written with or without "AC"; and "230 AC", "230~" and
// "230/12V", with no V of its own.
const SOCKET = new Set([110, 115, 117, 120, 127, 220, 230, 240]);
const NO_UNIT = /(?<![\w.,/+-])(?:110|115|117|120|127|220|230|240)(?:\s?(?:ac\b|~)|\s?[/:]\s?\d{1,2}(?:[.,]\d+)?\s?v)/i;
// Said in words. A mains hum or a mains notch filter is about noise, and an amplifier without an
// output transformer runs on a low voltage.
const WORDS =
  /(?<!\b(?:no|not|without|isolated from)\s)\bmains\b(?![\s-]*(?:hum|noise|pick-?up|interference|rejection|notch|free))|\btrans?fo?r?merless\b(?!.*\b(?:amp|amplifier|output|audio)\b)|\bwall[\s-](?:socket|outlet)\b|\b(?:power|ac)\soutlet\b|\bac\s(?:line|plug)\b|\bline\svoltage\b|\bhouse(?:hold)?\s(?:current|voltage|power|supply|wiring)\b|\bnetzspannung\b|\bşebeke\b/i;
// What gives a low voltage out of the wall socket, in a box of its own.
const ADAPTER = /\badapt[eo]rs?\b|\bwall[\s-]?wart\b/i;
// What a part can take or switch is not what the circuit runs from: "relay 230VAC", "10A 250VAC".
const RATING = /\b(?:rated|rating|max|relay|varistor|mov|fuse|triac)\b|\b(?:125|250|277|400)\s?v.*\d\s?a\b|\d\s?a\b.*\b(?:125|250|277|400)\s?v/i;

// Mains, or a voltage too high to touch, in one piece of text on a schematic, with its words to quote.
export function powerIn(said: string): Power | undefined {
  const text = said.trim().replace(/\s+/g, ' ');
  const words = text.length <= MOST_WORDS ? text : undefined;
  const ac = IS_AC.test(text);
  let most: { volts: number; ac: boolean; at: string } | undefined;
  let low = false;
  let socket: string | undefined;
  for (const m of text.matchAll(VOLTS)) {
    const volts = Number(m[2].replace(',', '.')) * (m[3] ? 1000 : 1);
    const here = ac && !m[4];
    if (volts <= (here ? SAFE_VOLTS.ac : SAFE_VOLTS.dc)) low ||= volts > 0;
    else if (!most || volts > most.volts) most = { volts, ac: here, at: m[0].trim() };
    if (!m[1] && !m[4] && SOCKET.has(volts)) socket ??= m[0].trim();
  }
  if (low && ADAPTER.test(text)) return undefined;
  const plain = WORDS.exec(text)?.[0] ?? socket ?? NO_UNIT.exec(text)?.[0] ?? (most?.ac && most.volts >= MAINS_VOLTS ? most.at : undefined);
  if (plain) return { is: 'mains', words: words ?? plain };
  return most && { is: 'high', words: words ?? most.at };
}
// Longer than this, only the words that say it are quoted.
const MOST_WORDS = 24;

// --- names that say it together ---

// The two wires of a wall socket: L (L1, live, phase) and N (neutral).
const LIVE = /^(?:L[123]?|LIVE|PHASE)$/;
const NEUTRAL = /^(?:N|NEUTRAL)$/;
// One of the two, by its name alone: enough at the terminals of a relay module, which switch whatever is there.
export const mainsWire = (name: string): boolean => [LIVE, NEUTRAL].some((x) => x.test(name.trim().toUpperCase()));
function lineAndNeutral(names: string[]): string | undefined {
  const upper = names.map((n) => n.trim().toUpperCase());
  const live = upper.find((n) => LIVE.test(n));
  const neutral = upper.find((n) => NEUTRAL.test(n));
  if (!live || !neutral) return undefined;
  // One letter among others, as the segments of a display are named. An AC voltage that is low says
  // which wires these are.
  if (upper.some((n) => /^[A-Z]$/.test(n) && !/^[LNEG]$/.test(n))) return undefined;
  if (upper.some((n) => IS_AC.test(n) && [...n.matchAll(VOLTS)].length > 0 && !powerIn(n))) return undefined;
  return `${live} and ${neutral}`;
}

// A transformer after a fuse is on the wall socket; one for sound or for a signal is not.
const TRANSFORMER = /\b(?:transformer|trafo)\b/i;
const SIGNAL = /\b(?:audio|output|signal|pulse|current|coupling|matching|rf|if|flyback|gate)\b/i;
const FUSE = /\bfuse\b/i;

// --- a circuit, and a reading ---

// Two ends of a wall socket's wires are often not named at all: a lamp and the two-way switches at
// either end of a stair, and nothing that says a voltage.
function stairs(c: Circuit): boolean {
  const symbol = (ref: string) => c.layout?.symbols?.[ref];
  const switches = c.parts.filter((p) => symbol(p.ref) === 'switch').map((p) => p.ref);
  if (switches.length < 2 || !c.parts.some((p) => p.kind === 'lamp')) return false;
  if (c.supplies.some((s) => s.volts !== 0) || c.parts.some((p) => p.value)) return false;
  if (!c.parts.every((p) => p.kind === 'lamp' || p.kind === 'battery' || switches.includes(p.ref))) return false;
  return c.nets.some((n) => new Set(n.pins.map((p) => p.slice(0, p.indexOf('.')))).size === 2 && n.pins.every((p) => switches.includes(p.slice(0, p.indexOf('.')))));
}

const span = (volts: number[]): number => Math.max(0, ...volts) - Math.min(0, ...volts);
const signed = (v: number) => `${v > 0 ? '+' : ''}${v} V`;

// What a circuit runs from, if that is mains or a voltage too high to touch.
export function powerOf(c: Circuit): Power | undefined {
  const names = [...c.supplies.map((s) => s.net), ...(c.terminals ?? []).map((t) => t.name), ...c.nets.map((n) => n.name)];
  const parts = c.parts.flatMap((p) => (p.kind === 'lamp' && p.value ? [p.value] : p.part && !RATING.test(p.part) ? [p.part] : []));
  const said = [...names, ...parts, c.title].map(powerIn);
  const mains = c.runsOn?.is === 'mains' ? c.runsOn : said.find((p) => p?.is === 'mains');
  if (mains) return mains;
  const pair = lineAndNeutral(names);
  if (pair) return { is: 'mains', words: pair };
  if (stairs(c)) return { is: 'mains', words: '' };
  // Between the highest and the lowest supply, batteries in a row among them.
  const volts = batteryPower(c).circuit.supplies.map((s) => s.volts).filter(Number.isFinite);
  const most = Math.round(span(volts) * 100) / 100;
  if (most > SAFE_VOLTS.dc) {
    const [low, high] = [Math.min(...volts), Math.max(...volts)];
    return { is: 'high', words: low < 0 && high > 0 ? `${most} V (${signed(low)} to ${signed(high)})` : `${most} V` };
  }
  return c.runsOn ?? names.map(powerIn).find((p) => p);
}

// What a reading says about it that its circuit no longer does: the names of generators and plugs
// drawn, and the connectors, plugs and transformers left out.
export function powerSaid(raw: { title: string; parts: unknown[]; nets: unknown[]; supplies: unknown[] }): Power | undefined {
  const list = (xs: unknown[]) => xs.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null);
  const word = (x: unknown): string[] => (typeof x === 'string' && x.trim() ? [x] : []);
  const names = [...list(raw.nets).flatMap((n) => [...word(n.label), ...(Array.isArray(n.marks) ? n.marks.flatMap(word) : [])]), ...list(raw.supplies).flatMap((s) => word(s.label))];
  // A part's name says what it is. Its value is a rating but for a connector, a source of its own.
  const parts = list(raw.parts).flatMap((p) => (p.kind === 'relay' ? [] : [...word(p.partNumber), ...(p.kind === 'connector' ? word(p.value) : [])]));
  const own = parts.filter((p) => !RATING.test(p));
  const said = [...names, ...own].map(powerIn);
  const mains = [...said, powerIn(raw.title)].find((p) => p?.is === 'mains');
  if (mains) return mains;
  const pair = lineAndNeutral([...names, ...list(raw.parts).flatMap((p) => (p.kind === 'connector' ? [...word(p.ref), ...word(p.partNumber)] : []))]);
  if (pair) return { is: 'mains', words: pair };
  const transformer = parts.find((p) => TRANSFORMER.test(p) && !SIGNAL.test(p));
  if (transformer && [...names, ...parts].some((x) => FUSE.test(x))) return { is: 'mains', words: 'fuse and transformer' };
  return said.find((p) => p);
}

// --- a file ---

// The first words for mains among the pieces of text a file shows on its sheet (import.ts).
export const mainsAmong = (texts: string[]): Power | undefined => texts.filter((t) => !RATING.test(t)).map(powerIn).find((p) => p?.is === 'mains');

// --- what the student is told ---

// A source of a simulation is no voltage to quote.
const what = (p: Power) => (/\d\s?k?v/i.test(p.words) ? p.words : 'A source here');
// A danger on the Check and Draw screens.
export function powerWarning(p: Power): string {
  if (p.is === 'high') return `${what(p)} can hurt you. Stay under ${IS_AC.test(p.words) ? `${SAFE_VOLTS.ac} V AC` : `${SAFE_VOLTS.dc} V`} on a breadboard.`;
  return p.words ? mainsNote(p.words) : 'This looks like house wiring. Mains can kill.';
}
// And once more, first in the list to go through before the power goes on.
export const powerReminder = (p: Power): string => (p.is === 'mains' ? 'Mains can kill. Never plug this board into the wall.' : `${what(p)} can hurt you. Never touch the board while it is on.`);
