// Where the wires run: from hole to hole, and to and between the boards and modules beside the breadboard.
// Each rises out of its end and goes over whatever is in its way: the bodies on the breadboard, the other
// wires, and the breadboard itself, a microcontroller board or a module for a wire that comes from beside
// it. Only shapes are worked out here, with nothing drawn (BoardScene.ts does that), so that the tests can
// follow every wire.

import * as THREE from 'three';
import { BOARD_EDGE, DEFAULT_RAIL_ORDER, flatLine, railColumn, railY, rowY } from '../../../core/src/board.ts';
import type { Point, RailOrder } from '../../../core/src/board.ts';
import { boxOf, malePins, outlineOf } from '../../../core/src/beside.ts';
import { archHeight, lineCrosses, partFootprint, WIRE } from '../../../core/src/bodies.ts';
import type { Footprint } from '../../../core/src/bodies.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { thingBox } from '../../../core/src/module-board.ts';
import { bodyOf, isDevice } from '../../../core/src/packages.ts';
import type { Placement, PlacedBoard, PlacedDirect, PlacedJumper } from '../../../core/src/place.ts';
import { wireOrder } from '../../../core/src/steps.ts';
import { ADAPTER_HEIGHT } from './adapter.ts';
import { BOARD_THICK } from './board-look.ts';
import { DEVICE_HEIGHT } from './device.ts';
import { ESP32_HEADER } from './esp32.ts';
import { archPoints, closest, limpPoints, limpReach, springPath, springPoints, sway } from './metal.ts';
import { LEAD, moduleLift, pinPose, thingTop } from './module.ts';
import { UNO_SOCKET_TOP } from './uno.ts';

// Where each body starts and ends above the board, in pitches, as drawn below. A wire can
// slip under a standing part held up on its legs; otherwise it arches over the top.
const BODY_HEIGHT: Record<PartKind, { bottom: number; top: number }> = {
  resistor: { bottom: 0.45, top: 1.45 },
  diode: { bottom: 0.5, top: 1.35 },
  zener: { bottom: 0.5, top: 1.35 },
  diac: { bottom: 0.5, top: 1.35 },
  inductor: { bottom: 0.4, top: 1.5 },
  capacitor: { bottom: 1.75, top: 3.35 },
  photoresistor: { bottom: 1.5, top: 2.3 },
  thermistor: { bottom: 1.75, top: 3.15 },
  'capacitor-polarized': { bottom: 1.5, top: 5.6 },
  led: { bottom: 1.5, top: 4.15 },
  photodiode: { bottom: 1.5, top: 4.15 },
  phototransistor: { bottom: 1.5, top: 4.15 },
  microphone: { bottom: 1.5, top: 3.3 },
  lamp: { bottom: 1.5, top: 4.15 },
  // Never on the board: its leads go to the rails.
  battery: { bottom: 0, top: 0 },
  ic: { bottom: 0.45, top: 1.32 },
};
export const WIRE_RADIUS = WIRE.radius;
// How far a jumper wire's metal end shows above its hole before the insulation starts.
export const WIRE_TIP = WIRE.tip;
// A wire's end, female or male, drawn smaller than a real one (a Dupont housing is 2.5 mm square
// and 14 mm long) so that what it goes onto or into stays in sight: its plastic narrower than the
// pitch and short, standing a little above the board or the hole with a metal pin seen under it,
// the board's own going up into a female end and the wire's own going down from a male end into
// the hole. A female end still covers the pin, which reaches 6 mm above the board. Its top, where
// the wire leaves.
export const WIRE_END = { lift: 0.55, high: 5 / 2.54, wide: 0.56, pin: 0.09 };
export const END_TOP = WIRE_END.lift + WIRE_END.high;
// A wire that leaves an end lying on its side turns up this far round, out in front of it.
export const WIRE_BEND = 0.7;
// Wires that would touch are lifted over each other, this far apart at least, but no higher
// than this. The placer counts on the same, so that it never lays two wires where they can't be
// lifted clear of each other.
const WIRE_GAP = WIRE.gap;
// Lifted by this much or more, a wire is looked at again once all are clear (settle).
const SETTLE = 1.5;
const WIRE_MAX = WIRE.most;
// How far to a side and how much higher a wire may go to get past others, and what a pitch to a side counts as in the
// second (pass).
const SIDES = [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, 3, -3, 4, -4];
const RISES = Array.from({ length: 17 }, (_, i) => i / 2);
const SIDEWAYS = 0.6;
// A flat wire lies on the board; where it crosses another one, it goes over it in a little hump
// this long on each side.
const FLAT_Y = WIRE_RADIUS + 0.01;
const HUMP = 0.45;

const UP = new THREE.Vector3(0, 1, 0);
// Where the board's left end is, in columns.
const BOARD_LEFT = -0.6;

type Obstacle = { fp: Footprint; bottom: number; top: number };

