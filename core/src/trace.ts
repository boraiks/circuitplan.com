// Which wires the ink of a schematic photo draws between its parts. The parts are boxes (from the
// reading, or an annotation); the ink between them is cut into wires, and each wire that touches a
// part's box is one of that part's exits. Where two lines cross without a dot, with or without a
// little bridge over the other, they go straight across; a dot, or a line ending on another, joins.
// The ink can't say which exit is which leg: each part's legs are matched to its exits as agrees
// best with the netlist being checked, so the ink witnesses which legs a wire joins.

import { grow, label } from './ink.ts';
import type { Ink } from './ink.ts';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Symbols {
  // Each part's symbol by ref; a chip drawn in pieces has a box for each piece.
  parts: Map<string, Box[]>;
  // Ground symbols: all one node.
  grounds?: Box[];
  // Supply symbols with no wire between them, by name: each name one node.
  rails?: { name: string; box: Box }[];
  // Labels and values written by the wires.
  texts?: Box[];
  // Symbols that are no part of the circuit (a meter): no wire either.
  others?: Box[];
  // Crossings known from elsewhere (an annotation): the wires go straight across.
  crossings?: Box[];
}

export type JunctionKind = 'crossing' | 'dot' | 'joint' | 'unclear';

export interface Junction {
  x: number;
  y: number;
  arms: number;
  kind: JunctionKind;
  // How thick the ink is there, against half a stroke.
  thick: number;
}

