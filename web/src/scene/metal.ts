// The metal of every model: round wires and flat pins, each in one piece, with rounded bends.

import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { elastica, smoothed } from '../../../core/src/elastica.ts';
import type { Point2 } from '../../../core/src/elastica.ts';
import type { ModelKit } from './kit.ts';

// Straight runs between points, with every corner rounded off.
function rounded(points: THREE.Vector3[], bend: number): THREE.CurvePath<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>();
  const last = points.length - 1;
  let from = points[0];
  const run = (to: THREE.Vector3) => {
    if (from.distanceTo(to) > 1e-6) path.add(new THREE.LineCurve3(from, to));
  };
  for (let i = 1; i < last; i++) {
    const corner = points[i];
    const [before, after] = [points[i - 1], points[i + 1]];
    // Two corners next to each other share the run between them.
    const room = (p: THREE.Vector3, end: boolean) => corner.distanceTo(p) * (end ? 0.95 : 0.5);
    const r = Math.min(bend, room(before, i === 1), room(after, i === last - 1));
    const start = corner.clone().lerp(before, r / corner.distanceTo(before));
    const end = corner.clone().lerp(after, r / corner.distanceTo(after));
    run(start);
    path.add(new THREE.QuadraticBezierCurve3(start, corner, end));
    from = end;
  }
  run(points[last]);
  return path;
}

// A round wire that starts at its free end, which is closed and a little rounded.
export function wire(kit: ModelKit, points: THREE.Vector3[], material: THREE.Material, { radius = 0.065, bend = 0.32 } = {}): THREE.Mesh {
  const path = rounded(points, bend);
  const sides = 14;
  const tube = new THREE.TubeGeometry(path, points.length > 2 ? Math.ceil(path.getLength() / 0.05) : 1, radius, sides, false);
  return new THREE.Mesh(joined(kit, [tube, cap(points[0], points[0].clone().sub(points[1]), radius, sides, 0.6)]), material);
}

// The end of a round wire, towards `out`: a low dome as wide as the wire.
function cap(at: THREE.Vector3, out: THREE.Vector3, radius: number, sides: number, rise: number): THREE.BufferGeometry {
  const dome = new THREE.SphereGeometry(radius, sides, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, rise, 1);
  dome.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), out.clone().normalize()));
  return dome.translate(at.x, at.y, at.z);
}

function joined(kit: ModelKit, parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geo = kit.track(mergeGeometries(parts));
  for (const p of parts) p.dispose();
  return geo;
}

// The middle of a jumper wire's insulated part. It comes straight up from both ends, `low` above
// them, and arches over to `high`; `out` from each end it is already at 0.85 of that height. The
// ends can be at different heights, a socket on a board beside the breadboard and a hole in it:
// the arch then stands on the straight line between them.
export function archPoints(a: THREE.Vector3, b: THREE.Vector3, low: number, high: number, out: number): THREE.Vector3[] {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const rise = high - low;
  // Mostly a steep shoulder at each end, and a little of one wide bow, so long wires aren't flat.
  const bow = 0.13;
  const edge = 1 - (2 * out) / len;
  const there = Math.min(0.95, Math.max(0.5, ((0.85 * high - low) / rise - bow * (1 - edge * edge)) / (1 - bow)));
  const power = Math.max(2, Math.log(1 - there * there) / Math.log(edge));
  const n = 48;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n) * Math.PI;
    const u = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** (2 / power);
    const s = (1 - u) / 2;
    return a.clone().lerp(b, s).setY(a.y + (b.y - a.y) * s + low + rise * ((1 - bow) * Math.sin(t) + bow * (1 - u * u)));
  });
}

// The middle of a jumper wire that runs off the breadboard to a board beside it. Such a wire is
// springy, not limp: held straight up at both ends, `low` above them, it takes the shape that
// bends it least for its length (core/src/elastica.ts), one smooth curve with no kink, no
// straight run and no sag. Its length is that of a curve leaning up from each end the same part
// of the way between them, so that it keeps its shape at any length; a `bow` above 0 makes it
// longer, so that it stands higher, to clear what is under it.
export function springPoints(a: THREE.Vector3, b: THREE.Vector3, low: number, bow: number): THREE.Vector3[] {
  const [ay, by] = [a.y + low, b.y + low];
  const run = Math.hypot(b.x - a.x, b.z - a.z);
  const lean = (0.3 + 0.1 * bow) * Math.hypot(run, ay - by);
  // In the upright plane through both ends: along the floor from a, and up.
  const guess = (t: number): Point2 => [
    run * (3 * t * t - 2 * t ** 3),
    ay * (1 - t) ** 3 + 3 * (1 - t) ** 2 * t * (ay + lean) + 3 * (1 - t) * t * t * (by + lean) + t ** 3 * by,
  ];
  // Should the shape not settle, the guess is close to it.
  const shape = elastica(guess) ?? Array.from({ length: 65 }, (_, i) => guess(i / 64));
  return shape.map(([s, y]) => a.clone().lerp(b, run > 0 ? s / run : 0).setY(y));
}