// A pin that a wire's female end goes onto: where it comes out of its board, and which way it points.
// The female end is on it a little further out, and the wire leaves from the end of that: straight up,
// or from a pin on its side in a bend that turns up.
export interface PinAt {
  root: THREE.Vector3;
  out: THREE.Vector3;
  // A wire of a part's own starts or ends here, with no plastic end. Or this is a screw terminal or the
  // contact of such a wire, which the metal pin of a jumper wire goes into.
  bare?: true;
  into?: true;
}
export const onItsSide = (p: PinAt | undefined): boolean => !!p && Math.abs(p.out.y) < 0.5;
// How far out its wire leaves the plastic end on it.
export const endOut = (p: PinAt): number => (p.bare ? 0 : END_TOP);

// Where a jumper wire runs: its two ends, how high it arches, and the bodies under its path.
export interface WireShape {
  a: THREE.Vector3;
  b: THREE.Vector3;
  len: number;
  out: number;
  h: number;
  // The lowest it can go: as high as it stands on its own, over the bodies in its way. Another
  // wire can bring it down to this, never lower.
  least: number;
  under: Obstacle[];
  points: THREE.Vector3[];
  // An end on a pin of an ESP32 board or a module beside the breadboard.
  pinA?: PinAt;
  pinB?: PinAt;
  // What lies beside the breadboard that its ends are on.
  refA?: string;
  refB?: string;
  // An end of a wire to a board beside the breadboard that is a male end, in a hole or a rail of
  // the breadboard or in a socket of an Uno: the top of the hole or socket, its pin going down into
  // it and its black plastic above, the wire leaving from its top, a or b.
  maleA?: THREE.Vector3;
  maleB?: THREE.Vector3;
  // A wire to a board beside the breadboard, which bends in one smooth curve instead of arching
  // over the breadboard; for it, `h` is how much wider the curve is (springPoints).
  springy: boolean;
  // How far to one side of the straight way such a wire is in its middle (pass).
  side?: number;
  // A wire of a part's own: which way it leaves each end. It is limp, so for it `h` is how much it rises.
  limp?: [THREE.Vector3, THREE.Vector3];
  // Which way it turns once it is out of its first end, and how far its other end is bare, down in a hole or a terminal.
  leans?: THREE.Vector3;
  bare?: number;
  // How far it goes on that way at each end, if not as far as it does by itself.
  reach?: [number, number];
  // Those of one plug lie side by side, and are not lifted over each other.
  plug?: string;
  // A flat wire, lying on the board along `line` (its ends and bends) and never raised.
  flat?: boolean;
  line?: THREE.Vector3[];
}
// A board beside the breadboard lies on the table, under the breadboard's top: its underside
// 1.5 mm up, on the solder under it, where the breadboard's bottom is at -2.4.
export const BESIDE_Y = -1.8;
export const TABLE = BESIDE_Y - 0.6;
// How high a wire's end in a socket of such a board is.
const SOCKET_Y = BESIDE_Y + UNO_SOCKET_TOP;
// An ESP32 board stands on the table on its pins. A wire's female end is drawn pushed down onto a
// pin from above, over the leg it goes onto, and the wire leaves from the top of it. So it is
// on the header of a module.
const pinSeat = (b: PlacedBoard, pin: number): number => TABLE + (b.package.type === 'MODULE' ? moduleLift(b.package) + pinPose(b.package, pin).y : ESP32_HEADER.seat);
// How much such a wire rises where nothing is in its way, and how thick it is.
const LIMP_RISE = 0.5;
export const LIMP_RADIUS = LEAD;
const LIMP_MOST = 9;
// How much of the piece of it that the part has it is drawn over: its bare end, and a little more.
const OVER_OWN = 0.9;
// And how far in front of a terminal its insulation ends.
const IN_FRONT = 0.25;
// How far in front of a socket the wires leave the plug that is in it.
const PLUG_OUT = 1.9;
// What goes straight from part to part, each wire of it as one that joins the two: they are drawn like the
// jumper wires, but for the ends.
export const wiresOf = (d: PlacedDirect): PlacedJumper[] => d.joins.map((j, i) => ({ id: `${d.id} ${i}`, net: j.net, purpose: 'board', from: j.from, to: j.to, own: true }));

// A pin beside the breadboard, by where it is.
const pinKey = (x: number, z: number) => `${x.toFixed(2)},${z.toFixed(2)}`;
// A wire to a board beside the breadboard, female-to-male to an ESP32, male-to-male to an Uno.
const toBoard = (j: PlacedJumper) => j.from.kind === 'socket' || j.to.kind === 'socket';
const refsOf = (j: PlacedJumper): { refA?: string; refB?: string } => ({ refA: j.from.kind === 'socket' ? j.from.ref : undefined, refB: j.to.kind === 'socket' ? j.to.ref : undefined });

// Along the part's own piece of it, and on from there.
const limped = (w: WireShape): THREE.Vector3[] => {
  const [outA, outB] = w.limp!;
  return [...(w.refA ? [w.a.clone().addScaledVector(outA, -OVER_OWN)] : []), ...limpPoints({ a: w.a, outA, leans: w.leans ?? outA, b: w.b, outB, rise: w.h + LIMP_RISE, reach: w.reach })];
};