// Where a stroke ends, and which way it points out of itself.
interface End {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export type Side = 'left' | 'right' | 'top' | 'bottom';

// Where a wire leaves a part's box: the side, and how far along it (0 at the top or left end).
export interface Spot {
  wire: number;
  side: Side;
  along: number;
}

export interface Traced {
  // Which wires leave each part, by ref.
  exits: Map<string, Set<number>>;
  // Where they leave it, for parts drawn as one box.
  spots: Map<string, Spot[]>;
  junctions: Junction[];
  // Each ink pixel's wire (0 for none), for drawing.
  wires: Int32Array;
  // How wide a stroke is, in pixels.
  stroke: number;
}

export interface TraceOptions {
  // Gaps up to twice this wide are closed.
  bridge?: number;
  // How far from a box its exits are looked for.
  ring?: number;
  // How much wider than its box a symbol is masked.
  cut?: number;
  // Ink pieces smaller than this are specks.
  minArea?: number;
  // Look for crossings in the ink itself.
  findCrossings?: boolean;
  // Close gaps where a stroke stops short: two ends facing each other, and (with `bodyLinks`) an
  // end facing the side of another line.
  linkGaps?: boolean;
  bodyLinks?: boolean;
  // A junction this much thicker than a stroke is a dot.
  dot?: number;
}

export function traceWires(ink: Ink, symbols: Symbols, options: TraceOptions = {}): Traced {
  const { width: w, height: h } = ink;
  const bridge = options.bridge ?? 2;
  const ring = options.ring ?? 7;
  const cut = options.cut ?? 2;
  const m = ink.mask.slice();
  const clip = (b: Box, e: number) => [Math.max(0, Math.floor(b.x0 - e)), Math.max(0, Math.floor(b.y0 - e)), Math.min(w, Math.ceil(b.x1 + e)), Math.min(h, Math.ceil(b.y1 + e))];
  const clear = (b: Box, e: number) => {
    const [x0, y0, x1, y1] = clip(b, e);
    for (let y = y0; y < y1; y++) m.fill(0, y * w + x0, y * w + x1);
  };
  for (const b of symbols.others ?? []) clear(b, cut);
  {
    const { labels, count } = label(m, w, h, false);
    const area = new Uint32Array(count + 1);
    for (let i = 0; i < labels.length; i++) area[labels[i]]++;
    for (let i = 0; i < labels.length; i++) if (labels[i] && area[labels[i]] < (options.minArea ?? 40)) m[i] = 0;
  }
  for (const b of symbols.texts ?? []) clear(b, 1);
  const owners: { owner: string; box: Box }[] = [
    ...[...symbols.parts].flatMap(([ref, boxes]) => boxes.map((box) => ({ owner: ref, box }))),
    ...(symbols.grounds ?? []).map((box) => ({ owner: '#GND', box })),
    ...(symbols.rails ?? []).map(({ name, box }) => ({ owner: `#RAIL ${name}`, box })),
  ];
  for (const { box } of owners) clear(box, cut);
  for (const b of symbols.crossings ?? []) clear(b, bridge + 2);

  const found = findJunctions(m, w, h, bridge, options.dot ?? 1.9, options.findCrossings !== false);
  for (const c of found.cuts) for (const i of c.pixels) m[i] = 0;
  // A line drawn in two strokes with a little gap between them is one wire; so is one that ends
  // just short of another, or on both sides of a label written over it.
  if (options.linkGaps !== false) {
    const boxes = owners.map(({ box }) => clip(box, cut + ring + 2));
    const texts = (symbols.texts ?? []).map((b) => clip(b, 2));
    for (const [ax, ay, bx, by] of linkGaps(found.ends, m, w, h, found.stroke, boxes, texts, options.bodyLinks !== false)) {
      const t = Math.max(2, Math.round(found.stroke));
      const n = Math.ceil(Math.hypot(bx - ax, by - ay));
      for (let k = 0; k <= n; k++) {
        const x = Math.round(ax + ((bx - ax) * k) / Math.max(1, n));
        const y = Math.round(ay + ((by - ay) * k) / Math.max(1, n));
        for (let dy = -(t >> 1); dy < t - (t >> 1); dy++) for (let dx = -(t >> 1); dx < t - (t >> 1); dx++) if (x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h) m[(y + dy) * w + x + dx] = 1;
      }
    }
  }
  let grown = m;
  for (let k = 0; k < bridge; k++) grown = grow(grown, w, h);
  for (const c of found.cuts) for (const i of c.disc) grown[i] = 0;
  const { labels, count } = label(grown, w, h, false);
  for (let i = 0; i < labels.length; i++) if (!m[i]) labels[i] = 0;
  const parent = Int32Array.from({ length: count + 1 }, (_, i) => i);
  const find = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  const join = (a: number, b: number) => {
    if (a && b) parent[find(a)] = find(b);
  };
  const labelsIn = (x0: number, y0: number, x1: number, y1: number) => {
    const out = new Set<number>();
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) if (labels[y * w + x]) out.add(labels[y * w + x]);
    return out;
  };
  // A known crossing: the pieces on opposite sides of its box are one wire.
  for (const b of symbols.crossings ?? []) {
    const [x0, y0, x1, y1] = clip(b, bridge + 2);
    const d = ring + 8;
    const sides = [labelsIn(x0 - d, y0, x0, y1), labelsIn(x1, y0, x1 + d, y1), labelsIn(x0, y0 - d, x1, y0), labelsIn(x0, y1, x1, y1 + d)];
    for (const [a, c] of [[0, 1], [2, 3]]) for (const p of sides[a]) for (const q of sides[c]) join(p, q);
  }
  // A crossing found in the ink: each arm goes on in the one across from it.
  for (const c of found.cuts) {
    const at = c.ends.map(([x, y]) => [...labelsIn(x - 1, y - 1, x + 2, y + 2)][0] ?? 0);
    for (const [a, b] of c.pairs) join(at[a], at[b]);
  }

