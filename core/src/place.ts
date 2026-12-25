// The placer: turns a checked circuit into holes on a breadboard.
//
// Deterministic (the same circuit always gives the same board). One layout pass:
//   1. supplies go to the rails, their leads together on the side the circuit uses (leadsFor),
//   2. chips straddle the center channel, pins positioned only through dipPinPosition,
//   3. two-legged parts go wherever they need the fewest extra wires (a capacitor across a chip's
//      supply right at that chip's supply pins, before anything else), then each is lifted
//      and put back where it fits best now that all the others are down,
//   4. jumpers join each net's strips, and tie supply strips to their rail: never by way of a rail
//      where one short wire does (loneStrip, straight).
// A board too big for the breadboard (an Arduino Uno) lies beside it instead, and so does every
// module, above or below it (beside.ts): a wire runs from each of their pins that is used to a strip
// or a rail of that pin's net, or the part's own wire does. A motor's wire into a screw terminal and a plug
// into its socket go straight there, and take no hole (direct.ts, table.ts). Where a module lies is settled once the parts are down (layModules).
// That pass runs under a handful of strategies (chip position, part order, preferred rows),
// and the tidiest result wins: fewest and shortest wires, straight rather than diagonal,
// not over the chip or a part, compact. When none gives a board because the legs of a net filled
// a strip and left no hole for its wire, they all run again keeping two holes free in every strip
// of a net: the net goes on in more strips, each joined to the next by a wire.
//
// With flat wires, the wires lie flat on the board along its rows and columns instead of arching
// over it (flat.ts): the tidiest few layouts are wired that way, and the tidiest of those wins. The
// wires from a board beside the breadboard stay jumper wires: they need a pin at each end.
//
// The result is checked by verifyPlacement, which shares no logic with this file
// beyond the board geometry.

import { boardLies, layModules, linedUp, markOf, pinOn, rowOf, socketIn, withoutRoom } from './beside.ts';
import type { Lies, ModuleToLay } from './beside.ts';
import { FlatRouter, isStrip, placeOf } from './flat.ts';
import type { FlatAsk, FlatRoute } from './flat.ts';
import { isController } from './boards.ts';
import { GENERIC_PINS } from './circuit.ts';
import type { Circuit, Part, PartKind } from './circuit.ts';
import { namesOf } from './called.ts';
import { labelOn } from './catalog.ts';
import { askJumpers, jumperMissing } from './ask-jumpers.ts';
import { askLabels, labelsMissing } from './ask-labels.ts';
import type { Catalog, CatalogEntry } from './catalog.ts';
import { plugsAstray } from './direct.ts';
import type { Direct } from './direct.ts';
import { bodyOf as packageBody, columnsOf, coveredHoles, isBeside, isBoard, isChip, pinHole } from './packages.ts';
import type { BesidePack, BoardPackage, Package } from './packages.ts';
import { MOUNTS, compareRefs } from './mounting.ts';
import type { Mount } from './mounting.ts';
import {
  BOTTOM_ROWS,
  FULL_830,
  RAILS,
  RAIL_BREAK,
  TOP_ROWS,
  halfOf,
  hole,
  holeDistance,
  flatLine,
  holesBetween,
  inBounds,
  isRailHoleColumn,
  nearBreak,
  pointKey,
  railHalf,
  railHole,
  railSide,
  railY,
  rowY,
  stripKey,
} from './board.ts';
import type { BoardProfile, Corner, Half, Hole, Point, RailHole, RailName, RailSide, RowLetter, Socket } from './board.ts';
import { pinsNotThere, validateCircuit } from './validate.ts';
import { netInWords, pinInFull } from './describe.ts';
import { voltsName } from './edit.ts';
import { listed } from './naming.ts';
import { modulesOf, onTable } from './table.ts';
import type { OnTheTable, Table } from './table.ts';
import { archHeight, archRise, footprintGap, lineCrosses, partFootprint, WIRE } from './bodies.ts';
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

// A board or a module beside the breadboard: a wire goes from each of its pins that is used.
export interface PlacedBoard {
  ref: string;
  part: string;
  package: BesidePack;
  lies: Lies;
  pins: { number: number; name: string; socket: Socket }[];
}

// A board wire runs from a pin of a board or a module beside the breadboard (its `from`) into it.
// A rail-bridge goes from a top rail to a bottom one, a rail-join from one half of a rail to the other.
export type JumperPurpose = 'rail-bridge' | 'rail-join' | 'rail-tap' | 'link' | 'board';

// A rail end means "any hole of that rail next to this column", on the same side of the break in
// the middle of a long board.
export interface PlacedJumper {
  id: string;
  net: string;
  purpose: JumperPurpose;
  from: Point;
  to: Point;
  // A flat wire: its bends between its ends, none for a straight one. A jumper wire has none.
  path?: Corner[];
  // No jumper wire, but a wire of the part itself, whose bare end goes into the breadboard.
  own?: true;
}

// What goes straight from one part beside the breadboard to another: a wire of its own into a screw
// terminal, or a plug into a socket, with a join for each of its contacts.
export interface PlacedDirect {
  id: string;
  joins: { net: string; from: Socket; to: Socket }[];
  plug?: true;
  // Into a terminal that a jumper wire goes into too.
  shared?: true;
}

// Jumper wires arch over the board from hole to hole; flat wires are cut to length and lie on it.
export type WireStyle = 'jumper' | 'flat';

// Where the bench supply's leads clip on.
export interface SupplyLead {
  net: string;
  volts: number;
  rail: RailName;
  // A controller board (its ref) gives this one out of its own pin, over USB: no lead clips on,
  // the board's pin is wired to the rail. So does a module, or a battery that lies beside the breadboard.
  by?: string;
}

export interface Placement {
  board: BoardProfile;
  rails: Record<RailName, string | null>;
  supplies: SupplyLead[];
  ics: PlacedIc[];
  parts: PlacedPart[];
  jumpers: PlacedJumper[];
  beside: PlacedBoard[];
  // Left out where nothing goes straight from part to part.
  direct?: PlacedDirect[];
  // 'flat' when every wire on the breadboard is a flat one. A board is never some of each; the
  // wires from a board beside it are jumper wires all the same, with a pin at each end.
  wires?: WireStyle;
  // Why flat wires were asked for and the board has jumper wires instead.
  noFlat?: string;
}

export type PlacementErrorCode = 'INVALID_CIRCUIT' | 'UNSUPPORTED_SUPPLIES' | 'UNSUPPORTED_PART' | 'SHORTED_PART' | 'NO_ROOM' | 'NO_FLAT';

