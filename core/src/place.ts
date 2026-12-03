// The placer: turns a checked circuit into holes on a breadboard.
//
// Deterministic (the same circuit always gives the same board). One layout pass:
//   1. supplies go to the rails,
//   2. chips straddle the center channel, pins positioned only through dipPinPosition,
//   3. two-legged parts go wherever they need the fewest extra wires, then each is lifted
//      and put back where it fits best now that all the others are down,
//   4. jumpers join each net's strips, and tie supply strips to their rail.
// That pass runs under a handful of strategies (chip position, part order, preferred rows),
// and the tidiest result wins: fewest and shortest wires, straight rather than diagonal,
// not over the chip or a part, compact.
//
// The result is checked by verifyPlacement, which shares no logic with this file
// beyond the board geometry.

import { GENERIC_PINS } from './circuit.ts';
import type { Circuit, Part, PartKind } from './circuit.ts';
import type { Catalog } from './catalog.ts';
import { bodyOf as packageBody, columnsOf, coveredHoles, pinHole } from './packages.ts';
import type { Package } from './packages.ts';
import { MOUNTS, compareRefs } from './mounting.ts';
import type { Mount } from './mounting.ts';
import {
  BOTTOM_ROWS,
  FULL_830,
  TOP_ROWS,
  halfOf,
  hole,
  holeDistance,
  holesBetween,
  inBounds,
  pointKey,
  railHalf,
  railHole,
  rowY,
  stripKey,
} from './board.ts';
import type { BoardProfile, Half, Hole, Point, RailName, RowLetter } from './board.ts';
import { validateCircuit } from './validate.ts';
import { footprintGap, lineCrosses, partFootprint } from './bodies.ts';
import type { Footprint } from './bodies.ts';

export interface PlacedIc {
  ref: string;
  part: string;
  package: Package;
  value?: string;
  startCol: number;
  pins: { number: number; name: string; hole: Hole }[];
}

export interface PlacedPart {
  ref: string;
  kind: PartKind;
  value?: string;
  legs: { pin: string; hole: Hole }[];
}

export type JumperPurpose = 'rail-bridge' | 'rail-tap' | 'link';

// A rail end means "any hole of that rail next to this column": rails are continuous,
// so the renderer snaps it to the nearest real rail hole.
export interface PlacedJumper {
  id: string;
  net: string;
  purpose: JumperPurpose;
  from: Point;
  to: Point;
}

// Where the bench supply's leads clip on.
export interface SupplyLead {
  net: string;
  volts: number;
  rail: RailName;
}

export interface Placement {
  board: BoardProfile;
  rails: Record<RailName, string | null>;
  supplies: SupplyLead[];
  ics: PlacedIc[];
  parts: PlacedPart[];
  jumpers: PlacedJumper[];
}

export type PlacementErrorCode = 'INVALID_CIRCUIT' | 'UNSUPPORTED_SUPPLIES' | 'UNSUPPORTED_PART' | 'SHORTED_PART' | 'NO_ROOM';

