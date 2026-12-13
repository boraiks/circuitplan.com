// How tidy the wiring of every test circuit is, the numbers a change to the placer is weighed by.
// For each circuit in fixtures/circuits and fixtures/stress, on each board it fits on and with
// each kind of wire: the wires by purpose (taps to a rail, links, bridges between the rails, joins
// across their middle, wires from a board beside the breadboard), their length and the longest,
// where two cross seen from above, wires over a chip or a part (a flat one: under a lying part),
// jumper wires on a slant, the bends of the flat wires, parts not lying straight, parts on the
// other side of a chip they are wired to than in the drawing (flow), the columns used, the
// placer's score and the time it took.
// Then how far each capacitor across a chip's supply is from that chip's supply and ground pins,
// and each capacitor from a chip's pin to ground from that pin: along the strips, wires and rails
// between them, in hole pitches.
//
//   node core/test/wiring.ts                    every circuit
//   node core/test/wiring.ts decoupling clock   the circuits whose file name holds one of these
//   --json <file>                               the rows as JSON as well
//   --src <dir>                                 the placer from another copy of core/src

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { lineCrosses, partFootprint } from '../src/bodies.ts';
import type { Footprint } from '../src/bodies.ts';
import { FULL_830, HALF_400, flatLine, pointKey, railSide, rowY, stripKey } from '../src/board.ts';
import type { BoardProfile, Corner, Point } from '../src/board.ts';
import type { Circuit } from '../src/circuit.ts';
import { bodyOf } from '../src/packages.ts';
import type { Placement, PlacedJumper, WireStyle } from '../src/place.ts';
import { supplyCapacitors } from '../src/place.ts';
import { createCatalog } from '../src/catalog.ts';
import { loadCatalogEntries } from './helpers.ts';

type Catalog = ReturnType<typeof createCatalog>;
type Place = (c: Circuit, catalog: Catalog, board: BoardProfile, options: { wires: WireStyle }) => Placement;

export interface Row {
  name: string;
  board: string;
  wires: WireStyle;
  noFlat: boolean;
  purposes: Record<string, number>;
  count: number;
  length: number;
  longest: number;
  crossings: number;
  overChip: number;
  overPart: number;
  slanted: number;
  bends: number;
  mostBends: number;
  winding: number;
  notStraight: number;
  // Parts on the other side of a chip they are wired to than in the drawing.
  againstDrawing: number;
  columns: number;
  score: number;
  ms: number;
  // Each capacitor across a chip's supply or from a chip's pin to ground: how far each leg is from
  // the chip's pin on its net.
  capacitors: { ref: string; chip?: string; across: boolean; legs: (number | null)[] }[];
}

const lineOf = (j: PlacedJumper): Corner[] => flatLine(j.from, j.path ?? [], j.to);
const lengthOf = (line: Corner[]): number => line.slice(1).reduce((sum, c, i) => sum + Math.hypot(c.col - line[i].col, c.y - line[i].y), 0);

const orient = (a: Corner, b: Corner, c: Corner): number => Math.sign((b.col - a.col) * (c.y - a.y) - (b.y - a.y) * (c.col - a.col));
// Two pieces that cross each other, not just touch.
const cross = (a: Corner, b: Corner, c: Corner, d: Corner): boolean => orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;

export function crossingsOf(jumpers: readonly PlacedJumper[]): number {
  const lines = jumpers.map(lineOf);
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    for (let k = i + 1; k < lines.length; k++) {
      for (let s = 1; s < lines[i].length; s++) {
        for (let t = 1; t < lines[k].length; t++) if (cross(lines[i][s - 1], lines[i][s], lines[k][t - 1], lines[k][t])) count++;
      }
    }
  }
  return count;
}

// Whether a wire passes over (or, a flat one, under) one of these bodies, away from its own ends.
function overAny(j: PlacedJumper, bodies: readonly Footprint[]): boolean {
  const line = lineOf(j);
  const [first, last] = [line[0], line[line.length - 1]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const len = Math.hypot(b.col - a.col, b.y - a.y);
    for (let t = 0; t <= len; t += 0.1) {
      const x = a.col + ((b.col - a.col) * t) / (len || 1);
      const y = a.y + ((b.y - a.y) * t) / (len || 1);
      if (Math.hypot(x - first.col, y - first.y) < 0.5 || Math.hypot(x - last.col, y - last.y) < 0.5) continue;
      if (bodies.some((fp) => lineCrosses(fp, x, y, x, y))) return true;
    }
  }
  return false;
}