// How much tighter than a wire likes to go its tightest bend is: 0 for one no tighter than GENTLE.
const GENTLE = 1.4;
function sharpness(points: THREE.Vector3[]): number {
  let least = GENTLE;
  let [px, py, pz, long] = [0, 0, 0, 0];
  for (let i = 1; i < points.length; i++) {
    const [p, q] = [points[i - 1], points[i]];
    const [x, y, z] = [q.x - p.x, q.y - p.y, q.z - p.z];
    const length = Math.sqrt(x * x + y * y + z * z);
    if (i > 1) {
      const cos = (x * px + y * py + z * pz) / (long * length);
      if (cos < 0.9998) least = Math.min(least, (long + length) / 2 / Math.acos(Math.max(-1, cos)));
    }
    [px, py, pz, long] = [x, y, z, length];
  }
  return (4 * (GENTLE - least)) / least;
}

// The point that far out along a pin.
export const along = ({ root, out }: PinAt, far: number): THREE.Vector3 => root.clone().addScaledVector(out, far);

// What a wire goes over, as a box from under the table up to `top`. `pin`: the end of a wire, known by where its
// pin is. `ref`: the body of what lies beside the breadboard, or a part of it: a wire of its own may touch it.
export interface Tall {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
  pin?: string;
  ref?: string;
}

// The bodies that lie beside the breadboard, and with a module there the breadboard itself.
export function bodiesOf({ beside, board }: Pick<Placement, 'beside' | 'board'>): Tall[] {
  return [
    ...beside.flatMap((b): Tall[] => {
      const { type } = b.package;
      const { left, top, side } = b.lies;
      const { length, width } = outlineOf(b.package);
      const lying = { minX: left, maxX: left + length, minZ: top, maxZ: top + width };
      if (type === 'UNO') return [{ ...lying, top: SOCKET_Y, ref: b.ref }];
      if (type !== 'MODULE') return [{ ...boxOf(b.package, b.lies), minX: left, top: TABLE + ESP32_HEADER.pinTip, ref: b.ref }];
      const { bare, holds } = b.package.board!;
      const up = TABLE + moduleLift(b.package);
      return [
        ...(bare ? [] : [{ ...lying, top: up + BOARD_THICK, ref: b.ref }]),
        // What stands on it.
        ...(holds ?? []).filter((t) => !t.under).map((t) => {
          const { x0, x1, y0, y1 } = thingBox(t);
          const [x, z] = [[x0, x1], [y0, y1]].map((ends, i) => ends.map((e) => (side === 'below' ? [length, width][i] - e / 2.54 : e / 2.54) + [left, top][i]));
          return { minX: Math.min(...x), maxX: Math.max(...x), minZ: Math.min(...z), maxZ: Math.max(...z), top: up + thingTop(t, bare), ref: b.ref };
        }),
      ];
    }),
    ...(beside.some((b) => b.package.type === 'MODULE') ? [{ minX: BOARD_LEFT, maxX: board.columns + 1.5, minZ: BOARD_EDGE.top, maxZ: BOARD_EDGE.bottom, top: 0 }] : []),
  ];
}

// Every line a wire is drawn along, and how thick it is there: the wire itself, its bends, and the plastic at its ends.
export function linesOf(w: WireShape): { points: THREE.Vector3[]; radius: number }[] {
  if (w.limp) return [{ points: w.points, radius: LIMP_RADIUS }];
  const ends = [[w.a, w.pinA, w.maleA], [w.b, w.pinB, w.maleB]] as const;
  return [
    { points: w.springy ? springPath(w.points, w.side) : w.points, radius: WIRE_RADIUS },
    ...ends.flatMap(([at, pin, male]) => {
      const held = pin ?? (male && { root: male, out: UP });
      return [
        ...(pin && onItsSide(pin) ? [{ points: endBend(pin, at), radius: WIRE_RADIUS }] : []),
        ...(held && !held.bare ? [{ points: [along(held, WIRE_END.lift), along(held, END_TOP)], radius: WIRE_END.wide / 2 }] : []),
      ];
    }),
  ];
}
// From the plastic end on a pin that lies on its side, round the bend that turns the wire up.
export const endBend = (pin: PinAt, at: THREE.Vector3): THREE.Vector3[] => [along(pin, endOut(pin) - 0.05), along(pin, endOut(pin) + WIRE_BEND), at.clone().setY(at.y + WIRE_TIP)];

const LEAVING = 1;

// The ways round for a part's own wires (goRound), the closest to how they lie by themselves first: turned to a side
// or up as they leave, how far they go on that way and before their other end, and how high they rise.
const WAYS = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]
  .flatMap((turn) => (Math.abs(turn) > 1 ? [0, 0.6] : [0, 0.6, 1.2]).flatMap((up) => [[1, 1], [1, 0.5], [1.4, 0.5], [2.2, 0.4], [1.4, 1], [1, 1.5]].flatMap(([atA, atB]) => [0, 1, 2, 3.5, 5].map((h) => ({ turn, up, atA, atB, h, cost: 0.7 * h + 0.7 * Math.abs(turn) + 0.7 * up + 0.3 * (Math.abs(1 - atA) + Math.abs(1 - atB)) })))))
  .sort((p, q) => p.cost - q.cost);

