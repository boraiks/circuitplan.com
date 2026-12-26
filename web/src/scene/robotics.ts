// What robotics parts have that sensors don't: screw terminals, sockets, heatsinks, jumper caps, motors and
// battery holders (core/src/module-board.ts). Each is drawn standing at the origin, `w` wide along x, `d` deep
// along z and `h` high, its near side towards +z, in hole pitches.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { compact } from './compact.ts';
import type { ModelKit } from './kit.ts';
import { BATTERY, TONE } from './module-colours.ts';

type Add = (geo: THREE.BufferGeometry, of: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh;
function group(kit: ModelKit): { g: THREE.Group; add: Add; box: (w: number, h: number, d: number, r?: number) => THREE.BufferGeometry; round: (r: number, h: number, sides?: number) => THREE.BufferGeometry } {
  const g = new THREE.Group();
  return {
    g,
    add: (geo, of, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geo, of);
      mesh.position.set(x, y, z);
      g.add(mesh);
      return mesh;
    },
    box: (w, h, d, r = 0.07) => kit.track(Math.min(w, h, d) < 0.3 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, r)),
    round: (r, h, sides = 32) => kit.track(new THREE.CylinderGeometry(r, r, h, sides)),
  };
}

export interface Block {
  wide: number;
  high: number;
  // From its open side to its back.
  far: number;
  // How high the middle of its openings is.
  mouth: number;
}
// The metal of one contact, and what is told of it once it is drawn.
export type Contact = { material: THREE.Material; mark: (mesh: THREE.Object3D) => void } | undefined;

// A block of screw terminals: a screw in the top of each, and a square opening for its wire in the side,
// from left to right as that side is looked at from the front.
export function screwTerminals(kit: ModelKit, { wide, high, far, mouth }: Block, body: THREE.Material, dark: THREE.Material, contacts: Contact[]): THREE.Group {
  const { g, add, box, round } = group(kit);
  const each = wide / contacts.length;
  const step = far * 0.2;
  add(box(wide, high, far - step), body, 0, high / 2, -step / 2);
  // Its foot sticks out below the openings.
  add(box(wide, mouth * 0.52, far), body, 0, mouth * 0.26, 0);
  const front = far / 2 - step;
  contacts.forEach((c, i) => {
    const x = (i + 0.5) * each - wide / 2;
    const metal = c?.material ?? dark;
    const hole = Math.min(each * 0.62, 1.25);
    add(box(hole, hole, 0.05), dark, x, mouth + hole * 0.16, front + 0.012);
    // The clamp in it, and the screw that closes that, in a round well.
    const plate = add(box(hole * 0.8, hole * 0.2, 0.06), metal, x, mouth - hole * 0.22, front + 0.03);
    const r = Math.min(each, far - step) * 0.33;
    add(round(r * 1.16, 0.03), dark, x, high + 0.006, -step / 2);
    const screw = add(round(r, 0.1), metal, x, high + 0.02, -step / 2);
    const slot = add(box(r * 1.7, 0.02, r * 0.32), dark, x, high + 0.078, -step / 2);
    slot.rotation.y = 0.5 + i * 0.9;
    for (const mesh of [plate, screw]) c?.mark(mesh);
  });
  return g;
}

// A white socket with a pin for each contact, open at its near side and at the top there.
export function plugSocket(kit: ModelKit, { wide, high, far }: Block, body: THREE.Material, dark: THREE.Material, contacts: Contact[]): THREE.Group {
  const { g, add, box } = group(kit);
  const wall = 0.2;
  add(box(wide, wall, far), body, 0, wall / 2, 0);
  add(box(wide, high, wall * 1.6), body, 0, high / 2, -far / 2 + wall * 0.8);
  for (const side of [-1, 1]) add(box(wall, high, far), body, side * (wide / 2 - wall / 2), high / 2, 0);
  add(box(wide - 2 * wall, 0.02, far - 2 * wall), dark, 0, wall + 0.012, 0);
  const each = (wide - 2 * wall) / contacts.length;
  contacts.forEach((c, i) => c?.mark(add(box(0.25, 0.25, far * 0.72), c.material, (i + 0.5) * each - wide / 2 + wall, high * 0.52, -far * 0.08)));
  return g;
}