export class PlacementError extends Error {
  code: PlacementErrorCode;
  constructor(code: PlacementErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

// A strip with no hole left for the wire it needs: its legs took them all. Room kept in each
// strip for its wires (Strategy.spare) may get round it.
class NoHoleForWire extends PlacementError {
  constructor(message: string) {
    super('NO_ROOM', message);
  }
}

// What the student is told when a circuit doesn't fit. They know the parts by their refs and the
// supplies by their volts, never a strip's key or a wire's own name (N3).

// "full-size breadboard (830 holes)", from the board's name "Full size, 830 holes".
const boardInWords = (board: BoardProfile): string => {
  const [size, holes] = board.name.split(', ');
  return holes ? `${size.toLowerCase().replace(' ', '-')} breadboard (${holes})` : `${board.name} breadboard`;
};

// What the student can do about it. There is one breadboard per circuit, and the full-size one is
// the biggest.
const whatToDo = (board: BoardProfile): string =>
  board.columns < FULL_830.columns
    ? `Use a ${boardInWords(FULL_830)}, take some parts off, or build the circuit as two smaller ones.`
    : 'Take some parts off, or build the circuit as two smaller ones.';

// A supply by its volts ("+5 V", "ground"), any other wire by what it joins.
const MOST_NAMED = 4;
function wireInWords(circuit: Circuit, catalog: Catalog, net: string): string {
  const supply = circuit.supplies.find((s) => s.net === net);
  if (supply) return `the ${voltsName(supply.volts)} wire`;
  // A leg left free for the student's own signal (placeWith).
  if (net.startsWith('~')) return `the wire to ${pinInFull(circuit, catalog, net.slice(1))}`;
  const on = netInWords(circuit, catalog, net);
  if (on.length === 0) return 'a wire';
  if (on.length === 1) return `the wire to ${on[0]}`;
  const shown = on.length > MOST_NAMED ? [...on.slice(0, MOST_NAMED - 1), `${on.length - MOST_NAMED + 1} more`] : on;
  return `the wire joining ${listed(shown)}`;
}

// A flat wire that finds no way: the go at the wires starts again, that net first (placeWith).
class NoFlatWay {
  net: string;
  constructor(net: string) {
    this.net = net;
  }
}

// The columns of the first two rail holes stay free for the wires that bridge the top rails to the
// bottom ones, and the parts start past them, unless a controller board has that end of the
// breadboard (atTheEnd): the bridges go past the circuit then.
const BRIDGE_COLUMNS = 2;
const firstPartColumn = (board: BoardProfile): number => board.railStart + BRIDGE_COLUMNS;
const IC_GAP = 3;
// When the chips and other parts with fixed feet don't fit in a row with IC_GAP columns between
// them, they close up: the gap is then counted from their outermost legs, as long as their bodies
// stay ROOMY apart, a column at a time down to this.
const TIGHTEST_GAP = 1;

// Layout weights. A wire over the chip is tolerated (a 555's pins 2 and 6 are usually
// joined that way) but costs more than a straight one; an extra wire costs most.
// A wire arching over a part body is in the way of fingers and hides the part; over a
// standing LED or capacitor it has to arch high, so that is never done if there is another way.
// Nor are two wires tangled at an end (tangled): they can't be drawn apart, and are hard to tell
// apart on the board. A flat wire bent more
// than EASY_BENDS times is hard to bend to shape and to follow: each bend past them costs more
// than the one before (manyBends times their count, squared), so that two plain wires win over
// one that winds. One that crosses another lies on top of it: a board with a few wires more and no
// crossing is tidier. A capacitor across a chip's supply costs each pitch between it and that chip's
// pins, along what conducts (capacitorReach), up to REACH_MOST a leg.
const W = { jumper: 10, length: 1.5, diagonal: 4, overChip: 6, overPart: 3, overBody: 4, overTall: 1000, span: 1, width: 0.5, crowd: 3, bend: 3, manyBends: 6, cross: 40, overEmpty: 0.15, overUsed: 1.5, overTap: 10, tangle: 1000, reach: 1, offRails: 10 };
const REACH_MOST = 60;
// With flat wires a capacitor further than this from its chip's pins, both legs together, counts
// FLAT_REACH times as much, and more layouts are tried to find it a nearer place.
const REACH_NEAR = 14;
// How many columns further along a module may lie rather than on the other side of the breadboard
// from the strip its wire goes to.
const ACROSS = 6;
const FLAT_REACH = 3;
// The longest wire that joins such a capacitor's strip straight to the chip's pin across the
// channel (joinShort). A flat one that goes round the end of the chip instead is a little longer.
const PIN_LINK = 6;
const FLAT_PIN_LINK = 8;
const EASY_BENDS = 3;

// With flat wires, how many of the tidiest layouts are wired flat to find the tidiest of those, and
// how many goes each gets at its wires: most that find a way do at once. A wire runs along a row
// only where nothing is in it, so each is also tried with the parts kept out of the rows next to
// the outer ones (CLEAR_ROWS). While a capacitor across a chip's supply is far from that chip's
// pins, more layouts are tried. When none takes flat wires, the tidiest get more goes; then the parts
// keep out of more rows and the chips go further apart, a column at a time, to make room for the
// wires: the tidiest few layouts each time, until one does.
const FLAT_TRIES = 6;
const FLAT_MORE_TRIES = 48;
const FLAT_FEW_GOES = 2;
const FLAT_GOES = 5;
const FLAT_WIDER_TRIES = 3;
const FLAT_WIDER_GOES = 4;
const FLAT_WIDEST_GAP = 12;
const CLEAR_ROWS: readonly (readonly RowLetter[])[] = [[], ['b', 'i'], ['b', 'c', 'h', 'i']];

// Bodies closer than this (in pitches) are hard to grab and hide each other's legs.
const ROOMY = 0.5;
// Bodies must never be closer than this.
const MIN_GAP = 0.05;

// Rounds of lifting and re-placing parts. On the test circuits the third round still
// finds better boards and a fifth finds nothing more.
const REFINE_PASSES = 3;

const samePoint = (a: Point, b: Point): boolean => pointKey(a) === pointKey(b);

// For wire lengths only. Always the same order of rails, so that a circuit is laid out the same
// way whichever board it is drawn on.
const pointY = (p: Point): number => (p.kind === 'hole' ? rowY(p.row) : p.kind === 'rail' ? railY(p.rail) : p.y);
const pointLength = (a: Point, b: Point): number => Math.hypot(a.col - b.col, pointY(a) - pointY(b));

// Where two arching wires come close, seen from above, one has to be over the other there by
// WIRE.gap, all along where they are close: the one on top lifted as high as a wire goes, the
// other as high as it stands on its own. The 3D board lifts them so. A wire is low near its ends,
// where it stands up out of its hole, so two that cross near an end of each, or lie along each
// other, can't be got clear: one goes through the other. Wires a hole apart side by side are clear.
const APART = 2 * WIRE.radius + WIRE.gap;
export const joinsRails = (j: Pick<PlacedJumper, 'purpose'>): boolean => j.purpose === 'rail-bridge' || j.purpose === 'rail-join';
export const arches = (j: PlacedJumper): boolean => !j.path && j.purpose !== 'rail-bridge' && j.purpose !== 'board';
interface Run {
  x: number;
  y: number;
  dx: number;
  dy: number;
  length: number;
  high: number;
}
function runOf(a: Point, b: Point): Run {
  const [x, y, length] = [a.col, pointY(a), pointLength(a, b)];
  return { x, y, dx: b.col - x, dy: pointY(b) - y, length, high: archHeight(length) };
}
const heightAt = (s: number, high: number): number => WIRE.tip + (high - WIRE.tip) * archRise(s);
export function tangled(a: Point, b: Point, c: Point, d: Point): boolean {
  const [one, other] = [runOf(a, b), runOf(c, d)];
  const far = (p: Run, q: Run) =>
    Math.min(p.x, p.x + p.dx) > Math.max(q.x, q.x + q.dx) + APART || Math.min(p.y, p.y + p.dy) > Math.max(q.y, q.y + q.dy) + APART;
  if (far(one, other) || far(other, one)) return false;
  // Where they are close: a part s of the way along the one and t along the other, this far apart.
  const close: { s: number; t: number; apart: number }[] = [];
  for (const [p, q, swap] of [[one, other, false], [other, one, true]] as const) {
    const steps = Math.ceil(p.length * 4);
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const [x, y] = [p.x + p.dx * s, p.y + p.dy * s];
      const t = Math.max(0, Math.min(1, ((x - q.x) * q.dx + (y - q.y) * q.dy) / (q.dx * q.dx + q.dy * q.dy)));
      const apart = Math.hypot(q.x + q.dx * t - x, q.y + q.dy * t - y);
      if (apart < APART) close.push(swap ? { s: t, t: s, apart } : { s, t, apart });
    }
  }
  const over = (top: Run) =>
    close.every(({ s, t, apart }) => {
      const [high, low] = top === one ? [heightAt(s, WIRE.most), heightAt(t, other.high)] : [heightAt(t, WIRE.most), heightAt(s, one.high)];
      return high - low >= Math.sqrt(APART * APART - apart * apart);
    });
  return close.length > 0 && !over(one) && !over(other);
}

// How many columns past the first part column the first chip is tried at.
const IC_STARTS = [1, 2, 3, 4];

interface Strategy {
  // After a controller board at the end of the breadboard, the next chip starts as many columns
  // further on as this is more than the least of IC_STARTS.
  icStart: number;
  order: 'radial-first' | 'axial-first' | 'by-ref' | 'chip-nets-first';
  rows: readonly RowLetter[];
  // Columns between two chips, if not IC_GAP.
  gap?: number;
  // The gap is counted from the outermost legs, not from the edges of the parts' columns.
  tight?: boolean;
  // The chips left to right by these refs, not in the order of their refs (chipsByNets).
  chips?: readonly string[];
  // Every strip of a net keeps SPARE holes free for its wires (roomToWire). Only tried when no
  // board comes out without it.
  spare?: boolean;
}

// With Strategy.spare, the holes a strip of a net keeps free: one for the wire that joins it to the
// rest of its net or to the rail, one for the wire on to the next strip of that net.
const SPARE = 2;

// Up to this many chips, every order of them is weighed (7! = 5040, each costing next to nothing).
const MAX_ORDERED = 7;

// The order of the chips that keeps the ones wired to each other close: the fewest chips each
// signal between them has to pass along the row, ties going to the order of their refs. A signal
// from one end of the row to the other is a long wire and, a flat one, bends round everything in
// its way. Undefined when that is the order of their refs anyway.
function chipsByNets(circuit: Circuit, catalog: Catalog): string[] | undefined {
  const chips = circuit.parts
    .filter((p) => {
      const entry = p.kind === 'ic' && p.part ? catalog.entry(p.part) : undefined;
      return entry !== undefined && !isBeside(entry.package.type) && !isController(entry) && entry.family === undefined;
    })
    .map((p) => p.ref)
    .sort(compareRefs);
  if (chips.length < 3 || chips.length > MAX_ORDERED) return undefined;
  const supplyNets = new Set(circuit.supplies.map((s) => s.net));
  const between = circuit.nets
    .filter((n) => !supplyNets.has(n.name))
    .map((n) => [...new Set(n.pins.map((pin) => pin.slice(0, pin.lastIndexOf('.'))))].filter((ref) => chips.includes(ref)))
    .filter((refs) => refs.length > 1);
  const cost = (order: readonly string[]) => {
    const at = new Map(order.map((ref, i) => [ref, i]));
    return between.reduce((sum, refs) => sum + Math.max(...refs.map((r) => at.get(r)!)) - Math.min(...refs.map((r) => at.get(r)!)), 0);
  };
  let best = chips;
  let least = cost(chips);
  const orders = (done: string[], rest: string[]): void => {
    if (!rest.length) {
      const c = cost(done);
      if (c < least) [best, least] = [done, c];
      return;
    }
    rest.forEach((ref, i) => orders([...done, ref], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  orders([], chips);
  return best === chips ? undefined : best;
}

// How the chips are spaced, roomiest first: IC_GAP columns between them, then closer.
const PACKINGS: readonly Pick<Strategy, 'gap' | 'tight'>[] = [{}, ...Array.from({ length: IC_GAP - TIGHTEST_GAP + 1 }, (_, i) => ({ gap: IC_GAP - i, tight: true }))];

const bodyEnds = (f: Footprint): [number, number] => (f.shape === 'circle' ? [f.x - f.r, f.x + f.r] : [f.minX, f.maxX]);

const ROW_ORDERS: readonly (readonly RowLetter[])[] = [
  ['d', 'g', 'c', 'h', 'b', 'i', 'e', 'f'],
  ['e', 'f', 'd', 'g', 'c', 'h', 'b', 'i'],
  ['b', 'i', 'c', 'h', 'd', 'g', 'e', 'f'],
];
const ORDERS: readonly Strategy['order'][] = ['radial-first', 'chip-nets-first', 'axial-first', 'by-ref'];

// A controller board that goes into the breadboard (a Nano, a Pico) goes at its left end, where its
// USB socket looks out over the edge: the plug and its cable are then beside the breadboard, not
// on top of it. A board that lies on the table to the left has that end already.
function atTheEnd(circuit: Circuit, catalog: Catalog): boolean {
  const entries = circuit.parts.flatMap((p) => (p.kind === 'ic' && p.part ? (catalog.entry(p.part) ?? []) : []));
  return entries.some(isController) && !entries.some((e) => isBoard(e.package.type));
}

// A capacitor straight across a chip's supply, from its supply pin's net to its ground pin's net
// (or to ground, for an op-amp with none), is there to keep that chip's supply steady: it goes
// right at that chip's supply and ground pins, with the shortest way to them, or it does next to
// nothing. Which chip each one is for: each chip one, nearest in the schematic first (where its
// supply pins are drawn, if apart), otherwise in the order of their refs; any more go round the
// chips again the same way. One across the supply with no chip to go to (an electrolytic where the
// supply comes in) is for none: undefined.
export function supplyCapacitors(circuit: Circuit, catalog: Catalog): Map<string, string | undefined> {
  const netOf = new Map(circuit.nets.flatMap((n) => n.pins.map((pin) => [pin, n.name] as const)));
  const grounds = new Set(circuit.supplies.filter((s) => s.volts === 0).map((s) => s.net));
  const supplies = new Set(circuit.supplies.map((s) => s.net));
  // Each chip's own supply nets, and its ground nets.
  const chips = circuit.parts
    .flatMap((p) => {
      const entry = p.kind === 'ic' && p.part ? catalog.entry(p.part) : undefined;
      if (!entry || isBeside(entry.package.type) || isController(entry)) return [];
      const on = (types: string[]) => new Set(entry.pins.filter((pin) => types.includes(pin.type)).flatMap((pin) => netOf.get(`${p.ref}.${pin.name}`) ?? []));
      const feed = on(['supply', 'negative-supply']);
      return feed.size ? [{ ref: p.ref, feed, ground: new Set([...on(['ground']), ...grounds]) }] : [];
    })
    .sort((a, b) => compareRefs(a.ref, b.ref));
  const out = new Map<string, string | undefined>();
  const candidates = new Map<string, string[]>();
  for (const part of [...circuit.parts].sort((a, b) => compareRefs(a.ref, b.ref))) {
    if (part.kind !== 'capacitor' && part.kind !== 'capacitor-polarized') continue;
    const nets = GENERIC_PINS[part.kind]!.map((pin) => netOf.get(`${part.ref}.${pin}`));
    if (!nets[0] || !nets[1] || nets[0] === nets[1]) continue;
    const across = (c: (typeof chips)[number], [a, b]: (string | undefined)[]) => c.feed.has(a!) && (c.ground.has(b!) || c.feed.has(b!));
    const own = chips.filter((c) => across(c, nets) || across(c, [nets[1], nets[0]])).map((c) => c.ref);
    if (own.length) candidates.set(part.ref, own);
    else if (nets.every((n) => supplies.has(n!)) && nets.some((n) => grounds.has(n!))) out.set(part.ref, undefined);
  }
  const where = (ref: string): { x: number; y: number } | undefined => circuit.layout?.power?.[ref] ?? circuit.layout?.parts[ref];
  const count = new Map(chips.map((c) => [c.ref, 0]));
  const order = new Map(chips.map((c, i) => [c.ref, i]));
  const caps = [...candidates.keys()];
  const capOrder = new Map(caps.map((c, i) => [c, i]));
  while (caps.length) {
    const fewest = Math.min(...caps.flatMap((c) => candidates.get(c)!.map((chip) => count.get(chip)!)));
    let pick: { cap: string; chip: string; key: number[] } | undefined;
    for (const cap of caps) {
      for (const chip of candidates.get(cap)!) {
        if (count.get(chip) !== fewest) continue;
        const [a, b] = [where(cap), where(chip)];
        const key = [a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0, order.get(chip)!, capOrder.get(cap)!];
        if (!pick || lessThan(key, pick.key)) pick = { cap, chip, key };
      }
    }
    out.set(pick!.cap, pick!.chip);
    count.set(pick!.chip, fewest + 1);
    caps.splice(caps.indexOf(pick!.cap), 1);
  }
  return out;
}

// The top red rail takes the highest positive supply, the bottom one the negative supply or a
// second positive one. Both blue rails are ground. Which of its rails a supply's lead clips onto is
// settled once the wires are laid (leadsFor). A lower positive supply that a controller
// board gives (an Arduino's 3.3 V next to its 5 V) gets no rail: it goes to a part or two, and
// the board's pin is wired to them like any other pin. But next to a battery's that lies beside the
// breadboard, for motors, the board's own 5 V has a rail too: a robot's sensors and servo all go there.
// `crowded`: that strip had no hole left for all that goes there, as with several modules on the 3.3 V of an
// ESP32 next to one on its 5 V. Then the supply with the most on it, of those a board gives, has the bottom rail.
function assignRails(circuit: Circuit, fed: Map<string, string>, groundAside: boolean, crowded = false): { rails: Record<RailName, string | null>; supplies: SupplyLead[] } {
  const battery = (net: string) => circuit.parts.some((p) => p.kind === 'battery' && p.ref === fed.get(net));
  const pos = circuit.supplies
    .filter((s) => s.volts > 0)
    .sort((a, b) => b.volts - a.volts)
    .filter((s, i, all) => i === 0 || !fed.has(s.net) || (i === 1 && battery(all[0].net) !== battery(s.net) && !circuit.supplies.some((x) => x.volts < 0)));
  if (crowded) {
    const on = (net: string) => circuit.nets.find((n) => n.name === net)?.pins.length ?? 0;
    const [most] = circuit.supplies.filter((s) => s.volts > 0 && s !== pos[0] && fed.has(s.net)).sort((a, b) => on(b.net) - on(a.net) || b.volts - a.volts);
    if (most && pos.slice(1).every((s) => fed.has(s.net)) && !circuit.supplies.some((s) => s.volts < 0)) pos.splice(1, pos.length, most);
  }
  const gnd = circuit.supplies.filter((s) => s.volts === 0);
  const neg = circuit.supplies.filter((s) => s.volts < 0);
  // With no ground here it is where a battery's wire goes straight to a screw terminal.
  if ((gnd.length !== 1 && !groundAside) || neg.length > 1 || pos.length + neg.length > 2) {
    throw new PlacementError(
      'UNSUPPORTED_SUPPLIES',
      'The breadboard takes one ground and at most two other supplies: two plus ones, or one plus and one minus. Change the circuit so it needs no more than that.',
    );
  }
  const g = gnd[0] as (typeof gnd)[number] | undefined;
  const p = pos[0];
  const second = neg[0] ?? pos[1];
  const rails: Record<RailName, string | null> = {
    'top+': p?.net ?? null,
    'top-': g?.net ?? null,
    'bottom+': second ? second.net : (p?.net ?? null),
    'bottom-': g?.net ?? null,
  };
  const lead = (s: { net: string; volts: number }, rail: RailName): SupplyLead => ({ net: s.net, volts: s.volts, rail, ...(fed.has(s.net) ? { by: fed.get(s.net) } : {}) });
  const others = [...(p ? [lead(p, 'top+')] : []), ...(second ? [lead(second, 'bottom+')] : [])];
  // The bench supply's ground goes on whenever one of its leads does: the board's ground is
  // then joined to it on the rail.
  const ground = !g ? [] : [others.some((l) => !l.by) ? { net: g.net, volts: 0, rail: 'top-' as const } : lead(g, 'top-')];
  return { rails, supplies: [...others.slice(0, p ? 1 : 0), ...ground, ...others.slice(p ? 1 : 0)] };
}

class BoardState {
  board: BoardProfile;
  occupied = new Set<string>();
  covered = new Set<string>();
  // Holes under a flat wire: nothing can go into them any more.
  under = new Set<string>();
  // Wires go only into real rail holes, not past the ends of the rail or where it has a gap after
  // every fifth hole. A jumper's end put in a gap used to be drawn in the next hole, which another
  // wire could have.
  realRails = true;
  stripNet = new Map<string, string | null>();
  netStrips = new Map<string, string[]>();
  // How many leads sit on each strip, so a strip is free again once the last one is lifted.
  stripUsers = new Map<string, number>();
  bodies: Footprint[] = [];
  // Just the two-legged parts, for wires to steer around.
  partBodies: Footprint[] = [];

  constructor(board: BoardProfile) {
    this.board = board;
    this.maxCol = firstPartColumn(board);
  }

  isFree(p: Point): boolean {
    const key = pointKey(p);
    if (this.realRails && p.kind === 'rail' && (!isRailHoleColumn(this.board, p.col) || nearBreak(this.board, p.col))) return false;
    return inBounds(this.board, p) && !this.occupied.has(key) && !this.covered.has(key) && !this.under.has(key);
  }

  // Rightmost column with anything in it.
  maxCol: number;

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

  // Everything that wires change, to put back for another go at them.
  snapshot(): () => void {
    const saved = {
      occupied: new Set(this.occupied),
      under: new Set(this.under),
      stripNet: new Map(this.stripNet),
      netStrips: new Map([...this.netStrips].map(([k, v]) => [k, [...v]])),
      stripUsers: new Map(this.stripUsers),
      maxCol: this.maxCol,
    };
    return () => {
      this.occupied = new Set(saved.occupied);
      this.under = new Set(saved.under);
      this.stripNet = new Map(saved.stripNet);
      this.netStrips = new Map([...saved.netStrips].map(([k, v]) => [k, [...v]]));
      this.stripUsers = new Map(saved.stripUsers);
      this.maxCol = saved.maxCol;
    };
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

// In order, the first that differs deciding; of the first `count` only, if given.
const lessThan = (a: number[], b: number[], count = a.length): boolean => {
  for (let i = 0; i < count; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
};

// Does a straight wire between two points pass over a chip body?
function crossesChip(a: Point, b: Point, ics: PlacedIc[]): boolean {
  const ya = pointY(a);
  const yb = pointY(b);
  const mid = (rowY('e') + rowY('f')) / 2;
  if ((ya - mid) * (yb - mid) >= 0) return false;
  const x = a.col + ((b.col - a.col) * (mid - ya)) / (yb - ya);
  return ics.some((ic) => isChip(ic.package) && x >= ic.startCol - 0.5 && x <= ic.startCol + ic.pins.length / 2 - 0.5);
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

// What a wire costs, among the arching wires already on the board. With the cost of the best wire so
// far, one that costs as much already is not looked at further: it has lost, and what is left to
// add takes longest to work out.
function wireCost(a: Point, b: Point, ics: PlacedIc[], isTaken: (key: string) => boolean, bodies: Footprint[], wires: readonly PlacedJumper[] = [], best = Infinity): number {
  const diagonal = a.col !== b.col && pointY(a) !== pointY(b);
  let cost = W.length * pointLength(a, b) + (diagonal ? W.diagonal : 0) + (crossesChip(a, b, ics) ? W.overChip : 0) + W.overPart * overCount(a, b, isTaken);
  if (cost >= best) return cost;
  cost += bodyCost(a, b, bodies);
  if (cost >= best) return cost;
  return cost + W.tangle * wires.filter((j) => arches(j) && tangled(a, b, j.from, j.to)).length;
}

const lineLength = (line: Corner[]): number => line.slice(1).reduce((sum, c, i) => sum + Math.abs(c.col - line[i].col) + Math.abs(c.y - line[i].y), 0);

// Where flat wires lie over each other: two pieces, one along and one across, that meet away from
// their ends.
function crossings(wires: PlacedJumper[]): number {
  const pieces = wires.map((j) => {
    const line = flatLine(j.from, j.path!, j.to);
    return line.slice(1).map((c, i) => [line[i], c] as const);
  });
  let count = 0;
  for (let i = 0; i < pieces.length; i++) {
    for (let k = i + 1; k < pieces.length; k++) {
      for (const one of pieces[i]) {
        for (const other of pieces[k]) {
          const flatOne = one[0].y === one[1].y;
          if (flatOne === (other[0].y === other[1].y)) continue;
          const [along, over] = flatOne ? [one, other] : [other, one];
          const [lo, hi] = [Math.min(along[0].col, along[1].col), Math.max(along[0].col, along[1].col)];
          const [top, bottom] = [Math.min(over[0].y, over[1].y), Math.max(over[0].y, over[1].y)];
          if (over[0].col > lo && over[0].col < hi && along[0].y > top && along[0].y < bottom) count++;
        }
      }
    }
  }
  return count;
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

  const partBodies = [...p.parts.flatMap((x) => partFootprint(x.kind, x.legs[0].hole, x.legs[1].hole) ?? []), ...p.ics.flatMap((ic) => (isChip(ic.package) ? [] : [packageBody(ic.package, ic.startCol)]))];
  let score = 0;
  // A bridge between the rails is still one more wire to cut and place, but it runs along the
  // left edge or past the circuit, out of the way, so its length doesn't count. A flat wire costs
  // its length, its bends and where it lies over another.
  score += W.cross * crossings(p.jumpers.filter((j) => j.path));
  for (const j of p.jumpers) {
    if (j.path) {
      score += W.jumper + (joinsRails(j) ? 0 : W.length * lineLength(flatLine(j.from, j.path, j.to)) + W.bend * j.path.length + W.manyBends * Math.max(0, j.path.length - EASY_BENDS) ** 2);
      continue;
    }
    score += W.jumper + (joinsRails(j) ? 0 : wireCost(j.from, j.to, p.ics, (k) => taken.has(k), partBodies));
  }
  const arching = p.jumpers.filter(arches);
  for (let i = 0; i < arching.length; i++) {
    for (let k = i + 1; k < arching.length; k++) if (tangled(arching[i].from, arching[i].to, arching[k].from, arching[k].to)) score += W.tangle;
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

// How far apart two points are along what conducts between them, in pitches: up and down a strip,
// along a rail on one side of its break, along a wire. Infinity if nothing joins them.
function conductorLength(p: Placement, from: Point, to: Point): number {
  const points = [from, to, ...p.ics.flatMap((ic) => ic.pins.map((x) => x.hole)), ...p.parts.flatMap((x) => x.legs.map((l) => l.hole)), ...p.jumpers.flatMap((j) => [j.from, j.to])];
  const keys = [...new Set(points.map(pointKey))];
  const at = new Map(points.map((pt) => [pointKey(pt), pt]));
  const index = new Map(keys.map((k, i) => [k, i]));
  const node = (pt: Point): string => (pt.kind === 'hole' ? stripKey(pt) : pt.kind === 'rail' ? `${pt.rail}:${p.board.splitRails ? railSide(p.board, pt.col) : ''}` : pointKey(pt));
  const wires = new Map<number, [number, number][]>();
  for (const j of p.jumpers) {
    const [a, b] = [index.get(pointKey(j.from))!, index.get(pointKey(j.to))!];
    const length = j.path ? lineLength(flatLine(j.from, j.path, j.to)) : pointLength(j.from, j.to);
    wires.set(a, [...(wires.get(a) ?? []), [b, length]]);
    wires.set(b, [...(wires.get(b) ?? []), [a, length]]);
  }
  const best = keys.map(() => Infinity);
  const done = keys.map(() => false);
  const goal = index.get(pointKey(to))!;
  best[index.get(pointKey(from))!] = 0;
  for (;;) {
    let i = -1;
    for (let k = 0; k < keys.length; k++) if (!done[k] && best[k] < Infinity && (i < 0 || best[k] < best[i])) i = k;
    if (i < 0 || i === goal) return best[goal];
    done[i] = true;
    const here = at.get(keys[i])!;
    for (let k = 0; k < keys.length; k++) {
      const there = at.get(keys[k])!;
      if (done[k] || node(here) !== node(there)) continue;
      const d = here.kind === 'hole' && there.kind === 'hole' ? Math.abs(rowY(here.row) - rowY(there.row)) : Math.abs(here.col - there.col);
      best[k] = Math.min(best[k], best[i] + d);
    }
    for (const [k, d] of wires.get(i) ?? []) best[k] = Math.min(best[k], best[i] + d);
  }
}

// How far each capacitor across a chip's supply is from that chip's supply and ground pins, along
// what conducts between them, all added up: the shorter, the better it does its work.
function capacitorReach(circuit: Circuit, catalog: Catalog, p: Placement): number {
  const netOf = new Map(circuit.nets.flatMap((n) => n.pins.map((pin) => [pin, n.name] as const)));
  let sum = 0;
  for (const [ref, chip] of supplyCapacitors(circuit, catalog)) {
    const part = p.parts.find((x) => x.ref === ref);
    const ic = p.ics.find((x) => x.ref === chip);
    if (!part || !ic) continue;
    const types = new Map(catalog.entry(ic.part)!.pins.map((x) => [x.name, x.type]));
    for (const leg of part.legs) {
      const net = netOf.get(`${ref}.${leg.pin}`);
      const pins = ic.pins.filter((x) => netOf.get(`${chip}.${x.name}`) === net && ['supply', 'negative-supply', 'ground'].includes(types.get(x.name)!));
      if (pins.length) sum += Math.min(REACH_MOST, ...pins.map((x) => conductorLength(p, leg.hole, x.hole)));
    }
  }
  return sum;
}

const mountOf = (p: Part): Mount => {
  const m = MOUNTS[p.kind];
  if (!m) throw new PlacementError('UNSUPPORTED_PART', `${p.ref} (${p.kind}) can't go on a breadboard here yet. Remove it, or use another part in its place.`);
  return m;
};

// What every strategy starts from.
interface Given {
  // Each pin's net, a net of its own for a leg left free.
  netOfPin: ReadonlyMap<string, string>;
  rails: Record<RailName, string | null>;
  supplies: SupplyLead[];
  supplyNets: ReadonlySet<string>;
  // The microcontroller board to the left of the breadboard, if there is one.
  boards: PlacedBoard[];
  // The modules, which get their places once the parts are down, and the nets their pins are on.
  modules: OnTheTable[];
  moduleNets: ReadonlySet<string>;
  directs: Direct[];
  // The nets of the parts with pins of their own, on the breadboard and beside it.
  chipNets: ReadonlySet<string | undefined>;
}

function givenBy(table: Table, catalog: Catalog, board: BoardProfile, crowded = false): Given {
  const { wired: circuit, directs, fed } = table;
  const netOfPin = new Map<string, string>();
  for (const net of circuit.nets) for (const pin of net.pins) netOfPin.set(pin, net.name);
  // A leg left free for the student's own signal gets a strip to itself.
  for (const part of circuit.parts) {
    if (part.kind === 'battery') continue;
    for (const pin of GENERIC_PINS[part.kind] ?? []) {
      const id = `${part.ref}.${pin}`;
      if (!netOfPin.has(id)) netOfPin.set(id, `~${id}`);
    }
  }

  const { rails, supplies } = assignRails(circuit, fed, table.circuit.supplies.some((s) => s.volts === 0) && !circuit.supplies.some((s) => s.volts === 0), crowded);

  // 1b. A board too big for the breadboard, on the table to its left. There is room for one.
  const besides = circuit.parts.filter((p) => p.kind === 'ic' && isBoard(catalog.entry(p.part!)!.package.type));
  if (besides.length > 1) {
    const named = besides.map((p) => `${p.ref} (${catalog.entry(p.part!)!.partNumber})`);
    throw new PlacementError('NO_ROOM', `${listed(named)} each sit beside the breadboard, and there is room there for one. Remove one of them, or build them as two circuits.`);
  }
  const boards = besides.map((part) => {
    const entry = catalog.entry(part.part!)!;
    return besideAt(part, entry, boardLies(entry.package.type as BoardPackage));
  });
  const modules = modulesOf(table, catalog);
  const [none] = withoutRoom(board, modules.map((m) => m.lay));
  if (none) throw new PlacementError('NO_ROOM', `There is no room left beside the breadboard for ${none}. Remove a module, or build them as two circuits.`);
  const moduleNets = new Set(modules.flatMap(({ part, entry }) => entry.pins.flatMap((p) => netOfPin.get(`${part.ref}.${p.name}`) ?? [])));
  const chipNets = new Set(circuit.parts.filter((p) => p.kind === 'ic').flatMap((p) => catalog.entry(p.part!)!.pins.map((pin) => netOfPin.get(`${p.ref}.${pin.name}`))));
  return { netOfPin, rails, supplies, supplyNets: new Set(supplies.map((s) => s.net)), boards, modules, moduleNets, directs, chipNets };
}

// A board or a module lying there, each of its pins where that puts it, by what is printed at it.
const besideAt = ({ ref, labels }: Part, entry: CatalogEntry, lies: Lies): PlacedBoard => {
  const pack = entry.package as BesidePack;
  const mark = (p: CatalogEntry['pins'][number]) => (pack.type === 'MODULE' ? labelOn(entry, p.name, labels) : markOf(pack.type, p));
  return { ref, part: entry.id, package: pack, lies, pins: entry.pins.map((p) => ({ number: p.number, name: p.name, socket: socketIn(pack, lies, ref, { number: p.number, name: p.name, mark: mark(p) }) })) };
};

// What a strategy comes to: the chips from left to right with the column each starts at, and the
// two-legged parts in the order they are put down. Strategies that come to the same thing give the
// same board.
interface Arrangement {
  chips: { part: Part; startCol: number }[];
  passives: Part[];
}

function arrange(circuit: Circuit, catalog: Catalog, board: BoardProfile, strategy: Strategy, { netOfPin, supplyNets, chipNets }: Given): Arrangement {
  // 2. Chips, left to right, notch facing left.
  const ended = atTheEnd(circuit, catalog);
  const firstCol = ended ? 1 : firstPartColumn(board);
  const start = ended ? 1 : firstCol + strategy.icStart;
  let col = start;
  // Close up: the right-most leg and body edge so far.
  let lastLeg = -Infinity;
  let lastEdge = -Infinity;
  // A controller board first: most wires go to it. Then chips, then the other parts with
  // fixed feet.
  const other = (p: Part) => {
    const entry = catalog.entry(p.part!)!;
    return isController(entry) ? -1 : Number(entry.family !== undefined);
  };
  const rank = new Map(strategy.chips?.map((ref, i) => [ref, i]));
  let chips = circuit.parts
    .filter((p) => p.kind === 'ic' && !isBeside(catalog.entry(p.part!)!.package.type))
    .sort((a, b) => other(a) - other(b) || (rank.get(a.ref) ?? 0) - (rank.get(b.ref) ?? 0) || compareRefs(a.ref, b.ref));
  // Closed up, the row is full and a long wire hardly finds a way along it: a part with fixed feet
  // goes right after the chip it shares the most nets with, as on a board built by hand.
  if (strategy.tight) {
    const ownNets = (p: Part) => new Set(catalog.entry(p.part!)!.pins.flatMap((pin) => netOfPin.get(`${p.ref}.${pin.name}`) ?? []).filter((n) => !supplyNets.has(n)));
    const fixed = (p: Part) => other(p) === 1;
    const hosts = chips.filter((p) => !fixed(p)).map((chip) => ({ chip, nets: ownNets(chip), next: [] as Part[] }));
    const loose: Part[] = [];
    for (const part of chips.filter(fixed)) {
      const nets = ownNets(part);
      let host: (typeof hosts)[number] | undefined;
      let most = 0;
      for (const h of hosts) {
        const shared = [...h.nets].filter((n) => nets.has(n)).length;
        if (shared > most) [host, most] = [h, shared];
      }
      (host?.next ?? loose).push(part);
    }
    chips = [...hosts.flatMap((h) => [h.chip, ...h.next]), ...loose];
  }
  const placed: Arrangement['chips'] = [];
  for (const chip of chips) {
    const entry = catalog.entry(chip.part!)!;
    const { package: pack } = entry;
    if (strategy.tight) {
      const legs = entry.pins.map((p) => pinHole(pack, p.number, 0).col);
      const [left] = bodyEnds(packageBody(pack, 0));
      col = Math.max(start, lastLeg + (strategy.gap ?? IC_GAP) + 1 - Math.min(...legs), Math.ceil(lastEdge + ROOMY - left));
      lastLeg = col + Math.max(...legs);
      lastEdge = bodyEnds(packageBody(pack, col))[1];
    }
    if (col + columnsOf(pack) - 1 > board.columns) {
      const before = placed.length === 1 ? 'the part before it takes' : `the ${placed.length} parts before it take`;
      const why = placed.length ? `There is no room left for ${chip.ref}: ${before} up the whole length of the ${boardInWords(board)}.` : `${chip.ref} is too long for a ${boardInWords(board)}.`;
      throw new PlacementError('NO_ROOM', `${why} ${whatToDo(board)}`);
    }
    placed.push({ part: chip, startCol: col });
    col += columnsOf(pack) + (strategy.gap ?? IC_GAP) + (ended && placed.length === 1 ? strategy.icStart - IC_STARTS[0] : 0);
  }
  const touchesChip = (p: Part) => GENERIC_PINS[p.kind]!.some((pin) => chipNets.has(netOfPin.get(`${p.ref}.${pin}`)));
  const passives = circuit.parts.filter((p) => p.kind !== 'ic' && p.kind !== 'battery');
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
  return { chips: placed, passives };
}

// How a layout is wired with flat wires. Most: a board no tidier than this is not wanted, so its wires
// are given up on once they come to as much. Goes: how often they are begun again. Pins first: the
// ways from every capacitor across a chip's supply to its pins are laid before all else, not only
// from those right across the channel from one. Tried: the layouts wired already, which are not wired
// again.
interface FlatTry {
  most: number;
  goes: number;
  pinsFirst: boolean;
  tried: Set<string>;
}

function placeWith(circuit: Circuit, catalog: Catalog, board: BoardProfile, given: Given, { chips, passives }: Arrangement, { rows, spare }: Pick<Strategy, 'rows' | 'spare'>, flatTry?: FlatTry): Placement {
  const { netOfPin, rails, supplyNets, boards, modules, moduleNets, directs } = given;
  // A board beside the breadboard moves the lead of a supply it gives to where its wire goes.
  let supplies = given.supplies;
  const railFor = (net: string, half: Half): RailName | undefined => RAILS.find((r) => rails[r] === net && railHalf(r) === half);

  const state = new BoardState(board);
  const flat = !!flatTry;
  const ics: PlacedIc[] = [];
  const parts: PlacedPart[] = [];
  const jumpers: PlacedJumper[] = [];
  const ended = atTheEnd(circuit, catalog);
  const firstCol = ended ? 1 : firstPartColumn(board);
  for (const { part: chip, startCol } of chips) {
    const entry = catalog.entry(chip.part!)!;
    const { package: pack } = entry;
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
    if (!isChip(pack)) state.partBodies.push(body);
  }
  // What a board on the breadboard gives comes onto the rails on the side its pin is on.
  supplies = supplies.map((s) => {
    const pin = ics.find((ic) => ic.ref === s.by)?.pins.find((p) => netOfPin.get(`${s.by}.${p.name}`) === s.net);
    const rail = pin && railFor(s.net, halfOf(pin.hole.row));
    return rail ? { ...s, rail } : s;
  });

  // 3. Two-legged parts.
  const partNets = new Map<Part, string[]>();
  const netsOf = (part: Part): string[] => {
    let nets = partNets.get(part);
    if (!nets) {
      nets = GENERIC_PINS[part.kind]!.map((pin) => netOfPin.get(`${part.ref}.${pin}`)!);
      partNets.set(part, nets);
    }
    return nets;
  };
  // The sockets of the board beside the breadboard, by net (supplies go to the rails): a net's
  // first strip goes on the side of the breadboard its wire comes from, and near its end.
  const netSockets = new Map<string, Socket[]>();
  for (const b of boards) {
    for (const p of b.pins) {
      const net = netOfPin.get(`${b.ref}.${p.name}`);
      if (net && !supplyNets.has(net)) netSockets.set(net, [...(netSockets.get(net) ?? []), p.socket]);
    }
  }
  // A capacitor across a chip's supply (supplyCapacitors): for each of its legs, that chip's supply
  // or ground pins on the leg's net; one from a chip's pin to ground: that pin. One across the
  // supply with no chip to go to: where the supply comes in, past the right end of the circuit on
  // the rails of the supply's leads (leads.ts).
  const atPins = new Map<Part, Hole[][]>();
  const atLeads = new Set<Part>();
  const across = supplyCapacitors(circuit, catalog);
  const grounds = new Set(supplies.filter((s) => s.volts === 0).map((s) => s.net));
  for (const part of passives) {
    if (across.has(part.ref) && !across.get(part.ref)) atLeads.add(part);
    // A capacitor from one pin of a chip to ground (a 555's control pin): at that pin.
    if (!across.has(part.ref) && (part.kind === 'capacitor' || part.kind === 'capacitor-polarized')) {
      const nets = netsOf(part);
      const onPin = (net: string) => ics.flatMap((ic) => (isChip(ic.package) ? ic.pins.filter((p) => netOfPin.get(`${ic.ref}.${p.name}`) === net).map((p) => p.hole) : []));
      const pins = nets.map((net) => (grounds.has(net) ? [] : onPin(net)));
      if (nets.some((net) => grounds.has(net)) && pins.some((p) => p.length === 1)) atPins.set(part, pins);
      continue;
    }
    const ic = ics.find((x) => x.ref === across.get(part.ref));
    if (!ic) continue;
    const types = new Map(catalog.entry(ic.part)!.pins.map((p) => [p.name, p.type]));
    const power = ic.pins.filter((p) => ['supply', 'negative-supply', 'ground'].includes(types.get(p.name)!));
    atPins.set(part, netsOf(part).map((net) => power.filter((p) => netOfPin.get(`${ic.ref}.${p.name}`) === net).map((p) => p.hole)));
  }
  // The leads go where most of what is on the supplies is (leadsFor), unless a supply has only one
  // rail or a board gives it.
  const source = supplies.find((s) => s.volts !== 0);
  const leadHalf = (): Half => {
    if (!source) return 'top';
    if (source.by || !railFor(source.net, 'top') || !railFor(source.net, 'bottom')) return railHalf(source.rail);
    const strips = [...supplyNets].flatMap((net) => state.strips(net));
    return strips.filter((k) => parseStrip(k).half === 'bottom').length * 2 > strips.length ? 'bottom' : 'top';
  };
  // About how far the legs are from those pins along what will conduct between them: nothing in a
  // pin's own strip; from a strip of their own, a wire to the rail, along it and a wire back in the
  // same half, or a short wire straight across the channel to a pin facing it (joinShort); from the
  // other half, round by the bridges between the rails at the end of the board. From where the
  // supply comes in: the columns back from the right end of what is down so far, and three more in
  // the other half.
  const bridgeCol = ended ? board.columns : board.railStart;
  const offLead = (legs: Hole[]): number => Math.max(0, state.maxCol - Math.max(legs[0].col, legs[1].col)) + (halfOf(legs[0].row) === leadHalf() ? 0 : 3);
  const offPin = (pins: Hole[], leg: Hole): number => {
    if (!pins.length) return 0;
    return Math.min(
      ...pins.map((h) => {
        const along = Math.abs(h.col - leg.col);
        if (stripKey(h) === stripKey(leg)) return 0;
        if (halfOf(h.row) === halfOf(leg.row) || along <= 1) return 4 + along;
        return 16 + Math.abs(h.col - bridgeCol) + Math.abs(leg.col - bridgeCol);
      }),
    );
  };

  // A net with many legs fills its strips one after another. Legs packed into a strip until it is
  // full leave no hole for the wire that joins it to the rest of its net, and the board can't be
  // wired: with Strategy.spare, no part takes a strip of a net (with its legs or lying over it)
  // down to fewer than SPARE free holes. The net then goes on in another strip, joined by a wire.
  const freeIn = (key: string): number => {
    const { half, col: c } = parseStrip(key);
    return (half === 'top' ? TOP_ROWS : BOTTOM_ROWS).filter((r) => state.isFree(hole(c, r))).length;
  };
  const roomToWire = (part: Part, legs: Hole[], covers: Hole[]): boolean => {
    const nets = netsOf(part);
    const taken = new Map<string, { holes: number; net: string | null | undefined }>();
    const take = (h: Hole, net: string | null | undefined) => {
      const key = stripKey(h);
      const t = taken.get(key);
      taken.set(key, { holes: (t?.holes ?? 0) + 1, net: t?.net ?? state.stripNet.get(key) ?? net });
    };
    legs.forEach((h, k) => take(h, nets[k]));
    covers.forEach((h) => take(h, undefined));
    // A leg left free for the student's own signal (a `~` net) needs no wire.
    return [...taken].every(([key, { holes, net }]) => !net || net.startsWith('~') || freeIn(key) - holes >= SPARE);
  };

  // Can the part's body go into these two holes? If so, the holes it lies over and how many
  // bodies it would crowd.
  const fits = (part: Part, pair: Hole[]): { covers: Hole[]; crowd: number } | undefined => {
    if (!state.isFree(pair[0]) || !state.isFree(pair[1])) return undefined;
    if (stripKey(pair[0]) === stripKey(pair[1])) return undefined;
    const covers = mountOf(part).style === 'axial' ? holesBetween(pair[0], pair[1]) ?? [] : [];
    if (covers.some((h) => !state.isFree(h))) return undefined;
    if (spare && !roomToWire(part, pair, covers)) return undefined;
    const body = partFootprint(part.kind, pair[0], pair[1]);
    const gaps = body ? state.bodies.map((b) => footprintGap(body, b)) : [];
    if (gaps.some((g) => g < MIN_GAP)) return undefined;
    return { covers, crowd: gaps.filter((g) => g < ROOMY).length };
  };

  // What putting the part's legs (in pin order) into these holes costs: for a capacitor across a
  // chip's supply or from a chip's pin to ground, how far it is from those pins first; then extra
  // wires, then a comfortable span, room around it, the side of its chip it is drawn on, short
  // wires, and staying to the left. What a leg adds depends only on the strip it is in, and a strip
  // is shared by many spots, so that is worked out once for each strip (legsOf). Checking a body
  // against every other body takes longest, so a spot that would lose to the best one so far even
  // with all the room in the world is dropped before that.

  // A leg in a strip: how far it is from its chip's pins, the extra wires the strip will need, and
  // roughly how long they are. Undefined if the strip belongs to another net.
  interface Leg {
    off: number;
    wires: number;
    spread: number;
  }
  const legIn = (net: string, leg: Hole, pins: Hole[]): Leg | undefined => {
    const key = stripKey(leg);
    const owner = state.stripNet.get(key);
    if (owner !== undefined && owner !== net) return undefined;
    const off = offPin(pins, leg);
    if (owner !== undefined) return { off, wires: 0, spread: 0 };
    // A fresh strip for this net: it will need a wire to the rail or to the net's other strips.
    const half = halfOf(leg.row);
    const wires = supplyNets.has(net) ? (railFor(net, half) ? 1 : 3) : state.strips(net).length > 0 ? 1 : 0;
    // Across the channel costs extra, and more again if the way across is over a chip.
    let nearest = Infinity;
    for (const other of state.strips(net)) {
      const s = parseStrip(other);
      const across = s.half !== half;
      const overChip = across && ics.some((ic) => s.col >= ic.startCol && s.col < ic.startCol + columnsOf(ic.package));
      nearest = Math.min(nearest, Math.abs(s.col - leg.col) + (across ? 3 : 0) + (overChip ? 4 : 0));
    }
    if (nearest === Infinity) {
      for (const s of netSockets.get(net) ?? []) {
        const across = (s.y < (rowY('e') + rowY('f')) / 2 ? 'top' : 'bottom') !== half;
        nearest = Math.min(nearest, leg.col - s.col + (across ? 3 : 0));
      }
    }
    return { off, wires, spread: nearest < Infinity ? nearest : 0 };
  };
  // The same for either leg of a part and any hole, while nothing on the board changes.
  const legsOf = (part: Part): ((k: number, leg: Hole) => Leg | undefined) => {
    const nets = netsOf(part);
    const pins = atPins.get(part);
    const known: (Leg | undefined)[][] = [[], []];
    return (k, leg) => {
      const strip = leg.col * 2 + (halfOf(leg.row) === 'top' ? 0 : 1);
      if (!(strip in known[k])) known[k][strip] = legIn(nets[k], leg, pins?.[k] ?? []);
      return known[k][strip];
    };
  };

  // The drawing has a part left or right of each chip it is wired to: on the board too, so that the
  // signal runs the same way on both. How many chips it is on the other side of.
  const drawn = (ref: string): number | undefined => circuit.layout?.parts[ref]?.x;
  const sidesOfChips = new Map<Part, { left: boolean; start: number; end: number }[]>();
  const wrongSide = (part: Part, legs: Hole[]): number => {
    let sides = sidesOfChips.get(part);
    if (!sides) {
      const x = drawn(part.ref);
      const nets = netsOf(part).filter((n) => !supplyNets.has(n));
      sides = ics.flatMap((ic) => {
        const chipX = drawn(ic.ref);
        if (x === undefined || chipX === undefined || chipX === x || !ic.pins.some((p) => nets.includes(netOfPin.get(`${ic.ref}.${p.name}`)!))) return [];
        return [{ left: x < chipX, start: ic.startCol, end: ic.startCol + columnsOf(ic.package) - 1 }];
      });
      sidesOfChips.set(part, sides);
    }
    const at = (legs[0].col + legs[1].col) / 2;
    return sides.reduce((wrong, { left, start, end }) => wrong + ((left ? at > end : at < start) ? 1 : 0), 0);
  };

  const spanCost = (mount: Mount, legs: Hole[]) => Math.abs(holeDistance(legs[0], legs[1]) - mount.preferred);

  // The whole cost, for a part with this much crowding it. Undefined if a strip belongs to another net.
  const legCost = (part: Part, legs: Hole[], crowd: number, legAt = legsOf(part), span = spanCost(mountOf(part), legs)): number[] | undefined => {
    const [a, b] = [legAt(0, legs[0]), legAt(1, legs[1])];
    if (!a || !b) return undefined;
    const off = atLeads.has(part) ? offLead(legs) : a.off + b.off;
    return [off, a.wires + b.wires, span, crowd, wrongSide(part, legs), a.spread + b.spread, Math.min(legs[0].col, legs[1].col), rows.indexOf(legs[0].row)];
  };

  // Where in a cost the bodies it would crowd are counted: after all that needs no look at them.
  const CROWD = 3;

  interface Spot {
    cost: number[];
    legs: Hole[];
    covers: Hole[];
  }

  // Every pair of holes a part could go into, in both leg orders. Parts go near what is
  // already on the board: a few columns past the rightmost lead is always enough, and
  // searching the whole board would only slow every strategy down.
  interface Candidate {
    // In both orders.
    legs: [Hole[], Hole[]];
    span: number;
    // The column furthest right.
    last: number;
  }
  const candidateLists = new Map<Mount, Candidate[]>();
  const candidatesFor = (mount: Mount): Candidate[] => {
    let list = candidateLists.get(mount);
    if (list) return list;
    list = [];
    const add = (a: Hole, b: Hole) => list!.push({ legs: [[a, b], [b, a]], span: spanCost(mount, [a, b]), last: Math.max(a.col, b.col) });
    for (const row of rows) {
      for (let c = firstCol; c <= board.columns; c++) {
        for (const span of mount.spans) {
          if (c + span <= board.columns) add(hole(c, row), hole(c + span, row));
        }
      }
    }
    if (mount.style === 'axial') {
      for (let c = firstCol; c <= board.columns; c++) {
        for (const [top, bottom] of [['e', 'f'], ['d', 'g']] as [RowLetter, RowLetter][]) {
          if (mount.spans.includes(holeDistance(hole(c, top), hole(c, bottom)))) add(hole(c, top), hole(c, bottom));
        }
      }
    }
    candidateLists.set(mount, list);
    return list;
  };

  const bestSpot = (part: Part): Spot | undefined => {
    const lastCol = Math.min(board.columns, state.maxCol + 8);
    const legAt = legsOf(part);
    let best: Spot | undefined;
    for (const { legs: orders, span, last } of candidatesFor(mountOf(part))) {
      if (last > lastCol) continue;
      // Worked out once for both orders of its legs, for the first that isn't worse than the best so
      // far before its body is looked at.
      let first: Hole[] | undefined;
      let fit: { covers: Hole[]; crowd: number } | undefined;
      for (const legs of orders) {
        const cost = legCost(part, legs, 0, legAt, span);
        if (!cost || (best && lessThan(best.cost, cost, CROWD))) continue;
        first ??= legs;
        if (best && !lessThan(cost, best.cost)) continue;
        fit ??= fits(part, first);
        if (!fit) break;
        cost[CROWD] = fit.crowd;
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
      throw new PlacementError('SHORTED_PART', `Both legs of ${part.ref} are on the same wire, so it does nothing. Check its wires.`);
    }
    const spot = bestSpot(part);
    if (!spot) throw new PlacementError('NO_ROOM', `There is no room left for ${part.ref}: the parts before it fill the ${boardInWords(board)}. ${whatToDo(board)}`);
    put(i, spot);
  });

  // Placed one at a time, an early part can't know where the later ones will go: an LED put
  // down before its resistor can end up far from it. So each part is lifted and put back
  // where it now fits best, with all the others in place, until nothing moves. Only a real
  // gain (closer to its chip's pins, fewer wires, a better span, more room, the side it is drawn
  // on, shorter wires) moves a part.
  for (let pass = 0; pass < REFINE_PASSES; pass++) {
    let moved = false;
    passives.forEach((part, i) => {
      const here = spots[i];
      lift(i);
      const fit = fits(part, here.legs);
      const now = (fit && legCost(part, here.legs, fit.crowd)) ?? [Infinity, Infinity, Infinity, Infinity, Infinity, Infinity];
      const there = bestSpot(part);
      if (there && lessThan(there.cost.slice(0, 6), now.slice(0, 6))) {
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

  if (flatTry) {
    const layout = layoutKey({ ics, parts });
    if (flatTry.tried.has(layout)) throw new PlacementError('NO_FLAT', 'This layout was tried.');
    flatTry.tried.add(layout);
  }

  // The modules, each over the columns of the strips its signals go to. A signal with nothing on the
  // breadboard yet gets a strip by the module's pin (boardWires), so it pulls nowhere.
  const besideModules: PlacedBoard[] = [];
  if (modules.length) {
    const lay = modules.map(({ part, entry, lay: own }): ModuleToLay => {
      const wants = entry.pins.flatMap((p, i) => {
        const net = netOfPin.get(`${part.ref}.${p.name}`);
        const strips = net && !supplyNets.has(net) ? state.strips(net).map(parseStrip) : [];
        return strips.length ? [{ i, strips }] : [];
      });
      // How far the pin is from the leftmost of those it is lined up by.
      const pack = entry.package as BesidePack;
      const { from, to } = linedUp(pack);
      const off = (i: number, side: 'above' | 'below') => (!pack.spots ? (side === 'above' ? i : entry.pins.length - 1 - i) : side === 'above' ? pinOn(pack, i + 1).u - from : to - pinOn(pack, i + 1).u);
      const cost = (first: number, side: 'above' | 'below') =>
        wants.reduce((sum, { i, strips }) => sum + Math.min(...strips.map((s) => Math.abs(s.col - first - off(i, side)) + ((s.half === 'top') === (side === 'above') ? 0 : ACROSS))), 0);
      return { ...own, cost };
    });
    const lies = layModules(board, lay);
    for (const { part, entry } of [...modules].sort((a, b) => compareRefs(a.part.ref, b.part.ref))) {
      besideModules.push(besideAt(part, entry, lies.get(part.ref)!));
    }
  }
  const beside = [...boards, ...besideModules];
  const pinsOf = new Map([...boards.map((b) => [b.ref, catalog.entry(b.part)!.pins] as const), ...modules.map((m) => [m.part.ref, m.entry.pins] as const)]);
  const socketOn = (pin: string) => {
    const dot = pin.indexOf('.');
    return beside.find((b) => b.ref === pin.slice(0, dot))!.pins.find((p) => p.name === pin.slice(dot + 1))!.socket;
  };
  const inRow = (at: Socket, row?: 1 | 2): Socket => {
    const b = row && beside.find((x) => x.ref === at.ref);
    return b ? rowOf(at, b.package, b.lies, row) : at;
  };
  const direct = directs.map((d, i): PlacedDirect => ({ id: `S${i + 1}`, joins: d.joins.map((j) => ({ net: j.net, from: socketOn(j.from), to: inRow(socketOn(j.to), j.row) })), ...(d.plug ? { plug: true as const } : {}), ...(d.shared ? { shared: true as const } : {}) }));
  const halfBy = (b: PlacedBoard): Half | undefined => (b.lies.side === 'left' ? undefined : b.lies.side === 'above' ? 'top' : 'bottom');
  // The rails of a net a wire from it can go to: for a module those on its side, if there are any.
  const railsFor = (b: PlacedBoard, net: string): RailName[] => {
    const own = (Object.keys(rails) as RailName[]).filter((r) => rails[r] === net);
    const near = own.filter((r) => railHalf(r) === halfBy(b));
    return near.length ? near : own;
  };

  // A leg of a capacitor across a chip's supply that is not in the strip of the chip's pin on its
  // net, but across the channel from it and a column away at most: its strip, and that pin's.
  // Never two strips each joined to the other, with no way to the rail.
  const toPin = new Map<string, string>();
  passives.forEach((part, i) => {
    const pins = atPins.get(part);
    if (!pins || !across.get(part.ref)) return;
    spots[i].legs.forEach((leg, k) => {
      const key = stripKey(leg);
      if (pins[k].some((h) => stripKey(h) === key)) return;
      const facing = pins[k].find((h) => halfOf(h.row) !== halfOf(leg.row) && Math.abs(h.col - leg.col) <= 1);
      if (facing && !toPin.has(stripKey(facing)) && ![...toPin.values()].includes(key)) toPin.set(key, stripKey(facing));
    });
  });

  // With flat wires, any leg of such a capacitor in a strip of its own, the nearest first: its strip,
  // and those of the chip's pins on its net. A flat wire can go round the end of the chip.
  const nearPins = flat
    ? passives
        .flatMap((part, i) =>
          across.get(part.ref) ? spots[i].legs.map((leg, k) => ({ key: stripKey(leg), facing: toPin.has(stripKey(leg)), pins: atPins.get(part)![k].map(stripKey), off: Math.min(...atPins.get(part)![k].map((h) => Math.abs(h.col - leg.col) + (halfOf(h.row) === halfOf(leg.row) ? 0 : 3))) })) : [],
        )
        .filter(({ key, pins }) => pins.length && !pins.includes(key))
        .sort((a, b) => a.off - b.off)
    : [];

  // 4. Wires. A board for flat wires has only flat ones on it: when one finds no way, the wires
  // are laid again from the start with its net first, which then gets its way while the board
  // is still empty. A board where they never all find one is no board for flat wires.
  const unwired = state.snapshot();
  const firstSupplies = supplies;
  let nextId = 1;
  const isTaken = (key: string) => state.occupied.has(key) || state.covered.has(key) || state.under.has(key);
  // Flat wires find their way around what is down, and each other. One lies over the holes of an
  // empty strip freely, and over a strip in use only if it has to; never over the last free hole
  // of a strip whose net still has wires to come, which may need it.
  const freeLeft = new Map<string, number>();
  const wired = new Set<string>();
  // Parts lying flat go in after the wires (steps.ts), so a flat wire may pass under one, straight
  // across: the router keeps to that, and the holes between its legs cost nothing more here.
  const lyingParts = passives.flatMap((part, i) => (mountOf(part).style === 'axial' ? [i] : []));
  const lyingLegs = lyingParts.map((i) => spots[i].legs as [Hole, Hole]);
  const lyingBodies = new Set(lyingParts.map((i) => bodyOf[i]));
  const lyingOver = new Set(lyingParts.flatMap((i) => spots[i].covers.map(pointKey)));
  const overHole = (p: Point): number | undefined => {
    const key = pointKey(p);
    if (state.occupied.has(key)) return undefined;
    if (state.covered.has(key)) return lyingOver.has(key) ? 0 : undefined;
    if (p.kind !== 'hole' || state.under.has(key)) return 0;
    const strip = stripKey(p);
    const net = state.stripNet.get(strip);
    if (!net) return W.overEmpty;
    if (wired.has(net)) return W.overUsed;
    // Over the hole next to the rails, it is in the way of the strip's wire to its rail.
    if (supplyNets.has(net) && (p.row === 'a' || p.row === 'j')) return W.overTap;
    let left = freeLeft.get(strip);
    if (left === undefined) freeLeft.set(strip, (left = freeHoles(strip).length));
    return left > 1 ? W.overUsed : undefined;
  };
  const router = flat ? new FlatRouter(board, (p) => state.isFree(p), overHole, state.bodies.filter((b) => !lyingBodies.has(b)), lyingLegs) : undefined;
  const wireScore = (j: PlacedJumper): number =>
    W.jumper + (joinsRails(j) ? 0 : W.length * lineLength(flatLine(j.from, j.path ?? [], j.to)) + W.bend * (j.path?.length ?? 0) + W.manyBends * Math.max(0, (j.path?.length ?? 0) - EASY_BENDS) ** 2);
  // What the wires may come to: more in all than a tidier board, or, laid again (improve), than they
  // did, is not wanted.
  let budget = flatTry?.most ?? Infinity;
  let spent = flat ? scorePlacement({ board, rails, supplies, ics, parts, jumpers, beside }) : 0;
  const unspent = spent;
  // The least the nets not laid yet still come to: a wire a hole long for each strip but one, less
  // the short ways from capacitors that are laid already.
  const leastOf = (net: string): number => (W.jumper + W.length) * Math.max(0, state.strips(net).length - 1 - jumpers.filter((j) => j.net === net && j.purpose === 'link').length);
  let owed = 0;
  // How each flat wire was laid, to lay it again (improve).
  const routeOf = new Map<PlacedJumper, FlatRoute>();
  const layRoute = (route: FlatRoute) => {
    router!.lay(route);
    for (const p of route.under) state.under.add(pointKey(p));
  };
  const addJumper = (net: string, purpose: JumperPurpose, from: Point, to: Point, route?: FlatRoute) => {
    state.insert(from);
    state.insert(to);
    if (route) layRoute(route);
    freeLeft.clear();
    router?.forget();
    const j: PlacedJumper = { id: `W${nextId++}`, net, purpose, from, to, ...(route ? { path: samePoint(from, route.from) ? route.corners : [...route.corners].reverse() } : {}) };
    jumpers.push(j);
    if (!flat) return;
    if (route) routeOf.set(j, route);
    if (purpose !== 'board') spent += wireScore(j) + W.cross * (route?.crossings ?? 0);
    if (spent + owed >= budget) throw new PlacementError('NO_FLAT', 'Another board is tidier.');
  };
  const freeHoles = (key: string): Hole[] => {
    const { half, col: c } = parseStrip(key);
    const rows = half === 'top' ? TOP_ROWS : [...BOTTOM_ROWS].reverse();
    return rows.map((r) => hole(c, r)).filter((h) => state.isFree(h));
  };
  // For the student: a strip by the chip pins and parts in it, a rail by where it is, its colour
  // and its supply, as the build steps name them.
  const stripInWords = (key: string): string => {
    const here = [
      ...ics.flatMap((ic) => ic.pins.filter((p) => stripKey(p.hole) === key).map((p) => `${ic.ref} pin ${p.number}`)),
      ...parts.filter((p) => p.legs.some((l) => stripKey(l.hole) === key)).map((p) => p.ref),
    ];
    return here.length ? `the strip of ${listed(here)}` : 'a strip';
  };
  const railColour = (rail: RailName) => (rail.endsWith('+') ? 'red' : 'blue');
  const railVolts = (rail: RailName) => {
    const supply = supplies.find((s) => s.net === rails[rail]);
    return supply ? ` (${voltsName(supply.volts)})` : '';
  };
  const railInWords = (rail: RailName) => `${railHalf(rail)} ${railColour(rail)} rail${railVolts(rail)}`;
  const needHoles = (key: string, net: string): Hole[] => {
    const free = freeHoles(key);
    if (free.length === 0) {
      const strip = stripInWords(key);
      throw new NoHoleForWire(`${strip[0].toUpperCase()}${strip.slice(1)} has no free hole left for ${wireInWords(circuit, catalog, net)} to its rail. ${whatToDo(board)}`);
    }
    return free;
  };

  // Each supply strip gets a short wire to its rail, from the hole nearest that rail.
  const usedRails = new Map<string, Set<RailName>>();
  // A strip of a capacitor across a chip's supply that faces the chip's pin on its net across the
  // channel gets a wire to that pin's strip instead, if a short one goes there clear of the chip
  // and the parts: one wire either way, and the capacitor is then right at both pins, not at one
  // and round by the rails at the other.
  // The same for any strip, to whichever of these others the best short wire goes to.
  const joinShort = (net: string, key: string, others: string[]): boolean => {
    const pairs = freeHoles(key).flatMap((from) => others.flatMap(freeHoles).map((to) => ({ from, to })));
    let pick: { from: Hole; to: Hole } | undefined;
    let bestCost = Infinity;
    for (const pair of pairs) {
      if (pointLength(pair.from, pair.to) > PIN_LINK || crossesChip(pair.from, pair.to, ics) || bodyCost(pair.from, pair.to, state.partBodies) > 0) continue;
      const cost = wireCost(pair.from, pair.to, ics, isTaken, state.partBodies, jumpers, bestCost);
      if (cost < bestCost) [bestCost, pick] = [cost, pair];
    }
    if (pick) addJumper(net, 'link', pick.from, pick.to);
    return !!pick;
  };
  // A supply with a single strip on one side of the channel and the rest on the other: by the rails,
  // that strip takes a wire to its rail and another that brings the supply to that rail. One short
  // wire straight across to a strip that faces it, or a column off, does for both; one on more of a
  // slant is harder to follow than the rails. With a single strip on each side, the one that stays
  // on its rail is on the side of the other supplies.
  const loneStrip = (net: string): { key: string; facing: string[] } | undefined => {
    if (!railFor(net, 'top') || !railFor(net, 'bottom')) return undefined;
    const on = (half: Half) => state.strips(net).filter((k) => parseStrip(k).half === half && !toPin.has(k));
    const [top, bottom] = [on('top'), on('bottom')];
    if (!top.length || !bottom.length || Math.min(top.length, bottom.length) > 1) return undefined;
    const others = [...supplyNets].filter((n) => n !== net).flatMap((n) => state.strips(n));
    const low = others.filter((k) => parseStrip(k).half === 'bottom').length;
    const topGoes = top.length === bottom.length ? low > others.length - low : top.length === 1;
    const [key, across] = topGoes ? [top[0], bottom] : [bottom[0], top];
    return { key, facing: across.filter((k) => Math.abs(parseStrip(k).col - parseStrip(key).col) <= 1) };
  };
  // The side of the break in the middle of a rail that everything else of its net is on, the bridge
  // at the left end too. Undefined on a board with no break, or when both sides are in use.
  const restOn = (net: string, rail: RailName, key: string): RailSide | undefined => {
    if (!board.splitRails) return undefined;
    const others = state.strips(net).filter((k) => k !== key && !toPin.has(k)).map(parseStrip);
    const sides = new Set(others.filter((o) => (railFor(net, o.half) ?? rail) === rail).map((o) => railSide(board, o.col)));
    if (!ended && others.some((o) => (railFor(net, o.half) ?? rail) !== rail)) sides.add('left');
    return sides.size === 1 ? [...sides][0] : undefined;
  };
  // A supply that a controller board gives to a single strip: the board's own wire goes straight
  // there (boardWires), or a short wire from its pin's strip, not to a rail and from the rail on.
  // Never the ground of a circuit with signals to connect: the student's leads go on its rail.
  const giverOf = (net: string): string | undefined =>
    supplies.find((s) => s.net === net && !(s.volts === 0 && circuit.terminals?.length))?.by;
  const straight = new Set(
    [...supplyNets].filter((net) => {
      // A module needs that supply too.
      if (moduleNets.has(net)) return false;
      const giver = boards.find((b) => b.ref === giverOf(net));
      const strips = state.strips(net);
      if (!giver || strips.length !== 1) return false;
      // Pins joined inside the board need only one wire between them (boardWires), from the first.
      const joinedTo = new Map(catalog.entry(giver.part)!.pins.map((p) => [p.name, p.joined ?? p.name]));
      const pins = giver.pins.filter((p) => netOfPin.get(`${giver.ref}.${p.name}`) === net);
      if (new Set(pins.map((p) => joinedTo.get(p.name))).size !== 1) return false;
      const from = pins[0].socket;
      return freeHoles(strips[0]).some((to) => !crossesChip(from, to, ics) && !bodyCost(from, to, state.partBodies));
    }),
  );
  const tapNet = (net: string) => {
    if (straight.has(net)) return;
    const [one, two, ...more] = state.strips(net);
    if (two && !more.length && !moduleNets.has(net) && ics.some((ic) => ic.ref === giverOf(net)) && joinShort(net, one, [two])) return;
    const lone = loneStrip(net);
    for (const key of state.strips(net)) {
      const pin = toPin.get(key);
      if (pin && joinShort(net, key, [pin])) continue;
      if (lone && key === lone.key && joinShort(net, key, lone.facing)) continue;
      const { half, col: c } = parseStrip(key);
      const rail = railFor(net, half) ?? railFor(net, half === 'top' ? 'bottom' : 'top')!;
      // The only wire past the break in the middle of the rail also tries the holes before it: one that
      // leans back to there does without the wire across the break.
      const rest = restOn(net, rail, key);
      // Every free hole of the strip against the nearest free rail hole; keep the cheapest wire.
      const nearest = (on?: RailSide): Point | undefined => {
        for (let d = 0; d < board.columns; d++) {
          for (const rc of [c - d, c + d]) if ((!on || railSide(board, rc) === on) && state.isFree(railHole(rail, rc))) return railHole(rail, rc);
        }
        return undefined;
      };
      const near = nearest();
      if (!near) throw new PlacementError('NO_ROOM', `The ${railInWords(rail)} has no free hole left for the wire from ${stripInWords(key)}. ${whatToDo(board)}`);
      const back = rest && railSide(board, near.col) !== rest ? nearest(rest) : undefined;
      let pick: [Hole, Point] | undefined;
      let bestCost = Infinity;
      for (const from of needHoles(key, net)) {
        for (const to of back ? [back, near] : [near]) {
          const more = back && to === near ? W.jumper : 0;
          const cost = wireCost(from, to, ics, isTaken, state.partBodies, jumpers, bestCost - more) + more;
          if (cost < bestCost) {
            bestCost = cost;
            pick = [from, to];
          }
        }
      }
      addJumper(net, 'rail-tap', pick![0], pick![1]);
      usedRails.set(net, (usedRails.get(net) ?? new Set()).add(rail));
    }
  };

  // With flat wires, the nets whose strips lie furthest apart go first, while they can still go
  // straight: a short one finds its way round them more easily than a long one round short ones.
  const apart = (net: string) => {
    const cols = state.strips(net).map((k) => parseStrip(k).col);
    return cols.length ? Math.max(...cols) - Math.min(...cols) : 0;
  };
  const otherNets = circuit.nets
    .map((n) => n.name)
    .filter((n) => !supplyNets.has(n))
    .map((n, i) => ({ n, i, far: flat ? apart(n) : 0 }))
    .sort((a, b) => b.far - a.far || a.i - b.i)
    .map(({ n }) => n);

  // A net's strips are joined from the leftmost one outward, each time by the tidiest wire
  // from a strip already joined to one that isn't. Joining them in column order instead
  // sends a net spread over both halves zigzagging across the channel.
  const linkNet = (net: string) => {
    const rest = [...state.strips(net)].sort((a, b) => {
      const pa = parseStrip(a);
      const pb = parseStrip(b);
      return pa.col - pb.col || (pa.half === pb.half ? 0 : pa.half === 'top' ? -1 : 1);
    });
    const joined = rest.splice(0, 1);
    while (rest.length > 0) {
      let pick: { from: Hole; to: Hole; strip: number } | undefined;
      let bestCost = Infinity;
      const free = rest.map(freeHoles);
      for (const key of joined) {
        for (const from of freeHoles(key)) {
          free.forEach((holes, strip) => {
            for (const to of holes) {
              const cost = wireCost(from, to, ics, isTaken, state.partBodies, jumpers, bestCost);
              if (cost < bestCost) {
                bestCost = cost;
                pick = { from, to, strip };
              }
            }
          });
        }
      }
      if (!pick) throw new NoHoleForWire(`There is no free hole left for ${wireInWords(circuit, catalog, net)}: the strips it joins are full. ${whatToDo(board)}`);
      addJumper(net, 'link', pick.from, pick.to);
      joined.push(...rest.splice(pick.strip, 1));
    }
  };

  // A wire from each socket of the board beside the breadboard that the circuit uses: for a
  // supply, to the nearest rail that carries it, past the two columns kept for bridges; for
  // anything else, to the strip of its net it reaches with the tidiest wire. A net that has
  // nothing on the breadboard gets a strip of its own, for its sockets to meet in.
  // The modules' wires first: they go to the rails and to strips right by them, short and straight,
  // and the wire from the board on the left goes there too.
  const boardWires = () => {
    const boardRail = new Set<string>();
    const freeStrip = (): string | undefined => {
      for (let c = firstCol; c <= board.columns; c++) {
        const key = stripKey(hole(c, 'a'));
        if (!state.stripNet.has(key) && TOP_ROWS.every((r) => state.isFree(hole(c, r)))) return key;
      }
      return undefined;
  };
    // The one nearest a module's pin, on the module's side.
    const stripBy = (at: Socket, half: Half): string | undefined => {
      for (let d = 0; d < board.columns; d++) {
        for (const c of [Math.round(at.col) - d, Math.round(at.col) + d]) {
          if (c < firstCol || c > board.columns) continue;
          const key = `${half}:${c}`;
          if (!state.stripNet.has(key) && (half === 'top' ? TOP_ROWS : BOTTOM_ROWS).every((r) => state.isFree(hole(c, r)))) return key;
        }
      }
      return undefined;
    };
    // The free rail hole nearest a column.
    const railBy = (rail: RailName, col: number): RailHole | undefined => {
      for (let d = 0; d < board.columns; d++) for (const c of [Math.round(col) - d, Math.round(col) + d]) if (c >= firstCol && state.isFree(railHole(rail, c))) return railHole(rail, c);
      return undefined;
    };
    const underModuleWire = (at: Point) =>
      jumpers.some((j) => j.from.kind === 'socket' && besideModules.some((b) => j.from.kind === 'socket' && b.ref === j.from.ref) && lineCrosses({ shape: 'circle', x: at.col, z: pointY(at), r: 0.5 }, j.from.col, pointY(j.from), j.to.col, pointY(j.to)));
  for (const side of [...besideModules, ...boards]) {
    const half = halfBy(side);
    // Pins joined inside the board need only one wire between them.
    const joinedTo = new Map(pinsOf.get(side.ref)!.map((p) => [p.name, p.joined ?? p.name]));
    const wired = new Set<string>();
    for (const pin of side.pins) {
      const net = netOfPin.get(`${side.ref}.${pin.name}`);
      if (!net) continue;
      const group = `${joinedTo.get(pin.name)} ${net}`;
      if (wired.has(group)) continue;
      wired.add(group);
      const from = pin.socket;
      let pick: { to: Point; cost: number } | undefined;
      const consider = (to: Point) => {
        const cost = wireCost(from, to, ics, isTaken, state.partBodies);
        if (!pick || cost < pick.cost) pick = { to, cost };
      };
      const own = railsFor(side, net);
      if (supplyNets.has(net) && own.length && !straight.has(net)) {
        // To a rail that something else of the net is on: from any other it takes one more wire.
        const used = (flat ? railsToCome() : usedRails).get(net);
        const shared = own.filter((r) => used?.has(r));
        if (half) for (const rail of own) {
          const to = railBy(rail, from.col);
          if (to) consider(to);
        }
        else for (const rail of shared.length ? shared : own) {
          // Not where a module's wire passes over it, which it would have to go up through.
          let first: RailHole | undefined;
          for (let c = firstCol; c <= board.columns; c++) {
            const to = railHole(rail, c);
            if (!state.isFree(to)) continue;
            first ??= to;
            if (underModuleWire(to)) continue;
            first = to;
            break;
          }
          if (first) consider(first);
        }
        if (!pick) throw new PlacementError('NO_ROOM', `The ${voltsName(supplies.find((s) => s.net === net)?.volts ?? 0)} rails have no free hole left for the wire from ${side.ref} pin ${pin.name}. ${whatToDo(board)}`);
        const rail = (pick.to as { rail: RailName }).rail;
        usedRails.set(net, (usedRails.get(net) ?? new Set()).add(rail));
        // The board gives this supply itself: its wire is where the supply comes onto the rails.
        supplies = supplies.map((s) => (s.net === net && s.by === side.ref && !boardRail.has(net) ? { ...s, rail } : s));
        if (!half) boardRail.add(net);
      } else {
        if (state.strips(net).length === 0) {
          const key = (half && stripBy(from, half)) ?? freeStrip();
          if (!key) throw new PlacementError('NO_ROOM', `There is no free strip left on the breadboard for the wire from ${side.ref} pin ${pin.name}. ${whatToDo(board)}`);
          state.assignStrip(key, net);
        }
        for (const key of state.strips(net)) for (const to of freeHoles(key)) consider(to);
        if (!pick) throw new NoHoleForWire(`There is no free hole left for the wire from ${side.ref} pin ${pin.name}: the strips it could go to are full. ${whatToDo(board)}`);
      }
      addJumper(net, 'board', from, pick.to);
      if (pinsOf.get(side.ref)!.find((p) => p.name === pin.name)?.end === 'bare') jumpers[jumpers.length - 1].own = true;
    }
  }
  };

  // The plus and ground leads of a supply clip on side by side, into the red and the blue rail of one
  // side, as students are taught, even where one on each side would save a wire. That side is the one
  // that needs the fewest bridges to the rails in use, then the one with the most on it, then the
  // top. The one ground lead goes with the first supply that has leads (the highest plus); a second
  // supply has only one rail, and its lead goes there. A supply that a board gives has no lead: it
  // is where that board's wire is.
  const leadsFor = (used: ReadonlyMap<string, Set<RailName>>): SupplyLead[] => {
    const main = supplies.find((s) => !s.by && s.volts !== 0);
    const pair = supplies.filter((s) => s === main || (!s.by && s.volts === 0));
    const bridged = (half: Half) => pair.filter((s) => [...(used.get(s.net) ?? [])].some((r) => railHalf(r) !== half));
    const on = (half: Half) => [...supplyNets].flatMap((net) => state.strips(net)).filter((k) => parseStrip(k).half === half).length;
    const cost = (half: Half) => [bridged(half).length, -on(half)];
    const sides = (['top', 'bottom'] as const).filter((half) => pair.every((s) => railFor(s.net, half)));
    const side = sides.length === 2 && lessThan(cost('bottom'), cost('top')) ? 'bottom' : (sides[0] ?? 'top');
    return supplies.map((s) => {
      if (pair.includes(s)) return { ...s, rail: railFor(s.net, side) ?? s.rail };
      const on = used.get(s.net);
      return !on?.size || on.has(s.rail) ? s : { ...s, rail: [...on][0] };
    });
  };

  // The supply leads clip onto one rail; bridge to the other rail of the same net if that is used.
  // Each bridge gets its own column at the left edge, so the long wires don't lie on each other.
  // With a controller board there, the columns past the circuit come first; on a board that is full
  // to its other end, the one where the wire passes over the least.
  const bridges = () => {
    supplies = leadsFor(usedRails);
    const bridgeCols = new Set<number>();
    const all = Array.from({ length: board.columns }, (_, i) => i + 1);
    const past = Math.max(state.maxCol, ...jumpers.flatMap((j) => [j.from.col, j.to.col]), ...state.bodies.map((b) => bodyEnds(b)[1] + ROOMY));
    const over = (c: number) => wireCost(railHole('top+', c), railHole('bottom+', c), ics, isTaken, state.partBodies);
    const columns = ended ? [...all.filter((c) => c > past), ...all.filter((c) => c <= past).sort((a, b) => over(a) - over(b) || b - a)] : all;
    for (const lead of supplies) {
      for (const rail of usedRails.get(lead.net) ?? []) {
        if (rail === lead.rail) continue;
        const c = columns.find((x) => !bridgeCols.has(x) && state.isFree(railHole(lead.rail, x)) && state.isFree(railHole(rail, x)));
        if (c === undefined) throw new PlacementError('NO_ROOM', `There is no free place left for the wire from the ${railInWords(lead.rail)} to the ${railInWords(rail)}. ${whatToDo(board)}`);
        bridgeCols.add(c);
        addJumper(lead.net, 'rail-bridge', railHole(lead.rail, c), railHole(rail, c));
      }
    }
  };

  // Where each rail has a wire in it: on which sides of the break in the middle.
  const sidesOf = (rail: RailName): Set<RailSide> =>
    new Set(jumpers.flatMap((j) => [j.from, j.to]).flatMap((p) => (p.kind === 'rail' && p.rail === rail ? [railSide(board, p.col)] : [])));
  // A rail with wires on both sides of the break gets one across it. A flat one lies along the rail.
  const joins = () => {
    if (!board.splitRails) return;
    for (const rail of RAILS) {
      const net = rails[rail];
      if (!net || sidesOf(rail).size < 2) continue;
      addJumper(net, 'rail-join', railHole(rail, RAIL_BREAK.left), railHole(rail, RAIL_BREAK.right));
      if (flat) jumpers[jumpers.length - 1].path = [];
    }
  };

  // The rails the strips of each supply are nearest to.
  const railsToCome = (): Map<string, Set<RailName>> => {
    const used = new Map<string, Set<RailName>>();
    for (const net of supplyNets) {
      if (straight.has(net)) continue;
      for (const key of state.strips(net)) {
        const { half } = parseStrip(key);
        const rail = railFor(net, half) ?? railFor(net, half === 'top' ? 'bottom' : 'top');
        if (rail) used.set(net, (used.get(net) ?? new Set()).add(rail));
      }
    }
    for (const b of besideModules) {
      for (const p of b.pins) {
        const net = netOfPin.get(`${b.ref}.${p.name}`);
        const rail = net && supplyNets.has(net) ? railsFor(b, net)[0] : undefined;
        if (rail) used.set(net!, (used.get(net!) ?? new Set()).add(rail));
      }
    }
    return used;
  };

  // The straight flat wire from the rail with the lead to the one on the other side: at the left end,
  // in the columns kept for it, or after a controller board there, past the circuit.
  const flatBridge = (net: string, lead: RailName, other: RailName): boolean => {
    const past = Math.max(state.maxCol, ...state.bodies.map((b) => bodyEnds(b)[1] + ROOMY));
    const all = Array.from({ length: board.columns }, (_, i) => i + 1);
    for (const c of ended ? [...all.filter((x) => x > past), ...all.filter((x) => x <= past).reverse()] : all) {
      const route = router!.bridge(railHole(lead, c), railHole(other, c));
      if (!route) continue;
      addJumper(net, 'rail-bridge', route.from, route.to, route);
      return true;
    }
    return false;
  };
  // All the flat wires of a net. What it has on the board, its strips and the rail its lead or its
  // board's wire is on, starts as so many pieces; the best wire from the piece with the lead to any of
  // the others is laid, until they are one.
  const flatNet = (net: string, only?: typeof nearPins) => {
    let pieces = state.strips(net).map((key) => new Set([key]));
    const pieceOf = (place: string): Set<string> => {
      let piece = pieces.find((p) => p.has(place));
      if (!piece) pieces.push((piece = new Set([place])));
      return piece;
    };
    const unite = (places: string[]) => {
      const merged = new Set([...places, ...places.flatMap((p) => [...pieceOf(p)])]);
      pieces = [...pieces.filter((p) => ![...p].some((x) => merged.has(x))), merged];
    };
    const lay = (ask: FlatAsk): boolean => {
      // Round the end of the row, over the bridges, if there is no other way.
      const route = router!.join({ ...ask, minCol: firstCol }) ?? (firstCol > 1 && ask.within === undefined ? router!.join(ask) : undefined);
      if (!route) return false;
      const { from, to } = route;
      const turned = from.kind === 'rail' || (to.kind === 'hole' && from.col > to.col);
      addJumper(net, from.kind === 'rail' && to.kind === 'rail' ? 'rail-bridge' : from.kind === 'rail' || to.kind === 'rail' ? 'rail-tap' : 'link', turned ? to : from, turned ? from : to, route);
      unite([placeOf(from), placeOf(to)]);
      return true;
    };
    for (const j of jumpers) if (j.net === net) unite([j.from, j.to].flatMap((p) => (p.kind === 'socket' ? [] : [placeOf(p)])));
    // A capacitor's strip to its chip's pin, or to one that is joined to it already, by a short wire
    // if there is one.
    for (const { key, pins } of only ?? nearPins) {
      if (state.stripNet.get(key) !== net || pins.some((p) => pieceOf(key).has(p))) continue;
      lay({ from: new Set([...pieceOf(key)].filter(isStrip)), to: new Set(pins.flatMap((p) => [...pieceOf(p)]).filter(isStrip)), within: FLAT_PIN_LINK });
    }
    if (only) return;

    let start: string | undefined;
    const supply = supplies.find((s) => s.net === net);
    if (supply && RAILS.some((r) => rails[r] === net)) {
      const strips = state.strips(net);
      const landed = jumpers.flatMap((j) => (j.purpose === 'board' && j.net === net && j.to.kind === 'rail' ? [j.to.rail] : []));
      // A supply that a board gives to a strip or two needs no rail, but for a ground that the
      // student's own signals need too.
      const needsRail = !supply.by || strips.length > 2 || (supply.volts === 0 && !!circuit.terminals?.length);
      if (landed.length || (needsRail && !straight.has(net))) {
        // Where the board on the left brings it in, or else its lead: a module only takes it.
        const brought = jumpers.find((j) => j.purpose === 'board' && j.net === net && j.to.kind === 'rail' && j.from.kind === 'socket' && !besideModules.some((b) => j.from.kind === 'socket' && b.ref === j.from.ref));
        const lead = brought?.to.kind === 'rail' ? brought.to.rail : supply.rail;
        start = lead;
        pieceOf(start);
        // Strips on the other side of the channel get the rail on that side, but for a single one that
        // a short wire joins straight to one on this side.
        const near = (k: string) => isStrip(k) && parseStrip(k).half === railHalf(lead);
        // Rails that the wires of modules on either side of the breadboard, or of the board on its
        // left, are on.
        for (const rail of new Set(landed)) {
          if (pieceOf(lead).has(rail)) continue;
          if (!flatBridge(net, lead, rail)) throw new NoFlatWay(net);
          unite([lead, rail]);
        }
        const facing = strips.filter((k) => ![...pieceOf(k)].some(near));
        const other = railFor(net, railHalf(lead) === 'top' ? 'bottom' : 'top');
        const short = facing.length === 1 && strips.some(near) && lay({ from: new Set(facing), to: new Set(strips.filter(near)), within: PIN_LINK });
        if (other && facing.length && !short && !pieceOf(lead).has(other)) {
          if (!flatBridge(net, lead, other)) throw new NoFlatWay(net);
          unite([lead, other]);
        }
      }
    }
    start ??= [...state.strips(net)].sort((a, b) => parseStrip(a).col - parseStrip(b).col || (a < b ? 1 : -1))[0];
    if (!start) return;
    // On a board whose rails stop in the middle, a wire past the break means one more across it.
    const railCost = (p: RailHole): number => {
      const sides = board.splitRails ? sidesOf(p.rail) : undefined;
      return sides?.size === 1 && !sides.has(railSide(board, p.col)) ? W.jumper / W.length : 0;
    };
    while (pieces.length > 1) {
      const from = pieceOf(start);
      const to = new Set(pieces.filter((p) => p !== from).flatMap((p) => [...p]));
      if (!lay({ from, to, offRails: supply ? W.offRails / W.length : 0, railCost })) throw new NoFlatWay(net);
    }
  };

  // One go at all the wires: the nets asked for first, then supplies to the rails, then the other
  // nets, then the wires from a board beside the breadboard, then the bridges between the rails and
  // the wires across the middle.
  // With flat wires the board's wires take their holes first, so that no flat wire lies over one,
  // then come the short ways from capacitors to their chips' pins, and each net joins the rails it
  // needs as it goes (flatNet).
  const layWires = (first: string[]) => {
    if (flat) {
      supplies = leadsFor(railsToCome());
      boardWires();
      const pinsFirst = flatTry!.pinsFirst ? nearPins : nearPins.filter((p) => p.facing);
      for (const net of new Set(pinsFirst.map(({ key }) => state.stripNet.get(key)!))) flatNet(net, pinsFirst);
    }
    const nets = new Set([...first, ...[...supplyNets].sort(), ...otherNets]);
    if (flat) owed = [...nets].reduce((sum, net) => sum + leastOf(net), 0);
    for (const net of nets) {
      if (flat) owed -= leastOf(net);
      (flat ? flatNet : supplyNets.has(net) ? tapNet : linkNet)(net);
      wired.add(net);
      router?.forget();
    }
    if (flat) return;
    boardWires();
    bridges();
    joins();
  };
  let first: string[] = [];
  for (let go = 1; ; go++) {
    try {
      layWires(first);
      break;
    } catch (e) {
      if (!(e instanceof NoFlatWay)) throw e;
      // One that finds no way on a board with no other wire on it never will.
      if (go === flatTry!.goes || e.net === first[0]) throw new PlacementError('NO_FLAT', `No flat wire finds a way for net ${e.net}.`);
      first = first.includes(e.net) ? [e.net, ...first.filter((n) => n !== e.net)] : [...first, e.net];
    }
    unwired();
    supplies = firstSupplies;
    jumpers.length = 0;
    nextId = 1;
    usedRails.clear();
    freeLeft.clear();
    wired.clear();
    router?.clear();
    routeOf.clear();
    spent = unspent;
    owed = 0;
  }

  // Laid one after the other, an early net can't know what the later ones need. So each net's flat
  // wires are taken up and laid again with all the others in place.
  const improve = (net: string): void => {
    const before = [...jumpers];
    const now = state.snapshot();
    const spentNow = spent;
    const putBack = (list: PlacedJumper[]) => {
      jumpers.splice(0, jumpers.length, ...list);
      router!.clear();
      for (const j of list) if (routeOf.has(j)) router!.lay(routeOf.get(j)!);
      freeLeft.clear();
    };
    const [mine, others] = [before.filter((j) => j.net === net && routeOf.has(j)), before.filter((j) => j.net !== net || !routeOf.has(j))];
    if (!mine.length) return;
    unwired();
    for (const j of others) {
      for (const p of [j.from, j.to]) {
        state.insert(p);
        if (p.kind === 'hole' && !state.stripNet.has(stripKey(p))) state.assignStrip(stripKey(p), j.net);
      }
      for (const p of routeOf.get(j)?.under ?? []) state.under.add(pointKey(p));
    }
    putBack(others);
    spent = unspent + W.cross * crossings(others.filter((j) => j.path)) + others.reduce((sum, j) => sum + (j.purpose === 'board' ? 0 : wireScore(j)), 0);
    budget = spentNow;
    try {
      flatNet(net);
      if (spent < spentNow - 1e-6) return;
    } catch (e) {
      if (!(e instanceof NoFlatWay) && !(e instanceof PlacementError)) throw e;
    }
    now();
    putBack(before);
    spent = spentNow;
  };
  if (flat) {
    for (const net of [...supplyNets, ...otherNets]) improve(net);
    budget = flatTry!.most;
    joins();
    // The wires that join rails are counted after the others, as always: the bridges in the order of
    // the supplies, then the ones across the middle.
    const rank = (j: PlacedJumper) => (j.purpose === 'rail-bridge' ? 1 + supplies.findIndex((s) => s.net === j.net) : j.purpose === 'rail-join' ? 1 + supplies.length : 0);
    jumpers.sort((a, b) => rank(a) - rank(b));
    jumpers.forEach((j, i) => (j.id = `W${i + 1}`));
    // A supply that a board gives is said to be on a rail it is on.
    const on = (net: string) => jumpers.flatMap((j) => (j.net === net ? [j.from, j.to] : [])).flatMap((p) => (p.kind === 'rail' ? [p.rail] : []));
    supplies = supplies.map((s) => (s.by && on(s.net).length && !on(s.net).includes(s.rail) ? { ...s, rail: on(s.net)[0] } : s));
  }

  return { board, rails, supplies, ics, parts, jumpers, beside, ...(direct.length ? { direct } : {}), ...(flat ? { wires: 'flat' as const } : {}) };
}

// Where the chips and parts are: two ways of placing that give the same layout give the same flat
// wires too.
const layoutKey = (p: Pick<Placement, 'ics' | 'parts'>): string => JSON.stringify([p.ics.map((i) => i.startCol), p.parts.map((x) => x.legs.map((l) => pointKey(l.hole)))]);

export function placeCircuit(drawn: Circuit, catalog: Catalog, board: BoardProfile = FULL_830, options: { wires?: WireStyle } = {}): Placement {
  try {
    return layOut(drawn, catalog, board, options);
  } catch (e) {
    // Why not, with the names the student has for the parts.
    const names = namesOf(drawn, catalog);
    throw names.on && e instanceof PlacementError ? new PlacementError(e.code, names.in(e.message)) : e;
  }
}

function layOut(drawn: Circuit, catalog: Catalog, board: BoardProfile, { wires = 'jumper' }: { wires?: WireStyle }): Placement {
  const table = onTable(drawn, catalog);
  const issues = validateCircuit(table.circuit, catalog);
  if (issues.length > 0) {
    throw new PlacementError('INVALID_CIRCUIT', issues.map((i) => i.message).join(' '));
  }
  // No wire goes to a module whose labels are not known: they are all a step could say.
  const [unsaid] = askLabels(table.circuit, catalog);
  if (unsaid) throw new PlacementError('INVALID_CIRCUIT', labelsMissing(unsaid));
  const [where] = askJumpers(drawn, catalog);
  if (where) throw new PlacementError('INVALID_CIRCUIT', jumperMissing(where));
  const [extra] = [...pinsNotThere(table.circuit, catalog), ...plugsAstray(drawn, catalog)];
  if (extra) throw new PlacementError('INVALID_CIRCUIT', extra.message);
  // What goes straight from part to part has nothing to do with the breadboard from here on.
  const circuit = table.wired;

  // The tidiest board, with its capacitors across a chip's supply as close to the chip as they go.
  const tidiness = (p: Placement): number => scorePlacement(p) + W.reach * capacitorReach(circuit, catalog, p);
  let best: { score: number; placement: Placement } | undefined;
  let lastError: PlacementError | undefined;
  const tried: { score: number; strategy: Strategy; layout: string }[] = [];
  // The roomiest packing at which the circuit fits.
  let packing: Pick<Strategy, 'gap' | 'tight'> = {};
  // The chips go in the order that keeps those wired together close.
  const chips = chipsByNets(circuit, catalog);
  // A controller board always starts at the end: by itself, there is nothing to try.
  const ended = atTheEnd(circuit, catalog);
  const starts = ended && circuit.parts.filter((p) => p.kind === 'ic').length === 1 ? IC_STARTS.slice(0, 1) : IC_STARTS;
  // When no board comes out and a strip had no hole left for its wire, every strategy again with
  // room kept in each strip for its wires (Strategy.spare): a net with many legs then spreads over
  // more strips. Never on a circuit that fits without it, so its board stays as it was; nor when
  // the parts themselves found no room, which more room kept would only make worse. If that fails
  // too, the first error is the one told.
  let firstError: PlacementError | undefined;
  let noHole = false;
  let given = givenBy(table, catalog, board);
  // Many strategies come to the same arrangement: with no chip to move, all the places to start and
  // all the packings do. Each is laid out once, with what went wrong if it gave no board.
  const came = new Map<string, PlacementError | undefined>();
  const keyOf = ({ chips, passives }: Arrangement, { rows, spare }: Strategy) => JSON.stringify([chips.map((c) => [c.part.ref, c.startCol]), passives.map((p) => p.ref), rows, !!spare]);
  // And last of all, with another of the board's supplies on the bottom rail (assignRails), where that is
  // another way to have them.
  for (const { spare, crowded } of [{ spare: false }, { spare: true }, { spare: false, crowded: true }, { spare: true, crowded: true }] as { spare: boolean; crowded?: true }[]) {
    if (best || ((spare || crowded) && !noHole)) break;
    if (spare || crowded) [firstError, lastError] = [firstError ?? lastError, undefined];
    if (crowded && !spare) {
      const other = givenBy(table, catalog, board, true);
      if (other.rails['bottom+'] === given.rails['bottom+']) break;
      given = other;
      came.clear();
    }
    for (let i = 0; i < PACKINGS.length && !best; i++) {
      packing = PACKINGS[i];
      // Closed up, the first chip can also go right after the columns of the bridges.
      for (const icStart of packing.tight && !ended ? [0, ...starts] : starts) {
        for (const order of ORDERS) {
          for (const rows of ROW_ORDERS) {
            const strategy: Strategy = { icStart, order, rows, ...packing, ...(chips ? { chips } : {}), ...(spare ? { spare } : {}) };
            let placement: Placement;
            let key: string | undefined;
            try {
              const arrangement = arrange(circuit, catalog, board, strategy, given);
              key = keyOf(arrangement, strategy);
              if (came.has(key)) {
                const wrong = came.get(key);
                if (wrong) throw wrong;
                continue;
              }
              placement = placeWith(circuit, catalog, board, given, arrangement, strategy);
              came.set(key, undefined);
            } catch (e) {
              if (e instanceof PlacementError && e.code === 'NO_ROOM') {
                lastError = e;
                noHole ||= e instanceof NoHoleForWire;
                if (key) came.set(key, e);
                continue;
              }
              throw e;
            }
            const score = tidiness(placement);
            tried.push({ score, strategy, layout: layoutKey(placement) });
            if (!best || score < best.score) best = { score, placement };
          }
        }
      }
    }
  }
  if (!best) throw firstError ?? lastError ?? new PlacementError('NO_ROOM', `The circuit doesn't fit on a ${boardInWords(board)}. ${whatToDo(board)}`);
  const fitGap = packing.gap ?? IC_GAP;
  if (wires === 'jumper') return best.placement;
  // Flat wires take longer to lay: only the tidiest few layouts are wired that way, each once
  // (several ways of placing often end with the same layout).
  let flatBest: { score: number; placement: Placement } | undefined;
  const seen = new Set<string>();
  const distinct = [...tried]
    .sort((a, b) => a.score - b.score)
    .filter(({ layout }) => !seen.has(layout) && !!seen.add(layout))
    .map((t) => t.strategy);
  const near = REACH_NEAR * [...supplyCapacitors(circuit, catalog).values()].filter(Boolean).length;
  let reach = 0;
  const wired = new Set<string>();
  const wireFlat = (strategies: Strategy[], goes: number, clear: typeof CLEAR_ROWS, gap: number, pinsFirst = false) => {
    wired.clear();
    for (const strategy of strategies) {
      for (const out of clear) {
        const rows = strategy.rows.filter((r) => !out.includes(r));
        try {
          const placement = placeWith(circuit, catalog, board, given, arrange(circuit, catalog, board, { ...strategy, gap }, given), { ...strategy, rows }, { most: flatBest?.score ?? Infinity, goes, pinsFirst, tried: wired });
          const far = capacitorReach(circuit, catalog, placement);
          const score = tidiness(placement) + (far > near ? (FLAT_REACH - 1) * W.reach * far : 0);
          if (!flatBest || score < flatBest.score) [flatBest, reach] = [{ score, placement }, far];
        } catch (e) {
          if (!(e instanceof PlacementError && (e.code === 'NO_ROOM' || e.code === 'NO_FLAT'))) throw e;
        }
      }
    }
  };
  wireFlat(distinct.slice(0, FLAT_TRIES), FLAT_FEW_GOES, CLEAR_ROWS.slice(0, 2), fitGap);
  if (!flatBest) wireFlat(distinct.slice(0, FLAT_TRIES), FLAT_GOES, CLEAR_ROWS.slice(0, 2), fitGap);
  const crosses = () => crossings(flatBest!.placement.jumpers.filter((j) => j.path)) > 0;
  for (let i = 0; flatBest && (reach > near || crosses()) && i < FLAT_MORE_TRIES; i += FLAT_TRIES) {
    const some = distinct.slice(i, i + FLAT_TRIES);
    if (reach > near) wireFlat(some, FLAT_FEW_GOES, CLEAR_ROWS.slice(0, 2), fitGap, true);
    if (i) wireFlat(some, FLAT_FEW_GOES, CLEAR_ROWS.slice(0, 2), fitGap);
  }
  for (let gap = fitGap; gap <= FLAT_WIDEST_GAP && !flatBest; gap++) {
    // With one chip there is nothing to move apart.
    if (gap !== fitGap && best.placement.ics.length < 2) break;
    wireFlat(distinct.slice(0, FLAT_WIDER_TRIES), FLAT_WIDER_GOES, gap === fitGap ? CLEAR_ROWS.slice(2) : CLEAR_ROWS.slice(1), gap);
  }
  return (flatBest as { placement: Placement } | undefined)?.placement ?? { ...best.placement, noFlat: 'Flat wires find no way through this circuit: it is too crowded.' };
}
