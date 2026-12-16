// What schematic files have in common: wires drawn as straight pieces, and points (pin ends,
// labels, junction dots) that sit on them. This works out which points are joined.
//
// Two points are joined when a wire runs from one to the other. A wire that ends on the middle
// of another wire is joined to it, and so is a pin end, a label or a junction dot lying on a
// wire. Two wires that only cross are not joined: in every schematic program a crossing needs
// a dot, and the dot is a point lying on both.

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
}

// The message is written for the student to read.
export class ImportError extends Error {}