// How far apart two points are along what conducts between them: up and down a strip, along a
// rail (on one side of its break), along a wire. Undefined if nothing joins them.
export function pathLength(p: Placement, from: Point, to: Point): number | undefined {
  const board = p.board;
  const points = new Map<string, Point>();
  const add = (pt: Point) => points.set(pointKey(pt), pt);
  for (const ic of p.ics) ic.pins.forEach((x) => add(x.hole));
  for (const part of p.parts) part.legs.forEach((l) => add(l.hole));
  for (const j of p.jumpers) [j.from, j.to].forEach(add);
  [from, to].forEach(add);
  const node = (pt: Point): string => (pt.kind === 'hole' ? stripKey(pt) : pt.kind === 'rail' ? `${pt.rail}:${board.splitRails ? railSide(board, pt.col) : ''}` : pointKey(pt));
  const groups = new Map<string, Point[]>();
  for (const pt of points.values()) groups.set(node(pt), [...(groups.get(node(pt)) ?? []), pt]);
  const edges = new Map<string, [string, number][]>();
  const edge = (a: string, b: string, d: number) => {
    edges.set(a, [...(edges.get(a) ?? []), [b, d]]);
    edges.set(b, [...(edges.get(b) ?? []), [a, d]]);
  };
  for (const pts of groups.values()) {
    for (let i = 0; i < pts.length; i++) {
      for (let k = i + 1; k < pts.length; k++) {
        const [a, b] = [pts[i], pts[k]];
        const d = a.kind === 'hole' && b.kind === 'hole' ? Math.abs(rowY(a.row) - rowY(b.row)) : Math.abs(a.col - b.col);
        edge(pointKey(a), pointKey(b), d);
      }
    }
  }
  for (const j of p.jumpers) edge(pointKey(j.from), pointKey(j.to), lengthOf(lineOf(j)));
  const best = new Map<string, number>([[pointKey(from), 0]]);
  const open = new Set([pointKey(from)]);
  while (open.size) {
    let here = '';
    for (const k of open) if (!here || best.get(k)! < best.get(here)!) here = k;
    open.delete(here);
    if (here === pointKey(to)) return best.get(here);
    for (const [next, d] of edges.get(here) ?? []) {
      const cost = best.get(here)! + d;
      if (cost < (best.get(next) ?? Infinity)) {
        best.set(next, cost);
        open.add(next);
      }
    }
  }
  return undefined;
}

// The capacitors measured: those across a chip's supply, and those from a chip's pin to ground.
function capacitorDistances(circuit: Circuit, catalog: Catalog, p: Placement): Row['capacitors'] {
  const netOf = new Map(circuit.nets.flatMap((n) => n.pins.map((pin) => [pin, n.name] as const)));
  const across = supplyCapacitors(circuit, catalog);
  const grounds = new Set(circuit.supplies.filter((s) => s.volts === 0).map((s) => s.net));
  const out: Row['capacitors'] = [];
  for (const part of p.parts.filter((x) => x.kind === 'capacitor' || x.kind === 'capacitor-polarized')) {
    const nets = part.legs.map((l) => netOf.get(`${part.ref}.${l.pin}`));
    const pinsOn = (ref: string, net: string | undefined, power: boolean) => {
      const ic = p.ics.find((x) => x.ref === ref)!;
      const types = new Map(catalog.entry(ic.part)!.pins.map((x) => [x.name, x.type]));
      return ic.pins.filter((x) => netOf.get(`${ref}.${x.name}`) === net && (!power || ['supply', 'negative-supply', 'ground'].includes(types.get(x.name)!)));
    };
    const nearest = (from: Point, pins: { hole: Point }[]) => (pins.length ? Math.min(...pins.map((x) => pathLength(p, from, x.hole) ?? Infinity)) : null);
    if (across.has(part.ref)) {
      const chip = across.get(part.ref);
      const legs = part.legs.map((l, i) => (chip ? nearest(l.hole, pinsOn(chip, nets[i], true)) : null));
      out.push({ ref: part.ref, ...(chip ? { chip } : {}), across: true, legs });
      continue;
    }
    // From a chip's pin to ground: the other leg's net has a chip pin on it.
    const g = nets.findIndex((n) => n !== undefined && grounds.has(n));
    if (g < 0) continue;
    const signal = nets[1 - g];
    const ic = p.ics.find((x) => x.pins.some((pin) => netOf.get(`${x.ref}.${pin.name}`) === signal));
    if (!ic) continue;
    const legs = part.legs.map((l, i) => (i === g ? null : nearest(l.hole, pinsOn(ic.ref, signal, false))));
    out.push({ ref: part.ref, chip: ic.ref, across: false, legs });
  }
  return out;
}

