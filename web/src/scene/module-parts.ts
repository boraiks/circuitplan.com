// The small parts that stand on modules, each one shape wherever it is found: chips, resistors and lamps,
// trimmers, capacitors and what a few modules alone have (core/src/module-board.ts). In the style of what
// stands on the Uno and the ESP32 boards. Each is drawn standing at the origin, `w` wide along x, `d` deep
// along z and `h` high, its near side towards +z, in hole pitches.

import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canTop, CHIP_PRINT, GOLD, windingAntenna } from './board-look.ts';
import { TO92, to92Body } from './device.ts';
import type { ModelKit } from './kit.ts';
import { wire } from './metal.ts';

// What all parts of one module are drawn with.
export interface Bench {
  kit: ModelKit;
  // One material for each name, made the first time it is asked for.
  paint: (name: string, make: () => [color: number, opts?: THREE.MeshStandardMaterialParameters]) => THREE.MeshStandardMaterial;
  // One shape for things of the same size.
  same: (key: string, make: () => THREE.BufferGeometry) => THREE.BufferGeometry;
  box: (w: number, h: number, d: number) => THREE.BufferGeometry;
  // The metal of its small parts, and black plastic.
  tin: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  // Text lying flat, the right way up however the module lies.
  label: (text: string, width: number, height: number, color: string) => THREE.Mesh;
  add: (geo: THREE.BufferGeometry, of: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh;
}

// A shape turned on a lathe from its line, sharp where that has a corner. `sides`: enough to look round.
export const turnedShape = (line: number[][], sides = 40): THREE.BufferGeometry => toCreasedNormals(new THREE.LatheGeometry(line.map(([x, y]) => new THREE.Vector2(Math.max(0, x), y)), sides), 0.5);
// Part of a round line, for one of those.
const bow = (cx: number, cy: number, r: number, from: number, to: number, n: number): number[][] => Array.from({ length: n + 1 }, (_, i) => {
  const a = from + ((to - from) * i) / n;
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
});
const outlined = (points: number[][]): THREE.Shape => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
// Many pieces of one material in one shape, `at` where each is and which way it is turned.
function rowOf(piece: THREE.BufferGeometry, at: { x: number; z: number; turn: number }[]): THREE.BufferGeometry {
  const parts = at.map(({ x, z, turn }) => piece.clone().rotateY(turn).translate(x, 0, z));
  const all = mergeGeometries(parts);
  for (const p of [...parts, piece]) p.dispose();
  return all;
}

// The leg of a flat chip, out of its side, down and out along the board, or of one whose legs go through the
// board: a flat strip, as wide as `wide`, starting at x = 0 and going out along +x.
function chipLeg(high: number, wide: number, through: boolean): THREE.BufferGeometry {
  const [mid, thin] = [high * (through ? 0.55 : 0.5), through ? 0.1 : 0.07];
  const side = through
    ? [[-0.1, mid], [0.28, mid], [0.28, 0], [0.28 + thin, 0], [0.28 + thin, mid + thin], [-0.1, mid + thin]]
    : [[-0.1, mid], [0.08, mid], [0.17, 0], [0.42, 0], [0.42, thin], [0.22, thin], [0.13, mid + thin], [-0.1, mid + thin]];
  return new THREE.ExtrudeGeometry(outlined(side), { depth: wide, bevelEnabled: false }).translate(0, 0, -wide / 2);
}

// A chip: its legs along its far and near sides, along all four of a square one. Which kind it is, and so how far
// apart its legs are, goes by its size: one on legs through the board is over 3 mm high, one of a few legs under
// 3.2 mm wide.
export function moduleChip({ paint, same, tin, label, add }: Bench, w: number, h: number, d: number, legs: number, text: string | undefined): void {
  const black = paint('chip', () => [0x232427, { roughness: 0.7 }]);
  const through = h > 1.1;
  const square = Math.abs(w - d) < 0.02 && legs > 12;
  const small = legs <= 6 && w < 1.3;
  const up = through ? 0.3 : square ? 0.03 : 0.07;
  add(same(`chip ${w} ${h} ${d}`, () => new THREE.BoxGeometry(w, h - up, d)), black, 0, up + (h - up) / 2);
  const sides = square ? 4 : 2;
  const [each, rest] = [Math.floor(legs / sides), legs % sides];
  add(
    same(`legs ${w} ${h} ${d} ${legs}`, () => {
      // Closer together where that is what it takes to have them all along its sides.
      const pitch = square ? (w * 0.84) / each : through ? 1 : small ? 0.374 : Math.min(0.5, (w * 0.95) / Math.ceil(legs / 2));
      const at = Array.from({ length: sides }, (_, s) => {
        const n = each + (s < rest ? 1 : 0);
        // One leg less than on the other side leaves a gap in the middle.
        const step = small && sides === 2 && n < Math.ceil(legs / 2) && n > 1 ? pitch * 2 : small && legs === 3 && n === 2 ? pitch * 2 : pitch;
        const turn = [Math.PI / 2, -Math.PI / 2, 0, Math.PI][s];
        return Array.from({ length: n }, (_, i) => {
          const along = (i - (n - 1) / 2) * step;
          return s < 2 ? { x: along, z: (s ? 1 : -1) * (d / 2), turn } : { x: (s === 2 ? 1 : -1) * (w / 2), z: along, turn };
        });
      }).flat();
      return rowOf(chipLeg(square ? 0.12 : h - up, through ? 0.24 : square || pitch < 0.4 ? Math.min(0.12, pitch * 0.5) : 0.17, through), at);
    }),
    tin,
  );
  if (small) return;
  // The dot at its first leg, and its name.
  const r = Math.min(0.13, d * 0.09);
  const dot = add(same(`dot ${r}`, () => new THREE.CircleGeometry(r, 16)), paint('chip dot', () => [0x5a5d61]), -w / 2 + r * 2.4, h + 0.003, d / 2 - r * 2.4);
  dot.rotation.x = -Math.PI / 2;
  if (text) {
    const name = label(text, w * 0.8, Math.min(d * 0.46, 0.8), CHIP_PRINT);
    name.position.y = h + 0.005;
    dot.parent!.add(name);
  }
}

// A small resistor, capacitor or lamp, soldered flat onto the board by its two metal ends.
export function smallPart({ same, tin, add }: Bench, w: number, h: number, d: number, kind: 'resistor' | 'capacitor' | 'lamp', of: THREE.Material): void {
  const long = Math.max(w, d);
  const [across, turn] = [Math.min(w, d), w >= d ? 0 : Math.PI / 2];
  const end = long * 0.2;
  const ends = add(same(`ends ${long} ${across} ${h}`, () => {
    const pair = [-1, 1].map((s) => new THREE.BoxGeometry(end, h * 0.96, across).translate(s * (long / 2 - end / 2), h * 0.48, 0));
    return mergeGeometries(pair);
  }), tin);
  // A lamp is a little narrower than its foot, a resistor's black top reaches over its edges.
  const body = kind === 'lamp' ? [long * 0.62, h, across * 0.94] : kind === 'resistor' ? [long * 0.64, h, across + 0.01] : [long * 0.62, h * 1.02, across + 0.01];
  const middle = add(same(`small ${kind} ${long} ${across} ${h}`, () => new THREE.BoxGeometry(body[0], body[1], body[2])), of, 0, body[1] / 2 + 0.004);
  for (const m of [ends, middle]) m.rotation.y = turn;
}

// A trimmer to turn with a screwdriver: a blue block with a round dial sunk into its top, a cross in it. Or, one of
// many turns, a tall block with a small brass screw at one end, as the one that goes in the breadboard
// (device.ts). `aside`: its dial is on its far side.
export function trimmer({ same, box, dark, add }: Bench, w: number, h: number, d: number, of: THREE.Material, dial: THREE.Material, { aside, screw }: { aside?: boolean; screw?: boolean }): void {
  if (screw) {
    add(same(`tall ${w} ${h} ${d}`, () => new THREE.BoxGeometry(w, h - 0.12, d)), of, 0, (h - 0.12) / 2 + 0.12);
    const r = Math.min(w, d) * 0.22;
    const at = [-w / 2 + r * 1.25, -d / 2 + r * 1.35];
    add(same(`screw ${r}`, () => turnedShape([[r, 0], [r, 0.36], [r - 0.04, 0.4], [0, 0.4]], 28)), dial, at[0], h - 0.02, at[1]);
    add(same(`screw slot ${r}`, () => new THREE.BoxGeometry(r * 1.75, 0.03, r * 0.36)), dark, at[0], h + 0.38, at[1]).rotation.y = 0.5;
    return;
  }
  add(box(w, h, d), of, 0, h / 2);
  const r = Math.min(w, aside ? h : d) * 0.31;
  const face = [
    add(same(`well ${r}`, () => new THREE.CylinderGeometry(r * 1.2, r * 1.2, 0.02, 32)), dark),
    add(same(`dial ${r}`, () => turnedShape([[r, 0], [r, 0.07], [r - 0.04, 0.1], [0, 0.1]], 32)), dial),
    ...[0, Math.PI / 2].map((turn) => {
      const slot = add(same(`cross ${r}`, () => new THREE.BoxGeometry(r * 1.35, 0.02, r * 0.3)), dark, 0, 0.1);
      slot.rotation.y = turn + (aside ? 0.4 : Math.PI / 4);
      return slot;
    }),
  ];
  for (const m of face) {
    if (!aside) m.position.y += h + 0.002;
    else {
      m.position.set(0, h / 2, -d / 2 - m.position.y - 0.002);
      m.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
    }
  }
}

// An electrolytic capacitor: a bare metal can on a black foot, as by the Uno's power jack, or in a black sleeve with
// the light stripe of its minus side, as the one that goes in the breadboard (part.ts).
export function standingCapacitor({ kit, paint, same, dark, add }: Bench, r: number, h: number, bare: boolean): void {
  if (bare) {
    const foot = Math.min(0.32, h * 0.2);
    add(same(`foot ${r}`, () => new THREE.BoxGeometry(r * 2.12, foot, r * 2.12)), dark, 0, foot / 2);
    const side = paint('can side', () => [0xcfd3d7, { metalness: 0.3, roughness: 0.45 }]);
    const top = paint('can top', () => [0xffffff, { map: canTop(kit), metalness: 0.2, roughness: 0.4 }]);
    add(same(`can ${r} ${h}`, () => turnedShape([[r, 0], [r, h - foot - 0.08], [r - 0.08, h - foot]], 40)), side, 0, foot);
    add(same(`can top ${r}`, () => new THREE.CircleGeometry(r - 0.078, 40)), top, 0, h - 0.002).rotation.x = -Math.PI / 2;
    return;
  }
  const sleeve = paint('sleeve', () => [0xffffff, {
    roughness: 0.5,
    map: kit.canvasTexture(256, 128, (ctx) => {
      ctx.fillStyle = '#26282b';
      ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = '#b9bec4';
      ctx.fillRect(10, 0, 44, 128);
      ctx.fillStyle = '#26282b';
      for (const y of [16, 58, 100]) ctx.fillRect(22, y, 20, 8);
    }),
  }]);
  const vent = paint('vent', () => [0xffffff, {
    metalness: 0.1,
    roughness: 0.7,
    map: kit.canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = '#b4bac1';
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = '#7d848c';
      ctx.lineWidth = 7;
      ctx.beginPath();
      for (const [x, y] of [[64, 14], [21, 89], [107, 89]]) {
        ctx.moveTo(64, 64);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }),
  }]);
  const lip = Math.min(0.09, r * 0.12);
  add(same(`sleeve ${r} ${h}`, () => {
    const geo = turnedShape([[r - 0.04, 0], [r, 0.04], [r, 0.2], [r - 0.035, 0.3], [r, 0.4], [r, h - lip], ...bow(r - lip, h - lip, lip, 0, Math.PI, 6)], 40);
    // The print goes by height, and stays off the edge.
    const [at, uv] = [geo.getAttribute('position'), geo.getAttribute('uv')];
    for (let i = 0; i < uv.count; i++) uv.setY(i, Math.min(0.99, at.getY(i) / h));
    return geo;
  }), sleeve);
  add(same(`vent ${r}`, () => new THREE.CircleGeometry(r - lip, 40)), vent, 0, h - 0.05).rotation.x = -Math.PI / 2;
}