  // Each pixel near the symbols belongs to the nearest box only, so symbols side by side share no
  // exit.
  const rects = owners.map(({ box }) => clip(box, cut));
  const away = (r: number[], x: number, y: number) => Math.hypot(x < r[0] ? r[0] - x : x >= r[2] ? x - r[2] + 1 : 0, y < r[1] ? r[1] - y : y >= r[3] ? y - r[3] + 1 : 0);
  const exitsOf = new Map<string, Set<number>>();
  const touches = new Map<string, { v: number; x: number; y: number; r: number[] }[]>();
  owners.forEach(({ owner }, k) => {
    const r = rects[k];
    const near = rects.flatMap((o, j) => (j !== k && o[0] < r[2] + 2 * ring && o[2] > r[0] - 2 * ring && o[1] < r[3] + 2 * ring && o[3] > r[1] - 2 * ring ? [j] : []));
    const set = exitsOf.get(owner) ?? new Set<number>();
    const mine: { v: number; x: number; y: number; r: number[] }[] = [];
    for (let y = Math.max(0, r[1] - ring); y < Math.min(h, r[3] + ring); y++) {
      for (let x = Math.max(0, r[0] - ring); x < Math.min(w, r[2] + ring); x++) {
        const v = labels[y * w + x];
        if (!v) continue;
        const d = away(r, x, y);
        if (d > ring || near.some((j) => away(rects[j], x, y) < d || (away(rects[j], x, y) === d && j < k))) continue;
        set.add(v);
        mine.push({ v, x, y, r });
      }
    }
    exitsOf.set(owner, set);
    touches.set(owner, [...(touches.get(owner) ?? []), ...mine]);
  });
  // All ground symbols are one node, and the supply symbols of one name another; they are no parts.
  for (const [owner, set] of exitsOf) {
    if (!owner.startsWith('#')) continue;
    const list = [...set];
    for (const v of list.slice(1)) join(v, list[0]);
  }
  const exits = new Map<string, Set<number>>();
  for (const [owner, set] of exitsOf) if (!owner.startsWith('#')) exits.set(owner, new Set([...set].map(find)));
  for (let i = 0; i < labels.length; i++) if (labels[i]) labels[i] = find(labels[i]);
  // Where each wire touches a part drawn as one box: the pixels of one wire around the box, in
  // pieces apart from each other, each piece one spot.
  const spots = new Map<string, Spot[]>();
  for (const [ref, boxes] of symbols.parts) {
    if (boxes.length !== 1) continue;
    const list = touches.get(ref) ?? [];
    const seen = new Set<number>();
    const out: Spot[] = [];
    list.forEach((t, k) => {
      if (seen.has(k)) return;
      const piece = [k];
      seen.add(k);
      for (let q = 0; q < piece.length; q++) {
        const a = list[piece[q]];
        list.forEach((b, j) => {
          if (!seen.has(j) && b.v === a.v && Math.abs(b.x - a.x) <= 2 && Math.abs(b.y - a.y) <= 2) {
            seen.add(j);
            piece.push(j);
          }
        });
      }
      if (piece.length < 3) return;
      const x = piece.reduce((s, j) => s + list[j].x, 0) / piece.length;
      const y = piece.reduce((s, j) => s + list[j].y, 0) / piece.length;
      const r = t.r;
      const outside: [Side, number][] = [['left', r[0] - x], ['right', x - r[2]], ['top', r[1] - y], ['bottom', y - r[3]]];
      const side = outside.sort((a, b) => b[1] - a[1])[0][0];
      const along = side === 'left' || side === 'right' ? (y - r[1]) / Math.max(1, r[3] - r[1]) : (x - r[0]) / Math.max(1, r[2] - r[0]);
      out.push({ wire: find(t.v), side, along: Math.min(1, Math.max(0, along)) });
    });
    spots.set(ref, out);
  }
  return { exits, spots, junctions: found.junctions, wires: labels, stroke: found.stroke };
}

// --- Junctions -----------------------------------------------------------------------------------

interface Cut {
  // Ink taken out where the two lines cross, and the disc it lies in.
  pixels: number[];
  disc: number[];
  // A point on each arm past the cut, and which arms go on in which.
  ends: [number, number][];
  pairs: [number, number][];
}

// Distance from each ink pixel to the paper, by two sweeps.
function distances(m: Uint8Array, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h);
  const far = 1e9;
  for (let i = 0; i < d.length; i++) d[i] = m[i] ? far : 0;
  const s = Math.SQRT2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!d[i]) continue;
      let v = d[i];
      v = Math.min(v, x > 0 ? d[i - 1] + 1 : 1, y > 0 ? d[i - w] + 1 : 1);
      v = Math.min(v, x > 0 && y > 0 ? d[i - w - 1] + s : s, x < w - 1 && y > 0 ? d[i - w + 1] + s : s);
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!d[i]) continue;
      let v = d[i];
      v = Math.min(v, x < w - 1 ? d[i + 1] + 1 : 1, y < h - 1 ? d[i + w] + 1 : 1);
      v = Math.min(v, x < w - 1 && y < h - 1 ? d[i + w + 1] + s : s, x > 0 && y < h - 1 ? d[i + w - 1] + s : s);
      d[i] = v;
    }
  }
  return d;
}

