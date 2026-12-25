// The lens of a motion sensor: half a ball of milky plastic, divided into rings of cells round the one
// on top. The cells are real: each bulges a little, so that the light picks it out and the lines
// between them lie in a soft shadow. Standing at the origin, `r` wide to each side and `high`.

import * as THREE from 'three';

// The rings from the top down: how many cells, how far from the top their middles are (1 is the foot of
// the dome), and how far round the first one is, in cells.
const RINGS = [
  { cells: 1, at: 0, turn: 0 },
  { cells: 6, at: 0.3, turn: 0 },
  { cells: 12, at: 0.58, turn: 0 },
  { cells: 12, at: 0.88, turn: 0.5 },
];
// The lowest cells go on a little below its foot, into what it stands on.
const FOOT = 1.05;
// How far a cell's middle stands out over its edges: less and less towards the foot, which is round.
const BULGE = 0.012;
// The steps from a cell's middle to its edge, closer together where it bends the most, and how light
// the plastic is at each.
const STEPS = [
  { far: 0.5, light: 1 },
  { far: 0.8, light: 0.985 },
  { far: 0.94, light: 0.96 },
  { far: 1, light: 0.8 },
];
// An edge is cut into pieces about this long.
const PIECE = 0.075;

type Spot = [x: number, y: number];

// The dome is laid out flat, seen from the top, as far from the middle as it is down the dome. Each
// cell is what is nearer to its middle than to any other's.
function cellsOf(): { middle: Spot; corners: Spot[] }[] {
  const middles = RINGS.flatMap(({ cells, at, turn }) => Array.from({ length: cells }, (_, i): Spot => {
    const a = ((i + turn) / cells) * Math.PI * 2;
    return [at * Math.cos(a), at * Math.sin(a)];
  }));
  return middles.map((middle) => {
    let corners: Spot[] = [[-2, -2], [2, -2], [2, 2], [-2, 2]];
    // Keeps what is on this side of the line at `at` along n.
    const cut = (n: Spot, at: number) => {
      const past = (p: Spot) => p[0] * n[0] + p[1] * n[1] - at;
      corners = corners.flatMap((p, i): Spot[] => {
        const q = corners[(i + 1) % corners.length];
        const [a, b] = [past(p), past(q)];
        const between: Spot[] = a * b < 0 ? [[p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)]] : [];
        return a <= 0 ? [p, ...between] : between;
      });
    };
    for (const other of middles) {
      if (other !== middle) cut([other[0] - middle[0], other[1] - middle[1]], (other[0] ** 2 + other[1] ** 2 - middle[0] ** 2 - middle[1] ** 2) / 2);
    }
    const far = Math.hypot(...middle);
    if (far) cut([middle[0] / far, middle[1] / far], FOOT);
    return { middle, corners };
  });
}

export function lensDome(r: number, high: number): THREE.BufferGeometry {
  const [at, colour, index]: number[][] = [[], [], []];
  const add = ([x, y]: Spot, bulge: number, light: number) => {
    const far = Math.hypot(x, y);
    const out = bulge * (1 - THREE.MathUtils.smoothstep(far, 0.8, 1));
    const down = (far * Math.PI) / 2;
    const [side, up] = [Math.sin(down) * (1 + out), Math.cos(down) * (1 + out)];
    at.push(far ? (side * r * x) / far : 0, up * high, far ? (side * r * y) / far : 0);
    // Darker down at its foot, where less light comes through.
    const shade = light * (1 - 0.1 * THREE.MathUtils.smoothstep(far, 0.6, 1));
    colour.push(shade * 0.985, shade * 0.995, shade);
  };
  for (const { middle, corners } of cellsOf()) {
    const edge = corners.flatMap((p, i) => {
      const q = corners[(i + 1) % corners.length];
      const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / PIECE));
      return Array.from({ length: n }, (_, k): Spot => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
    });
    const [first, n] = [at.length / 3, edge.length];
    add(middle, BULGE, 1);
    STEPS.forEach(({ far, light }, ring) => {
      for (const p of edge) add([middle[0] + (p[0] - middle[0]) * far, middle[1] + (p[1] - middle[1]) * far], BULGE * (1 - far ** 4), light);
      const [inner, outer] = [first + 1 + (ring - 1) * n, first + 1 + ring * n];
      for (let i = 0; i < n; i++) {
        const next = (i + 1) % n;
        if (!ring) index.push(first, outer + next, outer + i);
        else index.push(inner + i, outer + next, outer + i, inner + i, inner + next, outer + next);
      }
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  geo.setIndex(index);
  // Each cell has its own edge, so that the light breaks where two meet.
  geo.computeVertexNormals();
  return geo;
}
