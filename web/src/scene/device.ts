// 3D models of the parts with fixed feet that aren't chips: what stands on three legs, trimming
// potentiometer, push button, slide switch, 7-segment display, buzzer, relay, speaker, Arduino Nano
// and Raspberry Pi Pico. Sizes are those of
// core/src/packages.ts. Built where they stand on the board: x is the column, z the row position.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DevicePackage } from '../../../core/src/packages.ts';
import type { ModelKit } from './kit.ts';
import type { HousingMaterial, LegMaterial } from './legs.ts';
import { strip, stripTurn, wire } from './metal.ts';
import { usbSocket } from './usb.ts';

export interface DeviceLeg {
  number: number;
  name: string;
  col: number;
  z: number;
}

// How far each body reaches above the board, for wires that arch over it.
export const DEVICE_HEIGHT: Record<DevicePackage, { bottom: number; top: number }> = {
  'TO-92': { bottom: 1.5, top: 3.5 },
  'TO-220': { bottom: 1.3, top: 7.5 },
  'TO-225': { bottom: 1.5, top: 5.9 },
  // A can about 5.3 mm high, raised on its bent legs.
  'TO-18': { bottom: 1.3, top: 3.4 },
  TRIMMER: { bottom: 0.15, top: 4.5 },
  SLIDE: { bottom: 0.05, top: 4 },
  BUTTON: { bottom: 0.25, top: 2.1 },
  DISPLAY: { bottom: 0.05, top: 2.75 },
  ROUND: { bottom: 0.7, top: 3.7 },
  // 11.4 mm high, on the board.
  RELAY: { bottom: 0.05, top: 4.54 },
  // 7.5 mm high, on the board.
  SPEAKER: { bottom: 0.05, top: 3 },
  // 7.6 mm high on a 0.38 mm standoff, the sliders 0.89 mm above that (CTS 206).
  DIPSW4: { bottom: 0.15, top: 3.34 },
  DIPSW8: { bottom: 0.15, top: 3.34 },
  // The board raised on its pin headers (see the model), 1.6 mm thick, the USB socket 4 mm above it.
  NANO: { bottom: 1.5, top: 3.72 },
  // The same, 1 mm thick, the micro USB socket 2.6 mm above it.
  PICO: { bottom: 1.5, top: 2.92 },
};

// What the Nano's board says beside each pin (the user manual's names), by catalog name.
const NANO_PRINT: Record<string, string> = { D1: 'TX1', D0: 'RX0', RESET2: 'RESET', GND2: 'GND', '5V': '+5V', '3V3': '+3V3' };

// The Pico's board and the gold of its pads.
const PICO_GREEN = '#106b3a';
const PICO_GOLD = '#d8b25a';

const tube = (kit: ModelKit, points: THREE.Vector3[], material: THREE.Material) => wire(kit, points, material, { radius: 0.075, bend: 0.3 });

interface Device {
  pack: DevicePackage;
  marking: string;
  value?: string;
  legs: DeviceLeg[];
  drop?: number;
}

// A controller board is drawn below with its USB socket on the right, as its maker's drawing lies
// when its print reads the right way up, and turned half round as a whole: in the breadboard the
// socket is on the left.
export function buildDevice(
  kit: ModelKit,
  device: Device,
  materials: THREE.MeshStandardMaterial[],
  legMaterial: LegMaterial,
  mark?: (mesh: THREE.Object3D, leg: DeviceLeg) => void,
  housing?: HousingMaterial,
): THREE.Group {
  if (device.pack !== 'NANO' && device.pack !== 'PICO') return drawDevice(kit, device, materials, legMaterial, mark, housing);
  const twice = (ns: number[]) => Math.min(...ns) + Math.max(...ns);
  const [x2, z2] = [twice(device.legs.map((l) => l.col)), twice(device.legs.map((l) => l.z))];
  const board = drawDevice(kit, { ...device, legs: device.legs.map((l) => ({ ...l, col: x2 - l.col, z: z2 - l.z })) }, materials, legMaterial, mark, housing);
  board.rotation.y = Math.PI;
  board.position.set(x2, 0, z2);
  return new THREE.Group().add(board);
}

// The body of a TO-92 part, seen from above: round at the back, flat towards row j. Its height is along z until it is
// turned to stand.
export const TO92 = { r: 0.98, flat: 0.42, high: 1.95 };
export function to92Body(): THREE.BufferGeometry {
  const { r, flat, high } = TO92;
  const outline = new THREE.Shape();
  const edge = Math.sqrt(r * r - flat * flat);
  outline.moveTo(-edge, -flat);
  outline.lineTo(edge, -flat);
  outline.absarc(0, 0, r, -Math.asin(flat / r), Math.PI + Math.asin(flat / r), false);
  return toCreasedNormals(new THREE.ExtrudeGeometry(outline, { depth: high, bevelEnabled: false, curveSegments: 64 }), 0.5);
}