// The middle line of every stroke, one pixel wide (Zhang and Suen's thinning).
function thin(m: Uint8Array, w: number, h: number): Uint8Array {
  const img = m.slice();
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? img[y * w + x] : 0);
  let pixels: number[] = [];
  for (let i = 0; i < img.length; i++) if (img[i]) pixels.push(i);
  for (let changed = true; changed; ) {
    changed = false;
    for (const step of [0, 1]) {
      const gone: number[] = [];
      for (const i of pixels) {
        if (!img[i]) continue;
        const x = i % w;
        const y = (i - x) / w;
        const p = [at(x, y - 1), at(x + 1, y - 1), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1), at(x - 1, y), at(x - 1, y - 1)];
        const b = p.reduce((s, v) => s + v, 0);
        if (b < 2 || b > 6) continue;
        let a = 0;
        for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) a++;
        if (a !== 1) continue;
        if (step === 0 ? p[0] * p[2] * p[4] || p[2] * p[4] * p[6] : p[0] * p[2] * p[6] || p[0] * p[4] * p[6]) continue;
        gone.push(i);
      }
      for (const i of gone) img[i] = 0;
      if (gone.length) changed = true;
    }
    pixels = pixels.filter((i) => img[i]);
  }
  return img;
}

// How wide a stroke is: twice the middle distance to the paper along the middle lines.
function strokeFrom(d: Float32Array, skel: Uint8Array): number {
  const values: number[] = [];
  for (let i = 0; i < skel.length; i++) if (skel[i]) values.push(d[i]);
  if (!values.length) return 3;
  values.sort((a, b) => a - b);
  return Math.max(2, 2 * values[values.length >> 1]);
}

const NEIGHBOURS: [number, number][] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];

// How far apart two directions are, from 0 (the same) to 180 (opposite), in degrees.
const apart = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