// The plug that goes into it: as wide as the socket is inside, its wires leaving at the near side, one straight behind
// each of its slots. Off its socket those are seen in its open end, at the far side.
export const PLUG_LONG = 2.6;
export const PLUG_HIGH = 1.5;
export function plugBody(kit: ModelKit, count: number, body: THREE.Material, dark?: THREE.Material): THREE.Group {
  const { g, add, box, round } = group(kit);
  const wide = count + 0.3;
  // The part that goes into the socket, and the wider one behind it that stays out.
  const rear = 0.8;
  add(box(wide - 0.24, PLUG_HIGH - 0.24, PLUG_LONG - 0.1), body, 0, 0, -0.05);
  add(box(wide, PLUG_HIGH, rear), body, 0, 0, (PLUG_LONG - rear) / 2);
  if (dark) {
    const [slot, hole] = [box(0.56, 0.56, 0.02), round(0.25, 0.02, 24)];
    for (let i = 0; i < count; i++) {
      const x = i - (count - 1) / 2;
      add(slot, dark, x, 0, -PLUG_LONG / 2 - 0.004);
      add(hole, dark, x, 0, PLUG_LONG / 2).rotation.x = Math.PI / 2;
    }
  }
  return g;
}

// Rows of three upright pins, `deep` apart along z from the first to the last: the signal, plus and ground, each row
// in the colour of its strip of plastic, from left to right. `each` is handed the metal of the signal pin of a row.
export function pinColumns(kit: ModelKit, deep: number, count: number, high: number, strips: THREE.Material[], metal: THREE.Material, contacts: Contact[]): THREE.Group {
  const { g, add, box } = group(kit);
  const pitch = deep / count;
  const pin = kit.track(new THREE.BoxGeometry(0.25, high, 0.25));
  strips.forEach((of, row) => {
    const x = row - 1;
    add(box(0.96, STRIP_HIGH, deep - pitch + 0.96), of, x, STRIP_HIGH / 2, 0);
    for (let i = 0; i < count; i++) {
      const own = row === 0 ? contacts[i] : undefined;
      const mesh = add(pin, own?.material ?? metal, x, high / 2, (i + 0.5) * pitch - deep / 2);
      own?.mark(mesh);
    }
  });
  return g;
}
export const STRIP_HIGH = 1;
// The black plug of a servo, standing on such a row: over three pins along x.
export const SERVO_PLUG = 3.3;
export function servoPlug(kit: ModelKit, body: THREE.Material): THREE.Group {
  const { g, add, box } = group(kit);
  add(box(3, SERVO_PLUG, 0.98), body, 0, SERVO_PLUG / 2, 0);
  return g;
}

// A black heatsink: a plate at its near side, to which a chip is screwed, and fins from there to the far one.
export function heatsink(kit: ModelKit, w: number, h: number, d: number, of: THREE.Material): THREE.Group {
  const { g, add, box } = group(kit);
  const plate = d * 0.2;
  add(box(w, h, plate, 0.04), of, 0, h / 2, d / 2 - plate / 2);
  const count = Math.max(5, Math.round(w / 1.5));
  const fin = box(0.26, h, d - plate + 0.05);
  for (let i = 0; i < count; i++) add(fin, of, (i / (count - 1) - 0.5) * (w - 0.26), h / 2, -plate / 2);
  return g;
}

// A jumper cap pushed onto two pins, whose tips are seen in its top.
export function jumperCap(kit: ModelKit, w: number, h: number, d: number, of: THREE.Material, metal: THREE.Material): THREE.Group {
  const { g, add, box } = group(kit);
  const foot = Math.min(0.9, h * 0.35);
  add(box(w, foot, d), of, 0, foot / 2, 0);
  add(box(w * 0.98, h - foot - 0.05, d * 0.96, 0.1), of, 0, foot + 0.05 + (h - foot - 0.05) / 2, 0);
  const along = d >= w;
  for (const s of [-0.5, 0.5]) add(box(0.24, 0.1, 0.24), metal, along ? 0 : s, h + 0.01, along ? s : 0);
  return g;
}

const turned = (kit: ModelKit, line: number[][], sides = 40): THREE.BufferGeometry => kit.track(toCreasedNormals(new THREE.LatheGeometry(line.map(([x, y]) => new THREE.Vector2(x, y)), sides), 0.5));
const drawnOut = (kit: ModelKit, shape: THREE.Shape, depth: number, curveSegments = 20, bevel = 0): THREE.BufferGeometry =>
  kit.track(toCreasedNormals(new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments }).translate(0, 0, bevel), 0.5));