// The plastic of an LED, coloured as the one that goes in the breadboard, or of one that sees infrared: near black.
export function lensPaint({ paint }: Bench, tone: string): THREE.MeshStandardMaterial {
  const color = { red: 0xe0302a, green: 0x2fa84a, amber: 0xf0c419, blue: 0x2f63c9 }[tone];
  if (tone === 'dark') return paint('lens dark', () => [0x1d1f22, { roughness: 0.35 }]);
  if (color === undefined) return paint('lens clear', () => [0xe4ecef, { roughness: 0.15, transparent: true, opacity: 0.55 }]);
  return paint(`lens ${tone}`, () => [color, { roughness: 0.2, transparent: true, opacity: 0.85, emissive: new THREE.Color(color).multiplyScalar(0.15).getHex() }]);
}

// The line of an LED's plastic from its flat end to its tip: its rim, and the round end.
const ledLine = (r: number, long: number): number[][] => [[0, 0], [r * 1.16, 0], [r * 1.16, r * 0.36], [r, r * 0.4], [r, long - r], ...bow(0, long - r, r, 0, Math.PI / 2, 8).slice(1)];

// An LED standing up, its metal inside where it is seen through.
export function standingLed(bench: Bench, r: number, h: number, tone: string): void {
  const { same, tin, add } = bench;
  if (tone !== 'dark') {
    add(same(`flag ${r}`, () => new THREE.BoxGeometry(r * 0.7, h * 0.3, r * 0.16)), tin, -r * 0.22, h * 0.42);
    add(same(`post ${r}`, () => new THREE.BoxGeometry(r * 0.2, h * 0.36, r * 0.16)), tin, r * 0.45, h * 0.34);
  }
  add(same(`lamp ${r} ${h}`, () => turnedShape(ledLine(r / 1.16, h), 28)), lensPaint(bench, tone));
}