function againstDrawing(circuit: Circuit, p: Placement): number {
  const x = (ref: string) => circuit.layout?.parts[ref]?.x;
  const supplies = new Set(circuit.supplies.map((s) => s.net));
  const netOf = new Map(circuit.nets.flatMap((n) => n.pins.map((pin) => [pin, n.name] as const)));
  let count = 0;
  for (const part of p.parts) {
    const px = x(part.ref);
    if (px === undefined) continue;
    const nets = part.legs.map((l) => netOf.get(`${part.ref}.${l.pin}`)).filter((n) => n && !supplies.has(n));
    const at = (part.legs[0].hole.col + part.legs[1].hole.col) / 2;
    for (const ic of p.ics) {
      const cx = x(ic.ref);
      if (cx === undefined || cx === px || !ic.pins.some((pin) => nets.includes(netOf.get(`${ic.ref}.${pin.name}`)))) continue;
      const cols = ic.pins.map((pin) => pin.hole.col);
      if ((px < cx && at > Math.max(...cols)) || (px > cx && at < Math.min(...cols))) count++;
    }
  }
  return count;
}

export function measure(circuit: Circuit, catalog: Catalog, p: Placement, name: string, ms: number, score: number): Row {
  const purposes: Record<string, number> = {};
  for (const j of p.jumpers) purposes[j.purpose] = (purposes[j.purpose] ?? 0) + 1;
  const lengths = p.jumpers.map((j) => lengthOf(lineOf(j)));
  const chips = p.ics.filter((ic) => ic.package.type === 'DIP' || ic.package.type === 'SOIC').map((ic) => bodyOf(ic.package, ic.startCol));
  const others = [
    ...p.ics.filter((ic) => ic.package.type !== 'DIP' && ic.package.type !== 'SOIC').map((ic) => bodyOf(ic.package, ic.startCol)),
    ...p.parts.flatMap((x) => partFootprint(x.kind, x.legs[0].hole, x.legs[1].hole) ?? []),
  ];
  const flat = p.jumpers.filter((j) => j.path && j.purpose !== 'rail-join');
  const bends = flat.map((j) => j.path!.length);
  const cols = [
    ...p.ics.flatMap((ic) => ic.pins.map((x) => x.hole.col)),
    ...p.parts.flatMap((x) => x.legs.map((l) => l.hole.col)),
    ...p.jumpers.flatMap((j) => [j.from, j.to]).flatMap((e) => (e.kind === 'hole' ? [e.col] : [])),
  ];
  return {
    name,
    board: p.board.id,
    wires: p.wires ?? 'jumper',
    noFlat: !!p.noFlat,
    purposes,
    count: p.jumpers.length,
    length: lengths.reduce((a, b) => a + b, 0),
    longest: Math.max(0, ...lengths),
    crossings: crossingsOf(p.jumpers),
    overChip: p.jumpers.filter((j) => overAny(j, chips)).length,
    overPart: p.jumpers.filter((j) => overAny(j, others)).length,
    slanted: p.jumpers.filter((j) => !j.path && j.purpose !== 'board' && j.from.col !== j.to.col && lineOf(j)[0].y !== lineOf(j)[1].y).length,
    bends: bends.reduce((a, b) => a + b, 0),
    mostBends: Math.max(0, ...bends),
    winding: bends.filter((b) => b > 2).length,
    notStraight: p.parts.filter((x) => x.legs[0].hole.row !== x.legs[1].hole.row && x.legs[0].hole.col !== x.legs[1].hole.col).length,
    againstDrawing: againstDrawing(circuit, p),
    columns: cols.length ? Math.max(...cols) - Math.min(...cols) + 1 : 0,
    score,
    ms,
    capacitors: capacitorDistances(circuit, catalog, p),
  };
}

