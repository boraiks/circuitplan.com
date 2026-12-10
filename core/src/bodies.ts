// Top-view footprints of part bodies, so two parts never end up inside each other.
//
// Every two-legged part on the board lies along a row or across the channel, so its body
// is either an axis-aligned box (resistors, diodes, ceramic discs) or a circle (LEDs and
// electrolytic capacitors, seen from above). Chips are boxes over the channel.
// Units are hole pitches; x is the column, z the row position (rowY).

import { holeDistance, rowY } from './board.ts';
import type { Hole } from './board.ts';
import type { PartKind } from './circuit.ts';

export type Footprint =
  | { shape: 'box'; minX: number; maxX: number; minZ: number; maxZ: number }
  | { shape: 'circle'; x: number; z: number; r: number };

// Body sizes of common through-hole parts, in hole pitches (2.54 mm):
// 1/4 W resistor 6.3 x 2.3 mm, small signal diode 4 x 2 mm, ceramic disc about 5 mm wide,
// 5 mm LED (5.6 mm at the rim), small electrolytic 5 mm across. Rounded up a little for a
// finger's clearance. Inductor 7.11 x 2.79 mm, photoresistor 5.1 mm across, thermistor 3.8 mm
// across, diac 4.5 x 2 mm, microphone 9.7 mm across: from the datasheets named in catalog/basics.json.
// A T-1 3/4 bulb is 7/32 inch (5.6 mm) across by its size code, an LED's body.
const BODY: Partial<Record<PartKind, { kind: 'box'; length: number; width: number } | { kind: 'circle'; r: number }>> = {
  resistor: { kind: 'box', length: 2.5, width: 0.95 },
  diode: { kind: 'box', length: 1.7, width: 0.85 },
  zener: { kind: 'box', length: 1.7, width: 0.85 },
  diac: { kind: 'box', length: 1.8, width: 0.85 },
  capacitor: { kind: 'box', length: 2.0, width: 0.55 },
  'capacitor-polarized': { kind: 'circle', r: 1.0 },
  inductor: { kind: 'box', length: 2.8, width: 1.1 },
  photoresistor: { kind: 'circle', r: 1.0 },
  thermistor: { kind: 'circle', r: 0.75 },
  // The rim at the base of a 5 mm LED is wider than the body: 5.8 mm on the Vishay TLUR5400
  // (document 83055, page 4). 5.6 mm is used here; the placer's smallest gap covers most of
  // the rest. TODO: use 5.8 mm once the placer keeps wires off standing parts with it.
  led: { kind: 'circle', r: 1.1 },
  // A 5 mm photodiode or phototransistor is an LED's body: a 5.75 mm rim on the Vishay BPV10 and BPW96.
  photodiode: { kind: 'circle', r: 1.1 },
  phototransistor: { kind: 'circle', r: 1.1 },
  microphone: { kind: 'circle', r: 2.0 },
  lamp: { kind: 'circle', r: 1.1 },
};

export function partFootprint(kind: PartKind, a: Hole, b: Hole): Footprint | undefined {
  const body = BODY[kind];
  if (!body) return undefined;
  const x = (a.col + b.col) / 2;
  const z = (rowY(a.row) + rowY(b.row)) / 2;
  if (body.kind === 'circle') return { shape: 'circle', x, z, r: body.r };
  const length = Math.min(body.length, holeDistance(a, b) - 0.3);
  const alongX = a.row === b.row;
  const hx = (alongX ? length : body.width) / 2;
  const hz = (alongX ? body.width : length) / 2;
  return { shape: 'box', minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
}

// A DIP body sits over the channel between rows e and f; a wide one between rows c and g, over
// the holes of rows d, e and f.
export function chipFootprint(startCol: number, pinCount: number, wide = false): Footprint {
  return { shape: 'box', minX: startCol - 0.45, maxX: startCol + pinCount / 2 - 1 + 0.45, minZ: rowY(wide ? 'c' : 'e') + 0.35, maxZ: rowY(wide ? 'g' : 'f') - 0.35 };
}

// How high a jumper wire arches over the board: about a third as high as it is long, as a bendy
// wire does, but at least this high and, unless something is in its way, no higher than 5 pitches
// (12.7 mm), so that it hides little of the board behind it.
const ARCH = { least: 1.2, part: 0.36, most: 5 };
export const archHeight = (length: number): number => Math.min(ARCH.most, Math.max(ARCH.least, ARCH.part * length));

// The arch seen from the side, a part s of the way along: 0 at its ends, 1 in its middle. A little
// squarer than half an ellipse, so that it is already high soon after it leaves its hole.
export const ARCH_ROUND = 2.4;
export const archRise = (s: number): number => (1 - Math.abs(1 - 2 * s) ** ARCH_ROUND) ** (1 / ARCH_ROUND);

// A jumper wire: how far its metal end shows above the hole before the arch starts, how thick it
// is, and how far apart two wires stay where one is lifted over the other, but no higher than
// `most`. The placer and the 3D board (web/src/scene/BoardScene.ts) both go by these.
export const WIRE = { tip: 0.4, radius: 0.17, gap: 0.3, most: 8 };

// Gap between two footprints (negative when they overlap).
export function footprintGap(p: Footprint, q: Footprint): number {
  if (p.shape === 'circle' && q.shape === 'circle') return Math.hypot(p.x - q.x, p.z - q.z) - p.r - q.r;
  if (p.shape === 'box' && q.shape === 'box') {
    const dx = Math.max(p.minX - q.maxX, q.minX - p.maxX);
    const dz = Math.max(p.minZ - q.maxZ, q.minZ - p.maxZ);
    return dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz);
  }
  const c = (p.shape === 'circle' ? p : q) as Extract<Footprint, { shape: 'circle' }>;
  const b = (p.shape === 'box' ? p : q) as Extract<Footprint, { shape: 'box' }>;
  const dx = Math.max(b.minX - c.x, 0, c.x - b.maxX);
  const dz = Math.max(b.minZ - c.z, 0, c.z - b.maxZ);
  const inside = dx === 0 && dz === 0;
  return inside ? -c.r : Math.hypot(dx, dz) - c.r;
}

// Does a straight line from (ax, az) to (bx, bz), seen from above, pass over a footprint?
// margin widens the footprint (for the thickness of a wire, say).
export function lineCrosses(fp: Footprint, ax: number, az: number, bx: number, bz: number, margin = 0): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  if (fp.shape === 'circle') {
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((fp.x - ax) * dx + (fp.z - az) * dz) / len2));
    return Math.hypot(ax + t * dx - fp.x, az + t * dz - fp.z) < fp.r + margin;
  }
  // Clip the line against the box, one axis at a time.
  let t0 = 0;
  let t1 = 1;
  for (const [start, step, lo, hi] of [
    [ax, dx, fp.minX - margin, fp.maxX + margin],
    [az, dz, fp.minZ - margin, fp.maxZ + margin],
  ]) {
    if (step === 0) {
      if (start <= lo || start >= hi) return false;
      continue;
    }
    let ta = (lo - start) / step;
    let tb = (hi - start) / step;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 >= t1) return false;
  }
  return true;
}