// A small servo as it is mounted, its shaft up: its case in three pieces, two ears with a hole in each, the round top
// over its gears, and a horn with two arms on its shaft, in line with the body. Its wires leave at the right, `exit` high.
export function servoBody(kit: ModelKit, w: number, h: number, d: number, of: THREE.Material, { horn, metal, dark, exit }: { horn: THREE.Material; metal: THREE.Material; dark: THREE.Material; exit: number }): THREE.Group {
  const { g, add, box, round } = group(kit);
  const body = w * 0.71;
  const top = h * 0.73;
  // The seams between the pieces of its case show as thin dark lines.
  add(box(body - 0.08, top - 0.1, d - 0.08), dark, 0, top / 2, 0);
  const seams = [0, 0.2, 0.7, 1].map((n) => n * top);
  for (let i = 0; i < 3; i++) add(box(body, seams[i + 1] - seams[i] - 0.05, d, 0.09), of, 0, (seams[i] + seams[i + 1]) / 2, 0);
  const ears = new THREE.Shape([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, y]) => new THREE.Vector2(x, y)));
  const [at, r] = [w / 2 - w * 0.072, d * 0.1];
  for (const s of [-1, 1]) ears.holes.push(new THREE.Path().absarc(s * at, 0, r, 0, Math.PI * 2, true) as THREE.Path);
  add(drawnOut(kit, ears, h * 0.08, 16, 0.04), of, 0, h * 0.515, 0).rotation.x = -Math.PI / 2;
  const shaft = -body / 2 + d / 2;
  const tower = h * 0.13;
  add(turned(kit, [[d / 2 - 0.04, 0], [d / 2 - 0.04, tower - 0.1], [d / 2 - 0.14, tower], [0, tower]]), of, shaft, top - 0.02, 0);
  add(turned(kit, [[d * 0.22, 0], [d * 0.22, tower - 0.1], [d * 0.22 - 0.1, tower], [0, tower]], 28), of, shaft + d * 0.52, top - 0.02, 0);
  add(turned(kit, [[d * 0.2, 0], [d * 0.2, h * 0.125], [0, h * 0.125]], 28), horn, shaft, top + tower - 0.02, 0);
  // Its arms lie along the body and end over its ear, narrower there, with a row of small holes in each.
  const [reach, end] = [d * 0.7, d * 0.1];
  const arm = new THREE.Shape();
  arm.absarc(0, reach, end, 0, Math.PI, false);
  arm.lineTo(-d * 0.17, 0);
  arm.absarc(0, -reach, end, Math.PI, Math.PI * 2, false);
  arm.lineTo(d * 0.17, 0);
  arm.closePath();
  for (const s of [-1, 1]) for (const n of [0.42, 0.62, 0.82, 1]) arm.holes.push(new THREE.Path().absarc(0, s * n * reach, d * 0.035, 0, Math.PI * 2, true) as THREE.Path);
  const lying = add(drawnOut(kit, arm, h * 0.05, 12, 0.03), horn, shaft, h * 0.94, 0);
  lying.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
  add(round(d * 0.1, 0.1, 24), metal, shaft, h + 0.02, 0);
  add(box(d * 0.16, 0.02, d * 0.035), dark, shaft, h + 0.075, 0).rotation.y = 0.9;
  // Where its three wires come out, side by side.
  add(box(0.36, 0.62, 2.9), dark, body / 2 + 0.1, exit, 0);
  return g;
}