function findJunctions(m: Uint8Array, w: number, h: number, bridge: number, dotRatio: number, crossings: boolean): { junctions: Junction[]; cuts: Cut[]; stroke: number; ends: End[] } {
  const d = distances(m, w, h);
  const skel = thin(m, w, h);
  const stroke = strokeFrom(d, skel);
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && skel[y * w + x] === 1;
  // Branch points: middle-line pixels where three or more lines meet.
  const branches: number[] = [];
  for (let i = 0; i < skel.length; i++) {
    if (!skel[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    const p = NEIGHBOURS.map(([dx, dy]) => on(x + dx, y + dy));
    let a = 0;
    for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) a++;
    if (a >= 3) branches.push(i);
  }
  // Branch points close together are one junction: thinning splits a crossing in two.
  const gap = Math.max(3, 1.5 * stroke);
  const parent = branches.map((_, k) => k);
  const find = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  const cells = new Map<string, number[]>();
  const cell = (x: number, y: number) => `${Math.floor(x / gap)},${Math.floor(y / gap)}`;
  branches.forEach((i, k) => {
    const x = i % w;
    const y = (i - x) / w;
    for (let cx = -1; cx <= 1; cx++) {
      for (let cy = -1; cy <= 1; cy++) {
        for (const j of cells.get(cell(x + cx * gap, y + cy * gap)) ?? []) {
          const xj = branches[j] % w;
          const yj = (branches[j] - xj) / w;
          if (Math.hypot(x - xj, y - yj) <= gap) parent[find(k)] = find(j);
        }
      }
    }
    const key = cell(x, y);
    cells.set(key, [...(cells.get(key) ?? []), k]);
  });
  const groups = new Map<number, number[]>();
  branches.forEach((i, k) => groups.set(find(k), [...(groups.get(find(k)) ?? []), i]));

  const junctions: Junction[] = [];
  const cuts: Cut[] = [];
  for (const members of groups.values()) {
    const xs = members.map((i) => i % w);
    const ys = members.map((i, k) => (i - xs[k]) / w);
    const cx = xs.reduce((s, v) => s + v, 0) / xs.length;
    const cy = ys.reduce((s, v) => s + v, 0) / ys.length;
    const rc = Math.max(...xs.map((x, k) => Math.hypot(x - cx, ys[k] - cy)));
    const r1 = rc + Math.max(5, 1.5 * stroke);
    const far = r1 + 4 * stroke + 14;
    const dist = (i: number) => Math.hypot((i % w) - cx, Math.floor(i / w) - cy);
    // Walk the middle lines out from the junction to a circle around it: each line that reaches
    // the circle is an arm. A short spur doesn't reach it.
    const seen = new Set<number>(members);
    const queue = [...members];
    const rim: number[] = [];
    while (queue.length) {
      const i = queue.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      for (const [dx, dy] of NEIGHBOURS) {
        if (!on(x + dx, y + dy)) continue;
        const j = (y + dy) * w + x + dx;
        if (seen.has(j) || dist(j) > r1) continue;
        seen.add(j);
        if (dist(j) > r1 - 1.5) rim.push(j);
        else queue.push(j);
      }
    }
    // Rim pixels side by side are one arm.
    const arms: number[][] = [];
    for (const i of rim) {
      const touching = arms.filter((arm) => arm.some((j) => Math.abs((j % w) - (i % w)) <= 1 && Math.abs(Math.floor(j / w) - Math.floor(i / w)) <= 1));
      if (!touching.length) arms.push([i]);
      else {
        touching[0].push(i, ...touching.slice(1).flat());
        for (const t of touching.slice(1)) arms.splice(arms.indexOf(t), 1);
      }
    }
    let thickest = 0;
    for (let y = Math.floor(cy - rc - stroke); y <= cy + rc + stroke; y++) {
      for (let x = Math.floor(cx - rc - stroke); x <= cx + rc + stroke; x++) {
        if (x >= 0 && y >= 0 && x < w && y < h && Math.hypot(x - cx, y - cy) <= rc + stroke / 2) thickest = Math.max(thickest, d[y * w + x]);
      }
    }
    const junction: Junction = { x: cx, y: cy, arms: arms.length, kind: 'joint', thick: thickest / (stroke / 2) };
    junctions.push(junction);
    if (!crossings || arms.length !== 4) continue;
    // Each arm followed out along its middle line. Its direction is taken a few strokes out, where
    // a bridge has bent away from the line it touches.
    const walks = arms.map((arm) => {
      const walked = new Set<number>(arm);
      const next = [...arm];
      while (next.length) {
        const i = next.pop()!;
        const x = i % w;
        const y = (i - x) / w;
        for (const [dx, dy] of NEIGHBOURS) {
          if (!on(x + dx, y + dy)) continue;
          const j = (y + dy) * w + x + dx;
          if (walked.has(j) || seen.has(j) || dist(j) < r1 - 1.5 || dist(j) > far) continue;
          walked.add(j);
          next.push(j);
        }
      }
      return [...walked];
    });
    const probe = Math.min(far, r1 + 2 * stroke + 6);
    const angles = walks.map((walk) => {
      const out = walk.reduce((b, i) => (dist(i) <= probe && dist(i) > dist(b) ? i : b), walk[0]);
      return (Math.atan2(Math.floor(out / w) - cy, (out % w) - cx) * 180) / Math.PI;
    });
    const pairings: [number, number][][] = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];
    const scored = pairings.map((p) => ({ p, s: p.reduce((t, [a, b]) => t + apart(angles[a], angles[b]), 0) })).sort((a, b) => b.s - a.s);
    // A bridge: one line goes straight on, the other bends over (or under) it. Where the bridge
    // touches the line the ink is thick, but it is no dot.
    const [first, second] = scored[0].p.map(([a, b]) => apart(angles[a], angles[b])).sort((a, b) => b - a);
    const bridged = first >= 150 && second >= 60 && second <= 130;
    if (thickest >= ((bridged ? dotRatio + 0.7 : dotRatio) * stroke) / 2) {
      junction.kind = 'dot';
      continue;
    }
    if (scored[0].s - scored[1].s < 40) {
      junction.kind = 'unclear';
      continue;
    }
    // The cut must leave the arms apart even after the gaps are bridged: the closer two arms come,
    // the wider it is.
    let closest = 180;
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) closest = Math.min(closest, apart(angles[a], angles[b]));
    const radius = Math.min(far - 3, Math.max(rc + stroke + 1, (stroke + 2 * bridge + 3) / (2 * Math.sin((closest * Math.PI) / 360)) + bridge));
    // A point on each arm just past the cut.
    const ends: [number, number][] = [];
    for (const walk of walks) {
      const past = walk.filter((i) => dist(i) >= radius + 1);
      if (!past.length) break;
      const end = past.reduce((b, i) => (dist(i) < dist(b) ? i : b));
      ends.push([end % w, Math.floor(end / w)]);
    }
    if (ends.length !== 4) {
      junction.kind = 'unclear';
      continue;
    }
    // Take out the ink of the crossing itself, and nothing else that lies in the disc.
    const disc: number[] = [];
    const pixels: number[] = [];
    const inside = new Set<number>();
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(h - 1, cy + radius); y++) {
      for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(w - 1, cx + radius); x++) {
        if (Math.hypot(x - cx, y - cy) <= radius) {
          disc.push(y * w + x);
          inside.add(y * w + x);
        }
      }
    }
    const start = members.filter((i) => m[i]);
    const flood = [...start];
    const taken = new Set<number>(start);
    while (flood.length) {
      const i = flood.pop()!;
      pixels.push(i);
      const x = i % w;
      const y = (i - x) / w;
      for (const [dx, dy] of NEIGHBOURS) {
        const j = (y + dy) * w + x + dx;
        if (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h || taken.has(j) || !inside.has(j) || !m[j]) continue;
        taken.add(j);
        flood.push(j);
      }
    }
    junction.kind = 'crossing';
    cuts.push({ pixels, disc: disc.filter((i) => taken.has(i) || !m[i]), ends, pairs: scored[0].p });
  }
  return { junctions, cuts, stroke, ends: strokeEnds(skel, w, h, stroke) };
}