// A sensor or a transistor in the plastic of one that goes in the breadboard (device.ts), standing on its three legs,
// its flat side towards the pins.
export function standingTransistor({ same, tin, label, add }: Bench, h: number, of: THREE.Material, text?: string): void {
  const up = h - TO92.high;
  const body = add(same('to92', () => to92Body().rotateX(-Math.PI / 2)), of, 0, up);
  for (const x of [-0.5, 0, 0.5]) add(same(`to92 leg ${up}`, () => new THREE.BoxGeometry(0.18, up + 0.05, 0.16)), tin, x, up / 2);
  if (!text) return;
  const name = label(text, 1.4, 0.6, CHIP_PRINT);
  name.rotation.set(0, 0, 0);
  name.position.set(0, up + TO92.high * 0.55, TO92.flat + 0.01);
  body.parent!.add(name);
}

// A round thermistor on its two thin legs.
export function thermistorBead({ same, tin, add }: Bench, r: number, h: number, of: THREE.Material): void {
  add(same(`bead ${r}`, () => new THREE.SphereGeometry(r, 28, 18)), of, 0, h - r);
  for (const side of [-1, 1]) add(same(`bead leg ${h}`, () => new THREE.CylinderGeometry(0.08, 0.08, h - r, 10)), tin, side * r * 0.55, (h - r) / 2);
}