const fixtures = (): [string, Circuit][] =>
  ['circuits', 'stress'].flatMap((d) => {
    const dir = new URL(`../../fixtures/${d}/`, import.meta.url);
    return readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'shorted-part.json')
      .map((f): [string, Circuit] => [`${d === 'stress' ? 'stress/' : ''}${f.replace('.json', '')}`, JSON.parse(readFileSync(new URL(f, dir), 'utf8'))]);
  });

const fixed = (n: number, digits = 0): string => n.toFixed(digits);

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const option = (flag: string): string | undefined => {
    const i = args.indexOf(flag);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const json = option('--json');
  const src = option('--src');
  const base = src ? pathToFileURL(`${src.replace(/[\\/]$/, '')}/`).href : new URL('../src/', import.meta.url).href;
  const placer = await import(new URL('place.ts', base).href);
  const catalogs = await import(new URL('catalog.ts', base).href);
  const catalog: Catalog = catalogs.createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const place: Place = placer.placeCircuit;
  const rows: Row[] = [];
  for (const [name, circuit] of fixtures().filter(([n]) => !args.length || args.some((a) => n.includes(a)))) {
    for (const board of [FULL_830, HALF_400]) {
      for (const wires of ['jumper', 'flat'] as const) {
        const start = performance.now();
        let p: Placement;
        try {
          p = place(circuit, catalog, board, { wires });
        } catch (e) {
          if ((e as { code?: string }).code === 'NO_ROOM') continue;
          throw e;
        }
        const ms = performance.now() - start;
        rows.push(measure(circuit, catalog, p, name, ms, placer.scorePlacement(p)));
      }
    }
  }
  const head = ['circuit', 'board', 'wires', 'tap', 'link', 'brdg', 'join', 'brd', 'n', 'len', 'max', 'cross', 'oChip', 'oPart', 'slant', 'bends', 'most', '>2', 'bent', 'flow', 'cols', 'score', 'ms'];
  const table = rows.map((r) => [
    r.name,
    r.board === FULL_830.id ? 'full' : 'half',
    r.noFlat ? 'flat:none' : r.wires,
    ...['rail-tap', 'link', 'rail-bridge', 'rail-join', 'board'].map((k) => String(r.purposes[k] ?? 0)),
    String(r.count),
    fixed(r.length),
    fixed(r.longest, 1),
    String(r.crossings),
    String(r.overChip),
    String(r.overPart),
    String(r.slanted),
    String(r.bends),
    String(r.mostBends),
    String(r.winding),
    String(r.notStraight),
    String(r.againstDrawing),
    String(r.columns),
    fixed(r.score),
    fixed(r.ms),
  ]);
  const sum = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
  table.push([
    'total',
    '',
    '',
    ...['rail-tap', 'link', 'rail-bridge', 'rail-join', 'board'].map((k) => String(sum((r) => r.purposes[k] ?? 0))),
    String(sum((r) => r.count)),
    fixed(sum((r) => r.length)),
    fixed(Math.max(...rows.map((r) => r.longest)), 1),
    String(sum((r) => r.crossings)),
    String(sum((r) => r.overChip)),
    String(sum((r) => r.overPart)),
    String(sum((r) => r.slanted)),
    String(sum((r) => r.bends)),
    String(Math.max(...rows.map((r) => r.mostBends))),
    String(sum((r) => r.winding)),
    String(sum((r) => r.notStraight)),
    String(sum((r) => r.againstDrawing)),
    String(sum((r) => r.columns)),
    fixed(sum((r) => r.score)),
    fixed(sum((r) => r.ms)),
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...table.map((t) => t[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => (i < 3 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join(' ');
  console.log(line(head));
  for (const t of table) console.log(line(t));
  console.log('\nCapacitors: leg distances to the chip pin on its net (- for a leg on ground with no chip pin to go to)');
  for (const r of rows) {
    if (!r.capacitors.length) continue;
    const caps = r.capacitors.map((c) => `${c.ref}${c.across ? '*' : ''}>${c.chip ?? 'supply'} ${c.legs.map((d) => (d === null ? '-' : fixed(d, 1))).join('/')}`);
    console.log(`${r.name} ${r.board === FULL_830.id ? 'full' : 'half'} ${r.noFlat ? 'flat:none' : r.wires}: ${caps.join(', ')}`);
  }
  console.log('* across the supply');
  if (json) writeFileSync(json, JSON.stringify(rows, null, 1));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
