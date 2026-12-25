// The metal of every model: round wires and flat pins, each in one piece, with rounded bends.

import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARCH_ROUND } from '../../../core/src/bodies.ts';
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

// A round wire that starts at its free end, which is closed and a little rounded. A small one can be cut
// coarser: how long each piece of it is, and how many sides it has.
export function wire(kit: ModelKit, points: THREE.Vector3[], material: THREE.Material, { radius = 0.065, bend = 0.32, step = 0.08, sides = 14 } = {}): THREE.Mesh {
  const path = rounded(points, bend);
  const tube = new THREE.TubeGeometry(path, points.length > 2 ? Math.ceil(path.getLength() / step) : 1, radius, sides, false);
  return new THREE.Mesh(joined(kit, [tube, cap(points[0], points[0].clone().sub(points[1]), radius, sides, 0.6)]), material);
}

// The end of a round wire, towards `out`: a low dome as wide as the wire, set into it a little so
// that nothing shows between the two.
function cap(at: THREE.Vector3, out: THREE.Vector3, radius: number, sides: number, rise: number): THREE.BufferGeometry {
  const dome = new THREE.SphereGeometry(radius, sides, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, rise, 1);
  dome.translate(0, -radius * 0.12, 0);
  dome.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), out.clone().normalize()));
  return dome.translate(at.x, at.y, at.z);
}

function joined(kit: ModelKit, parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geo = kit.track(mergeGeometries(parts));
  for (const p of parts) p.dispose();
  return geo;
}

// The middle of a jumper wire's insulated part: one round arch, as a bendy wire stands between
// two holes. It comes straight up from both ends, `low` above them, and bows over to `high` in the
// middle, a little squarer than half an ellipse so that it is already high soon after it leaves
// its hole (archRise in core/src/bodies.ts, which the placer goes by). The ends can be at different
// heights, a socket on a board beside the breadboard and a hole in it: the arch then stands on the
// straight line between them.
const ROUND = ARCH_ROUND;
export function archPoints(a: THREE.Vector3, b: THREE.Vector3, low: number, high: number): THREE.Vector3[] {
  const rise = high - low;
  const n = 48;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n) * Math.PI;
    const u = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** (2 / ROUND);
    const s = (1 - u) / 2;
    return a.clone().lerp(b, s).setY(a.y + (b.y - a.y) * s + low + rise * Math.sin(t) ** (2 / ROUND));
  });
}

// The middle of a jumper wire that runs off the breadboard to a board beside it. Such a wire is
// springy, not limp: held straight up at both ends, `low` above them, it takes the shape that
// bends it least for its length (core/src/elastica.ts), one smooth curve with no kink, no
// straight run and no sag. Its length is that of a curve leaning up from each end by a part of the way
// between them (leanOf); a `bow` above 0 makes it longer, so that it stands higher, to clear what is under it.
const [NEAR, LONG] = [8, 24];
// How far up: a short wire three tenths of its way. A longer one more, or it would run flat for most of its way and
// turn down sharply at its end. Past LONG it rises less for being longer: one from an Arduino to the far end of the
// breadboard would stand as high as that is wide.
const leanOf = (away: number): number => 0.3 * Math.min(away, NEAR) + 0.52 * THREE.MathUtils.clamp(away - NEAR, 0, LONG - NEAR) + 0.25 * Math.max(0, away - LONG);
export function springPoints(a: THREE.Vector3, b: THREE.Vector3, low: number, bow: number): THREE.Vector3[] {
  const [ay, by] = [a.y + low, b.y + low];
  const run = Math.hypot(b.x - a.x, b.z - a.z);
  const away = Math.hypot(run, ay - by);
  const lean = leanOf(away) + 0.1 * bow * (Math.min(away, LONG) + 0.15 * Math.max(0, away - LONG));
  // In the upright plane through both ends: along the floor from a, and up.
  const guess = (t: number): Point2 => [
    run * (3 * t * t - 2 * t ** 3),
    ay * (1 - t) ** 3 + 3 * (1 - t) ** 2 * t * (ay + lean) + 3 * (1 - t) * t * t * (by + lean) + t ** 3 * by,
  ];
  // Should the shape not settle, the guess is close to it.
  const shape = elastica(guess) ?? Array.from({ length: 65 }, (_, i) => guess(i / 64));
  return shape.map(([s, y]) => a.clone().lerp(b, run > 0 ? s / run : 0).setY(y));
}

// That wire held a little to one side on its way, by `side` in the middle, where it goes past another one instead of
// over it. It still leaves both ends straight up.
export function sway(line: THREE.Vector3[], side: number): THREE.Vector3[] {
  const last = line.length - 1;
  const [x, z] = [line[0].z - line[last].z, line[last].x - line[0].x];
  const run = Math.hypot(x, z);
  if (!side || !run) return line;
  return line.map((p, i) => {
    const far = (side / run) * Math.sin((i / last) * Math.PI) ** 2;
    return new THREE.Vector3(p.x + x * far, p.y, p.z + z * far);
  });
}