// A geared motor lying on its narrow side, as it sits on a robot: its yellow gearbox in two halves, a tab with a hole
// at its far end, its shaft through both sides near there, and the motor in the near end, a can cut flat above and
// below, with the plastic that closes it.
export function gearMotor(kit: ModelKit, w: number, h: number, d: number, of: THREE.Material, { shaft, can, end, contact }: { shaft: THREE.Material; can: THREE.Material; end: THREE.Material; contact: THREE.Material }): THREE.Group {
  const { g, add, box, round } = group(kit);
  // From the drawing of one that is 69.4 mm long, 18.7 mm wide without its shaft and 22.3 mm high.
  const mm = d / 69.4;
  const wide = 18.7 * mm;
  const z = (from: number) => -d / 2 + from * mm;
  // Each half: round at the far end, and lower at its near one, where the motor goes in.
  const side = new THREE.Shape();
  const [far, near, neck, lower, r] = [z(5), z(42), z(49), h * 0.13, h * 0.3];
  side.moveTo(-neck, lower);
  side.lineTo(-near, lower);
  side.lineTo(-near, 0);
  side.lineTo(-far - r, 0);
  side.absarc(-far - r, r, r, -Math.PI / 2, 0, false);
  side.lineTo(-far, h - r);
  side.absarc(-far - r, h - r, r, 0, Math.PI / 2, false);
  side.lineTo(-near, h);
  side.lineTo(-near, h - lower);
  side.lineTo(-neck, h - lower);
  side.closePath();
  const half = drawnOut(kit, side, wide / 2 - 0.02, 10, 0.07).rotateY(Math.PI / 2);
  add(half, of, 0.02, 0, 0);
  add(half, of, -wide / 2, 0, 0);
  // The tab, its hole through it from side to side.
  const tab = new THREE.Shape().absarc(-z(2.6), h / 2, 2.6 * mm, -Math.PI / 2, Math.PI / 2, false) as THREE.Shape;
  tab.lineTo(-z(5.4), h / 2 + 2.6 * mm);
  tab.lineTo(-z(5.4), h / 2 - 2.6 * mm);
  tab.closePath();
  tab.holes.push(new THREE.Path().absarc(-z(2.6), h / 2, 1.4 * mm, 0, Math.PI * 2, true) as THREE.Path);
  add(drawnOut(kit, tab, 5 * mm, 12).rotateY(Math.PI / 2), of, -2.5 * mm, 0, 0);
  // The shaft, 5.5 mm across, cut flat above and below where a wheel goes on, in a ring of the gearbox at each side.
  const at = z(16);
  const lie = (mesh: THREE.Mesh) => (mesh.rotation.z = Math.PI / 2);
  lie(add(round(3.7 * mm, wide + 0.5, 28), of, 0, h / 2, at));
  lie(add(round(2.7 * mm, wide + 1.1, 24), shaft, 0, h / 2, at));
  add(box(w, 3.7 * mm, 5.2 * mm, 0.05), shaft, 0, h / 2, at);
  // The heads of its screws, and the peg it is held by.
  for (const y of [0.16, 0.84]) lie(add(round(1.5 * mm, wide + 0.08, 16), can, 0, h * y, z(38)));
  lie(add(round(1.9 * mm, wide + 0.9, 20), of, 0, h / 2, z(27)));
  const flat = (radius: number, cut: number) => {
    const a = Math.asin(cut / radius);
    const shape = new THREE.Shape().absarc(0, 0, radius, -a, a, false) as THREE.Shape;
    shape.absarc(0, 0, radius, Math.PI - a, Math.PI + a, false);
    shape.closePath();
    return shape;
  };
  add(drawnOut(kit, flat(10 * mm, 7.7 * mm), z(66.4) - z(46), 16, 0.08), can, 0, h / 2, z(46));
  add(drawnOut(kit, flat(8.8 * mm, 7 * mm), z(68.4) - z(66), 16, 0.06), end, 0, h / 2, z(66));
  const boss = add(round(2.6 * mm, 1.4 * mm, 24), can, 0, h / 2, z(68.7));
  boss.rotation.x = Math.PI / 2;
  // The two tabs its wires are soldered to.
  for (const s of [-1, 1]) add(box(0.44, 0.8, 0.1), contact, s * 0.5, h / 2 - 5 * mm, z(68.8));
  return g;
}