// An LED lying down: its feet at the origin, its rim and lens lying away from the pins, `legs` of its two wires
// to be seen.
export function lyingLed(bench: Bench, r: number, long: number, legs: number, tone: string): void {
  const { kit, same, box, tin, add } = bench;
  const up = r + 0.1;
  add(same(`led ${r} ${long}`, () => turnedShape(ledLine(r, long), 32).rotateX(-Math.PI / 2)), lensPaint(bench, tone), 0, up, -legs);
  const apart = Math.min(0.5, r * 0.55);
  for (const side of [-1, 1]) {
    const leg = wire(kit, [new THREE.Vector3(side * apart, -0.05, 0), new THREE.Vector3(side * apart, up, 0), new THREE.Vector3(side * apart, up, -legs)], tin, { radius: 0.08, bend: 0.25, step: 0.15, sides: 8 });
    add(leg.geometry, tin);
  }
  if (tone === 'dark') return;
  // What is seen through a clear one.
  add(box(r * 0.9, r * 0.5, long * 0.5), tin, -0.2 * r, up, -legs - long * 0.28);
  add(box(r * 0.5, r * 0.4, long * 0.36), tin, 0.45 * r, up, -legs - long * 0.2);
}

// A smooth low dome.
export function lens({ same, add }: Bench, r: number, h: number, of: THREE.Material): void {
  add(same(`lens ${r} ${h}`, () => new THREE.SphereGeometry(r, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, h / r, 1)), of);
}