export class PlacementError extends Error {
  code: PlacementErrorCode;
  constructor(code: PlacementErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

// Columns 1-2 stay free for the wires that bridge the top rails to the bottom ones.
const FIRST_PART_COLUMN = 3;
const IC_GAP = 3;

// Layout weights. A wire over the chip is tolerated (a 555's pins 2 and 6 are usually
// joined that way) but costs more than a straight one; an extra wire costs most.
// A wire arching over a part body is in the way of fingers and hides the part; over a
// standing LED or capacitor it has to arch high, so that costs most.
const W = { jumper: 10, length: 1.5, diagonal: 4, overChip: 6, overPart: 3, overBody: 4, overTall: 8, span: 1, width: 0.5, crowd: 3 };

// Bodies closer than this (in pitches) are hard to grab and hide each other's legs.
const ROOMY = 0.5;
// Bodies must never be closer than this.
const MIN_GAP = 0.05;

// Rounds of lifting and re-placing parts. On the test circuits the third round still
// finds better boards and a fifth finds nothing more.
const REFINE_PASSES = 3;

// Vertical positions of the rails, in hole pitches, for wire geometry only.
const RAIL_Y: Record<RailName, number> = { 'top+': -3, 'top-': -2, 'bottom+': 13, 'bottom-': 14 };
const pointY = (p: Point): number => (p.kind === 'hole' ? rowY(p.row) : RAIL_Y[p.rail]);
const pointLength = (a: Point, b: Point): number => Math.hypot(a.col - b.col, pointY(a) - pointY(b));

interface Strategy {
  icStart: number;
  order: 'radial-first' | 'axial-first' | 'by-ref' | 'chip-nets-first';
  rows: readonly RowLetter[];
}

const ROW_ORDERS: readonly (readonly RowLetter[])[] = [
  ['d', 'g', 'c', 'h', 'b', 'i', 'e', 'f'],
  ['e', 'f', 'd', 'g', 'c', 'h', 'b', 'i'],
  ['b', 'i', 'c', 'h', 'd', 'g', 'e', 'f'],
];
const ORDERS: readonly Strategy['order'][] = ['radial-first', 'chip-nets-first', 'axial-first', 'by-ref'];

function assignRails(circuit: Circuit): { rails: Record<RailName, string | null>; supplies: SupplyLead[] } {
  const pos = circuit.supplies.filter((s) => s.volts > 0);
  const gnd = circuit.supplies.filter((s) => s.volts === 0);
  const neg = circuit.supplies.filter((s) => s.volts < 0);
  if (pos.length > 1 || neg.length > 1 || gnd.length !== 1) {
    throw new PlacementError(
      'UNSUPPORTED_SUPPLIES',
      'Supported supplies: one ground, plus at most one positive and one negative supply.',
    );
  }
  const g = gnd[0];
  const p = pos[0];
  const n = neg[0];
  const rails: Record<RailName, string | null> = {
    'top+': p?.net ?? null,
    'top-': g.net,
    'bottom+': n ? n.net : (p?.net ?? null),
    'bottom-': g.net,
  };
  const supplies: SupplyLead[] = [{ net: g.net, volts: 0, rail: 'top-' }];
  if (p) supplies.unshift({ net: p.net, volts: p.volts, rail: 'top+' });
  if (n) supplies.push({ net: n.net, volts: n.volts, rail: 'bottom+' });
  return { rails, supplies };
}

class BoardState {
  board: BoardProfile;
  occupied = new Set<string>();
  covered = new Set<string>();
  stripNet = new Map<string, string | null>();
  netStrips = new Map<string, string[]>();
  // How many leads sit on each strip, so a strip is free again once the last one is lifted.
  stripUsers = new Map<string, number>();
  bodies: Footprint[] = [];
  // Just the two-legged parts, for wires to steer around.
  partBodies: Footprint[] = [];

  constructor(board: BoardProfile) {
    this.board = board;
  }

  isFree(p: Point): boolean {
    const key = pointKey(p);
    return inBounds(this.board, p) && !this.occupied.has(key) && !this.covered.has(key);
  }

  // Rightmost column with anything in it.
  maxCol = FIRST_PART_COLUMN;

  insert(p: Point): void {
    this.occupied.add(pointKey(p));
    if (p.kind === 'hole' && p.col > this.maxCol) this.maxCol = p.col;
  }

  remove(p: Point): void {
    this.occupied.delete(pointKey(p));
  }

  strips(net: string): string[] {
    return this.netStrips.get(net) ?? [];
  }

  assignStrip(key: string, net: string | null): void {
    this.stripUsers.set(key, (this.stripUsers.get(key) ?? 0) + 1);
    if (this.stripNet.has(key)) return;
    this.stripNet.set(key, net);
    if (net !== null) this.netStrips.set(net, [...this.strips(net), key]);
  }

  releaseStrip(key: string): void {
    const users = (this.stripUsers.get(key) ?? 0) - 1;
    if (users > 0) {
      this.stripUsers.set(key, users);
      return;
    }
    this.stripUsers.delete(key);
    const net = this.stripNet.get(key);
    this.stripNet.delete(key);
    if (net) this.netStrips.set(net, this.strips(net).filter((k) => k !== key));
  }
}

// Asked for thousands of times per layout, always for the same few strips.
const parsedStrips = new Map<string, { half: Half; col: number }>();
const parseStrip = (key: string): { half: Half; col: number } => {
  let strip = parsedStrips.get(key);
  if (!strip) {
    const [half, col] = key.split(':');
    strip = { half: half as Half, col: Number(col) };
    parsedStrips.set(key, strip);
  }
  return strip;
};

const lessThan = (a: number[], b: number[]): boolean => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
};

// Does a straight wire between two points pass over a chip body?
function crossesChip(a: Point, b: Point, ics: PlacedIc[]): boolean {
  const ya = pointY(a);
  const yb = pointY(b);
  const mid = (rowY('e') + rowY('f')) / 2;
  if ((ya - mid) * (yb - mid) >= 0) return false;
  const x = a.col + ((b.col - a.col) * (mid - ya)) / (yb - ya);
  return ics.some((ic) => ic.package.type === 'DIP' && x >= ic.startCol - 0.5 && x <= ic.startCol + ic.pins.length / 2 - 0.5);
}

// Things a flat wire would lie on top of: inserted leads and lying part bodies.
function overCount(a: Point, b: Point, isTaken: (key: string) => boolean): number {
  if (a.kind !== 'hole' || b.kind !== 'hole') return 0;
  return (holesBetween(a, b) ?? []).filter((h) => isTaken(pointKey(h))).length;
}

// Part bodies (not chips: crossesChip has those) a wire would arch over.
function bodyCost(a: Point, b: Point, bodies: Footprint[]): number {
  let cost = 0;
  for (const fp of bodies) {
    if (lineCrosses(fp, a.col, pointY(a), b.col, pointY(b))) cost += fp.shape === 'circle' ? W.overTall : W.overBody;
  }
  return cost;
}

function wireCost(a: Point, b: Point, ics: PlacedIc[], isTaken: (key: string) => boolean, bodies: Footprint[]): number {
  const diagonal = a.col !== b.col && pointY(a) !== pointY(b);
  return (
    W.length * pointLength(a, b) +
    (diagonal ? W.diagonal : 0) +
    (crossesChip(a, b, ics) ? W.overChip : 0) +
    W.overPart * overCount(a, b, isTaken) +
    bodyCost(a, b, bodies)
  );
}

// How tidy a finished board is. Lower is better.
export function scorePlacement(p: Placement): number {
  const taken = new Set<string>();
  for (const ic of p.ics) for (const pin of ic.pins) taken.add(pointKey(pin.hole));
  for (const part of p.parts) {
    for (const leg of part.legs) taken.add(pointKey(leg.hole));
    if (MOUNTS[part.kind]?.style === 'axial') {
      for (const h of holesBetween(part.legs[0].hole, part.legs[1].hole) ?? []) taken.add(pointKey(h));
    }
  }
  for (const j of p.jumpers) {
    taken.add(pointKey(j.from));
    taken.add(pointKey(j.to));
  }

  const partBodies = [...p.parts.flatMap((x) => partFootprint(x.kind, x.legs[0].hole, x.legs[1].hole) ?? []), ...p.ics.flatMap((ic) => (ic.package.type === 'DIP' ? [] : [packageBody(ic.package, ic.startCol)]))];
  let score = 0;
  // A bridge between the rails is still one more wire to cut and place, but it runs along the
  // left edge, out of the way, so its length doesn't count.
  for (const j of p.jumpers) {
    score += W.jumper + (j.purpose === 'rail-bridge' ? 0 : wireCost(j.from, j.to, p.ics, (k) => taken.has(k), partBodies));
  }
  for (const part of p.parts) {
    const mount = MOUNTS[part.kind];
    if (mount) score += W.span * Math.abs(holeDistance(part.legs[0].hole, part.legs[1].hole) - mount.preferred);
  }
  const bodies = [
    ...p.ics.map((ic) => packageBody(ic.package, ic.startCol)),
    ...p.parts.flatMap((x) => partFootprint(x.kind, x.legs[0].hole, x.legs[1].hole) ?? []),
  ];
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) if (footprintGap(bodies[i], bodies[j]) < ROOMY) score += W.crowd;
  }
  const cols = [
    ...p.ics.flatMap((ic) => ic.pins.map((x) => x.hole.col)),
    ...p.parts.flatMap((x) => x.legs.map((l) => l.hole.col)),
  ];
  if (cols.length > 0) score += W.width * (Math.max(...cols) - Math.min(...cols));
  return score;
}