// A round stepper motor, its shaft up: a flat can with two ears, a ring round its shaft, which is off the middle and
// cut flat on two sides, and the cover its wires leave by at the near side.
export function stepperBody(kit: ModelKit, r: number, h: number, of: THREE.Material, { shaft, cover, dent }: { shaft: THREE.Material; cover: THREE.Material; dent: THREE.Material }): THREE.Group {
  const { g, add, box, round } = group(kit);
  const can = h * 0.667;
  add(turned(kit, [[r - 0.1, 0], [r, 0.1], [r, can - 0.42], [r - 0.05, can - 0.36], [r - 0.05, can - 0.3], [r, can - 0.24], [r, can - 0.06], [r - 0.06, can], [0, can]], 56), of);
  const plate = new THREE.Shape();
  const [out, ear] = [r * 1.25, r * 0.25];
  plate.absarc(-out, 0, ear, Math.PI / 2, (3 * Math.PI) / 2, false);
  plate.absarc(out, 0, ear, -Math.PI / 2, Math.PI / 2, false);
  for (const s of [-1, 1]) plate.holes.push(new THREE.Path().absarc(s * out, 0, r * 0.15, 0, Math.PI * 2, true) as THREE.Path);
  add(drawnOut(kit, plate, 0.32, 16, 0.03), of, 0, can - 0.33, 0).rotation.x = -Math.PI / 2;
  // Where its top is pressed onto the can.
  const mark = kit.track(new THREE.CircleGeometry(r * 0.035, 12));
  for (const a of [0.35, 1.2, 2.2, 3.4, 4.7]) add(mark, dent, Math.cos(a) * r * (a < 3 ? 0.42 : 0.86), can + 0.004, Math.sin(a) * r * (a < 3 ? 0.42 : 0.86)).rotation.x = -Math.PI / 2;
  const z = -r * 0.57;
  add(turned(kit, [[r * 0.32, 0], [r * 0.32, 0.5], [r * 0.32 - 0.08, 0.58], [0, 0.58]], 32), of, 0, can, z);
  const [high, thick] = [h - can, r * 0.178];
  add(round(thick, high * 0.45, 28), shaft, 0, can + high * 0.225, z);
  const cut = Math.asin(0.6);
  const flat = new THREE.Shape().absarc(0, 0, thick, -cut, cut, false) as THREE.Shape;
  flat.absarc(0, 0, thick, Math.PI - cut, Math.PI + cut, false);
  flat.closePath();
  add(drawnOut(kit, flat, high * 0.56, 12, 0.04), shaft, 0, can + high * 0.44, z).rotation.x = -Math.PI / 2;
  // The cover: a flat box against the can, wider at its foot.
  add(box(r * 1.04, can * 0.9, r * 0.42, 0.09), cover, 0, can * 0.47, r * 0.94);
  add(box(r * 1.26, can * 0.3, r * 0.3, 0.09), cover, 0, can * 0.6, r * 0.86);
  return g;
}

// How thick the walls of a battery holder are, and how it holds its cells: side by side, lengthways, each
// the other way round from the one before it.
const WALL = 0.35;
const FLOOR = 0.35;
const cellAt = (w: number, count: number, i: number): number => ((i + 0.5) / count - 0.5) * (w - WALL);
// An AA cell, 14.5 mm thick and 50.5 mm long with the nub at its plus end. It lies as high as the holder's top.
const CELL = { r: 7.25 / 2.54, long: 50.5 / 2.54, nub: 0.47 };
const middleOf = (h: number): number => h - CELL.r;
// How far the plate at a cell's plus end stands off its wall, and what its dimple adds: there the nub touches, and the
// spring at the other end is pressed a little shorter.
const SEAT = 0.42;
const PLATE = { half: 0.98, thick: 0.1, dimple: 0.21 };

// The spring a cell is pressed against: a round wire wound into a cone, wide where it sits on its plate at y = 0 and
// narrow at the cell. Its first and last turn lie flat, and both its ends are closed.
const SPRING = { wide: 0.86, narrow: 0.42, high: 1.75, turns: 4, wire: 0.09 };
function spring(kit: ModelKit): THREE.BufferGeometry {
  const { wide, narrow, high, turns, wire } = SPRING;
  const points = Array.from({ length: 74 }, (_, i) => {
    const turn = (i / 73) * turns;
    const up = THREE.MathUtils.smoothstep(turn, 0.4, turns - 0.5);
    const r = wide + (narrow - wide) * up;
    return new THREE.Vector3(Math.cos(turn * Math.PI * 2) * r, wire + (high - wire) * up, Math.sin(turn * Math.PI * 2) * r);
  });
  const end = (p: THREE.Vector3) => new THREE.SphereGeometry(wire, 8, 6).translate(p.x, p.y, p.z);
  const parts = [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 110, wire, 8, false), end(points[0]), end(points[73])];
  const geo = kit.track(mergeGeometries(parts));
  for (const p of parts) p.dispose();
  return geo;
}