// Those points drawn as one smooth line, cut finer (smoothed in core/src/elastica.ts), so that the
// wire does not swing out before it bends.
export function springPath(points: THREE.Vector3[]): THREE.Vector3[] {
  const [a, b] = [points[0], points[points.length - 1]];
  const run = Math.hypot(b.x - a.x, b.z - a.z);
  const [ux, uz] = run > 0 ? [(b.x - a.x) / run, (b.z - a.z) / run] : [0, 0];
  const flat = points.map((p): Point2 => [(p.x - a.x) * ux + (p.z - a.z) * uz, p.y]);
  return smoothed(flat).map(([s, y]) => new THREE.Vector3(a.x + ux * s, y, a.z + uz * s));
}

// The insulated part of a jumper wire along those points, closed at both ends.
export function arch(kit: ModelKit, points: THREE.Vector3[], radius: number, material: THREE.Material): THREE.Mesh {
  const n = points.length - 1;
  const len = Math.hypot(points[n].x - points[0].x, points[n].z - points[0].z);
  const sides = 16;
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const tube = new THREE.TubeGeometry(curve, Math.max(64, Math.ceil(len * 10)), radius, sides, false);
  const down = new THREE.Vector3(0, -1, 0);
  return new THREE.Mesh(joined(kit, [tube, cap(points[0], down, radius, sides, 0.3), cap(points[n], down, radius, sides, 0.3)]), material);
}

// How close two wires come, each a line through its points: the distance, and where on each.
export function closest(one: THREE.Vector3[], other: THREE.Vector3[]): { gap: number; at: THREE.Vector3; atOther: THREE.Vector3 } {
  let best = { gap: Infinity, i: 0, s: 0, k: 0, t: 0 };
  const [d1, d2, r, w] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < one.length - 1; i++) {
    const p = one[i];
    d1.subVectors(one[i + 1], p);
    for (let k = 0; k < other.length - 1; k++) {
      const q = other[k];
      d2.subVectors(other[k + 1], q);
      r.subVectors(p, q);
      // The nearest points of two segments (Ericson, Real-Time Collision Detection, 5.1.9).
      const [a, e, f, c, bb] = [d1.dot(d1), d2.dot(d2), d2.dot(r), d1.dot(r), d1.dot(d2)];
      const denom = a * e - bb * bb;
      let s = denom > 1e-9 ? THREE.MathUtils.clamp((bb * f - c * e) / denom, 0, 1) : 0;
      let t = (bb * s + f) / e;
      if (t < 0) [t, s] = [0, THREE.MathUtils.clamp(-c / a, 0, 1)];
      else if (t > 1) [t, s] = [1, THREE.MathUtils.clamp((bb - c) / a, 0, 1)];
      const gap = w.copy(r).addScaledVector(d1, s).addScaledVector(d2, -t).length();
      if (gap < best.gap) best = { gap, i, s, k, t };
    }
  }
  return { gap: best.gap, at: one[best.i].clone().lerp(one[best.i + 1], best.s), atOther: other[best.k].clone().lerp(other[best.k + 1], best.t) };
}

// A flat pin, bent from one strip of metal. The points are the middle of the strip seen from the
// side: how far out from the part, and how high. It lies in x (out) and y (up), as wide as z.
export function strip(kit: ModelKit, points: [out: number, up: number][], width: number, thickness: number, bend: number): THREE.BufferGeometry {
  const path = rounded(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), bend);
  const one: THREE.Vector2[] = [];
  const other: THREE.Vector2[] = [];
  for (const curve of path.curves) {
    const parts = curve instanceof THREE.LineCurve3 ? 1 : 12;
    for (let i = 0; i <= parts; i++) {
      const p = curve.getPoint(i / parts);
      const t = curve.getTangent(i / parts);
      one.push(new THREE.Vector2(p.x - (t.y * thickness) / 2, p.y + (t.x * thickness) / 2));
      other.push(new THREE.Vector2(p.x + (t.y * thickness) / 2, p.y - (t.x * thickness) / 2));
    }
  }
  const flat = new THREE.ExtrudeGeometry(new THREE.Shape([...one, ...other.reverse()]), { depth: width, bevelEnabled: false });
  flat.translate(0, 0, -width / 2);
  // Smooth along the bend, sharp at the edges.
  const geo = toCreasedNormals(flat, 0.6);
  if (geo !== flat) flat.dispose();
  return kit.track(geo);
}

// Turns a strip to point towards row a (-1) or row j (1).
export const stripTurn = (side: number): number => (side > 0 ? -Math.PI / 2 : Math.PI / 2);