function placeWith(circuit: Circuit, catalog: Catalog, board: BoardProfile, strategy: Strategy): Placement {
  const netOfPin = new Map<string, string>();
  for (const net of circuit.nets) for (const pin of net.pins) netOfPin.set(pin, net.name);
  // A leg left free for the student's own signal gets a strip to itself.
  for (const part of circuit.parts) {
    for (const pin of GENERIC_PINS[part.kind] ?? []) {
      const id = `${part.ref}.${pin}`;
      if (!netOfPin.has(id)) netOfPin.set(id, `~${id}`);
    }
  }

  const { rails, supplies } = assignRails(circuit);
  const supplyNets = new Set(supplies.map((s) => s.net));
  const railFor = (net: string, half: Half): RailName | undefined =>
    (Object.keys(rails) as RailName[]).find((r) => rails[r] === net && railHalf(r) === half);

  const state = new BoardState(board);
  const ics: PlacedIc[] = [];
  const parts: PlacedPart[] = [];
  const jumpers: PlacedJumper[] = [];

  // 2. Chips, left to right, notch facing left.
  let col = strategy.icStart;
  // Chips first, then the other parts with fixed feet.
  const other = (p: Part) => Number(catalog.entry(p.part!)!.family !== undefined);
  const chips = circuit.parts.filter((p) => p.kind === 'ic').sort((a, b) => other(a) - other(b) || compareRefs(a.ref, b.ref));
  for (const chip of chips) {
    const entry = catalog.entry(chip.part!)!;
    const { package: pack } = entry;
    if (col + columnsOf(pack) - 1 > board.columns) {
      throw new PlacementError('NO_ROOM', `${chip.ref} doesn't fit on a ${board.name} board.`);
    }
    const startCol = col;
    const pins = entry.pins.map((p) => {
      const h = pinHole(pack, p.number, startCol);
      state.insert(h);
      // Pins with no connection still claim their strip, so nothing else lands on them.
      state.assignStrip(stripKey(h), netOfPin.get(`${chip.ref}.${p.name}`) ?? null);
      return { number: p.number, name: p.name, hole: h };
    });
    ics.push({ ref: chip.ref, part: entry.id, package: pack, ...(chip.value ? { value: chip.value } : {}), startCol, pins });
    for (const h of coveredHoles(pack, startCol)) if (inBounds(board, h)) state.covered.add(pointKey(h));
    const body = packageBody(pack, startCol);
    state.bodies.push(body);
    if (pack.type !== 'DIP') state.partBodies.push(body);
    col += columnsOf(pack) + IC_GAP;
  }

  // 3. Two-legged parts.
  const mountOf = (p: Part): Mount => {
    const m = MOUNTS[p.kind];
    if (!m) throw new PlacementError('UNSUPPORTED_PART', `${p.ref}: ${p.kind} can't be placed yet.`);
    return m;
  };
  const partNets = new Map<Part, string[]>();
  const netsOf = (part: Part): string[] => {
    let nets = partNets.get(part);
    if (!nets) {
      nets = GENERIC_PINS[part.kind]!.map((pin) => netOfPin.get(`${part.ref}.${pin}`)!);
      partNets.set(part, nets);
    }
    return nets;
  };
  const chipNets = new Set(ics.flatMap((ic) => ic.pins.map((p) => netOfPin.get(`${ic.ref}.${p.name}`))));
  const touchesChip = (p: Part) => netsOf(p).some((net) => chipNets.has(net));
  const passives = circuit.parts.filter((p) => p.kind !== 'ic');
  passives.forEach(mountOf);
  passives.sort((a, b) => {
    const ma = mountOf(a);
    const mb = mountOf(b);
    const radialFirst = ma.style !== mb.style ? (ma.style === 'radial' ? -1 : 1) : 0;
    switch (strategy.order) {
      case 'radial-first':
        if (radialFirst) return radialFirst;
        if (ma.spans.length !== mb.spans.length) return ma.spans.length - mb.spans.length;
        break;
      case 'axial-first':
        if (radialFirst) return -radialFirst;
        break;
      case 'chip-nets-first': {
        const ta = touchesChip(a) ? 0 : 1;
        const tb = touchesChip(b) ? 0 : 1;
        if (ta !== tb) return ta - tb;
        if (radialFirst) return radialFirst;
        break;
      }
      case 'by-ref':
        break;
    }
    return compareRefs(a.ref, b.ref);
  });

  // Can the part's body go into these two holes? If so, the holes it lies over and how many
  // bodies it would crowd.
  const fits = (part: Part, pair: Hole[]): { covers: Hole[]; crowd: number } | undefined => {
    if (!state.isFree(pair[0]) || !state.isFree(pair[1])) return undefined;
    if (stripKey(pair[0]) === stripKey(pair[1])) return undefined;
    const covers = mountOf(part).style === 'axial' ? holesBetween(pair[0], pair[1]) ?? [] : [];
    if (covers.some((h) => !state.isFree(h))) return undefined;
    const body = partFootprint(part.kind, pair[0], pair[1]);
    const gaps = body ? state.bodies.map((b) => footprintGap(body, b)) : [];
    if (gaps.some((g) => g < MIN_GAP)) return undefined;
    return { covers, crowd: gaps.filter((g) => g < ROOMY).length };
  };

  // What putting the part's legs (in pin order) into these holes costs: extra wires first,
  // then a comfortable span, room around it, short wires, and staying to the left. Worked out
  // in two steps, so a spot that already needs more wires than the best one so far is
  // dropped before its body is checked against every other body.

  // The extra wires the legs' strips will need, or undefined if a strip belongs to another net.
  const wiresFor = (nets: string[], legs: Hole[]): number | undefined => {
    let wires = 0;
    for (let i = 0; i < 2; i++) {
      const owner = state.stripNet.get(stripKey(legs[i]));
      if (owner !== undefined) {
        if (owner !== nets[i]) return undefined;
        continue;
      }
      // A fresh strip for this net: it will need a wire to the rail or to the net's other strips.
      if (supplyNets.has(nets[i])) wires += railFor(nets[i], halfOf(legs[i].row)) ? 1 : 3;
      else if (state.strips(nets[i]).length > 0) wires += 1;
    }
    return wires;
  };

  // Rough length of the wires those fresh strips will need: across the channel costs extra,
  // and more again if the way across is over a chip.
  const spreadFor = (nets: string[], legs: Hole[]): number => {
    let spread = 0;
    for (let i = 0; i < 2; i++) {
      if (state.stripNet.has(stripKey(legs[i]))) continue;
      const half = halfOf(legs[i].row);
      let nearest = Infinity;
      for (const key of state.strips(nets[i])) {
        const s = parseStrip(key);
        const across = s.half !== half;
        const overChip = across && ics.some((ic) => s.col >= ic.startCol && s.col < ic.startCol + columnsOf(ic.package));
        nearest = Math.min(nearest, Math.abs(s.col - legs[i].col) + (across ? 3 : 0) + (overChip ? 4 : 0));
      }
      if (nearest < Infinity) spread += nearest;
    }
    return spread;
  };

  const spanCost = (part: Part, legs: Hole[]) => Math.abs(holeDistance(legs[0], legs[1]) - mountOf(part).preferred);

  const legCost = (part: Part, legs: Hole[], crowd: number): number[] | undefined => {
    const nets = netsOf(part);
    const wires = wiresFor(nets, legs);
    if (wires === undefined) return undefined;
    return [wires, spanCost(part, legs), crowd, spreadFor(nets, legs), Math.min(legs[0].col, legs[1].col), strategy.rows.indexOf(legs[0].row)];
  };

  interface Spot {
    cost: number[];
    legs: Hole[];
    covers: Hole[];
  }

  // Every pair of holes a part could go into, in both leg orders. Parts go near what is
  // already on the board: a few columns past the rightmost lead is always enough, and
  // searching the whole board would only slow every strategy down.
  const candidateLists = new Map<string, Hole[][]>();
  const candidatesFor = (mount: Mount): Hole[][] => {
    const lastCol = Math.min(board.columns, state.maxCol + 8);
    const id = `${mount.style}:${mount.spans.join(',')}:${lastCol}`;
    let list = candidateLists.get(id);
    if (list) return list;
    list = [];
    const add = (a: Hole, b: Hole) => list!.push([a, b], [b, a]);
    for (const row of strategy.rows) {
      for (let c = FIRST_PART_COLUMN; c <= lastCol; c++) {
        for (const span of mount.spans) {
          if (c + span <= lastCol) add(hole(c, row), hole(c + span, row));
        }
      }
    }
    if (mount.style === 'axial') {
      for (let c = FIRST_PART_COLUMN; c <= lastCol; c++) {
        for (const [top, bottom] of [['e', 'f'], ['d', 'g']] as [RowLetter, RowLetter][]) {
          if (mount.spans.includes(holeDistance(hole(c, top), hole(c, bottom)))) add(hole(c, top), hole(c, bottom));
        }
      }
    }
    candidateLists.set(id, list);
    return list;
  };

  const bestSpot = (part: Part): Spot | undefined => {
    const nets = netsOf(part);
    const candidates = candidatesFor(mountOf(part));
    let best: Spot | undefined;
    // Both leg orders of a pair sit next to each other, so the fit is worked out once, and
    // only for a pair that could beat the best spot so far.
    for (let i = 0; i < candidates.length; i += 2) {
      let fit: { covers: Hole[]; crowd: number } | null | undefined;
      for (const legs of [candidates[i], candidates[i + 1]]) {
        const wires = wiresFor(nets, legs);
        if (wires === undefined) continue;
        const span = spanCost(part, legs);
        if (best && (wires > best.cost[0] || (wires === best.cost[0] && span > best.cost[1]))) continue;
        if (fit === undefined) fit = fits(part, legs) ?? null;
        if (fit === null) break;
        const cost = [wires, span, fit.crowd, spreadFor(nets, legs), Math.min(legs[0].col, legs[1].col), strategy.rows.indexOf(legs[0].row)];
        if (!best || lessThan(cost, best.cost)) best = { cost, legs, covers: fit.covers };
      }
    }
    return best;
  };

  const spots: Spot[] = [];
  const bodyOf: (Footprint | undefined)[] = [];
  const put = (i: number, spot: Spot) => {
    const part = passives[i];
    const nets = netsOf(part);
    const body = partFootprint(part.kind, spot.legs[0], spot.legs[1]);
    if (body) {
      state.bodies.push(body);
      state.partBodies.push(body);
    }
    spot.legs.forEach((h, k) => {
      state.insert(h);
      state.assignStrip(stripKey(h), nets[k]);
    });
    spot.covers.forEach((h) => state.covered.add(pointKey(h)));
    spots[i] = spot;
    bodyOf[i] = body;
  };
  const lift = (i: number) => {
    const body = bodyOf[i];
    if (body) {
      state.bodies = state.bodies.filter((b) => b !== body);
      state.partBodies = state.partBodies.filter((b) => b !== body);
    }
    spots[i].legs.forEach((h) => {
      state.remove(h);
      state.releaseStrip(stripKey(h));
    });
    spots[i].covers.forEach((h) => state.covered.delete(pointKey(h)));
  };

  passives.forEach((part, i) => {
    const nets = netsOf(part);
    if (nets[0] === nets[1]) {
      throw new PlacementError('SHORTED_PART', `Both legs of ${part.ref} are on net ${nets[0]}.`);
    }
    const spot = bestSpot(part);
    if (!spot) throw new PlacementError('NO_ROOM', `No room left for ${part.ref}.`);
    put(i, spot);
  });

  // Placed one at a time, an early part can't know where the later ones will go: an LED put
  // down before its resistor can end up far from it. So each part is lifted and put back
  // where it now fits best, with all the others in place, until nothing moves. Only a real
  // gain (fewer wires, a better span, more room, shorter wires) moves a part.
  for (let pass = 0; pass < REFINE_PASSES; pass++) {
    let moved = false;
    passives.forEach((part, i) => {
      const here = spots[i];
      lift(i);
      const fit = fits(part, here.legs);
      const now = (fit && legCost(part, here.legs, fit.crowd)) ?? [Infinity, Infinity, Infinity, Infinity];
      const there = bestSpot(part);
      if (there && lessThan(there.cost.slice(0, 4), now.slice(0, 4))) {
        put(i, there);
        moved = true;
      } else {
        put(i, here);
      }
    });
    if (!moved) break;
  }

  passives.forEach((part, i) => {
    const pinNames = GENERIC_PINS[part.kind]!;
    parts.push({ ref: part.ref, kind: part.kind, value: part.value, legs: spots[i].legs.map((h, k) => ({ pin: pinNames[k], hole: h })) });
  });

  // 4. Wires.
  let nextId = 1;
  const isTaken = (key: string) => state.occupied.has(key) || state.covered.has(key);
  const addJumper = (net: string, purpose: JumperPurpose, from: Point, to: Point) => {
    state.insert(from);
    state.insert(to);
    jumpers.push({ id: `W${nextId++}`, net, purpose, from, to });
  };
  const freeHoles = (key: string): Hole[] => {
    const { half, col: c } = parseStrip(key);
    const rows = half === 'top' ? TOP_ROWS : [...BOTTOM_ROWS].reverse();
    return rows.map((r) => hole(c, r)).filter((h) => state.isFree(h));
  };
  const needHoles = (key: string, net: string): Hole[] => {
    const free = freeHoles(key);
    if (free.length === 0) throw new PlacementError('NO_ROOM', `No free hole left to wire net ${net} at ${key}.`);
    return free;
  };

  // Each supply strip gets a short wire to its rail, from the hole nearest that rail.
  const usedRails = new Map<string, Set<RailName>>();
  for (const net of [...supplyNets].sort()) {
    for (const key of state.strips(net)) {
      const { half, col: c } = parseStrip(key);
      const rail = railFor(net, half) ?? railFor(net, half === 'top' ? 'bottom' : 'top')!;
      // Every free hole of the strip against the nearest free rail hole; keep the cheapest wire.
      let pick: [Hole, Point] | undefined;
      let bestCost = Infinity;
      for (const from of needHoles(key, net)) {
        let to: Point | undefined;
        for (let d = 0; d < board.columns && !to; d++) {
          for (const rc of [c - d, c + d]) if (!to && state.isFree(railHole(rail, rc))) to = railHole(rail, rc);
        }
        if (!to) throw new PlacementError('NO_ROOM', `Rail ${rail} is full.`);
        const cost = wireCost(from, to, ics, isTaken, state.partBodies);
        if (cost < bestCost) {
          bestCost = cost;
          pick = [from, to];
        }
      }
      addJumper(net, 'rail-tap', pick![0], pick![1]);
      usedRails.set(net, (usedRails.get(net) ?? new Set()).add(rail));
    }
  }

  // A net's strips are joined from the leftmost one outward, each time by the tidiest wire
  // from a strip already joined to one that isn't. Joining them in column order instead
  // sends a net spread over both halves zigzagging across the channel.
  const otherNets = circuit.nets.map((n) => n.name).filter((n) => !supplyNets.has(n));
  for (const net of otherNets) {
    const rest = [...state.strips(net)].sort((a, b) => {
      const pa = parseStrip(a);
      const pb = parseStrip(b);
      return pa.col - pb.col || (pa.half === pb.half ? 0 : pa.half === 'top' ? -1 : 1);
    });
    const joined = rest.splice(0, 1);
    while (rest.length > 0) {
      let pick: { from: Hole; to: Hole; strip: number } | undefined;
      let bestCost = Infinity;
      for (const key of joined) {
        for (const from of freeHoles(key)) {
          rest.forEach((other, strip) => {
            for (const to of freeHoles(other)) {
              const cost = wireCost(from, to, ics, isTaken, state.partBodies);
              if (cost < bestCost) {
                bestCost = cost;
                pick = { from, to, strip };
              }
            }
          });
        }
      }
      if (!pick) throw new PlacementError('NO_ROOM', `No free hole left to wire net ${net}.`);
      addJumper(net, 'link', pick.from, pick.to);
      joined.push(...rest.splice(pick.strip, 1));
    }
  }

  // The supply leads clip onto one rail; bridge to any other rail of the same net that is used.
  // Each bridge gets its own column at the left edge, so the long wires don't lie on each other.
  const bridgeCols = new Set<number>();
  for (const lead of supplies) {
    for (const rail of usedRails.get(lead.net) ?? []) {
      if (rail === lead.rail) continue;
      let c = 1;
      while (
        c <= board.columns &&
        (bridgeCols.has(c) || !state.isFree(railHole(lead.rail, c)) || !state.isFree(railHole(rail, c)))
      ) c++;
      bridgeCols.add(c);
      if (c > board.columns) throw new PlacementError('NO_ROOM', `No room to bridge ${lead.rail} to ${rail}.`);
      addJumper(lead.net, 'rail-bridge', railHole(lead.rail, c), railHole(rail, c));
    }
  }

  return { board, rails, supplies, ics, parts, jumpers };
}

export function placeCircuit(circuit: Circuit, catalog: Catalog, board: BoardProfile = FULL_830): Placement {
  const issues = validateCircuit(circuit, catalog);
  if (issues.length > 0) {
    throw new PlacementError('INVALID_CIRCUIT', issues.map((i) => i.message).join(' '));
  }

  let best: { score: number; placement: Placement } | undefined;
  let lastError: PlacementError | undefined;
  for (const icStart of [4, 5, 6, 7]) {
    for (const order of ORDERS) {
      for (const rows of ROW_ORDERS) {
        let placement: Placement;
        try {
          placement = placeWith(circuit, catalog, board, { icStart, order, rows });
        } catch (e) {
          if (e instanceof PlacementError && e.code === 'NO_ROOM') {
            lastError = e;
            continue;
          }
          throw e;
        }
        const score = scorePlacement(placement);
        if (!best || score < best.score) best = { score, placement };
      }
    }
  }
  if (!best) throw lastError ?? new PlacementError('NO_ROOM', 'The circuit does not fit on this board.');
  return best.placement;
}
