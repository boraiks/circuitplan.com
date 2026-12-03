// 3D models of the parts with fixed feet that aren't chips: what stands on three legs, trimming
// potentiometer, push button, slide switch, 7-segment display and buzzer. Sizes are those of
// core/src/packages.ts. Built where they stand on the board: x is the column, z the row position.

import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DevicePackage } from '../../../core/src/packages.ts';
import type { ModelKit } from './kit.ts';
import type { LegMaterial } from './legs.ts';
import { strip, stripTurn, wire } from './metal.ts';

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
  TRIMMER: { bottom: 0.15, top: 4.5 },
  SLIDE: { bottom: 0.05, top: 4 },
  BUTTON: { bottom: 0.25, top: 2.1 },
  DISPLAY: { bottom: 0.05, top: 2.75 },
  ROUND: { bottom: 0.7, top: 3.7 },
};

const tube = (kit: ModelKit, points: THREE.Vector3[], material: THREE.Material) => wire(kit, points, material, { radius: 0.075, bend: 0.3 });

export function buildDevice(
  kit: ModelKit,
  device: { pack: DevicePackage; marking: string; value?: string; legs: DeviceLeg[]; drop?: number },
  materials: THREE.MeshStandardMaterial[],
  legMaterial: LegMaterial,
  mark: (mesh: THREE.Object3D, leg: DeviceLeg) => void = () => {},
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
      // Seen from above: round at the back, flat towards row j.
      const outline = new THREE.Shape();
      const r = 0.98;
      const flat = 0.42;
      const edge = Math.sqrt(r * r - flat * flat);
      outline.moveTo(-edge, -flat);
      outline.lineTo(edge, -flat);
      outline.absarc(0, 0, r, -Math.asin(flat / r), Math.PI + Math.asin(flat / r), false);
      const body = add(new THREE.Mesh(kit.track(toCreasedNormals(new THREE.ExtrudeGeometry(outline, { depth: 1.95, bevelEnabled: false, curveSegments: 64 }), 0.5)), dark));
      // The shape's y points away from row j once it lies flat.
      body.rotation.x = -Math.PI / 2;
      body.position.set(x, 1.55, z);
      const label = kit.printedLabel(device.marking, 1.6, 0.8, '#c9ccd0', materials);
      label.position.set(x, 2.6, z + flat + 0.01);
      g.add(label);
      device.legs.forEach((l, i) => {
        const near = x + (i - 1) * 0.5;
        add(tube(kit, [new THREE.Vector3(l.col, foot, l.z), new THREE.Vector3(l.col, 0.5, l.z), new THREE.Vector3(near, 1.15, l.z), new THREE.Vector3(near, 1.6, l.z)], of(l)), l);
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
  }
  return g;
}