function drawDevice(
  kit: ModelKit,
  device: Device,
  materials: THREE.MeshStandardMaterial[],
  legMaterial: LegMaterial,
  mark: (mesh: THREE.Object3D, leg: DeviceLeg) => void = () => {},
  housing?: HousingMaterial,
): THREE.Group {
  const g = new THREE.Group();
  // How far the legs go below the board; longer when the part is shown on its own.
  const foot = -(device.drop ?? 0.4);
  const dark = kit.mat(0x26282b, { roughness: 0.7 });
  materials.push(dark);
  const of = (l: DeviceLeg) => legMaterial(l.number);
  const cols = device.legs.map((l) => l.col);
  const zs = device.legs.map((l) => l.z);
  const x = (Math.min(...cols) + Math.max(...cols)) / 2;
  const z = (Math.min(...zs) + Math.max(...zs)) / 2;
  const add = (mesh: THREE.Mesh, leg?: DeviceLeg) => {
    if (leg) mark(mesh, leg);
    g.add(mesh);
    return mesh;
  };
  const straightLegs = (top: number) => {
    for (const l of device.legs) add(tube(kit, [new THREE.Vector3(l.col, foot, l.z), new THREE.Vector3(l.col, top, l.z)], of(l)), l);
  };

  switch (device.pack) {
    case 'TO-92': {
      const body = add(new THREE.Mesh(kit.track(to92Body()), dark));
      // The shape's y points away from row j once it lies flat.
      body.rotation.x = -Math.PI / 2;
      body.position.set(x, 1.55, z);
      const label = kit.printedLabel(device.marking, 1.6, 0.8, '#c9ccd0', materials);
      label.position.set(x, 2.6, z + TO92.flat + 0.01);
      g.add(label);
      device.legs.forEach((l, i) => {
        const near = x + (i - 1) * 0.5;
        add(tube(kit, [new THREE.Vector3(l.col, foot, l.z), new THREE.Vector3(l.col, 0.5, l.z), new THREE.Vector3(near, 1.15, l.z), new THREE.Vector3(near, 1.6, l.z)], of(l)), l);
      });
      break;
    }
    case 'TO-18': {
      // A metal can, 5.8 mm across at its rim and 4.8 mm above it, with a small tab on the rim
      // that points left. Its legs come out of a circle 2.54 mm across and are bent into a line.
      const metal = kit.mat(0xb8bcc2, { metalness: 0.6, roughness: 0.35 });
      materials.push(metal);
      const { bottom, top } = DEVICE_HEIGHT['TO-18'];
      const rim = 0.2;
      const base = add(new THREE.Mesh(kit.track(new THREE.CylinderGeometry(1.14, 1.14, rim, 48)), metal));
      base.position.set(x, bottom + rim / 2, z);
      const cap = add(new THREE.Mesh(kit.track(new THREE.CylinderGeometry(0.94, 0.94, top - bottom - rim, 48)), metal));
      cap.position.set(x, (bottom + rim + top) / 2, z);
      const tab = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(0.4, rim, 0.38)), metal));
      tab.position.set(x - 1.26, bottom + rim / 2, z);
      const label = kit.printedLabel(device.marking, 1.6, 0.6, '#3a3d42', materials);
      label.rotation.x = -Math.PI / 2;
      label.position.set(x, top + 0.01, z);
      g.add(label);
      // Pin 1 behind the tab, the others a quarter turn on each.
      const ring = [[-0.35, -0.35], [0.35, -0.35], [0.35, 0.35]];
      device.legs.forEach((l, i) => {
        const [dx, dz] = ring[i] ?? [0, 0];
        add(tube(kit, [new THREE.Vector3(l.col, foot, l.z), new THREE.Vector3(l.col, 0.5, l.z), new THREE.Vector3(x + dx, bottom - 0.35, z + dz), new THREE.Vector3(x + dx, bottom + 0.05, z + dz)], of(l)), l);
      });
      break;
    }
    case 'TO-220': {
      // The plastic with the marking in front, the metal tab behind it. The legs are in line with
      // the middle: at most 2.8 mm from the back, 15.75 mm from top to bottom.
      const tabMat = kit.mat(0xa9aeb4, { metalness: 0.45, roughness: 0.5 });
      materials.push(tabMat);
      const { bottom, top } = DEVICE_HEIGHT['TO-220'];
      const [w, deep, plastic, back] = [4, 1.8, 3.5, 0.5];
      const body = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(w, plastic, deep - back)), dark));
      body.position.set(x, bottom + plastic / 2, z + back / 2);
      // The tab, with its hole, goes down behind the plastic.
      const plate = new THREE.Shape();
      const [half, corner, low, high] = [w / 2 + 0.04, 0.3, 0.25, top - bottom];
      plate.moveTo(-half, low);
      plate.lineTo(half, low);
      plate.lineTo(half, high - corner);
      plate.lineTo(half - corner, high);
      plate.lineTo(-half + corner, high);
      plate.lineTo(-half, high - corner);
      plate.closePath();
      const hole = new THREE.Path();
      hole.absarc(0, high - 1.1, 0.74, 0, Math.PI * 2, true);
      plate.holes.push(hole);
      const tab = add(new THREE.Mesh(kit.track(toCreasedNormals(new THREE.ExtrudeGeometry(plate, { depth: back, bevelEnabled: false, curveSegments: 48 }), 0.5)), tabMat));
      tab.position.set(x, bottom, z - deep / 2);
      const label = kit.printedLabel(device.marking, 3.2, 1, '#c9ccd0', materials);
      label.position.set(x, bottom + plastic / 2, z + deep / 2 + 0.01);
      g.add(label);
      // Each leg is one flat piece, narrower where it goes into the board.
      const [wide, narrow, thin, step] = [0.27, 0.15, 0.2, 0.2];
      const outline = new THREE.Shape();
      for (const [i, [px, py]] of ([[-narrow, foot], [narrow, foot], [narrow, step], [wide, step + 0.16], [wide, bottom + 0.1], [-wide, bottom + 0.1], [-wide, step + 0.16], [-narrow, step]] as const).entries()) {
        if (i === 0) outline.moveTo(px, py);
        else outline.lineTo(px, py);
      }
      const blade = kit.track(new THREE.ExtrudeGeometry(outline, { depth: thin, bevelEnabled: false }));
      for (const l of device.legs) add(new THREE.Mesh(blade, of(l)), l).position.set(l.col, 0, l.z - thin / 2);
      break;
    }
    case 'TO-225': {
      // A small flat body with a hole through it, 7.8 x 11.1 x 3 mm, and metal at its back.
      const { bottom, top } = DEVICE_HEIGHT['TO-225'];
      const [half, high, deep] = [1.5, top - bottom, 1.15];
      const front = new THREE.Shape();
      front.moveTo(-half, 0);
      front.lineTo(half, 0);
      front.lineTo(half, high);
      front.lineTo(-half, high);
      front.closePath();
      const hole = new THREE.Path();
      hole.absarc(0, high - 1.5, 0.62, 0, Math.PI * 2, true);
      front.holes.push(hole);
      const body = add(new THREE.Mesh(kit.track(toCreasedNormals(new THREE.ExtrudeGeometry(front, { depth: deep, bevelEnabled: false, curveSegments: 48 }), 0.5)), dark));
      body.position.set(x, bottom, z - deep / 2);
      const metal = kit.mat(0xa9aeb4, { metalness: 0.45, roughness: 0.5 });
      materials.push(metal);
      const plate = new THREE.Shape();
      plate.moveTo(-1.05, 0.9);
      plate.lineTo(1.05, 0.9);
      plate.lineTo(1.05, high - 0.35);
      plate.lineTo(-1.05, high - 0.35);
      plate.closePath();
      plate.holes.push(hole);
      const back = add(new THREE.Mesh(kit.track(new THREE.ShapeGeometry(plate, 48)), metal));
      back.rotation.y = Math.PI;
      back.position.set(x, bottom, z - deep / 2 - 0.006);
      const label = kit.printedLabel(device.marking, 2.4, 0.9, '#c9ccd0', materials);
      label.position.set(x, bottom + 1.15, z + deep / 2 + 0.01);
      g.add(label);
      device.legs.forEach((l, i) => {
        const near = x + (i - 1) * 0.905;
        add(tube(kit, [new THREE.Vector3(l.col, foot, l.z), new THREE.Vector3(l.col, 0.6, l.z), new THREE.Vector3(near, 1.1, l.z), new THREE.Vector3(near, bottom + 0.1, l.z)], of(l)), l);
      });
      break;
    }
    case 'SLIDE': {
      // Metal around a dark inside, the lever at one end of its travel (11.6 x 4 mm, 5.4 mm high,
      // 10.1 mm with the lever).
      const metal = kit.mat(0xb4b8bd, { metalness: 0.2, roughness: 0.65 });
      const inside = kit.mat(0x0c0d0e);
      materials.push(metal, inside);
      const [w, deep] = [4.57, 1.57];
      const base = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(w - 0.06, 0.7, deep - 0.06)), dark));
      base.position.set(x, 0.4, z);
      const shell = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(w, 1.45, deep)), metal));
      shell.position.set(x, 2.18 - 1.45 / 2, z);
      const slot = add(new THREE.Mesh(kit.track(new THREE.PlaneGeometry(1.95, 0.86)), inside));
      slot.rotation.x = -Math.PI / 2;
      slot.position.set(x, 2.186, z);
      const lever = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(0.79, 1.85, 0.79)), dark));
      lever.position.set(x - 0.49, 2.15 + 1.85 / 2, z);
      straightLegs(0.2);
      break;
    }
    case 'TRIMMER': {
      const blue = kit.mat(0x2158b8, { roughness: 0.7 });
      const brass = kit.mat(0xc9a24a, { metalness: 0.3, roughness: 0.6 });
      materials.push(blue, brass);
      const body = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(3.75, 3.95, 1.9)), blue));
      body.position.set(x, 0.15 + 3.95 / 2, z);
      const screw = add(new THREE.Mesh(kit.track(new THREE.CylinderGeometry(0.43, 0.43, 0.5, 48)), brass));
      screw.position.set(x - 1.37, 4.3, z);
      const slot = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(0.75, 0.06, 0.16)), dark));
      slot.position.set(x - 1.37, 4.54, z);
      const label = kit.printedLabel(device.value ?? device.marking, 2.6, 1.1, '#ffffff', materials);
      label.position.set(x + 0.1, 2.2, z + 0.96);
      g.add(label);
      straightLegs(0.4);
      break;
    }
    case 'BUTTON': {
      const plate = kit.mat(0xb4b8bd, { metalness: 0.2, roughness: 0.65 });
      materials.push(plate);
      const body = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(2.36, 1.2, 2.36)), dark));
      body.position.set(x, 0.85, z);
      const top = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(2.3, 0.1, 2.3)), plate));
      top.position.set(x, 1.5, z);
      const plunger = add(new THREE.Mesh(kit.track(new THREE.CylinderGeometry(0.69, 0.69, 0.55, 64)), dark));
      plunger.position.set(x, 1.8, z);
      // Flat pins, out of the side of the body and down.
      const out = Math.abs(device.legs[0].z - z);
      const pin = strip(kit, [[1.1 - out, 0.75], [0, 0.75], [0, foot]], 0.28, 0.1, 0.24);
      for (const l of device.legs) {
        const leg = add(new THREE.Mesh(pin, of(l)), l);
        leg.rotation.y = stripTurn(l.z - z);
        leg.position.set(l.col, 0, l.z);
      }
      break;
    }
    case 'DISPLAY': {
      const shell = kit.mat(0xe9e9e6, { roughness: 0.7 });
      const tex = kit.canvasTexture(400, 600, (ctx) => {
        ctx.fillStyle = '#4b4f55';
        ctx.fillRect(0, 0, 400, 600);
        ctx.translate(200, 300);
        ctx.transform(1, 0, -0.14, 1, 0, 0);
        ctx.fillStyle = '#e8473d';
        const bar = (bx: number, by: number, w: number, h: number) => {
          ctx.beginPath();
          ctx.roundRect(bx - w / 2, by - h / 2, w, h, 12);
          ctx.fill();
        };
        for (const y of [-200, 0, 200]) bar(0, y, 170, 34);
        for (const bx of [-105, 105]) for (const y of [-100, 100]) bar(bx, y, 34, 160);
        ctx.beginPath();
        ctx.arc(165, 205, 20, 0, Math.PI * 2);
        ctx.fill();
      });
      const face = kit.mat(0xffffff, { map: tex, roughness: 0.6 });
      materials.push(shell, face);
      const body = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(5, 2.65, 7.5)), shell));
      body.position.set(x, 0.08 + 2.65 / 2, z);
      const front = add(new THREE.Mesh(kit.track(new THREE.PlaneGeometry(4.96, 7.44)), face));
      front.rotation.x = -Math.PI / 2;
      front.position.set(x, 2.74, z);
      straightLegs(0.1);
      break;
    }
    case 'NANO': {
      // Sizes from the user manual's drawing (page 11), in pitches: 43.2 x 18 mm, pins in the
      // middle of its length, the USB socket at the right end.
      // The board sits 3.8 mm up, not the real header's 2.5 mm, so that its legs show.
      const [len, depth, thick, lift] = [17, 7.09, 0.63, 1.5];
      const top = lift + thick;
      const [left, back] = [x - len / 2, z - depth / 2];
      const px = 100;
      const board = kit.mat(0x1d5f8a, { roughness: 0.55 });
      const tex = kit.canvasTexture(
        len * px,
        Math.round(depth * px),
        (ctx, ink) => {
        const at = (col: number, rz: number) => [(col - left) * px, (rz - back) * px] as const;
        ctx.fillStyle = ink('#1d5f8a');
        ctx.fillRect(0, 0, len * px, depth * px);
        // Mounting holes in the corners, in line with the pins.
        for (const hx of [left + 0.5, left + len - 0.5]) {
          for (const l of [device.legs[0], device.legs.at(-1)!]) {
            const [cx, cy] = at(hx, l.z);
            ctx.fillStyle = ink('#d8b25a');
            ctx.beginPath();
            ctx.arc(cx, cy, 38, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = ink('#0d1418');
            ctx.beginPath();
            ctx.arc(cx, cy, 24, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        // The six pads of the programming header at the left end.
        for (const dx of [2.1, 3.1]) {
          for (const dz of [-1, 0, 1]) {
            const [cx, cy] = at(left + dx, z + dz);
            ctx.fillStyle = ink('#d8b25a');
            ctx.beginPath();
            ctx.arc(cx, cy, 26, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        // A pad round every pin, and its name towards the middle of the board.
        ctx.textBaseline = 'middle';
        ctx.font = '700 40px system-ui, sans-serif';
        for (const l of device.legs) {
          const [cx, cy] = at(l.col, l.z);
          // Pins 1 and 30, at the end away from the USB socket, have square pads.
          ctx.fillStyle = ink('#d8b25a');
          ctx.beginPath();
          if (l.number === 1 || l.number === 30) ctx.rect(cx - 28, cy - 28, 56, 56);
          else ctx.arc(cx, cy, 30, 0, Math.PI * 2);
          ctx.fill();
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(-Math.PI / 2);
          ctx.fillStyle = ink('#f4f6f7');
          const upper = l.z < z;
          ctx.textAlign = upper ? 'right' : 'left';
          ctx.fillText(NANO_PRINT[l.name] ?? l.name, upper ? -46 : 46, 0);
          ctx.restore();
        }
        ctx.fillStyle = ink('#f4f6f7');
        ctx.textAlign = 'center';
        ctx.font = '800 60px system-ui, sans-serif';
        const [nx, ny] = at(left + 4.2, z);
        ctx.save();
        ctx.translate(nx, ny);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('NANO', 0, 0);
        ctx.restore();
        // The LEDs' names, beside them.
        ctx.textAlign = 'right';
        ctx.font = '700 34px system-ui, sans-serif';
        for (const [i, text] of ['TX', 'RX', 'ON', 'L'].entries()) ctx.fillText(text, ...at(x + 3.55, z - 1.5 + i));
      },
        { linear: true },
      );
      const face = kit.mat(0xffffff, { map: tex, roughness: 0.55 });
      const plastic = kit.mat(0x26282c, { roughness: 0.8 });
      // Lit as matte: with nothing shiny around to reflect, metal looks dark.
      const metal = kit.mat(0xc9cdd2, { metalness: 0.35, roughness: 0.4 });
      const button = kit.mat(0xe8e6df, { roughness: 0.6 });
      const led = kit.mat(0xf2c14e, { roughness: 0.4 });
      materials.push(board, face, plastic, metal, button, led);
      const pcb = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(len, thick, depth)), board));
      pcb.position.set(x, lift + thick / 2, z);
      const print = add(new THREE.Mesh(kit.track(new THREE.PlaneGeometry(len, depth)), face));
      print.rotation.x = -Math.PI / 2;
      print.position.set(x, top + 0.004, z);
      // The two pin headers under the board: a block of black plastic round each pin, its edges
      // rounded off so that each stands apart from the next, and below it the square pin going
      // into its own hole. A real header's plastic reaches down to the breadboard; drawn shorter,
      // each leg can be seen in its hole. On top, each pin comes up a little through its pad.
      const high = 0.45;
      const block = kit.track(new RoundedBoxGeometry(0.94, high, 0.94, 2, 0.08));
      const pinTop = top + 0.25;
      const pin = kit.track(new THREE.BoxGeometry(0.25, pinTop - foot, 0.25));
      for (const l of device.legs) {
        add(new THREE.Mesh(block, housing?.(l.number, 0x26282c) ?? plastic), l).position.set(l.col, lift - high / 2, l.z);
        add(new THREE.Mesh(pin, of(l)), l).position.set(l.col, (pinTop + foot) / 2, l.z);
      }
      // The microcontroller, turned 45 degrees, with its legs on all four sides and its name.
      const chip = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(2.76, 0.4, 2.76)), dark));
      chip.rotation.y = Math.PI / 4;
      chip.position.set(x + 0.6, top + 0.2, z);
      const chipLeg = kit.track(new THREE.BoxGeometry(0.12, 0.08, 0.3));
      for (let side = 0; side < 4; side++) {
        const turn = Math.PI / 4 + (side * Math.PI) / 2;
        for (let i = 0; i < 8; i++) {
          const along = (i - 3.5) * 0.3;
          const legMesh = add(new THREE.Mesh(chipLeg, metal));
          const [ox, oz] = [along, 1.38 + 0.12];
          legMesh.position.set(x + 0.6 + ox * Math.cos(turn) + oz * Math.sin(turn), top + 0.04, z - ox * Math.sin(turn) + oz * Math.cos(turn));
          legMesh.rotation.y = turn;
        }
      }
      const name = kit.printedLabel('ATMEGA328P', 2.2, 0.36, '#c9ccd0', materials);
      name.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
      name.position.set(x + 0.6, top + 0.405, z);
      g.add(name);
      // Its four LEDs, by the USB socket.
      for (let i = 0; i < 4; i++) add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(0.55, 0.22, 0.32)), led)).position.set(x + 4.05, top + 0.11, z - 1.5 + i);
      const reset = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(1.2, 0.5, 2.4)), button));
      reset.position.set(x - 2.6, top + 0.25, z);
      const knob = add(new THREE.Mesh(kit.track(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 32)), plastic));
      knob.position.set(x - 2.6, top + 0.6, z);
      // The Mini-B USB socket, 7.7 mm wide and 4 mm high, a little past the end of the board: its
      // opening, 6.8 by 3 mm with the lower corners cut off, going in, with the tongue in it.
      const inside = kit.mat(0x0e0f10, { roughness: 1, side: THREE.BackSide });
      materials.push(inside);
      const usb = usbSocket(
        kit,
        {
          length: 3.6,
          width: 3.03,
          height: 1.57,
          radius: 0.2,
          hole: [[-1.34, 0.59], [-1.34, -0.2], [-0.98, -0.59], [0.98, -0.59], [1.34, -0.2], [1.34, 0.59]],
          depth: 2,
          tongue: { width: 1.7, height: 0.3, y: 0.12 },
        },
        metal,
        inside,
        plastic,
      );
      // Its open end faces away from the board.
      usb.rotation.y = Math.PI;
      usb.position.set(left + len + 0.2, top + 1.57 / 2, z);
      g.add(usb);
      break;
    }
    case 'PICO': {
      // Sizes from the datasheet's drawing (Figure 3), in pitches: 51 x 21 mm, 1 mm thick, the
      // USB socket at the right end. Raised like the Nano, so that its legs show. What is on it
      // stands where the pinout shows it, in mm of that top view with the USB socket up: x from
      // the left edge, y down from the USB end. Its top prints only the numbers of pins 1, 2 and
      // 39, as the real one does; the pins' names are printed underneath.
      const [len, depth, thick, lift] = [51 / 2.54, 21 / 2.54, 1 / 2.54, 1.5];
      const top = lift + thick;
      const [left, back] = [x - len / 2, z - depth / 2];
      // From that top view to the board as it is drawn here, USB socket on the right.
      const sx = (ymm: number) => left + (51 - ymm) / 2.54;
      const sz = (xmm: number) => back + xmm / 2.54;
      const px = 100;
      const mm = px / 2.54;
      const tex = kit.canvasTexture(
        Math.round(len * px),
        Math.round(depth * px),
        (ctx, ink) => {
          const at = (xmm: number, ymm: number) => [(51 - ymm) * mm, xmm * mm] as const;
          const disc = ([cx, cy]: readonly [number, number], r: number, colour: string) => {
            ctx.fillStyle = ink(colour);
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
          };
          ctx.fillStyle = ink(PICO_GREEN);
          ctx.fillRect(0, 0, len * px, depth * px);
          // The four mounting holes, 2.1 mm across, in a gold ring.
          for (const [hx, hy] of [[4.8, 2], [16.2, 2], [4.8, 49], [16.2, 49]]) {
            disc(at(hx, hy), 1.65 * mm, PICO_GOLD);
            disc(at(hx, hy), 1.05 * mm, '#0d1418');
          }
          // A pad from each pin to the edge, round at its inner end, square at the grounds, and
          // the edge cut through the middle of its hole (castellated).
          for (const l of device.legs) {
            const [cx, cy] = [(l.col - left) * px, (l.z - back) * px];
            const edge = l.z < z ? 0 : depth * px;
            const [w, r] = [1.7 * mm, 0.82 * mm];
            const square = l.name.startsWith('GND') || l.name === 'AGND';
            ctx.fillStyle = ink(PICO_GOLD);
            ctx.fillRect(cx - w / 2, Math.min(edge, cy), w, Math.abs(cy - edge));
            if (square) ctx.fillRect(cx - w / 2, cy - r, w, 2 * r);
            else disc([cx, cy], w / 2, PICO_GOLD);
            disc([cx, cy], 0.5 * mm, '#0d1418');
            disc([cx, edge], 0.5 * mm, '#0d1418');
          }
          // The three debug pads at the far end, cut through like the pins.
          for (const [i, dx] of [8, 10.54, 13.08].entries()) {
            const [cx, cy] = at(dx, 50.2);
            ctx.fillStyle = ink(PICO_GOLD);
            ctx.fillRect(0, cy - 0.8 * mm, cx, 1.6 * mm);
            if (i === 1) ctx.fillRect(cx - 0.8 * mm, cy - 0.8 * mm, 1.6 * mm, 1.6 * mm);
            else disc([cx, cy], 0.8 * mm, PICO_GOLD);
            disc([cx, cy], 0.45 * mm, '#0d1418');
          }
          ctx.fillStyle = ink('#f4f6f7');
          ctx.textBaseline = 'middle';
          // Text across the top view reads down here; along it, from left to right.
          const across = (text: string, xmm: number, ymm: number, size: number) => {
            ctx.save();
            ctx.translate(...at(xmm, ymm));
            ctx.rotate(Math.PI / 2);
            ctx.textAlign = 'center';
            ctx.font = `500 ${Math.round(size * mm)}px system-ui, sans-serif`;
            ctx.fillText(text, 0, 0);
            ctx.restore();
          };
          for (const [text, xmm, ymm] of [['1', 2.8, 1.4], ['2', 2.8, 3.9], ['39', 17.7, 3.9], ['LED', 4.8, 5.9], ['USB', 10.5, 5.9], ['DEBUG', 10.5, 48.6]] as const) across(text, xmm, ymm, 1.05);
          ctx.textAlign = 'left';
          ctx.font = `500 ${Math.round(1.05 * mm)}px system-ui, sans-serif`;
          ctx.fillText('BOOTSEL', ...at(4.4, 14.3));
          ctx.font = `500 ${Math.round(1.45 * mm)}px system-ui, sans-serif`;
          ctx.fillText('Raspberry Pi Pico \u00a92020', ...at(4.2, 47.6));
        },
        { linear: true },
      );
      const board = kit.mat(Number.parseInt(PICO_GREEN.slice(1), 16), { roughness: 0.55 });
      const face = kit.mat(0xffffff, { map: tex, roughness: 0.55 });
      const plastic = kit.mat(0x26282c, { roughness: 0.8 });
      // Lit as matte: with nothing shiny around to reflect, metal looks dark.
      const metal = kit.mat(0xc9cdd2, { metalness: 0.35, roughness: 0.4 });
      const white = kit.mat(0xeceae4, { roughness: 0.6 });
      const tan = kit.mat(0xb59a6c, { roughness: 0.6 });
      const chipBlack = kit.mat(0x2b2c2a, { roughness: 0.7 });
      materials.push(board, face, plastic, metal, white, tan, chipBlack);
      const pcb = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(len, thick, depth)), board));
      pcb.position.set(x, lift + thick / 2, z);
      const print = add(new THREE.Mesh(kit.track(new THREE.PlaneGeometry(len, depth)), face));
      print.rotation.x = -Math.PI / 2;
      print.position.set(x, top + 0.004, z);
      // The pin headers under it, as under the Nano: a block of black plastic round each pin,
      // drawn short so that each leg can be seen in its hole, the pin coming up through its pad.
      const high = 0.45;
      const block = kit.track(new RoundedBoxGeometry(0.94, high, 0.94, 2, 0.08));
      const pinTop = top + 0.25;
      const pin = kit.track(new THREE.BoxGeometry(0.25, pinTop - foot, 0.25));
      for (const l of device.legs) {
        add(new THREE.Mesh(block, housing?.(l.number, 0x26282c) ?? plastic), l).position.set(l.col, lift - high / 2, l.z);
        add(new THREE.Mesh(pin, of(l)), l).position.set(l.col, (pinTop + foot) / 2, l.z);
      }
      // A part on the board, its size in mm of the top view: across (x), along (y) and high.
      const part = (xmm: number, ymm: number, wide: number, long: number, tall: number, material: THREE.Material) => {
        const mesh = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(long / 2.54, tall / 2.54, wide / 2.54)), material));
        mesh.position.set(sx(ymm), top + tall / 2.54 / 2, sz(xmm));
        return mesh;
      };
      // The RP2040, 7 mm square with no legs showing, its name across it.
      part(10.5, 26.1, 7, 7, 0.9, chipBlack);
      const name = kit.printedLabel('RP2040', 1.7, 0.36, '#c9ccd0', materials);
      name.rotation.set(-Math.PI / 2, 0, 0);
      name.position.set(sx(26.1), top + 0.9 / 2.54 + 0.003, sz(10.5));
      g.add(name);
      // The flash memory, the crystal and the power supply's chip, coil and capacitors.
      part(6.8, 19, 1.9, 3, 0.55, chipBlack);
      part(8.2, 35.2, 2.9, 2.1, 0.8, metal);
      part(13.3, 10.7, 2.5, 2.6, 0.8, chipBlack);
      part(17.4, 10.7, 2.1, 2.6, 1.2, chipBlack);
      part(17.4, 6.4, 1.4, 2.5, 0.9, chipBlack);
      part(14.3, 7.6, 1.7, 1.4, 0.8, tan);
      part(14.3, 12.6, 1.7, 1.4, 0.8, tan);
      // Small resistors and capacitors.
      for (const [xmm, ymm, along] of [
        [7.7, 6.5, false], [7.7, 7.3, false], [13.1, 6.6, false], [5.9, 16.6, true], [5, 17.9, true], [5, 20.1, true],
        [16.4, 15.7, true], [17.4, 15.7, true], [15.3, 16.5, true], [15, 23.1, false], [16.5, 25.6, false], [16.5, 26.6, false],
        [5.7, 22.5, false], [5.9, 27.3, false], [10.5, 31.4, true], [11.2, 31.4, true], [10.5, 34.5, true], [5.8, 35.8, true],
        ...[9.7, 10.5, 11.1, 11.8, 12.6, 13.5, 14.8, 15.7, 16.7].map((xmm) => [xmm, 20.7, true] as const),
      ] as const) {
        part(xmm, ymm, along ? 0.5 : 1, along ? 1 : 0.5, 0.35, Math.round(xmm * 10 + ymm) % 3 ? tan : chipBlack);
      }
      // The LED, white until it lights, and the BOOTSEL button.
      part(4.6, 4.5, 1, 0.6, 0.4, white);
      part(7, 11.8, 2.9, 3.9, 1.1, white);
      const knob = part(7, 11.8, 1.6, 2.4, 1.5, white);
      knob.position.y = top + 1.1 / 2.54 + 0.4 / 2.54 / 2;
      knob.scale.y = 0.4 / 1.5;
      // The micro USB socket, 7.5 mm wide and 2.6 mm high, 1.3 mm past the end of the board, its
      // opening facing away from it, as on the ESP32 boards.
      const inside = kit.mat(0x0e0f10, { roughness: 1, side: THREE.BackSide });
      materials.push(inside);
      const usb = usbSocket(
        kit,
        {
          length: 2.25,
          width: 2.95,
          height: 1.02,
          radius: 0.12,
          hole: [[-1.33, 0.32], [1.33, 0.32], [1.33, 0.05], [1.05, -0.32], [-1.05, -0.32], [-1.33, 0.05]],
          depth: 1.7,
          tongue: { width: 2.1, height: 0.22, y: 0.08 },
        },
        metal,
        inside,
        plastic,
      );
      usb.rotation.y = Math.PI;
      usb.position.set(left + len + 1.3 / 2.54, top + 0.51, z);
      g.add(usb);
      break;
    }
    case 'ROUND': {
      const inside = kit.mat(0x0c0d0e);
      materials.push(inside);
      const body = add(new THREE.Mesh(kit.track(new THREE.CylinderGeometry(2.36, 2.36, 2.95, 128)), dark));
      body.position.set(x, 0.7 + 2.95 / 2, z);
      const hole = add(new THREE.Mesh(kit.track(new THREE.CircleGeometry(0.4, 48)), inside));
      hole.rotation.x = -Math.PI / 2;
      hole.position.set(x, 3.66, z);
      const plus = kit.printedLabel('+', 0.8, 0.8, '#f2f2ee', materials);
      plus.rotation.x = -Math.PI / 2;
      plus.position.set(x - 1.5, 3.67, z);
      g.add(plus);
      straightLegs(0.8);
      break;
    }
    case 'RELAY': {
      // A black box, 20.3 x 9.9 x 11.4 mm, the part number printed on top.
      const { bottom, top } = DEVICE_HEIGHT.RELAY;
      const body = add(new THREE.Mesh(kit.track(new RoundedBoxGeometry(8, top - bottom, 3.9, 2, 0.08)), dark));
      body.position.set(x, bottom + (top - bottom) / 2, z);
      const name = kit.printedLabel(device.marking, 4.6, 1, '#f2f2ee', materials);
      name.rotation.x = -Math.PI / 2;
      name.position.set(x + 0.4, top + 0.01, z);
      g.add(name);
      // The mark at the coil end.
      const markMat = kit.mat(0xf2f2ee, { roughness: 0.8 });
      materials.push(markMat);
      const mark = add(new THREE.Mesh(kit.track(new THREE.PlaneGeometry(0.35, 1.1)), markMat));
      mark.rotation.x = -Math.PI / 2;
      mark.position.set(x - 3.5, top + 0.01, z);
      straightLegs(bottom + 0.1);
      break;
    }
    case 'DIPSW4':
    case 'DIPSW8': {
      // A blue box 9.78 mm across the channel (CTS 206), with a dark window over each switch and
      // a white slider in it, shown at OFF, towards you. ON and the switch numbers are printed
      // along the far side, as on the part.
      const { bottom, top } = DEVICE_HEIGHT[device.pack];
      const switches = device.legs.length / 2;
      const length = (switches === 4 ? 12.34 : 22.5) / 2.54;
      const roof = top - 0.35;
      const blue = kit.mat(0x5b8fc9, { roughness: 0.6 });
      const white = kit.mat(0xf2f2ee, { roughness: 0.5 });
      materials.push(blue, white);
      const body = add(new THREE.Mesh(kit.track(new RoundedBoxGeometry(length, roof - bottom, 9.78 / 2.54, 2, 0.06)), blue));
      body.position.set(x, bottom + (roof - bottom) / 2, z);
      for (const l of device.legs.filter((leg) => leg.number <= switches)) {
        const window = add(new THREE.Mesh(kit.track(new THREE.PlaneGeometry(0.62, 1.6)), dark));
        window.rotation.x = -Math.PI / 2;
        window.position.set(l.col, roof + 0.005, z);
        const slider = add(new THREE.Mesh(kit.track(new THREE.BoxGeometry(0.5, 0.35, 0.6)), white));
        slider.position.set(l.col, roof + 0.175, z + 0.45);
        const number = kit.printedLabel(String(l.number), 0.45, 0.45, '#f2f2ee', materials);
        number.rotation.x = -Math.PI / 2;
        number.position.set(l.col, roof + 0.01, z - 1.3);
        g.add(number);
      }
      const on = kit.printedLabel('ON', 0.6, 0.4, '#f2f2ee', materials);
      on.rotation.x = -Math.PI / 2;
      on.position.set(x - length / 2 + 0.38, roof + 0.01, z - 1.3);
      g.add(on);
      straightLegs(bottom + 0.1);
      break;
    }
    case 'SPEAKER': {
      // A round black can, 15 mm across and 7.5 mm high, with nine sound holes in its top: one in
      // the middle and eight round it, as the datasheet's drawing has them.
      const inside = kit.mat(0x0c0d0e);
      materials.push(inside);
      const { bottom, top } = DEVICE_HEIGHT.SPEAKER;
      const can = add(new THREE.Mesh(kit.track(new THREE.CylinderGeometry(2.95, 2.95, top - bottom, 128)), dark));
      can.position.set(x, bottom + (top - bottom) / 2, z);
      const hole = kit.track(new THREE.CircleGeometry(0.45, 32));
      for (let i = 0; i < 9; i++) {
        const [a, d] = [(i * Math.PI) / 4, i === 8 ? 0 : 1.55];
        const h = add(new THREE.Mesh(hole, inside));
        h.rotation.x = -Math.PI / 2;
        h.position.set(x + Math.cos(a) * d, top + 0.01, z + Math.sin(a) * d);
      }
      straightLegs(bottom + 0.1);
      break;
    }
  }
  return g;
}