// The ends of the strokes: middle-line pixels with one neighbour, each with the way it points,
// from a few strokes' length back along its line.
function strokeEnds(skel: Uint8Array, w: number, h: number, stroke: number): End[] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && skel[y * w + x] === 1;
  const around = (x: number, y: number) => NEIGHBOURS.filter(([dx, dy]) => on(x + dx, y + dy)).map(([dx, dy]) => [x + dx, y + dy]);
  const back = Math.max(6, Math.round(3 * stroke));
  const ends: End[] = [];
  for (let i = 0; i < skel.length; i++) {
    if (!skel[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (around(x, y).length !== 1) continue;
    let [px, py] = [x, y];
    const walked = new Set<number>([i]);
    for (let k = 0; k < back; k++) {
      const next = around(px, py).filter(([nx, ny]) => !walked.has(ny * w + nx));
      if (next.length !== 1) break;
      [px, py] = next[0];
      walked.add(py * w + px);
    }
    const len = Math.hypot(x - px, y - py);
    if (len < 3) continue;
    ends.push({ x, y, dx: (x - px) / len, dy: (y - py) / len });
  }
  return ends;
}

// Which gaps to close, as segments from one point to another. Two ends facing each other close
// enough are joined, nearest first, also farther apart where a label lies between them; then an
// end left over that points at another line close by is joined to it. Ends at a part's box are its
// exits and are left alone, and nothing is joined across a box.
function linkGaps(ends: End[], m: Uint8Array, w: number, h: number, stroke: number, boxes: number[][], texts: number[][], body: boolean): [number, number, number, number][] {
  const inside = (r: number[], x: number, y: number) => x >= r[0] && x < r[2] && y >= r[1] && y < r[3];
  const free = ends.filter((e) => m[e.y * w + e.x] && !boxes.some((r) => inside(r, e.x, e.y)));
  const { labels } = label(m, w, h, true);
  const reach = 4 * stroke;
  const cosine = (e: End, x: number, y: number) => ((x - e.x) * e.dx + (y - e.y) * e.dy) / Math.max(1e-9, Math.hypot(x - e.x, y - e.y));
  const crosses = (r: number[], ax: number, ay: number, bx: number, by: number) => {
    for (let t = 0; t <= 1; t += 0.02) if (inside(r, ax + (bx - ax) * t, ay + (by - ay) * t)) return true;
    return false;
  };
  const pairs: { a: number; b: number; d: number }[] = [];
  for (let a = 0; a < free.length; a++) {
    for (let b = a + 1; b < free.length; b++) {
      const A = free[a];
      const B = free[b];
      const d = Math.hypot(A.x - B.x, A.y - B.y);
      if (d > 250 || labels[A.y * w + A.x] === labels[B.y * w + B.x]) continue;
      const overLabel = d > reach && texts.some((r) => crosses(r, A.x, A.y, B.x, B.y));
      if (d > reach && !overLabel) continue;
      const limit = overLabel ? Math.cos(Math.PI / 9) : Math.cos((35 * Math.PI) / 180);
      if (cosine(A, B.x, B.y) < limit || cosine(B, A.x, A.y) < limit) continue;
      if (boxes.some((r) => crosses(r, A.x, A.y, B.x, B.y))) continue;
      pairs.push({ a, b, d });
    }
  }
  const used = new Set<number>();
  const out: [number, number, number, number][] = [];
  for (const { a, b } of pairs.sort((p, q) => p.d - q.d)) {
    if (used.has(a) || used.has(b)) continue;
    used.add(a);
    used.add(b);
    out.push([free[a].x, free[a].y, free[b].x, free[b].y]);
  }
  if (!body) return out;
  free.forEach((e, k) => {
    if (used.has(k)) return;
    const own = labels[e.y * w + e.x];
    for (let t = 1.5; t <= 3 * stroke; t += 0.5) {
      const x = Math.round(e.x + e.dx * t);
      const y = Math.round(e.y + e.dy * t);
      if (x < 0 || y < 0 || x >= w || y >= h || boxes.some((r) => inside(r, x, y))) return;
      const v = labels[y * w + x];
      if (!v) continue;
      if (v !== own) out.push([e.x, e.y, x, y]);
      return;
    }
  });
  return out;
}

// --- Legs ----------------------------------------------------------------------------------------

// The pairs of rows and columns that make the greatest total (each row and column used at most
// once), by the Hungarian method.
export function bestPairs(score: number[][]): [number, number][] {
  const rows = score.length;
  const cols = rows ? score[0].length : 0;
  if (!rows || !cols) return [];
  if (rows > cols) return bestPairs(score[0].map((_, j) => score.map((r) => r[j]))).map(([a, b]) => [b, a]);
  const cost = (i: number, j: number) => -score[i - 1][j - 1];
  const u = new Float64Array(rows + 1);
  const v = new Float64Array(cols + 1);
  const p = new Int32Array(cols + 1);
  const way = new Int32Array(cols + 1);
  for (let i = 1; i <= rows; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(cols + 1).fill(Infinity);
    const used = new Uint8Array(cols + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= cols; j++) {
        if (used[j]) continue;
        const cur = cost(i0, j) - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= cols; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const out: [number, number][] = [];
  for (let j = 1; j <= cols; j++) if (p[j]) out.push([p[j] - 1, j - 1]);
  return out;
}

// Which wires each leg ("R1.2", "U1.TRIG") is on. Where the reading says which pins are drawn on
// which side of a chip, a pin takes the wire that leaves that side at about its place. Otherwise
// the ink can't tell the legs apart, and they are matched to the exits as agrees best with `nets`:
// a leg goes to the exit whose wire reaches the parts the netlist joins it to. The two or three
// legs of a small part take one exit each, so that one leg fixed tells the other; a chip's leg
// takes an exit only where one agrees best, as two of its pins may share a wire. A leg the ink
// tells nothing about gets no wires. A leg's wires are one node.
export function legWires(nets: string[][], exits: Map<string, Set<number>>, layout: { spots?: Map<string, Spot[]>; sides?: Record<string, Partial<Record<Side, string[]>>> } = {}): Map<string, Set<number>> {
  const partOf = (pin: string) => pin.slice(0, pin.indexOf('.'));
  const pins = [...new Set(nets.flat())].sort();
  const partners = new Map<string, Set<string>>();
  for (const net of nets) for (const p of net) partners.set(p, new Set([...(partners.get(p) ?? []), ...net.map(partOf).filter((r) => r !== partOf(p))]));
  const reaches = new Map<number, Set<string>>();
  for (const [ref, set] of exits) for (const e of set) reaches.set(e, new Set([...(reaches.get(e) ?? []), ref]));
  const out = new Map<string, Set<number>>();
  for (const ref of [...new Set(pins.map(partOf))]) {
    const legs = pins.filter((p) => partOf(p) === ref);
    const es = [...(exits.get(ref) ?? [])].sort((a, b) => a - b);
    for (const l of legs) out.set(l, new Set());
    if (!es.length) continue;
    const agreement = (l: string, e: number) => [...(partners.get(l) ?? [])].filter((r) => r !== ref && reaches.get(e)!.has(r)).length;
    // By where the pins are drawn.
    const placed = new Set<string>();
    const sides = layout.sides?.[ref];
    const spots = layout.spots?.get(ref) ?? [];
    if (sides && spots.length) {
      const named = Object.values(sides).flat();
      for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        const list = sides[side] ?? [];
        const here = spots.filter((s) => s.side === side);
        if (!list.length || !here.length) continue;
        const cost = list.map((_, i) => here.map((s) => Math.abs(s.along - (i + 0.5) / list.length)));
        for (const [i, j] of bestPairs(cost.map((r) => r.map((c) => 1 - c)))) {
          const leg = `${ref}.${list[i]}`;
          // A pin named on two sides is drawn twice; where it is isn't clear.
          if (cost[i][j] > 0.3 || named.filter((n) => n === list[i]).length > 1 || !out.has(leg)) continue;
          out.get(leg)!.add(here[j].wire);
          placed.add(leg);
        }
      }
    }
    const rest = legs.filter((l) => !placed.has(l));
    if (legs.length <= 3) {
      const agree = rest.map((l) => es.map((e) => agreement(l, e)));
      const taken = new Set<number>();
      for (const [i, j] of bestPairs(agree)) {
        out.get(rest[i])!.add(es[j]);
        taken.add(j);
      }
      es.forEach((e, j) => {
        if (taken.has(j) || reaches.get(e)!.size < 2) return;
        const column = agree.map((r) => r[j]);
        const i = column.indexOf(Math.max(...column));
        if (column[i] > 0) out.get(rest[i])!.add(e);
      });
    } else {
      // A wire a leg placed by its side already has is explained; the others are looked at first.
      const twice = (leg: string) => !!sides && Object.values(sides).flat().filter((n) => `${ref}.${n}` === leg).length > 1;
      const explained = new Set(legs.filter((l) => placed.has(l)).flatMap((l) => [...out.get(l)!]));
      const pick = (l: string, among: number[]) => {
        const agree = among.map((e) => agreement(l, e));
        const top = Math.max(0, ...agree);
        return top > 0 && agree.filter((a) => a === top).length === 1 ? among[agree.indexOf(top)] : undefined;
      };
      for (const l of rest) {
        if (twice(l)) continue;
        const e = pick(l, es.filter((x) => !explained.has(x))) ?? pick(l, es);
        if (e !== undefined) out.get(l)!.add(e);
      }
      // A pin drawn twice (a 555 with "4" at the top and the bottom) takes the one of its places
      // whose wire no other leg of the chip has.
      if (sides && spots.length) {
        const held = new Set([...legs].flatMap((l) => [...out.get(l)!]));
        for (const side of ['left', 'right', 'top', 'bottom'] as const) {
          for (const [i, name] of (sides[side] ?? []).entries()) {
            const leg = `${ref}.${name}`;
            const twice = Object.values(sides).flat().filter((n) => n === name).length > 1;
            if (!twice || !out.has(leg) || out.get(leg)!.size) continue;
            const places = (['left', 'right', 'top', 'bottom'] as const).flatMap((sd) =>
              (sides[sd] ?? []).flatMap((n, k, list) => {
                if (n !== name) return [];
                const near = spots.filter((s) => s.side === sd).sort((a, b) => Math.abs(a.along - (k + 0.5) / list.length) - Math.abs(b.along - (k + 0.5) / list.length))[0];
                return near && Math.abs(near.along - (k + 0.5) / list.length) <= 0.3 ? [near.wire] : [];
              }),
            );
            const free = [...new Set(places)].filter((wire) => !held.has(wire));
            if (free.length === 1) out.get(leg)!.add(free[0]);
            void i;
          }
        }
      }
    }
  }
  const parent = new Map<number, number>();
  const find = (a: number): number => {
    while (parent.has(a) && parent.get(a) !== a) a = parent.get(a)!;
    return a;
  };
  for (const set of out.values()) {
    const list = [...set];
    for (const e of list.slice(1)) parent.set(find(e), find(list[0]));
  }
  return new Map([...out].map(([pin, set]) => [pin, new Set([...set].map(find))]));
}
