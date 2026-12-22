// What schematic files have in common: wires drawn as straight pieces, and points (pin ends,
// labels, junction dots) that sit on them. This works out which points are joined.
//
// Two points are joined when a wire runs from one to the other. A wire that ends on the middle
// of another wire is joined to it, and so is a pin end, a label or a junction dot lying on a
// wire. Two wires that only cross are not joined: in every schematic program a crossing needs
// a dot, and the dot is a point lying on both.

import { SAFE_VOLTS } from './circuit.ts';
import type { Power } from './circuit.ts';
import type { Reading } from './reading.ts';

export interface Point {
  x: number;
  y: number;
}

export interface Segment {
  a: Point;
  b: Point;
}

// Union-find over keys.
export class Joins {
  private parent = new Map<string, string>();

  find(key: string): string {
    let root = key;
    while (this.parent.has(root) && this.parent.get(root) !== root) root = this.parent.get(root)!;
    if (!this.parent.has(key)) this.parent.set(key, key);
    // Shorten the path for the next time.
    let at = key;
    while (at !== root) {
      const next = this.parent.get(at)!;
      this.parent.set(at, root);
      at = next;
    }
    return root;
  }

  join(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }

  same(a: string, b: string): boolean {
    return this.find(a) === this.find(b);
  }
}

// Positions are compared after rounding, so 10.16 worked out two ways is still one place.
export const keyOf = (p: Point, scale = 1): string => `${Math.round(p.x * scale)},${Math.round(p.y * scale)}`;

// Whether p lies on the segment, ends excluded. `scale` turns positions into whole steps first.
function onMiddle(p: Point, s: Segment, scale: number): boolean {
  const px = Math.round(p.x * scale);
  const py = Math.round(p.y * scale);
  const ax = Math.round(s.a.x * scale);
  const ay = Math.round(s.a.y * scale);
  const bx = Math.round(s.b.x * scale);
  const by = Math.round(s.b.y * scale);
  if ((px === ax && py === ay) || (px === bx && py === by)) return false;
  if (px < Math.min(ax, bx) || px > Math.max(ax, bx) || py < Math.min(ay, by) || py > Math.max(ay, by)) return false;
  // On the line through a and b: the cross product is zero.
  return (bx - ax) * (py - ay) - (by - ay) * (px - ax) === 0;
}

// Joins every wire's two ends, and every point that lies on the middle of a wire to that wire.
// `points` are pin ends, labels and dots; the wires' own ends are added here.
export function joinWires(wires: Segment[], points: Point[], scale = 1): Joins {
  const joins = new Joins();
  for (const w of wires) joins.join(keyOf(w.a, scale), keyOf(w.b, scale));
  const all = [...points, ...wires.flatMap((w) => [w.a, w.b])];
  const seen = new Set<string>();
  for (const p of all) {
    const key = keyOf(p, scale);
    if (seen.has(key)) continue;
    seen.add(key);
    joins.find(key);
    for (const w of wires) if (onMiddle(p, w, scale)) joins.join(key, keyOf(w.a, scale));
  }
  return joins;
}

// A DC source between two nets. `plus` and `minus` are the nets' keys.
export interface DcSource {
  ref: string;
  plus: string;
  minus: string;
  volts: number;
}

// The voltage of every net that a chain of DC sources ties to ground. Sources that tie no net
// to ground, or that disagree with another source, come back in `loose` and `clash`.
export function voltagesFrom(ground: string[], sources: DcSource[]): { volts: Map<string, number>; loose: string[]; clash: string[] } {
  const volts = new Map<string, number>(ground.map((g) => [g, 0]));
  const clash = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const s of sources) {
      const plus = volts.get(s.plus);
      const minus = volts.get(s.minus);
      if (plus === undefined && minus !== undefined) {
        volts.set(s.plus, round(minus + s.volts));
        changed = true;
      } else if (minus === undefined && plus !== undefined) {
        volts.set(s.minus, round(plus - s.volts));
        changed = true;
      } else if (plus !== undefined && minus !== undefined && Math.abs(plus - minus - s.volts) > 1e-9) {
        clash.add(s.ref);
      }
    }
  }
  const loose = sources.filter((s) => !volts.has(s.plus) && !volts.has(s.minus)).map((s) => s.ref);
  return { volts, loose, clash: [...clash] };
}

const round = (v: number) => Math.round(v * 1e6) / 1e6;

