// The metal of every model: round wires and flat pins, each in one piece, with rounded bends.

import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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

// The insulated part of a jumper wire, closed at both ends. It comes straight up from both of
// them, `low` above the board, and arches over to `high`; `out` from each end it is already
// at 0.85 of that height.
export function arch(kit: ModelKit, a: THREE.Vector3, b: THREE.Vector3, low: number, high: number, out: number, radius: number, material: THREE.Material): THREE.Mesh {
  const len = a.distanceTo(b);
  const rise = high - low;
  // Mostly a steep shoulder at each end, and a little of one wide bow, so long wires aren't flat.
  const bow = 0.13;
  const edge = 1 - (2 * out) / len;
  const there = Math.min(0.95, Math.max(0.5, ((0.85 * high - low) / rise - bow * (1 - edge * edge)) / (1 - bow)));
  const power = Math.max(2, Math.log(1 - there * there) / Math.log(edge));
  const n = 48;
  const points = Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n) * Math.PI;
    const u = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** (2 / power);
    return a.clone().lerp(b, (1 - u) / 2).setY(low + rise * ((1 - bow) * Math.sin(t) + bow * (1 - u * u)));
  });
  const sides = 16;
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const tube = new THREE.TubeGeometry(curve, Math.max(64, Math.ceil(len * 10)), radius, sides, false);
  const down = new THREE.Vector3(0, -1, 0);
  return new THREE.Mesh(joined(kit, [tube, cap(points[0], down, radius, sides, 0.3), cap(points[n], down, radius, sides, 0.3)]), material);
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