// The block of a humidity sensor: walls with rows of slots through its top, some of them open to its sides, and
// what is dark behind them.
export function slottedBlock({ same, box, dark, add }: Bench, w: number, h: number, d: number, of: THREE.Material): void {
  const [bevel, columns, rows] = [0.05, 3, 6];
  const [pitchX, pitchZ] = [w * 0.2, d * 0.148];
  const [wide, deep] = [pitchX * 0.56, pitchZ * 0.56];
  const z = (row: number) => d * 0.05 + (row - (rows - 1) / 2) * pitchZ;
  // These rows go on to both sides.
  const open = [1, 2, 4];
  add(same(`slots ${w} ${h} ${d}`, () => {
    // Round its outline from the far left corner, in at each notch.
    const notch = w * 0.1;
    const down = (x: number, s: number, list: number[]) => list.flatMap((row) => [[x, -z(row) + (s * deep) / 2], [x - Math.sign(x) * notch, -z(row) + (s * deep) / 2], [x - Math.sign(x) * notch, -z(row) - (s * deep) / 2], [x, -z(row) - (s * deep) / 2]]);
    const front = outlined([[-w / 2, d / 2], ...down(-w / 2, 1, open), [-w / 2, -d / 2], [w / 2, -d / 2], ...down(w / 2, -1, [...open].reverse()), [w / 2, d / 2]]);
    for (let i = 0; i < columns; i++) {
      for (let j = 0; j < rows; j++) {
        const [x, y] = [(i - (columns - 1) / 2) * pitchX, -z(j)];
        front.holes.push(new THREE.Path([[x - wide / 2, y - deep / 2], [x - wide / 2, y + deep / 2], [x + wide / 2, y + deep / 2], [x + wide / 2, y - deep / 2]].map(([a, b]) => new THREE.Vector2(a, b))));
      }
    }
    return new THREE.ExtrudeGeometry(front, { depth: h - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 }).rotateX(-Math.PI / 2);
  }), of);
  add(box(w * 0.79, h * 0.9, d * 0.97), dark, 0, h * 0.45);
}

// A light sensor with a gap: two posts on one foot, a window in the inner side of each.
export function slotSensor({ same, tin, add }: Bench, w: number, h: number, d: number, of: THREE.Material): void {
  const [post, foot, bevel] = [w * 0.286, h * 0.26, 0.05];
  add(same(`fork ${w} ${h} ${d}`, () => {
    const front = outlined([[-w / 2, 0], [w / 2, 0], [w / 2, h], [w / 2 - post, h], [w / 2 - post, foot], [post - w / 2, foot], [post - w / 2, h], [-w / 2, h]]);
    return new THREE.ExtrudeGeometry(front, { depth: d - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 }).translate(0, 0, bevel - d / 2);
  }), of);
  // The solder of its four legs, beside it on the board.
  for (const s of [-1, 1]) for (const z of [-0.5, 0.5]) add(same('fork leg', () => new THREE.SphereGeometry(0.15, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2)), tin, s * (w / 2 + 0.2), 0, z);
}