// Whether a straight piece of a wire comes nearer than `room` to such a box, or goes through it.
export function passes(p: THREE.Vector3, q: THREE.Vector3, t: Tall, room: number): boolean {
  if (Math.min(p.y, q.y) >= t.top + room) return false;
  const [x0, x1, z0, z1] = [t.minX - room, t.maxX + room, t.minZ - room, t.maxZ + room];
  if ((p.x <= x0 && q.x <= x0) || (p.x >= x1 && q.x >= x1) || (p.z <= z0 && q.z <= z0) || (p.z >= z1 && q.z >= z1)) return false;
  // How far along it is over the box.
  let [from, to] = [0, 1];
  if (p.x !== q.x) {
    const [m, n] = [(x0 - p.x) / (q.x - p.x), (x1 - p.x) / (q.x - p.x)];
    from = Math.max(from, Math.min(m, n));
    to = Math.min(to, Math.max(m, n));
  }
  if (p.z !== q.z) {
    const [m, n] = [(z0 - p.z) / (q.z - p.z), (z1 - p.z) / (q.z - p.z)];
    from = Math.max(from, Math.min(m, n));
    to = Math.min(to, Math.max(m, n));
  }
  if (from >= to) return false;
  return Math.min(p.y + (q.y - p.y) * from, p.y + (q.y - p.y) * to) < t.top + room;
}

// The wires of a layout, worked out once: the board is drawn again with the same ones when the student says what theirs
// looks like, or comes back to it.
const routed = new WeakMap<Placement, Map<RailOrder, WireRoutes>>();
export function routesOf(placement: Placement, rails: RailOrder): WireRoutes {
  const known = routed.get(placement) ?? routed.set(placement, new Map()).get(placement)!;
  return known.get(rails) ?? known.set(rails, new WireRoutes(placement, rails)).get(rails)!;
}

export class WireRoutes {
  private rails: RailOrder;
  private placement: Placement;
  private obstacles: Obstacle[];
  private tall: Tall[] = [];
  private made: Map<string, WireShape> | undefined;
  private sprung = new Map<WireShape, Map<number, THREE.Vector3[]>>();
  private besideBoard: Map<string, PlacedBoard>;
  // What goes straight from part to part as a plug, by its id.
  private plugs: Set<string>;
  // The wires that share a screw terminal with a jumper wire.
  private sharing: Set<string>;

  constructor(placement: Placement, rails: RailOrder = DEFAULT_RAIL_ORDER) {
    this.placement = placement;
    this.rails = rails;
    this.besideBoard = new Map(placement.beside.map((b) => [b.ref, b]));
    this.sharing = new Set((placement.direct ?? []).filter((d) => d.shared).map((d) => d.id));
    this.plugs = new Set((placement.direct ?? []).filter((d) => d.plug).map((d) => d.id));
    this.obstacles = [
      ...placement.ics.map((ic) => {
        const { type } = ic.package;
        return { fp: bodyOf(ic.package, ic.startCol), ...(isDevice(type) ? DEVICE_HEIGHT[type] : type === 'SOIC' ? ADAPTER_HEIGHT : BODY_HEIGHT.ic) };
      }),
      ...placement.parts.flatMap((p) => {
        const fp = partFootprint(p.kind, p.legs[0].hole, p.legs[1].hole);
        return fp ? [{ fp, ...BODY_HEIGHT[p.kind] }] : [];
      }),
    ];
    this.tall = [
      ...bodiesOf(placement),
      // The ends of the wires to a board beside the breadboard: female on its pins, male in the
      // breadboard and in an Uno's sockets.
      ...placement.jumpers.filter((j) => toBoard(j) && !j.own).flatMap((j) => [j.from, j.to]).map((p) => {
        const half = WIRE_END.wide / 2;
        const at = this.pinAt(p);
        const [from, to] = at ? [at.root, along(at, END_TOP)] : [new THREE.Vector3(...this.xzVec(p)), new THREE.Vector3(...this.xzVec(p)).setY(this.xzVec(p)[1] + END_TOP)];
        return { minX: Math.min(from.x, to.x) - half, maxX: Math.max(from.x, to.x) + half, minZ: Math.min(from.z, to.z) - half, maxZ: Math.max(from.z, to.z) + half, top: Math.max(from.y, to.y) + (onItsSide(at) ? half : 0), pin: pinKey(from.x, from.z) };
      }),
    ];
  }

  xz(p: Point): [number, number] {
    if (p.kind === 'hole') return [p.col, rowY(p.row)];
    if (p.kind === 'socket') return [p.col, p.y];
    // A rail end is in the nearest real rail hole.
    return [railColumn(this.placement.board, p.col), railY(p.rail, this.rails)];
  }

  // Where a point is in 3D: on the breadboard's surface, on top of a socket beside it, or for a pin
  // of an ESP32 board or a module beside it, at the end of the female end pushed onto that pin.
  xzVec(p: Point): [number, number, number] {
    const pin = this.pinAt(p);
    if (pin) return along(pin, endOut(pin)).toArray();
    const [x, z] = this.xz(p);
    return [x, p.kind === 'socket' ? SOCKET_Y : 0, z];
  }