// "5", "5V", "DC 5", "12.0", "-12 V": a steady voltage. Anything else (SINE(...), PULSE(...),
// AC 1) is a signal, or a value the file doesn't give.
export function dcVolts(value: string): number | undefined {
  const m = /^(?:DC\s*)?([-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?)\s*(m)?V?$/i.exec(value.trim());
  if (!m) return undefined;
  const v = Number(m[1]) * (m[2] ? 1e-3 : 1);
  return Number.isFinite(v) ? v : undefined;
}

// The end of an op-amp that a leg or pin name stands for, as a reading names them: "+", "-",
// "out", "V+" and "V-". Models and symbols name them in many ways: In+, NONINVIN, +IN, INP, VCC.
export function opampEnd(name: string): string | undefined {
  const n = name.toUpperCase().replace(/[\s_]+/g, ' ').trim();
  if (/NON.?INV|^IN ?\+$|^\+ ?IN$|^INP$|^\+$/.test(n)) return '+';
  if (/INV|^IN ?-$|^- ?IN$|^INN$|^-$/.test(n)) return '-';
  if (/^OUT|OUTPUT/.test(n)) return 'out';
  if (/POS.*(SUPPLY|POWER)|^V ?\+$|^\+ ?V$|^VCC$|^VDD$|^VPOS$|^VS ?\+$/.test(n)) return 'V+';
  if (/NEG.*(SUPPLY|POWER)|^V ?-$|^- ?V$|^VEE$|^VSS$|^VNEG$|^VS ?-$/.test(n)) return 'V-';
  return undefined;
}

// A model or symbol that is a whole op-amp: every leg named once, the inputs and the output among
// them. Its ends in the order given.
export function opampEnds(pins: string[]): string[] | undefined {
  const ends = pins.map(opampEnd);
  if (ends.some((e) => !e) || new Set(ends).size !== ends.length) return undefined;
  return ['+', '-', 'out'].every((e) => ends.includes(e)) ? (ends as string[]) : undefined;
}

// A source at the voltage of the wall socket: a sine of 100 V or more at 50 or 60 Hz, as files
// draw the mains (SINE(0 325 50)), or 100 V or more for an AC sweep. Any other sine or pulse that
// goes over SAFE_VOLTS is too high to touch (mains.ts). Gives the source's words to quote. `params` are
// the file's .param values by name in lower case.
export function sourcePower(spec: string, params: Map<string, string> = new Map()): Power | undefined {
  const quoted = (words: string) => words.replace(/\s+/g, ' ').slice(0, 40);
  const wave = /\b(sine?|pulse)\s*\(([^)]*)\)/i.exec(spec);
  const [one, two, three] = (wave?.[2].trim().split(/[\s,]+/) ?? []).map((w) => amount(w, params));
  const sine = /^s/i.test(wave?.[1] ?? '');
  if (wave && sine && two !== undefined && Math.abs(two) >= 100 && (three === undefined || (three >= 40 && three <= 70))) return { is: 'mains', words: quoted(wave[0]) };
  const ac = /\bac\s*=?\s*(\S+)/i.exec(spec);
  const a = amount(ac?.[1], params);
  if (ac && a !== undefined && Math.abs(a) >= 100) return { is: 'mains', words: quoted(ac[0]) };
  const most = sine ? Math.abs(one ?? 0) + Math.abs(two ?? 0) : Math.max(Math.abs(one ?? 0), Math.abs(two ?? 0));
  return wave && most > SAFE_VOLTS.dc ? { is: 'high', words: quoted(wave[0]) } : undefined;
}

// The amplitude a source has for an AC sweep ("AC 1", "ac=0.5", "AC {amp}"): 0 when "AC 0", as
// Multisim writes for every source, NaN for a formula, and undefined when there is none.
export function acAmplitude(spec: string, params: Map<string, string> = new Map()): number | undefined {
  const word = /\bac\s*=?\s*(\S+)/i.exec(spec)?.[1];
  return word === undefined ? undefined : (amount(word, params) ?? NaN);
}

// A number as SPICE writes it, with its scale (10k, 4.7u, 1meg; 10M is milli), or the .param
// ({name} or 'name') that holds one.
function amount(word: string | undefined, params: Map<string, string>): number | undefined {
  const name = /^[{'](\w+)[}']$/.exec(word ?? '');
  const m = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(meg|[tgkmuµnpf])?/i.exec((name ? params.get(name[1].toLowerCase()) : word) ?? '');
  return m ? Number(m[1]) * SCALE[(m[2] ?? '').toLowerCase()] : undefined;
}

const SCALE: Record<string, number> = { '': 1, t: 1e12, g: 1e9, meg: 1e6, k: 1e3, m: 1e-3, u: 1e-6, µ: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 };

// A name for a supply net nobody named: "+5V", "-12V", "+3.3V".
export function supplyName(volts: number): string {
  return `${volts > 0 ? '+' : ''}${volts}V`;
}

// Which way a two-legged part lies, as the reading's `rotation`: for polarized parts the side the
// first leg (+ or anode) is on, 0 left, 90 top, 180 right, 270 bottom; for the others 0 flat and
// 90 upright. y grows downwards.
export function rotationOf(first: Point, second: Point, polarized: boolean): 0 | 90 | 180 | 270 {
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const flat = Math.abs(dx) >= Math.abs(dy);
  if (!polarized) return flat ? 0 : 90;
  if (flat) return dx >= 0 ? 0 : 180;
  return dy >= 0 ? 90 : 270;
}

// Where things sit in the file, spread over 0 to 1000 both ways, as a reading's positions are.
// `size` is the drawing's proportions, for the layout.
export function spreadOver(points: Point[]): { at: (p: Point) => Point; size: { width: number; height: number } } {
  if (points.length === 0) return { at: () => ({ x: 500, y: 500 }), size: { width: 1, height: 1 } };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX;
  const h = Math.max(...ys) - minY;
  // A margin, so nothing sits on the very edge; a drawing with everything in a row still has
  // some height.
  const width = Math.max(w, h / 4, 1) * 1.2;
  const height = Math.max(h, w / 4, 1) * 1.2;
  const left = minX - (width - w) / 2;
  const top = minY - (height - h) / 2;
  return {
    at: (p) => ({ x: Math.round(((p.x - left) / width) * 1000), y: Math.round(((p.y - top) / height) * 1000) }),
    size: { width, height },
  };
}

// What a file reader gives: a reading in the same shape a vision model answers in, so it goes
// through the same checks, and sentences about what the file had that could not be used.
export interface FileReading {
  reading: Reading;
  // Something the student should look at again.
  flags: string[];
  // Something that was done and is worth knowing.
  notes: string[];
  // Parts the file has that were left out because their legs aren't known: the circuit can't be
  // built without them until the student adds them.
  left?: string[];
  // The drawing's proportions, for the layout.
  size: { width: number; height: number };
  // The file has a ground (a ground symbol, a 0 flag, node 0), whether or not a part is on it.
  grounded?: boolean;
  // A source at mains voltage, or too high to touch.
  runsOn?: Power;
}

// The message is written for the student to read.
export class ImportError extends Error {}