// Those points drawn as one smooth line, cut finer (smoothed in core/src/elastica.ts), so that the
// wire does not swing out before it bends.
export function springPath(points: THREE.Vector3[], side = 0): THREE.Vector3[] {
  const [a, b] = [points[0], points[points.length - 1]];
  const run = Math.hypot(b.x - a.x, b.z - a.z);
  const [ux, uz] = run > 0 ? [(b.x - a.x) / run, (b.z - a.z) / run] : [0, 0];
  const flat = points.map((p): Point2 => [(p.x - a.x) * ux + (p.z - a.z) * uz, p.y]);
  return sway(smoothed(flat).map(([s, y]) => new THREE.Vector3(a.x + ux * s, y, a.z + uz * s)), side);
}

// How far such a wire goes on the way its ends point.
export const limpReach = (a: THREE.Vector3, b: THREE.Vector3): number => THREE.MathUtils.clamp(a.distanceTo(b) * 0.42, 1.2, 7);

// A thin wire of a part's own, which is limp: it leaves each end the way that points out, turns the way it `leans`
// soon after the first, and goes over to the other in one curve, `rise` higher in the middle than it would by itself.
export interface Limp {
  a: THREE.Vector3;
  outA: THREE.Vector3;
  leans: THREE.Vector3;
  b: THREE.Vector3;
  outB: THREE.Vector3;
  rise: number;
  reach?: [number, number];
}
const STRAIGHT = 1.6;
export function limpPoints({ a, outA, leans, b, outB, rise, reach: [atA, atB] = [limpReach(a, b), limpReach(a, b)] }: Limp): THREE.Vector3[] {
  const on = a.clone().addScaledVector(outA, STRAIGHT);
  const by = [a, on, on.clone().addScaledVector(leans, atA), b.clone().addScaledVector(outB, atB), b];
  // One curve by all of those (Bernstein's weights for five points), then cut into equal pieces.
  for (let j = 0; j < N; j++) {
    const { weights, lift } = LIMP_PARTS[j];
    let [x, y, z] = [0, rise * lift, 0];
    for (let k = 0; k < 5; k++) {
      const w = weights[k];
      x += by[k].x * w;
      y += by[k].y * w;
      z += by[k].z * w;
    }
    raw[3 * j] = x;
    raw[3 * j + 1] = y;
    raw[3 * j + 2] = z;
    if (!j) continue;
    const [dx, dy, dz] = [x - raw[3 * j - 3], y - raw[3 * j - 2], z - raw[3 * j - 1]];
    along[j] = along[j - 1] + Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  const piece = along[N - 1] / (N - 1);
  for (let j = 0, from = 1; j < N; j++) {
    while (from < N - 1 && along[from] < j * piece) from++;
    const u = Math.min(1, (j * piece - along[from - 1]) / (along[from] - along[from - 1] || 1));
    for (let c = 0; c < 3; c++) cut[3 * j + c] = raw[3 * from - 3 + c] + (raw[3 * from + c] - raw[3 * from - 3 + c]) * u;
  }
  // The first and last piece point the way the ends do.
  a.clone().addScaledVector(outA, piece).toArray(cut, 3);
  b.clone().addScaledVector(outB, piece).toArray(cut, 3 * (N - 2));
  open(cut, (piece / OPEN) ** 4);
  return Array.from({ length: N }, (_, j) => new THREE.Vector3(cut[3 * j], cut[3 * j + 1], cut[3 * j + 2]));
}
const N = 57;
// Where all of them are worked out, one after another.
const [raw, cut, was, along] = [new Float64Array(3 * N), new Float64Array(3 * N), new Float64Array(3 * N), new Float64Array(N)];
const LIMP_PARTS = Array.from({ length: N }, (_, i) => {
  const t = i / (N - 1);
  return { weights: [1, 4, 6, 4, 1].map((n, k) => n * t ** k * (1 - t) ** (4 - k)), lift: Math.sin(t * Math.PI) ** 2 };
});

// Opens the tight turns of a line of N points, as a wire does, which is no string: of all lines it takes the one that
// bends least and stays near this one, the nearer the larger `near` is. Its first two and last two points stay. That is
// one set of equations, each about a point and the two on either side of it, solved from the first to the last and back.
const OPEN = 1.6;
const [pivot, next, after] = [new Float64Array(N), new Float64Array(N), new Float64Array(N)];
function open(p: Float64Array, near: number): void {
  const [first, last] = [2, N - 3];
  was.set(p);
  for (let j = first; j <= last; j++) {
    const [one, two] = [j > first ? next[j - 1] : 0, j > first + 1 ? after[j - 2] : 0];
    pivot[j] = 6 + near - (one ? one * one * pivot[j - 1] : 0) - (two ? two * two * pivot[j - 2] : 0);
    next[j] = (-4 - (one ? one * after[j - 1] * pivot[j - 1] : 0)) / pivot[j];
    after[j] = 1 / pivot[j];
    for (let c = 0; c < 3; c++) {
      const at = 3 * j + c;
      let right = near * was[at];
      if (j < first + 2) right -= was[at - 6];
      if (j === first) right += 4 * was[at - 3];
      if (j > last - 2) right -= was[at + 6];
      if (j === last) right += 4 * was[at + 3];
      p[at] = right - (j > first ? one * p[at - 3] : 0) - (j > first + 1 ? two * p[at - 6] : 0);
    }
  }
  for (let j = last; j >= first; j--) {
    for (let c = 0; c < 3; c++) {
      const at = 3 * j + c;
      p[at] = p[at] / pivot[j] - (j < last ? next[j] * p[at + 3] : 0) - (j < last - 1 ? after[j] * p[at + 6] : 0);
    }
  }
}

// The insulated part of a jumper wire along those points, closed at both ends, the way each of those points.
const DOWN = new THREE.Vector3(0, -1, 0);
export function arch(kit: ModelKit, points: THREE.Vector3[], radius: number, material: THREE.Material, [first, last]: [THREE.Vector3, THREE.Vector3] = [DOWN, DOWN]): THREE.Mesh {
  const n = points.length - 1;
  const len = Math.hypot(points[n].x - points[0].x, points[n].z - points[0].z);
  const sides = 12;
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const tube = new THREE.TubeGeometry(curve, Math.min(240, Math.max(64, Math.ceil(len * 5))), radius, sides, false);
  return new THREE.Mesh(joined(kit, [tube, cap(points[0], first, radius, sides, 0.3), cap(points[n], last, radius, sides, 0.3)]), material);
}

// How close two wires come, each a line through its points: the distance, and where on each. Only pieces nearer to each
// other than `within` are looked at: with none, the distance is Infinity.
export function closest(one: THREE.Vector3[], other: THREE.Vector3[], within = Infinity): { gap: number; at: THREE.Vector3; atOther: THREE.Vector3 } {
  let best = Infinity;
  let [bi, bs, bk, bt] = [0, 0, 0, 0];
  const near = within * within;
  // The box round the other wire, and so far more.
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const { x, y, z } of other) {
    x0 = Math.min(x0, x - within);
    y0 = Math.min(y0, y - within);
    z0 = Math.min(z0, z - within);
    x1 = Math.max(x1, x + within);
    y1 = Math.max(y1, y + within);
    z1 = Math.max(z1, z + within);
  }
  for (let i = 0; i < one.length - 1; i++) {
    const [p, p2] = [one[i], one[i + 1]];
    if ((p.x < x0 && p2.x < x0) || (p.x > x1 && p2.x > x1) || (p.y < y0 && p2.y < y0) || (p.y > y1 && p2.y > y1) || (p.z < z0 && p2.z < z0) || (p.z > z1 && p2.z > z1)) continue;
    const ux = p2.x - p.x;
    const uy = p2.y - p.y;
    const uz = p2.z - p.z;
    const a = ux * ux + uy * uy + uz * uz;
    const long = Math.sqrt(a);
    for (let k = 0; k < other.length - 1; k++) {
      const q = other[k];
      const q2 = other[k + 1];
      const vx = q2.x - q.x;
      const vy = q2.y - q.y;
      const vz = q2.z - q.z;
      const rx = p.x - q.x;
      const ry = p.y - q.y;
      const rz = p.z - q.z;
      const e = vx * vx + vy * vy + vz * vz;
      const reach = Math.min(within, Math.sqrt(best)) + long + Math.sqrt(e);
      if (rx * rx + ry * ry + rz * rz > reach * reach) continue;
      // The nearest points of two segments (Ericson, Real-Time Collision Detection, 5.1.9).
      const f = vx * rx + vy * ry + vz * rz;
      const c = ux * rx + uy * ry + uz * rz;
      const b = ux * vx + uy * vy + uz * vz;
      const denom = a * e - b * b;
      let s = denom > 1e-9 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      let t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
      const [gx, gy, gz] = [rx + ux * s - vx * t, ry + uy * s - vy * t, rz + uz * s - vz * t];
      const gap = gx * gx + gy * gy + gz * gz;
      if (gap < best && gap < near) [best, bi, bs, bk, bt] = [gap, i, s, k, t];
    }
  }
  return { gap: Math.sqrt(best), at: one[bi].clone().lerp(one[bi + 1], bs), atOther: other[bk].clone().lerp(other[bk + 1], bt) };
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