  // The pin a point is, if the end of a wire goes onto it or into it from its side. Own: the wire is one of a
  // part's own, with no plastic end.
  pinAt(p: Point, own = false): PinAt | undefined {
    const b = p.kind === 'socket' ? this.besideBoard.get(p.ref) : undefined;
    if (!b || !malePins(b.package.type)) return undefined;
    const [x, z] = this.xz(p);
    const number = b.pins.find((x) => p.kind === 'socket' && x.name === p.pin)!.number;
    const root = new THREE.Vector3(x, pinSeat(b, number), z);
    if (b.package.type !== 'MODULE') return { root, out: new THREE.Vector3(0, 1, 0) };
    const near = b.lies.side === 'below' ? -1 : 1;
    const pose = pinPose(b.package, number);
    if (pose.out === 'up') return { root, out: UP.clone(), ...(pose.end ? { bare: true as const } : {}) };
    const out = new THREE.Vector3(pose.out === 'left' ? -near : pose.out === 'right' ? near : 0, 0, pose.out === 'near' ? near : pose.out === 'far' ? -near : 0);
    if (pose.end === 'socket') root.addScaledVector(out, PLUG_OUT);
    if (own && pose.end === 'screw') return { root, out, bare: true, into: true };
    const bare = own || pose.end === 'bare' || pose.end === 'plug' || pose.end === 'socket';
    return { root, out, ...(bare ? { bare: true as const } : pose.end ? { into: true as const } : {}) };
  }

  // Where a wire's end starts its arch, WIRE_TIP below where the arch starts: the point itself, or
  // where it leaves the female end on a pin, past the bend that turns it up.
  private wireEnd(p: Point): [THREE.Vector3, PinAt | undefined] {
    const pin = this.pinAt(p);
    const at = pin ? along(pin, endOut(pin)) : new THREE.Vector3(...this.xzVec(p));
    if (pin && onItsSide(pin)) at.addScaledVector(pin.out, WIRE_BEND).setY(at.y + WIRE_BEND);
    return [at, pin];
  }

  // Where a wire runs on its own. Flexible jumper wires stand up out of the hole and arch over,
  // higher for longer runs. Where the wire passes a body it either slips under it (a standing part
  // up on its legs) or arches over its top, judged away from the very ends, where it rises
  // straight out of its hole.
  private wireShape(j: PlacedJumper): WireShape {
    if (j.path) return this.flatShape(j);
    if (j.own) return this.limpShape(j);
    const springy = toBoard(j);
    // A wire to a board beside the breadboard has a black plastic end at both ends, female on a
    // pin, male otherwise, and leaves from its top.
    const end = (p: Point): [THREE.Vector3, PinAt | undefined, THREE.Vector3 | undefined] => {
      const [at, pin] = this.wireEnd(p);
      return springy && !pin ? [at.clone().setY(at.y + END_TOP), undefined, at] : [at, pin, undefined];
    };
    const [a, pinA, maleA] = end(j.from);
    const [b, pinB, maleB] = end(j.to);
    const [ax, az] = [a.x, a.z];
    const [bx, bz] = [b.x, b.z];
    const len = Math.hypot(bx - ax, bz - az);
    const out = Math.min(0.35, len / 5);
    const under: Obstacle[] = [];
    const samples = Math.ceil(len * 4);
    for (let i = 0; i <= samples; i++) {
      const s = out + ((len - 2 * out) * i) / samples;
      const x = ax + ((bx - ax) * s) / len;
      const z = az + ((bz - az) * s) / len;
      for (const o of this.obstacles) if (!under.includes(o) && lineCrosses(o.fp, x, z, x, z, WIRE_RADIUS)) under.push(o);
    }
    const shape = { a, b, ...refsOf(j), len, out, under, h: springy ? 0 : archHeight(len), least: 0, points: [], pinA, pinB, maleA, maleB, springy };
    this.clearBodies(shape);
    this.clearTall(shape);
    shape.least = shape.h;
    return shape;
  }

  // A wire of a part's own, from that part into a hole, a screw terminal or, with others in a plug, a socket.
  private limpShape(j: PlacedJumper): WireShape {
    const [p, q] = [j.from, j.to].map((end) => this.pinAt(end, true) ?? { root: new THREE.Vector3(...this.xzVec(end)).setY(WIRE_TIP), out: UP });
    const [a, b] = [p.root, q.root];
    // Its bare end is in the terminal, the rest stops in front of it.
    if (q.into) b.addScaledVector(q.out, IN_FRONT);
    // Next to the jumper wire in the same terminal, in the same opening.
    if (this.sharing.has(j.id.split(' ')[0])) b.add(new THREE.Vector3(q.out.z, 0, -q.out.x).multiplyScalar(-0.52));
    // Onto the breadboard or over it, it goes up at once: the breadboard stands higher than the table.
    const over = lineCrosses({ shape: 'box', minX: BOARD_LEFT, maxX: this.placement.board.columns + 1.5, minZ: BOARD_EDGE.top, maxZ: BOARD_EDGE.bottom }, a.x, a.z, b.x, b.z);
    const leans = over && p.out.y < 0.5 ? p.out.clone().multiplyScalar(0.45).add(UP).normalize() : p.out;
    const bare = q.into ? IN_FRONT + 0.35 : j.to.kind === 'socket' ? 0 : WIRE_TIP + 0.05;
    const shape: WireShape = { a, b, ...refsOf(j), len: Math.hypot(b.x - a.x, b.z - a.z), out: 0.6, under: [], h: 0, least: 0, points: [], springy: false, limp: [p.out, q.out], leans, bare, ...(/ \d+$/.test(j.id) && this.plugs.has(j.id.split(' ')[0]) ? { plug: j.id.split(' ')[0] } : {}) };
    this.route(shape);
    this.clearTall(shape);
    shape.least = shape.h;
    return shape;
  }