// An open battery holder, empty: a tray with a rib between two cells, higher at its ends, a spring on a plate at
// one end of each and a plate with a dimple at the other. Or, for a flat block battery, one with both contacts at its far end.
export function holderBox(kit: ModelKit, w: number, h: number, d: number, count: number, { plastic: of, ribs, metal, steel, print }: Record<'plastic' | 'ribs' | 'metal' | 'steel' | 'print', THREE.Material>, block = false): THREE.Group {
  const { g, add, box } = group(kit);
  add(box(w, FLOOR, d, 0.09), of, 0, FLOOR / 2, 0);
  const [ends, sides] = [h * 0.8, h * (block ? 0.62 : 0.5)];
  for (const s of [-1, 1]) {
    add(box(WALL, sides, d, 0.09), of, s * (w / 2 - WALL / 2), sides / 2, 0);
    add(box(w, ends, WALL, 0.09), of, 0, ends / 2, s * (d / 2 - WALL / 2));
  }
  if (block) {
    // Each contact is a stud of its own size, for the other of the battery.
    for (const [s, r] of [[-1, 1.25], [1, 0.95]]) {
      const stud = add(turned(kit, [[r, 0], [r, 0.28], [r - 0.12, 0.42], [r * 0.55, 0.42], [r * 0.55, 0.2], [0, 0.2]], 24), metal, s * 2.5, h * 0.46, WALL - d / 2);
      stud.rotation.x = Math.PI / 2;
    }
    signs(kit, add, print, [[-2.5, 1], [2.5, -1]].map(([x, sign]) => ({ x, sign, z: WALL + 2.4 - d / 2 })));
    return g;
  }
  const [middle, holder] = [middleOf(h), of];
  // A rib between two cells, and two cradles across that they lie in.
  for (let i = 1; i < count; i++) add(box(0.28, h * 0.56, d - WALL), ribs, (i / count - 0.5) * (w - WALL), h * 0.28, 0);
  const [inside, high] = [(w - WALL) / count, h * 0.34];
  const cradle = new THREE.Shape();
  const [open, dip] = [CELL.r + 0.08, middle - high];
  const from = Math.asin(dip / open);
  cradle.moveTo(-inside / 2, FLOOR / 2).lineTo(-inside / 2, high);
  cradle.absarc(0, middle, open, Math.PI + from, 2 * Math.PI - from, false);
  cradle.lineTo(inside / 2, high).lineTo(inside / 2, FLOOR / 2);
  const saddle = drawnOut(kit, cradle, 0.5, 8);
  for (let i = 0; i < count; i++) for (const s of [-1, 1]) add(saddle, ribs, cellAt(w, count, i), 0, s * d * 0.15 - 0.25);
  const coil = spring(kit);
  const [{ half, thick }, r] = [PLATE, 0.24];
  const face = new THREE.Shape();
  for (const [x, y, from] of [[1, -1, -0.5], [1, 1, 0], [-1, 1, 0.5], [-1, -1, 1]]) face.absarc(x * (half - r), y * (half - r), r, from * Math.PI, (from + 0.5) * Math.PI, false);
  face.closePath();
  const plate = drawnOut(kit, face, thick, 6, 0.03);
  const dimple = turned(kit, [[0.5, 0], [0.47, 0.04], [0.38, 0.13], [0.24, 0.19], [0, PLATE.dimple]], 28);
  const seat = kit.track(new THREE.BoxGeometry(2.6, middle + half + 0.2, SEAT + 0.1));
  for (let i = 0; i < count; i++) {
    const turn = i % 2 ? -1 : 1;
    const x = cellAt(w, count, i);
    // Each contact is drawn standing on its wall, and faces the cell.
    for (const [side, on, of] of [[turn, coil, metal], [-turn, dimple, steel]] as const) {
      const wall = side * (d / 2 - WALL - (on === dimple ? SEAT : 0));
      if (on === dimple) add(seat, holder, x, (middle + half + 0.2) / 2, wall + (side * (SEAT + 0.1)) / 2);
      add(plate, steel, x, middle, side > 0 ? wall - thick : wall);
      add(on, of, x, middle, wall - side * (thick - 0.01)).rotation.x = (-side * Math.PI) / 2;
    }
  }
  signs(kit, add, print, Array.from({ length: count }, (_, i) => [1, -1].map((s) => ({ x: cellAt(w, count, i), sign: s, z: -s * (i % 2 ? -1 : 1) * d * 0.3 }))).flat());
  return g;
}