// A power chip that stands: black in front, its metal back higher than that, with the screw that holds it on its
// heatsink, and its legs bent down in front in two rows.
export function powerChip(bench: Bench, w: number, h: number, d: number, legs: number, text: string | undefined): void {
  const { paint, same, tin, dark, label, add } = bench;
  const black = paint('chip', () => [0x232427, { roughness: 0.7 }]);
  const metal = paint('tab', () => [0xa9aeb4, { metalness: 0.45, roughness: 0.5 }]);
  const [low, high, back] = [h * 0.24, h * 0.62, d * 0.3];
  add(same(`power ${w} ${h}`, () => new THREE.BoxGeometry(w * 0.96, high, d - back)), black, 0, low + high / 2, back / 2);
  add(same(`power back ${w} ${h}`, () => new THREE.BoxGeometry(w, h - low, back)), metal, 0, low + (h - low) / 2, -d / 2 + back / 2);
  const screw = add(same('back screw', () => turnedShape([[0.62, 0], [0.62, 0.12], [0.5, 0.2], [0, 0.2]], 24)), tin, 0, low + high + (h - low - high) * 0.5, -d / 2 + back);
  screw.rotation.x = Math.PI / 2;
  const slot = add(same('back slot', () => new THREE.BoxGeometry(0.8, 0.12, 0.02)), dark, 0, screw.position.y, screw.position.z + 0.2);
  slot.rotation.z = 0.5;
  add(same(`power legs ${w} ${legs}`, () => {
    const piece = (out: number) => new THREE.ExtrudeGeometry(outlined([[0, low + 0.1], [out, low + 0.1], [out, 0], [out + 0.14, 0], [out + 0.14, low + 0.24], [0, low + 0.24]]), { depth: 0.2, bevelEnabled: false }).translate(0, 0, -0.1);
    const step = (w * 0.86) / (legs - 1);
    const all = Array.from({ length: legs }, (_, i) => piece(i % 2 ? 0.75 : 0.25).rotateY(-Math.PI / 2).translate((i - (legs - 1) / 2) * step, 0, d / 2 - 0.05));
    const geo = mergeGeometries(all);
    all.forEach((x) => x.dispose());
    return geo;
  }), tin);
  if (text) {
    const name = label(text, w * 0.6, high * 0.3, CHIP_PRINT);
    name.rotation.set(0, 0, 0);
    name.position.set(0, low + high * 0.55, d / 2 + 0.006);
    slot.parent!.add(name);
  }
}

// The small board of a radio: gold pads along its two sides and its near end, cut through at the edge, and at its far
// end its antenna, a track that winds to and fro (as on the module of an ESP32 board).
export function radioBoard({ kit, same, add }: Bench, w: number, h: number, d: number, of: THREE.MeshStandardMaterial, paint: Bench['paint']): void {
  const px = 60;
  const aerial = d * 0.23;
  const face = paint(`radio ${w} ${d}`, () => [0xffffff, {
    roughness: 0.55,
    map: kit.canvasTexture(Math.round(w * px), Math.round(d * px), (ctx, ink) => {
      ctx.fillStyle = ink(`#${of.color.getHexString()}`);
      ctx.fillRect(0, 0, w * px, d * px);
      // No copper under the antenna, so that end is lighter.
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(0, 0, w * px, aerial * px);
      ctx.strokeStyle = ink(GOLD);
      ctx.lineWidth = 0.17 * px;
      windingAntenna(ctx, { x: 0.45 * px, y: 0.3 * px, wide: (w - 0.9) * px, deep: (aerial - 0.55) * px, turns: 5 });
    }, { linear: true }),
  }]);
  add(same(`radio ${w} ${h} ${d}`, () => new THREE.BoxGeometry(w, h, d)), of, 0, h / 2);
  add(same(`radio face ${w} ${d}`, () => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2)), face, 0, h + 0.004);
  add(same(`radio pads ${w} ${d}`, () => {
    const [pitch, long] = [1.5 / 2.54, 0.36];
    const along = Array.from({ length: 13 }, (_, i) => d / 2 - 0.5 - i * pitch);
    const under = Array.from({ length: 7 }, (_, i) => (i - 3) * pitch);
    const parts = [
      ...along.flatMap((z) => [-1, 1].map((s) => new THREE.BoxGeometry(long, h + 0.02, 0.3).translate(s * (w / 2 - long / 2 + 0.01), h / 2, z))),
      ...under.map((x) => new THREE.BoxGeometry(0.3, h + 0.02, long).translate(x, h / 2, d / 2 - long / 2 + 0.01)),
    ];
    const geo = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return geo;
  }), paint('pads', () => [0xc9a85a, { metalness: 0.4, roughness: 0.4 }]));
}