  // A flat wire lies on the board along its line, its ends bent down into their holes.
  private flatShape(j: PlacedJumper): WireShape {
    const [ax, az] = this.xz(j.from);
    const [bx, bz] = this.xz(j.to);
    const line = flatLine(j.from, j.path!, j.to, this.rails).map((c) => new THREE.Vector3(c.col, FLAT_Y, c.y));
    line[0].set(ax, FLAT_Y, az);
    line[line.length - 1].set(bx, FLAT_Y, bz);
    const len = line.slice(1).reduce((sum, p, i) => sum + p.distanceTo(line[i]), 0);
    return { a: new THREE.Vector3(ax, 0, az), b: new THREE.Vector3(bx, 0, bz), len, out: 0, h: 0, least: 0, under: [], points: line, springy: false, flat: true, line };
  }

  // Humps a flat wire over the flat wires laid before it, where it crosses them.
  private humped(line: THREE.Vector3[], below: THREE.Vector3[][]): THREE.Vector3[] {
    const points = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const [p, q] = [line[i - 1], line[i]];
      const len = p.distanceTo(q);
      const at: number[] = [];
      for (const other of below) {
        for (let k = 1; k < other.length; k++) {
          const [c, d] = [other[k - 1], other[k]];
          // One along x and one along z: where they meet, if inside both.
          const alongX = Math.abs(p.z - q.z) < 1e-6;
          if (alongX === Math.abs(c.z - d.z) < 1e-6) continue;
          const [x, z] = alongX ? [c.x, p.z] : [p.x, c.z];
          const inside = (v: number, a: number, b: number) => v > Math.min(a, b) + 1e-6 && v < Math.max(a, b) - 1e-6;
          if (alongX ? inside(x, p.x, q.x) && inside(z, c.z, d.z) : inside(z, p.z, q.z) && inside(x, c.x, d.x)) at.push(Math.hypot(x - p.x, z - p.z));
        }
      }
      for (const t of at.sort((m, n) => m - n)) {
        const point = (s: number, y: number) => p.clone().lerp(q, s / len).setY(y);
        points.push(point(Math.max(0, t - HUMP), FLAT_Y), point(t, FLAT_Y + 2 * WIRE_RADIUS + 0.04), point(Math.min(len, t + HUMP), FLAT_Y));
      }
      points.push(q);
    }
    return points;
  }

  // Raises a wire over the pins of an ESP32 board beside the breadboard and the black plastic ends
  // of the wires to such a board, other than its own. These stand tall, so it is checked point by
  // point.
  private clearTall(w: WireShape): void {
    for (let pass = 0; pass < 40 && this.hitsTall(w) && this.raise(w); pass++);
  }

  // A part's own wires, those of one plug together, that would have to go high over something, as a motor's over the
  // motor: they go round it instead. Of the ways that are clear, the one closest to how they lie by themselves.
  private goRound(wires: WireShape[]): void {
    if (wires.every((w) => w.h <= 2 && !this.hitsTall(w) && sharpness(w.points) === 0)) return;
    const was = wires.map((w) => ({ h: w.h, leans: w.leans!, reach: w.reach }));
    const put = (ways: typeof was) => wires.forEach((w, i) => (Object.assign(w, ways[i]), this.route(w)));
    let best: { cost: number; ways: typeof was } | undefined;
    for (const { turn, up, atA, atB, h, cost } of WAYS) {
      if (best && cost >= best.cost) break;
      const ways = wires.map((w, i) => {
        const far = limpReach(w.a, w.b);
        const leans = was[i].leans.clone().applyAxisAngle(UP, turn).multiplyScalar(Math.cos(up)).addScaledVector(UP, Math.sin(up)).normalize();
        return { h, leans, reach: [far * atA, far * atB] as [number, number] };
      });
      // Those of one plug run side by side: the first of them tells enough of the bends.
      Object.assign(wires[0], ways[0]);
      this.route(wires[0]);
      const full = cost + sharpness(wires[0].points);
      if (best && full >= best.cost) continue;
      wires.slice(1).forEach((w, i) => (Object.assign(w, ways[i + 1]), this.route(w)));
      if (!wires.some((w) => this.hitsTall(w))) best = { cost: full, ways };
    }
    put(best?.ways ?? was);
    for (const w of wires) w.least = w.h;
  }

  private hitsTall(w: WireShape): boolean {
    if (!this.tall.length) return false;
    const [rootA, rootB] = w.limp ? [w.a, w.b] : [w.pinA?.root ?? w.maleA, w.pinB?.root ?? w.maleB];
    const [ownA, ownB] = [rootA && pinKey(rootA.x, rootA.z), rootB && pinKey(rootB.x, rootB.z)];
    const room = WIRE_RADIUS + 0.05;
    const { points } = w;
    let [x0, x1, z0, z1, low] = [Infinity, -Infinity, Infinity, -Infinity, Infinity];
    for (const { x, y, z } of points) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
      low = Math.min(low, y);
    }
    // Where it leaves its own end it may touch what that is on.
    const leaving = (p: THREE.Vector3, root: THREE.Vector3 | undefined) => !!root && Math.hypot(p.x - root.x, p.z - root.z) < LEAVING;
    for (const t of this.tall) {
      if (low >= t.top + room || x1 <= t.minX - room || x0 >= t.maxX + room || z1 <= t.minZ - room || z0 >= t.maxZ + room) continue;
      if (t.pin && (t.pin === ownA || t.pin === ownB)) continue;
      const [atA, atB] = [!!t.ref && w.refA === t.ref, !!t.ref && w.refB === t.ref];
      for (let i = 1; i < points.length; i++) {
        if (passes(points[i - 1], points[i], t, room) && !(atA && leaving(points[i - 1], rootA)) && !(atB && leaving(points[i], rootB))) return true;
      }
    }
    return false;
  }

  private route(w: WireShape): void {
    if (!w.springy) {
      w.points = w.limp ? limped(w) : archPoints(w.a, w.b, WIRE_TIP, w.h);
      return;
    }
    // The shape of a springy wire takes long to find, and it comes back to the same heights.
    const known = this.sprung.get(w) ?? this.sprung.set(w, new Map()).get(w)!;
    w.points = sway(known.get(w.h) ?? known.set(w.h, springPoints(w.a, w.b, WIRE_TIP, w.h)).get(w.h)!, w.side ?? 0);
  }

  // Raises a wire a step, or widens its curve. False when it can go no higher.
  private raise(w: WireShape): boolean {
    if (w.flat || w.h >= (w.limp ? LIMP_MOST : WIRE_MAX)) return false;
    w.h = Math.min(w.limp ? LIMP_MOST : WIRE_MAX, w.h + 0.25);
    this.route(w);
    return true;
  }

  // Lowers a wire a step, never under the least it needs on its own. A height in between can run
  // into a body that it slipped under or arched over, so it goes on down until it is clear. False
  // when it is as low as it can go.
  private lower(w: WireShape): boolean {
    if (w.flat || w.h <= w.least) return false;
    do {
      w.h = Math.max(w.least, w.h - 0.25);
      this.route(w);
    } while (w.h > w.least && (this.hitsBody(w) || this.hitsTall(w)));
    return true;
  }

  // Raises a wire over the bodies in its way, checked point by point away from its ends, where it
  // rises straight out of its hole. Raising it can bring a body it used to slip under into the
  // way, so it is checked again each time. A springy wire widens its curve, within WIRE_MAX; an
  // arch goes as high as it must.
  private clearBodies(w: WireShape): void {
    this.route(w);
    for (let pass = 0; pass < 40 && this.hitsBody(w); pass++) {
      if (w.springy) {
        if (!this.raise(w)) return;
      } else {
        w.h += 0.25;
        this.route(w);
      }
    }
  }

  private hitsBody(w: WireShape): boolean {
    const away = (p: THREE.Vector3) => Math.hypot(p.x - w.a.x, p.z - w.a.z) > w.out && Math.hypot(p.x - w.b.x, p.z - w.b.z) > w.out;
    return w.points.some(
      (p) => away(p) && w.under.some((o) => p.y + WIRE_RADIUS + 0.05 > o.bottom && p.y - WIRE_RADIUS < o.top + 0.3 && lineCrosses(o.fp, p.x, p.z, p.x, p.z, WIRE_RADIUS)),
    );
  }

  // All the wires, none through another: where two would touch, the one that is higher there is
  // lifted over the other (the longer one, when they are level), a little at a time. Once two
  // have touched, the same one goes on over the other until they are clear. Two that meet close to
  // their ends are about as high there, and which is higher changes as they go up: taking turns,
  // they went up side by side to as high as a wire goes and stayed there, one through the other.
  // A wire never comes down under the least it needs on its own.
  shapes(): Map<string, WireShape> {
    this.made ??= this.shape();
    this.sprung.clear();
    return this.made;
  }

  private shape(): Map<string, WireShape> {
    const jumpers = [...this.placement.jumpers, ...(this.placement.direct ?? []).flatMap(wiresOf)];
    const shapes = new Map(jumpers.map((j) => [j.id, this.wireShape(j)]));
    const list = [...shapes.values()];
    const limp = list.filter((w) => w.limp);
    for (const w of limp) this.goRound(w.plug ? (limp.find((o) => o.plug === w.plug) === w ? limp.filter((o) => o.plug === w.plug) : []) : [w]);
    // Each flat wire goes over the ones laid before it, in the order of the steps.
    const flats = wireOrder(jumpers).flatMap((j) => shapes.get(j.id) ?? []).filter((w) => w.flat);
    flats.forEach((w, i) => (w.points = this.humped(w.line!, flats.slice(0, i).map((o) => o.line!))));
    const room = 2 * WIRE_RADIUS + WIRE_GAP;
    const boxes = new Map<WireShape, THREE.Box3>();
    const box = (w: WireShape) => boxes.get(w) ?? boxes.set(w, new THREE.Box3().setFromPoints(w.points).expandByScalar(room / 2)).get(w)!;
    const over = new Map<string, WireShape>();
    let changed = new Set(list);
    for (let pass = 0; pass < 40 && changed.size; pass++) {
      const moved = new Set<WireShape>();
      for (let i = 0; i < list.length; i++) {
        for (let k = i + 1; k < list.length; k++) {
          const [one, other] = [list[i], list[k]];
          // Only pairs with a wire that changed; one that moved this pass is looked at again next.
          if ((!changed.has(one) && !changed.has(other)) || moved.has(one) || moved.has(other)) continue;
          if (one.plug && one.plug === other.plug) continue;
          if (!box(one).intersectsBox(box(other))) continue;
          const near = closest(one.points, other.points, room);
          if (near.gap >= room) continue;
          const level = Math.abs(near.at.y - near.atOther.y) < 0.05;
          const pair = `${i} ${k}`;
          let up = over.get(pair) ?? (level ? (one.len >= other.len ? one : other) : near.at.y > near.atOther.y ? one : other);
          let down = up === one ? other : one;
          // As high as it goes, the one on top waits for the other to come down; when that can go
          // no lower either, the other goes over it instead, and the first comes down in turn.
          let moving = this.raise(up) ? up : this.lower(down) ? down : undefined;
          if (!moving) {
            [up, down] = [down, up];
            moving = this.raise(up) ? up : undefined;
          }
          if (!moving) continue;
          over.set(pair, up);
          this.clearBodies(moving);
          this.clearTall(moving);
          boxes.delete(moving);
          moved.add(moving);
        }
      }
      changed = moved;
    }
    this.settle(list, room, box, boxes);
    this.pass(list, room, boxes);
    // The wires of a plug are all as high as the highest of them.
    for (const plug of this.plugs) {
      const mine = list.filter((w) => w.plug === plug);
      const h = Math.max(...mine.map((w) => w.h));
      for (const w of mine) {
        w.h = h;
        this.route(w);
      }
    }
    return shapes;
  }

  // Wires lifted over one another in turns can end up far higher than any of them needs. Each springy
  // one that is lifted far, the highest first, comes down to the lowest curve on which it is clear, or
  // no nearer to any other wire than it was.
  private settle(list: WireShape[], room: number, box: (w: WireShape) => THREE.Box3, boxes: Map<WireShape, THREE.Box3>): void {
    for (const w of list.filter((x) => x.springy && x.h - x.least >= SETTLE).sort((p, q) => q.h - p.h)) {
      const top = w.h;
      const gapTo = (o: WireShape) => (box(w).intersectsBox(box(o)) ? closest(w.points, o.points, room).gap : Infinity);
      const others = list.filter((o) => o !== w && !o.flat).map((o) => ({ o, least: Math.min(room, gapTo(o)) }));
      const clear = () => !this.hitsBody(w) && !this.hitsTall(w) && others.every(({ o, least }) => gapTo(o) >= least - 1e-6);
      for (let h = w.least; h <= top; h = h + 0.5 > top && h < top ? top : h + 0.5) {
        w.h = h;
        this.route(w);
        boxes.delete(w);
        if (h === top || clear()) break;
      }
    }
  }

  // Two wires that cross near their ends are both steep there: lifting one far over the other makes it stand much higher
  // than those beside it, and may not get it clear at all. Each springy one that is lifted, or touches another, takes the
  // way clear of all others that is closest to how it lies by itself: a little to one side, or a little higher, or both.
  private pass(list: WireShape[], room: number, boxes: Map<WireShape, THREE.Box3>): void {
    const box = (w: WireShape) => boxes.get(w) ?? boxes.set(w, new THREE.Box3().setFromPoints(w.points).expandByScalar(room / 2)).get(w)!;
    const near = (w: WireShape, others: WireShape[]) => others.some((o) => box(w).intersectsBox(box(o)) && closest(w.points, o.points, room).gap < room);
    for (let round = 0; round < 2; round++) {
      for (const w of list.filter((x) => x.springy).sort((p, q) => q.h - q.least - (p.h - p.least))) {
        const others = list.filter((o) => o !== w && !o.flat);
        const touches = near(w, others);
        const was = { h: w.h, side: w.side, under: w.under };
        const cost = touches ? Infinity : w.h - w.least + Math.abs(w.side ?? 0) * SIDEWAYS;
        if (cost < 0.5) continue;
        const sides = SIDES.filter((s) => Math.abs(s) <= w.len / 5);
        const ways = sides.flatMap((side) => RISES.map((h) => ({ side, h: w.least + h, cost: h + Math.abs(side) * SIDEWAYS }))).filter((x) => x.h <= WIRE_MAX && x.cost < cost).sort((p, q) => p.cost - q.cost);
        const put = (way: typeof was) => {
          Object.assign(w, way);
          this.route(w);
          boxes.delete(w);
        };
        const found = ways.some(({ h, side }) => {
          put({ h, side, under: side ? this.obstacles : was.under });
          return !near(w, others) && !this.hitsBody(w) && !this.hitsTall(w);
        });
        if (!found) put(was);
      }
    }
  }
}