// The plus and minus signs on the floor of a holder, raised a little.
function signs(kit: ModelKit, add: Add, of: THREE.Material, at: { x: number; z: number; sign: number }[]): void {
  const bar = kit.track(new THREE.BoxGeometry(0.9, 0.03, 0.17));
  for (const { x, z, sign } of at) {
    add(bar, of, x, FLOOR + 0.012, z);
    if (sign > 0) add(bar, of, x, FLOOR + 0.012, z).rotation.y = Math.PI / 2;
  }
}

// The batteries that go into it, each a bare steel can in a dark sleeve with a gold band at its plus end. Or the one
// block, its contacts at the far end. Those of one material are one shape.
export type PaintOf = (color: number, shine: THREE.MeshStandardMaterialParameters) => THREE.Material;
export function holderCells(kit: ModelKit, w: number, h: number, d: number, count: number, paint: PaintOf, block = false): THREE.Group {
  const { g, add, box } = group(kit);
  const of = (colour: string, shine: THREE.MeshStandardMaterialParameters) => paint(new THREE.Color(colour).getHex(), shine);
  const [sleeve, band, steel] = [of(BATTERY.sleeve, { roughness: 0.55 }), of(BATTERY.band, { metalness: 0.35, roughness: 0.45 }), of(TONE.metal, { metalness: 0.35, roughness: 0.4 })];
  if (block) {
    const [wide, high, long] = [26.5 / 2.54, 17.5 / 2.54, d - 2 * WALL - 1.1];
    const [y, far] = [FLOOR + high / 2, 0.3 - long / 2];
    const [rim, pale] = [0.3, long * 0.24];
    add(box(wide - 0.16, high - 0.16, long - 0.1, 0.16), steel, 0, y, 0.3);
    add(box(wide, high, long - rim - pale - 0.2, 0.16), sleeve, 0, y, far + (long + rim + pale - 0.2) / 2);
    add(box(wide, high, pale + 0.3, 0.16), band, 0, y, far + rim + (pale + 0.3) / 2);
    for (const [s, r] of [[-1, 0.95], [1, 1.2]]) add(turned(kit, [[r, 0], [r, 0.6], [0, 0.6]], 24), steel, s * 2.5, h * 0.46, far + 0.06).rotation.x = -Math.PI / 2;
    marks(kit, add, sleeve, [[-2.5, 1], [2.5, -1]].map(([x, sign]) => ({ x, sign, z: far + rim + pale * 0.55 })), FLOOR + high + 0.004, 1.5);
    compact(kit, g);
    return g;
  }
  const { r, nub } = CELL;
  const long = CELL.long - nub;
  // From its minus end up: where the sleeve starts, the band, and where that ends.
  const [low, pale, top] = [0.3, long * 0.78, long - 0.4];
  const [can, pin] = [r - 0.1, 2.75 / 2.54];
  const under = turned(kit, [[0, 0], [can - 0.14, 0], [can, 0.12], [can, low + 0.05]], 36);
  const over = turned(kit, [[can, top - 0.05], [can, long - 0.16], [can - 0.16, long], [pin, long], [pin, long + nub - 0.08], [pin - 0.08, long + nub], [0, long + nub]], 36);
  const around = turned(kit, [[can - 0.02, low], [r, low + 0.06], [r, pale]], 36);
  const ring = turned(kit, [[r, pale], [r, top - 0.06], [can - 0.02, top]], 36);
  // Its nub at the dimple of its plate.
  const tip = d / 2 - WALL - SEAT - PLATE.thick - PLATE.dimple;
  for (let i = 0; i < count; i++) {
    const turn = i % 2 ? -1 : 1;
    const x = cellAt(w, count, i);
    const at = (up: number) => -turn * (tip - CELL.long + up);
    for (const [geo, of] of [[under, steel], [around, sleeve], [ring, band], [over, steel]] as const) add(geo, of, x, middleOf(h), at(0)).rotation.x = (-turn * Math.PI) / 2;
    marks(kit, add, sleeve, [{ x, z: at((pale + top) / 2), sign: 1 }], h, 1.7);
  }
  compact(kit, g);
  return g;
}

// The plus and minus on a battery, lying on its top.
function marks(kit: ModelKit, add: Add, of: THREE.Material, at: { x: number; z: number; sign: number }[], y: number, size: number): void {
  const bar = kit.track(new THREE.BoxGeometry(size, 0.26, size * 0.22));
  for (const { x, z, sign } of at) {
    add(bar, of, x, y - 0.1, z);
    if (sign > 0) add(bar, of, x, y - 0.1, z).rotation.y = Math.PI / 2;
  }
}
