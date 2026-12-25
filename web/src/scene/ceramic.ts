// The body of a ceramic disc capacitor or a thermistor: dipped in one go, so the coating runs from
// the disc down the two legs without a seam. The surface is found on a grid from how far each
// point is from the shape.

import * as THREE from 'three';

export interface Dipped {
  radius: number;
  // Half its thickness, and how round its edge is.
  half: number;
  edge: number;
  // How far each leg is from the middle, and how far down the coating runs.
  inset: number;
  drip: number;
}

export const DISC: Dipped = { radius: 0.8, half: 0.17, edge: 0.13, inset: 0.42, drip: 1.04 };
// 3.3 mm wide and at most 3 mm thick (Vishay 29049, page 2).
export const BEAD: Dipped = { radius: 0.65, half: 0.5, edge: 0.42, inset: 0.3, drip: 0.86 };

const clamp = (x: number) => Math.min(1, Math.max(0, x));

// Joins two shapes with a soft fillet between them.
function join(a: number, b: number, soft: number): number {
  const h = clamp(0.5 + (0.5 * (b - a)) / soft);
  return b + (a - b) * h - soft * h * (1 - h);
}

// How far a point is outside the body (x along the legs, y up, z through the disc).
function away(s: Dipped, x: number, y: number, z: number): number {
  const qx = Math.hypot(x, y) - s.radius + s.edge;
  const qz = Math.abs(z) - s.half + s.edge;
  const disc = Math.min(Math.max(qx, qz), 0) + Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) - s.edge;
  // The coating on a leg gets thinner on its way down.
  const top = 0.3 - s.radius;
  const h = clamp((top - y) / (top + s.drip));
  const drip = Math.hypot(Math.abs(x) - s.inset, y - (top + (-s.drip - top) * h), z) - (0.155 - 0.075 * h);
  return join(disc, drip, 0.14);
}

interface Made {
  positions: Float32Array;
  normals: Float32Array;
  index: number[];
}
const made = new Map<Dipped, Made>();

function make(s: Dipped): Made {
  const outside = (x: number, y: number, z: number) => away(s, x, y, z);
  const step = 0.04;
  const [x0, y0, z0] = [-s.radius - 0.1, -s.drip - 0.2, -s.half - 0.07];
  const [nx, ny, nz] = [Math.ceil((-2 * x0) / step), Math.ceil((s.radius + 0.1 - y0) / step), Math.ceil((-2 * z0) / step)];
  const id = (i: number, j: number, k: number) => i + (nx + 1) * (j + (ny + 1) * k);
  const value = new Float32Array((nx + 1) * (ny + 1) * (nz + 1));
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) value[id(i, j, k)] = outside(x0 + i * step, y0 + j * step, z0 + k * step);

  // One point in every cell the surface passes through: the middle of where it cuts the edges.
  const cell = new Map<number, number>();
  const positions: number[] = [];
  const normals: number[] = [];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        // Nearly all cells are wholly inside or outside.
        const from = value[id(i, j, k)] < 0;
        let through = false;
        for (let a = 1; a < 8 && !through; a++) through = value[id(i + (a & 1), j + ((a >> 1) & 1), k + ((a >> 2) & 1))] < 0 !== from;
        if (!through) continue;
        const sum = [0, 0, 0];
        let cuts = 0;
        for (let a = 0; a < 8; a++)
          for (const bit of [1, 2, 4]) {
            if (a & bit) continue;
            const at = (c: number) => [i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1)];
            const [p, q] = [at(a), at(a | bit)];
            const [v, w] = [value[id(p[0], p[1], p[2])], value[id(q[0], q[1], q[2])]];
            if (v < 0 === w < 0) continue;
            const t = v / (v - w);
            for (let n = 0; n < 3; n++) sum[n] += p[n] + (q[n] - p[n]) * t;
            cuts++;
          }
        if (!cuts) continue;
        const [x, y, z] = [x0 + (sum[0] / cuts) * step, y0 + (sum[1] / cuts) * step, z0 + (sum[2] / cuts) * step];
        const e = 0.01;
        const n = new THREE.Vector3(outside(x + e, y, z) - outside(x - e, y, z), outside(x, y + e, z) - outside(x, y - e, z), outside(x, y, z + e) - outside(x, y, z - e)).normalize();
        // Back onto the surface itself.
        const d = outside(x, y, z);
        cell.set(id(i, j, k), positions.length / 3);
        positions.push(x - n.x * d, y - n.y * d, z - n.z * d);
        normals.push(n.x, n.y, n.z);
      }

  // Four cells meet at every edge the surface cuts.
  const index: number[] = [];
  const face = (inside: boolean, a: number, b: number, c: number, d: number) => {
    const [p, q, r, s] = [a, b, c, d].map((n) => cell.get(n)!);
    if (inside) index.push(p, q, r, p, r, s);
    else index.push(p, r, q, p, s, r);
  };
  for (let k = 1; k < nz; k++)
    for (let j = 1; j < ny; j++)
      for (let i = 1; i < nx; i++) {
        const inside = value[id(i, j, k)] < 0;
        if (inside !== value[id(i + 1, j, k)] < 0) face(inside, id(i, j - 1, k - 1), id(i, j, k - 1), id(i, j, k), id(i, j - 1, k));
        if (inside !== value[id(i, j + 1, k)] < 0) face(inside, id(i - 1, j, k - 1), id(i - 1, j, k), id(i, j, k), id(i, j, k - 1));
        if (inside !== value[id(i, j, k + 1)] < 0) face(inside, id(i - 1, j - 1, k), id(i, j - 1, k), id(i, j, k), id(i - 1, j, k));
      }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), index };
}

// Every ceramic capacitor has the same body, so it is worked out once. So has every thermistor.
export function dippedBody(s: Dipped): THREE.BufferGeometry {
  const body = made.get(s) ?? make(s);
  made.set(s, body);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(body.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(body.normals, 3));
  geo.setIndex(body.index);
  return geo;
}
